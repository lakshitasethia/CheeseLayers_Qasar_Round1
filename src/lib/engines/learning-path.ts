// Personal learning path (plan §6, Phase 11). Pure and deterministic, no LLM, no invented URLs:
// resources come from data/resources.json, project tasks from data/project-briefs.json.
import { fileMatches } from "@/lib/engines/taxonomy";
import { risingBoost, type Requirement } from "@/lib/engines/matching";
import { getStaticData, type Brief } from "@/lib/static-data";

export type PathSkill = { slug: string; state: "claimed" | "verified" | "expired"; expiring_soon?: boolean | null };
export type TaskKind = "study" | "practice" | "project" | "quiz" | "retest";
export type TaskSpec = { id: string; skill: string | null; kind: TaskKind; title: string; resource_url: string | null; order_index: number; brief?: Brief };
export type SkillNode = { slug: string; name: string; priority: number; gap: "missing" | "unproven" | "expiring" | "weak"; reasons: string[]; prereqOf: string[] };
export type Graph = {
  nodes: { id: string; type: "skill" | "task" | "milestone"; position: { x: number; y: number }; data: Record<string, unknown> }[];
  edges: { id: string; source: string; target: string }[];
};

const MAX_NODES = 8;
const SEVERITY = { missing: 1, unproven: 0.7, expiring: 0.5 } as const;
const WEAK_BONUS = 0.3;
const OFF_ROLE_WEIGHT = 0.5; // weak mock topic that isn't in the role's skill list

/** Rank gap + weak-topic skills: roleWeight × gapSeverity × (1 + market rising boost); max 8, prerequisites first. */
export function rankSkills(input: {
  role: Requirement; skills: PathSkill[]; weakTopics: string[]; trends: Map<string, { month: string; demand_pct: number }[]>;
}): SkillNode[] {
  const { skills: all, prereqs } = getStaticData();
  const names = new Map(all.map((s) => [s.slug, s.name]));
  const mine = new Map(input.skills.map((s) => [s.slug, s]));
  const weak = new Set(input.weakTopics.filter((t) => names.has(t)));
  const weight = new Map(input.role.skills.map((s) => [s.slug, s.weight]));
  const candidates = new Set([...input.role.skills.map((s) => s.slug), ...weak]);

  const ranked: SkillNode[] = [];
  for (const slug of candidates) {
    const s = mine.get(slug);
    const gap = !s ? "missing" : s.state !== "verified" ? "unproven" : s.expiring_soon ? "expiring" : null;
    if (!gap && !weak.has(slug)) continue;
    const severity = (gap ? SEVERITY[gap] : 0) + (weak.has(slug) ? WEAK_BONUS : 0);
    const roleWeight = weight.get(slug) ?? OFF_ROLE_WEIGHT;
    const boost = risingBoost(input.trends.get(slug) ?? []);
    const reasons = [gap === "missing" ? "not on your profile yet" : gap === "unproven" ? `${s!.state}, not verified` : gap === "expiring" ? "verification expiring soon" : null,
      weak.has(slug) ? "weak in your last mock" : null,
      weight.has(slug) ? `weight ${roleWeight} for ${input.role.label}` : null,
      boost ? `market demand rising (+${Math.round(boost * 100)}%)` : null].filter((x): x is string => !!x);
    ranked.push({ slug, name: names.get(slug) ?? slug, priority: Math.round(roleWeight * severity * (1 + boost) * 1000) / 1000,
      gap: gap ?? "weak", reasons, prereqOf: [] });
  }
  ranked.sort((a, b) => b.priority - a.priority || a.slug.localeCompare(b.slug));
  const top = ranked.slice(0, MAX_NODES);

  // Prerequisites first: repeatedly take the highest-priority node none of whose prerequisites are still waiting.
  const inPath = new Set(top.map((n) => n.slug));
  const needs = new Map(top.map((n) => [n.slug, new Set<string>()]));
  for (const [pre, list] of Object.entries(prereqs)) {
    if (!Array.isArray(list) || !inPath.has(pre)) continue;
    for (const s of list) if (inPath.has(s) && s !== pre) { needs.get(s)!.add(pre); top.find((n) => n.slug === pre)!.prereqOf.push(s); }
  }
  const ordered: SkillNode[] = [];
  const waiting = [...top];
  while (waiting.length) {
    const done = new Set(ordered.map((n) => n.slug));
    // A cycle in the prereq file can't block: fall back to the highest priority.
    const i = Math.max(0, waiting.findIndex((n) => [...needs.get(n.slug)!].every((p) => done.has(p))));
    ordered.push(...waiting.splice(i, 1));
  }
  return ordered;
}

