// DB side of learning paths: build + store (service role; students can't write paths), read with live statuses,
// complete tasks (a project task fetches the student's repo and must produce new evidence).
import { randomUUID } from "node:crypto";
import { AppError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { fetchRepo } from "@/lib/connectors/github";
import { buildTasks, checkBrief, currentPath, rankSkills, toGraph, type Graph, type TaskKind } from "@/lib/engines/learning-path";
import { requirementFromRole } from "@/lib/engines/matching";
import { marketTrends } from "@/lib/placement";
import { loadSkills } from "@/lib/skill-views";
import { onEvidenceChanged, restoreSkills, skillIdMap } from "@/lib/skills";
import { getStaticData } from "@/lib/static-data";
import { createAdminClient } from "@/lib/supabase/admin";

type PathRow = { id: string; college_id: string; student_id: string; role: string; graph: Graph; status: string; created_at: string };
type TaskRow = { id: string; path_id: string; skill_id: string | null; kind: TaskKind; title: string; resource_url: string | null; status: string;
  evidence_id: string | null; order_index: number; created_at: string };

const db = () => createAdminClient();

/** Build a fresh path for (student, role); older active paths for the role are archived. */
export async function generatePath(studentId: string, role: string, actor: { id: string | null; type: "user" | "system" }) {
  const { data: student, error } = await db().from("students").select("college_id").eq("id", studentId).single();
  if (error) throw new Error(`students: ${error.message}`);
  const requirement = requirementFromRole(role);
  const [skills, mock] = await Promise.all([
    loadSkills(db(), studentId),
    db().from("mock_attempts").select("weak_topics").eq("student_id", studentId).eq("status", "completed").order("completed_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const weakTopics = (mock.data?.weak_topics as string[] | undefined) ?? [];
  const trends = await marketTrends([...requirement.skills.map((s) => s.slug), ...weakTopics]);
  const nodes = rankSkills({ role: requirement, skills, weakTopics, trends });
  const tasks = buildTasks(nodes, randomUUID);
  const graph = toGraph(nodes, tasks);

  const ids = await skillIdMap();
  const collegeId = student.college_id as string;
  const { error: arcErr } = await db().from("learning_paths").update({ status: "archived" }).eq("student_id", studentId).eq("role", role).neq("status", "archived");
  if (arcErr) throw new Error(`learning_paths archive: ${arcErr.message}`);
  const { data: path, error: pErr } = await db().from("learning_paths")
    .insert({ college_id: collegeId, student_id: studentId, role, graph, status: "active" }).select().single<PathRow>();
  if (pErr) throw new Error(`learning_paths: ${pErr.message}`);
  const { error: tErr } = await db().from("path_tasks").insert(tasks.map((t) => ({ id: t.id, college_id: collegeId, path_id: path.id,
    skill_id: t.skill ? ids.get(t.skill) ?? null : null, kind: t.kind, title: t.title, resource_url: t.resource_url, status: "todo", order_index: t.order_index })));
  if (tErr) throw new Error(`path_tasks: ${tErr.message}`);
  await audit({ collegeId, actorId: actor.id, actorType: actor.type, action: "path_generated", entity: "learning_paths", entityId: path.id,
    payload: { role, skills: nodes.map((n) => n.slug), tasks: tasks.length, weakTopics } });
  return path;
}

/**
 * Finished work follows the student: a task done on any of their paths (another target role, or before a rebuild) is done here too.
 * Not carried: the mock retake, and skills that need doing again (weak in the last mock, or proof expired or expiring).
 */
async function carryProgress(path: PathRow) {
  const [todo, done, skills] = await Promise.all([
    db().from("path_tasks").select("id, skill_id, kind, title").eq("path_id", path.id).neq("status", "done").neq("kind", "retest"),
    db().from("path_tasks").select("skill_id, kind, title, evidence_id, learning_paths!inner(student_id)").eq("learning_paths.student_id", path.student_id)
      .eq("status", "done").neq("path_id", path.id).neq("kind", "retest").order("created_at"),
    loadSkills(db(), path.student_id),
  ]);
  for (const r of [todo, done]) if (r.error) throw new Error(`path_tasks: ${r.error.message}`);
  if (!todo.data!.length || !done.data!.length) return;
  const ids = await skillIdMap();
  const redo = new Set([...path.graph.nodes.filter((n) => n.type === "skill" && (n.data.gap === "weak" || n.data.gap === "expiring")).map((n) => n.data.slug as string),
    ...skills.filter((s) => s.state === "expired").map((s) => s.slug)].map((slug) => ids.get(slug)));
  const key = (t: { skill_id: string | null; kind: string; title: string | null }) => `${t.skill_id}|${t.kind}|${t.title}`;
  const finished = new Map(done.data!.map((t) => [key(t), t.evidence_id as string | null]));
  const carried = todo.data!.filter((t) => t.skill_id && !redo.has(t.skill_id) && finished.has(key(t)));
  if (!carried.length) return;
  const res = await Promise.all(carried.map((t) => db().from("path_tasks").update({ status: "done", evidence_id: finished.get(key(t)) }).eq("id", t.id)));
  for (const r of res) if (r.error) throw new Error(`path_tasks: ${r.error.message}`);
  await audit({ collegeId: path.college_id, actorId: null, actorType: "system", action: "path_progress_carried", entity: "learning_paths", entityId: path.id,
    payload: { role: path.role, tasks: carried.map((t) => t.id) } });
}

/** The student's saved path for the role (built on first read), so switching target role and back restores it, with live statuses merged in. */
export async function getPath(studentId: string, role: string) {
  const { data: existing, error } = await db().from("learning_paths").select("*").eq("student_id", studentId).eq("role", role)
    .neq("status", "archived").order("created_at", { ascending: false }).limit(1).maybeSingle<PathRow>();
  if (error) throw new Error(`learning_paths: ${error.message}`);
  // Seeded/legacy paths predate the React Flow graph shape: rebuild them once.
  const path = existing && Array.isArray(existing.graph?.nodes) && existing.graph.nodes[0]?.position
    ? existing : await generatePath(studentId, role, { id: null, type: "system" });
  await carryProgress(path);
  return pathView(path);
}

async function pathView(path: PathRow) {
  const [{ data: tasks, error }, skills] = await Promise.all([
    db().from("path_tasks").select("*").eq("path_id", path.id).order("order_index").returns<TaskRow[]>(),
    loadSkills(db(), path.student_id),
  ]);
  if (error) throw new Error(`path_tasks: ${error.message}`);
  const state = new Map(skills.map((s) => [s.slug, s.state]));
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const nodes = path.graph.nodes.map((n): Graph["nodes"][number] => {
    if (n.type !== "skill") {
      const t = byId.get(n.data.taskId as string);
      return { ...n, data: { ...n.data, status: t?.status ?? "todo", evidenceId: t?.evidence_id ?? null } };
    }
    const slug = n.data.slug as string;
    const mine = path.graph.nodes.filter((x) => x.type === "task" && path.graph.edges.some((e) => e.source === n.id && e.target === x.id))
      .map((x) => byId.get(x.data.taskId as string)?.status);
    const skillState = state.get(slug) ?? "missing";
    const status = skillState === "verified" ? "verified" : mine.length && mine.every((s) => s === "done") ? "done" : mine.some((s) => s === "done") ? "in_progress" : "todo";
    return { ...n, data: { ...n.data, status, skillState } };
  });
  const done = tasks.filter((t) => t.status === "done").length;
  return { path: { id: path.id, role: path.role, status: path.status, created_at: path.created_at },
    graph: { nodes, edges: path.graph.edges }, tasks, progress: { done, total: tasks.length, pct: tasks.length ? Math.round((100 * done) / tasks.length) : 0 } };
}

/** Mark a task done. Study/practice: self-marked. Project: the student's repo must satisfy the brief. Quiz/retest: proof must exist. */
export async function completeTask(studentId: string, taskId: string, repoUrl?: string) {
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) throw new AppError(404, "Task not found");
  const { data: task, error } = await db().from("path_tasks").select("*, learning_paths!inner(id, student_id, college_id, created_at, status, role, graph)")
    .eq("id", taskId).eq("learning_paths.student_id", studentId).maybeSingle();
  if (error) throw new Error(`path_tasks: ${error.message}`);
  if (!task) throw new AppError(404, "Task not found");
  const path = task.learning_paths as unknown as PathRow;
  if (path.status === "archived") throw new AppError(409, "This path was replaced by a newer one");
  if (task.status === "done") throw new AppError(409, "Task already done");
  const slugOf = new Map([...(await skillIdMap())].map(([slug, id]) => [id, slug]));
  const slug = task.skill_id ? slugOf.get(task.skill_id as string) ?? null : null;
  let evidenceId: string | null = null;
  let note: string;

  if (task.kind === "study" || task.kind === "practice") {
    note = "Marked done. Study and practice tasks don't verify a skill on their own; finish the project or quiz task for that.";
  } else if (task.kind === "project") {
    if (!repoUrl) throw new AppError(400, "repo_url is required for a project task");
    ({ evidenceId, note } = await checkProject(studentId, path.college_id, slug!, repoUrl));
  } else if (task.kind === "quiz") {
    const { data: quiz } = await db().from("evidence").select("id, meta").eq("student_id", studentId).eq("type", "quiz").order("created_at", { ascending: false });
    const pass = (quiz ?? []).find((e) => Number((e.meta as { skillScores?: Record<string, number> })?.skillScores?.[slug!] ?? 0) >= 70);
    if (!pass) throw new AppError(422, `No passing ${slug} quiz yet: take it via POST /api/students/me/quiz/start { skill: "${slug}" } and score ≥ 70%`);
    evidenceId = pass.id as string;
    note = "Quiz passed; the skill is re-verified from it.";
  } else {
    const { data: mock } = await db().from("mock_attempts").select("id").eq("student_id", studentId).eq("status", "completed")
      .gt("completed_at", path.created_at).limit(1).maybeSingle();
    if (!mock) throw new AppError(422, "Complete a new Mock Drive after this path was created first");
    note = "Mock retaken: regenerate your path to target what's still weak.";
  }

  const { error: uErr } = await db().from("path_tasks").update({ status: "done", evidence_id: evidenceId }).eq("id", taskId);
  if (uErr) throw new Error(`path_tasks: ${uErr.message}`);
  const view = await pathView(path);
  const allDone = view.tasks.every((t) => t.status === "done");
  if (allDone) await db().from("learning_paths").update({ status: "completed" }).eq("id", path.id);
  await audit({ collegeId: path.college_id, actorId: studentId, actorType: "user", action: "path_task_completed", entity: "path_tasks", entityId: taskId,
    payload: { kind: task.kind, skill: slug, evidence_id: evidenceId, repo_url: repoUrl ?? null } });
  const node = slug ? view.graph.nodes.find((n) => n.id === `skill:${slug}`) : null;
  return { task: view.tasks.find((t) => t.id === taskId), note, evidenceId, node: node ? { slug, status: node.data.status as string, skillState: node.data.skillState as string } : null,
    progress: view.progress, pathCompleted: allDone };
}

/** The repo must be the student's own (linked, owner-verified GitHub handle), not a fork, and match the brief's detect rule. */
async function checkProject(studentId: string, collegeId: string, slug: string, repoUrl: string) {
  const m = /^https:\/\/github\.com\/([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+?)(?:\.git)?\/?$/.exec(repoUrl.trim());
  if (!m) throw new AppError(400, "repo_url must look like https://github.com/<you>/<repo>");
  const [, owner, name] = m;
  const { data: src } = await db().from("sources").select("*").eq("student_id", studentId).eq("type", "github").maybeSingle();
  if (!src?.handle || !src.consent_on) throw new AppError(409, "Connect your GitHub account first");
  if (!src.owner_verified) throw new AppError(409, "Link your GitHub account to prove it's yours before submitting a project");
  if ((src.handle as string).toLowerCase() !== owner.toLowerCase()) throw new AppError(403, `The repo must belong to your linked GitHub account (${src.handle})`);
  const brief = getStaticData().briefs[slug];
  if (!brief) throw new AppError(409, `No project brief for ${slug}`);
  const repo = await fetchRepo(owner, name);
  if (repo.fork) throw new AppError(422, "Forked repos don't count: push your own work");
  const check = checkBrief(brief.detect, repo);
  if (!check.ok) throw new AppError(422, check.missing.join("; "), { acceptance: brief.acceptance, missing: check.missing });

  const { data: ev, error } = await db().from("evidence").upsert({ college_id: collegeId, student_id: studentId, source_id: src.id, type: "repo", title: repo.name, url: repo.url,
    observed_at: repo.commits.last ?? repo.pushedAt, meta: { languages: repo.languages, files: repo.files, deps: repo.deps, commits: repo.commits, coherence: repo.coherence,
      owner_verified: true, description: repo.description, stars: repo.stars, pushedAt: repo.pushedAt, sizeKb: repo.sizeKb, fetchedFrom: repo.source, pathBrief: slug } },
    { onConflict: "student_id,url" }).select("id").single();
  if (error) throw new Error(`evidence upsert: ${error.message}`);
  await restoreSkills(studentId, [slug]);
  await onEvidenceChanged(studentId, `learning path project: ${slug}`);
  const { data: skill } = await db().from("student_skills").select("state, explanation, skills!inner(slug)").eq("student_id", studentId).eq("skills.slug", slug).maybeSingle();
  const verified = skill?.state === "verified";
  return { evidenceId: ev.id as string, note: verified ? `${brief.title} accepted: ${slug} is verified.`
    : `${brief.title} accepted as evidence, but ${slug} isn't verified yet: ${(skill?.explanation as { summary?: string } | null)?.summary ?? "needs more commit history"}` };
}

/** Officer view: completion distribution (quartiles) + skills most often left unfinished, over each student's path for their target role. */
export async function pathSummary(collegeId: string, opts: { batch?: number; dept?: string | null }) {
  let q = db().from("students").select("id, target_role").eq("college_id", collegeId);
  if (opts.batch) q = q.eq("batch", opts.batch);
  if (opts.dept) q = q.eq("branch", opts.dept);
  const { data: students, error } = await q;
  if (error) throw new Error(`students: ${error.message}`);
  const { data: paths, error: pErr } = await db().from("learning_paths").select("id, student_id, role, created_at").eq("college_id", collegeId).neq("status", "archived");
  if (pErr) throw new Error(`learning_paths: ${pErr.message}`);
  const byStudent = new Map<string, typeof paths>();
  for (const p of paths) byStudent.set(p.student_id, [...(byStudent.get(p.student_id) ?? []), p]);
  const pathIds = students.flatMap((s) => currentPath(byStudent.get(s.id) ?? [], s.target_role)?.id ?? []) as string[];
  const tasks: { path_id: string; status: string; kind: string; skill_id: string | null }[] = [];
  for (let i = 0; i < pathIds.length; i += 200) {
    const { data, error: tErr } = await db().from("path_tasks").select("path_id, status, kind, skill_id").in("path_id", pathIds.slice(i, i + 200));
    if (tErr) throw new Error(`path_tasks: ${tErr.message}`);
    tasks.push(...data);
  }
  const byPath = new Map<string, typeof tasks>();
  for (const t of tasks) byPath.set(t.path_id, [...(byPath.get(t.path_id) ?? []), t]);
  const buckets = { "0-25": 0, "25-50": 0, "50-75": 0, "75-100": 0, completed: 0 };
  const stuck = new Map<string, number>();
  for (const id of pathIds) {
    const ts = byPath.get(id) ?? [];
    const pct = ts.length ? ts.filter((t) => t.status === "done").length / ts.length : 0;
    if (pct === 1) buckets.completed++;
    else buckets[pct < 0.25 ? "0-25" : pct < 0.5 ? "25-50" : pct < 0.75 ? "50-75" : "75-100"]++;
    // "Stuck" = a skill whose proof task (project/quiz) is still open.
    for (const t of ts) if (t.skill_id && t.status !== "done" && (t.kind === "project" || t.kind === "quiz")) stuck.set(t.skill_id, (stuck.get(t.skill_id) ?? 0) + 1);
  }
  const slugOf = new Map([...(await skillIdMap())].map(([slug, id]) => [id, slug]));
  const names = new Map(getStaticData().skills.map((s) => [s.slug, s.name]));
  return {
    students: students.length, withPath: pathIds.length, distribution: buckets,
    avgCompletionPct: pathIds.length ? Math.round((100 * pathIds.reduce((a, id) => { const ts = byPath.get(id) ?? []; return a + (ts.length ? ts.filter((t) => t.status === "done").length / ts.length : 0); }, 0)) / pathIds.length) : 0,
    stuckSkills: [...stuck].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([id, n]) => ({ slug: slugOf.get(id), name: names.get(slugOf.get(id) ?? ""), students: n })),
  };
}
