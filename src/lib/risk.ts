// DB side of the placement risk agent: bulk features for a batch, run → one 'risk_flag' approval,
// executor (stamps + notifies only the students the officer approved).
import { currentPath } from "@/lib/engines/learning-path";
import { AppError, type AuthContext } from "@/lib/api";
import type { Approval } from "@/lib/approvals";
import { audit, auditUser } from "@/lib/audit";
import { match, requirementFromRole } from "@/lib/engines/matching";
import { band, forecast, predict, reasons, type Features, type RiskModel } from "@/lib/engines/risk";
import { notify } from "@/lib/notify";
import { fetchAll } from "@/lib/placement";
import { getStaticData } from "@/lib/static-data";
import { createAdminClient } from "@/lib/supabase/admin";
import modelJson from "../../ml/risk_model.json";

export const riskModel = modelJson as RiskModel;
const DAY = 86_400_000;
const SHORTLISTED = new Set(["shortlisted", "test", "interview", "offer"]);
const db = () => createAdminClient();

type StudentRow = { id: string; full_name: string; cgpa: number | null; active_backlogs: number; target_role: string | null; branch: string | null; batch: number | null };

/** Feature rows for students (service role; callers scope by college). Unknown features stay null → imputed with the model mean. */
export async function featuresFor(students: StudentRow[]): Promise<Map<string, { features: Features; roleLabel: string }>> {
  const ids = students.map((s) => s.id);
  const chunks = Array.from({ length: Math.ceil(ids.length / 150) }, (_, i) => ids.slice(i * 150, i * 150 + 150));
  const load = async <T>(table: string, cols: string, completedOnly = false) =>
    (await Promise.all(chunks.map((c) => fetchAll<T>((a, b) => {
      const q = db().from(table).select(cols).in("student_id", c);
      return (completedOnly ? q.eq("status", "completed") : q).order("id").range(a, b).returns<T[]>();
    })))).flat();
  const [skills, mocks, paths, evidence, apps] = await Promise.all([
    load<{ student_id: string; state: string; skills: { slug: string } }>("student_skills", "student_id, state, skills(slug)"),
    load<{ student_id: string; aptitude_score: number; aptitude_max: number; coding_score: number; coding_max: number; interview_score: number; interview_max: number; completed_at: string }>(
      "mock_attempts", "student_id, aptitude_score, aptitude_max, coding_score, coding_max, interview_score, interview_max, completed_at", true),
    load<{ student_id: string; id: string; role: string | null; created_at: string; status: string; path_tasks: { status: string }[] }>("learning_paths", "student_id, id, role, created_at, status, path_tasks(status)"),
    load<{ student_id: string; created_at: string }>("evidence", "student_id, created_at"),
    load<{ student_id: string; stage: string; stage_history: { stage: string }[] | null }>("applications", "student_id, stage, stage_history"),
  ]);
  const group = <T extends { student_id: string }>(rows: T[]) => rows.reduce((m, r) => m.set(r.student_id, [...(m.get(r.student_id) ?? []), r]), new Map<string, T[]>());
  const [gs, gm, gp, ge, ga] = [group(skills), group(mocks), group(paths), group(evidence), group(apps)];
  const roles = new Set(getStaticData().roles.map((r) => r.slug));
  const now = Date.now();
  const out = new Map<string, { features: Features; roleLabel: string }>();
  for (const s of students) {
    const req = requirementFromRole(s.target_role && roles.has(s.target_role) ? s.target_role : "sde");
    const coverage = match((gs.get(s.id) ?? []).map((k) => ({ slug: k.skills.slug, state: k.state as "claimed", confidence: null })), req).score / 100;
    const ms = (gm.get(s.id) ?? []).sort((a, b) => a.completed_at.localeCompare(b.completed_at))
      .map((m) => (100 * (m.aptitude_score + m.coding_score + m.interview_score)) / Math.max(1, m.aptitude_max + m.coding_max + m.interview_max));
    const path = currentPath((gp.get(s.id) ?? []).filter((p) => p.status !== "archived"), s.target_role);
    const newest = (ge.get(s.id) ?? []).reduce((a, e) => (e.created_at > a ? e.created_at : a), "");
    const decided = (ga.get(s.id) ?? []).filter((a) => a.stage !== "applied" && a.stage !== "withdrawn");
    const shortlisted = decided.filter((a) => SHORTLISTED.has(a.stage) || (a.stage_history ?? []).some((h) => SHORTLISTED.has(h.stage))).length;
    out.set(s.id, { roleLabel: req.label, features: {
      cgpa: s.cgpa === null ? null : Number(s.cgpa), active_backlogs: s.active_backlogs ?? 0, verified_coverage: Math.round(coverage * 100) / 100,
      mock_avg: ms.length ? Math.round((ms.reduce((a, b) => a + b, 0) / ms.length) * 10) / 10 : null,
      mock_trend: ms.length >= 2 ? Math.round((ms[ms.length - 1] - ms[ms.length - 2]) * 10) / 10 : null,
      path_completion: path?.path_tasks.length ? Math.round((path.path_tasks.filter((t) => t.status === "done").length / path.path_tasks.length) * 100) / 100 : null,
      days_since_evidence: newest ? Math.round((now - Date.parse(newest)) / DAY) : null,
      shortlist_rate: decided.length ? Math.round((shortlisted / decided.length) * 100) / 100 : null,
    } });
  }
  return out;
}