/** Tasks per node: study (resource), practice (link), project (brief, builds evidence), then the quiz that verifies it; one final mock retake. */
export function buildTasks(nodes: SkillNode[], newId: () => string): TaskSpec[] {
  const { resources, briefs } = getStaticData();
  const tasks: TaskSpec[] = [];
  const push = (t: Omit<TaskSpec, "id" | "order_index">) => tasks.push({ ...t, id: newId(), order_index: tasks.length });
  for (const n of nodes) {
    const res = resources.filter((r) => r.skillSlug === n.slug);
    const learn = res.find((r) => r.type !== "practice") ?? res[0];
    const practice = res.find((r) => r.type === "practice");
    push({ skill: n.slug, kind: "study", title: learn ? `Study ${n.name}: ${learn.title}` : `Study ${n.name} basics`, resource_url: learn?.url ?? null });
    if (practice) push({ skill: n.slug, kind: "practice", title: `Practise ${n.name}: ${practice.title}`, resource_url: practice.url });
    const brief = briefs[n.slug];
    if (brief) push({ skill: n.slug, kind: "project", title: `Project: ${brief.title}`, resource_url: null, brief });
    push({ skill: n.slug, kind: "quiz", title: `Pass the ${n.name} quiz (≥ 70%)`, resource_url: null });
  }
  push({ skill: null, kind: "retest", title: "Retake the Mock Drive", resource_url: null });
  return tasks;
}

/** React Flow graph: skill column on the left, its tasks to the right, a chain between skills, then the retake milestone. */
export function toGraph(nodes: SkillNode[], tasks: TaskSpec[]): Graph {
  const g: Graph = { nodes: [], edges: [] };
  nodes.forEach((n, row) => {
    g.nodes.push({ id: `skill:${n.slug}`, type: "skill", position: { x: 0, y: row * 140 },
      data: { slug: n.slug, label: n.name, priority: n.priority, gap: n.gap, reasons: n.reasons, prereqOf: n.prereqOf } });
    if (row) g.edges.push({ id: `e:${nodes[row - 1].slug}->${n.slug}`, source: `skill:${nodes[row - 1].slug}`, target: `skill:${n.slug}` });
    tasks.filter((t) => t.skill === n.slug).forEach((t, col) => {
      g.nodes.push({ id: `task:${t.id}`, type: "task", position: { x: 260 + col * 220, y: row * 140 },
        data: { taskId: t.id, kind: t.kind, label: t.title, resourceUrl: t.resource_url, ...(t.brief ? { brief: t.brief } : {}) } });
      g.edges.push({ id: `e:${n.slug}->${t.id}`, source: `skill:${n.slug}`, target: `task:${t.id}` });
    });
  });
  const retest = tasks.find((t) => t.kind === "retest")!;
  g.nodes.push({ id: `task:${retest.id}`, type: "milestone", position: { x: 0, y: nodes.length * 140 }, data: { taskId: retest.id, kind: "retest", label: retest.title } });
  if (nodes.length) g.edges.push({ id: `e:${nodes[nodes.length - 1].slug}->retest`, source: `skill:${nodes[nodes.length - 1].slug}`, target: `task:${retest.id}` });
  return g;
}

/** Of a student's live paths (one per role they've tried), the one for their target role, else the newest. */
export function currentPath<T extends { role: string | null; created_at: string }>(paths: T[], targetRole: string | null): T | undefined {
  return [...paths].sort((a, b) => Number(b.role === targetRole) - Number(a.role === targetRole) || b.created_at.localeCompare(a.created_at))[0];
}

export type RepoFacts = { files: string[]; deps: string[]; languages: Record<string, number> };

/** Does a repo satisfy a brief's detect rule? Every kind the brief names must match at least once. Returns what's missing. */
export function checkBrief(detect: Brief["detect"], repo: RepoFacts): { ok: boolean; missing: string[] } {
  const missing: string[] = [];
  if (detect.files?.length && !detect.files.some((p) => repo.files.some((f) => fileMatches(f, p.replace(/^\*/, ""))))) {
    missing.push(`No ${detect.files.map((p) => (p.startsWith(".") || p.startsWith("*") ? `${p.replace(/^\*/, "")} files` : p)).join(" / ")} found`);
  }
  const deps = new Set(repo.deps.map((d) => d.toLowerCase()));
  if (detect.packages?.length && !detect.packages.some((p) => deps.has(p.toLowerCase()))) missing.push(`No dependency on ${detect.packages.join(" / ")} found`);
  if (detect.languages?.length && !detect.languages.some((l) => (repo.languages[l] ?? 0) > 0)) missing.push(`No ${detect.languages.join(" / ")} code found`);
  return { ok: missing.length === 0, missing };
}