/** Score every not-yet-placed student of the batch, replace un-notified scores, propose ONE risk_flag approval. */
export async function runRisk(ctx: AuthContext & { collegeId: string }, batch: number) {
  const { data: students, error } = await ctx.db.from("students").select("id, full_name, cgpa, active_backlogs, target_role, branch, batch")
    .eq("college_id", ctx.collegeId).eq("batch", batch).is("outcome", null).returns<StudentRow[]>(); // RLS: own college (dept_coord: own dept)
  if (error) throw new AppError(500, "Could not load students", error.message);
  if (!students.length) throw new AppError(404, `No unplaced students in batch ${batch}`);
  const feats = await featuresFor(students);
  const scored = students.map((s) => {
    const { features, roleLabel } = feats.get(s.id)!;
    const p = predict(riskModel, features);
    return { s, features, prob: p.prob, band: p.band, contributions: p.contributions, reasons: reasons(riskModel, features, { roleLabel }) };
  });
  const ids = students.map((s) => s.id);
  for (let i = 0; i < ids.length; i += 150) {
    const { error: dErr } = await db().from("risk_scores").delete().in("student_id", ids.slice(i, i + 150)).is("approval_id", null).is("notified_at", null);
    if (dErr) throw new Error(`risk_scores: ${dErr.message}`);
  }
  const { error: iErr } = await db().from("risk_scores").insert(scored.map((x) => ({ college_id: ctx.collegeId, student_id: x.s.id, prob_placed: x.prob, band: x.band,
    reasons: { reasons: x.reasons, features: x.features, contributions: x.contributions }, model_version: riskModel.version })));
  if (iErr) throw new Error(`risk_scores: ${iErr.message}`);
  const f = forecast(scored.map((x) => x.prob));
  const highRisk = scored.filter((x) => x.band === "High").sort((a, b) => a.prob - b.prob)
    .map((x) => ({ student_id: x.s.id, name: x.s.full_name, branch: x.s.branch, prob: x.prob, reasons: x.reasons }));
  const { proposeAction } = await import("@/lib/approvals");
  const approval = await proposeAction({ collegeId: ctx.collegeId, type: "risk_flag", proposedBy: "risk-agent", payload: {
    batch, forecast: f.mean, interval: f.interval, students: scored.length, highRisk, model_version: riskModel.version, note: riskModel.note,
    method: "explainable logistic regression; reasons = the 3 features pulling the prediction down most" } });
  await audit({ collegeId: ctx.collegeId, actorId: null, actorType: "agent", action: "risk_run", entity: "risk_scores", entityId: approval.id,
    payload: { batch, scored: scored.length, high: highRisk.length, forecast: f.mean, requested_by: ctx.userId } });
  return { approval, forecast: f, scored: scored.length, bands: { High: highRisk.length, Medium: scored.filter((x) => x.band === "Medium").length, Low: scored.filter((x) => x.band === "Low").length } };
}

/**
 * risk_flag executor. The officer's payloadOverride.highRisk (if given) replaces the list: they can drop students,
 * or add one scored in this run whom they judge at risk. Only those students are stamped and (gently) notified.
 */
export async function executeRiskFlag(approval: Approval, ctx: AuthContext) {
  const list = ((approval.payload_override?.highRisk ?? approval.payload.highRisk ?? []) as { student_id: string }[]).map((x) => x.student_id).filter(Boolean);
  if (!list.length) return { notified: 0 };
  const now = new Date().toISOString();
  const { data: rows, error } = await db().from("risk_scores").update({ approval_id: approval.id, notified_at: now })
    .eq("college_id", approval.college_id).in("student_id", list).is("approval_id", null).is("notified_at", null).select("student_id");
  if (error) throw new Error(`risk_scores: ${error.message}`);
  const ids = [...new Set((rows ?? []).map((r) => r.student_id as string))];
  await notify(ids, { title: "A few steps to strengthen your placement chances",
    body: "Your T&P cell reviewed your progress and suggests focusing on a few skills next. Your gap report shows where to start, and your mentor can help.",
    link: "/student/targets" });
  await auditUser(ctx, "risk_flags_applied", "approvals", approval.id, { notified: ids.length, edited: approval.payload_override !== null });
  return { notified: ids.length, students: ids };
}

/** Latest score per student (RLS: staff of the college; dept_coord own dept), forecast over them. */
export async function riskOverview(ctx: AuthContext, batch?: number) {
  const rows = await fetchAll((a, b) => {
    let q = ctx.db.from("risk_scores").select("student_id, prob_placed, band, reasons, model_version, approval_id, notified_at, created_at, students!inner(full_name, roll_no, branch, batch)")
      .order("created_at", { ascending: false }).order("id");
    if (batch) q = q.eq("students.batch", batch);
    return q.range(a, b);
  }).catch((e: Error) => { throw new AppError(500, "Could not load risk scores", e.message); });
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(r.student_id as string)) latest.set(r.student_id as string, r);
  const list = [...latest.values()].map(({ students, reasons: r, ...x }) => ({ ...x, prob_placed: Number(x.prob_placed), student: students,
    reasons: (r as { reasons?: string[] } | null)?.reasons ?? [] })).sort((a, b) => a.prob_placed - b.prob_placed);
  const f = forecast(list.map((x) => x.prob_placed));
  return { batch: batch ?? null, forecast: f.mean, interval: f.interval, model: { version: riskModel.version, note: riskModel.note },
    bands: { High: list.filter((x) => band(x.prob_placed) === "High").length, Medium: list.filter((x) => band(x.prob_placed) === "Medium").length,
      Low: list.filter((x) => band(x.prob_placed) === "Low").length }, students: list };
}
