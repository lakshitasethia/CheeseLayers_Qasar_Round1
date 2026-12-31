// DB side of the industry skill-gap agent and workshops.
import { AppError, type AuthContext } from "@/lib/api";
import { audit, auditUser } from "@/lib/audit";
import { requirementFromJd } from "@/lib/engines/matching";
import { scan } from "@/lib/engines/market";
import { collegeOfficerIds, notify } from "@/lib/notify";
import { fetchAll } from "@/lib/placement";
import { skillIdMap } from "@/lib/skills";
import { getStaticData } from "@/lib/static-data";
import { createAdminClient } from "@/lib/supabase/admin";

type Ctx = AuthContext & { collegeId: string };
const SEASON_DAYS = 180;
const ALERT_GAP = 25;
const db = () => createAdminClient();

/** Cohort ids through the caller's RLS client (dept_coord: own department). */
async function cohort(ctx: Ctx, batch: number, branch?: string | null) {
  let q = ctx.db.from("students").select("id").eq("college_id", ctx.collegeId).eq("batch", batch).is("outcome", null);
  if (branch) q = q.eq("branch", branch);
  const { data, error } = await q;
  if (error) throw new AppError(500, "Could not load students", error.message);
  return data.map((s) => s.id as string);
}

/** slug → number of the given students with it verified. */
async function verifiedCounts(ids: string[]) {
  const slugOf = new Map([...(await skillIdMap())].map(([slug, id]) => [id, slug]));
  const out = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 150) {
    const rows = await fetchAll<{ skill_id: string }>((a, b) => db().from("student_skills").select("skill_id").in("student_id", ids.slice(i, i + 150))
      .eq("state", "verified").order("id").range(a, b));
    for (const r of rows) { const s = slugOf.get(r.skill_id)!; out.set(s, (out.get(s) ?? 0) + 1); }
  }
  return out;
}

export async function marketScan(ctx: Ctx, batch: number) {
  const ids = await cohort(ctx, batch);
  if (!ids.length) throw new AppError(404, `No unplaced students in batch ${batch}`);
  const since = new Date(Date.now() - SEASON_DAYS * 86_400_000).toISOString();
  const [{ data: jds, error }, verified, trendRows, ids2slug] = await Promise.all([
    ctx.db.from("jds").select("role, extracted").eq("college_id", ctx.collegeId).gte("created_at", since),
    verifiedCounts(ids),
    fetchAll<{ skill_id: string; month: string; demand_pct: number; source: string }>((a, b) => db().from("market_trends").select("skill_id, month, demand_pct, source").order("id").range(a, b)),
    skillIdMap(),
  ]);
  if (error) throw new AppError(500, "Could not load JDs", error.message);
  const slugOf = new Map([...ids2slug].map(([slug, id]) => [id, slug]));
  const jdShare = new Map<string, number>();
  for (const jd of jds) for (const s of new Set(requirementFromJd(jd).skills.map((x) => x.slug))) jdShare.set(s, (jdShare.get(s) ?? 0) + 1);
  for (const [k, v] of jdShare) jdShare.set(k, Math.round((1000 * v) / jds.length) / 10);
  // Trend series per skill: Kaggle import if present for the skill, else the seed series. Adzuna: latest month only.
  const series = new Map<string, Map<string, { month: string; demand_pct: number }[]>>();
  const adzuna = new Map<string, { month: string; pct: number }>();
  for (const r of trendRows) {
    const slug = slugOf.get(r.skill_id);
    if (!slug) continue;
    if (r.source === "adzuna") { if ((adzuna.get(slug)?.month ?? "") < r.month) adzuna.set(slug, { month: r.month, pct: Number(r.demand_pct) }); continue; }
    const bySrc = series.get(slug) ?? new Map();
    bySrc.set(r.source, [...(bySrc.get(r.source) ?? []), { month: r.month, demand_pct: Number(r.demand_pct) }]);
    series.set(slug, bySrc);
  }
  const trends = new Map([...series].map(([slug, m]) => [slug, m.get("kaggle") ?? m.get("seed") ?? [...m.values()][0]]));
  const names = new Map(getStaticData().skills.map((s) => [s.slug, s.name]));
  const universe = [...new Set([...jdShare.keys(), ...trends.keys(), ...adzuna.keys()])].filter((s) => names.has(s)).map((slug) => ({ slug, name: names.get(slug)! }));
  const rows = scan({ skills: universe, cohort: ids.length, verified, jdShare, adzuna: new Map([...adzuna].map(([k, v]) => [k, v.pct])), trends });

  const scope = `${ctx.role === "dept_coord" ? ctx.profile.dept : "all branches"}, batch ${batch}`;
  const alerts = rows.filter((r) => r.gap >= ALERT_GAP);
  const officers = await collegeOfficerIds(ctx.collegeId);
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  let notified = 0;
  for (const r of alerts) {
    const title = `Skill gap: ${r.name} (${scope})`;
    const { data: recent } = await db().from("notifications").select("user_id").eq("college_id", ctx.collegeId).eq("title", title).gte("created_at", weekAgo);
    const already = new Set((recent ?? []).map((n) => n.user_id as string));
    const to = officers.filter((id) => !already.has(id));
    if (!to.length) continue;
    await notify(to, { title, body: `${r.name}: ${r.demandPct}% demand vs ${r.supplyPct}% verified (${scope}); ${r.studentsAffected} students affected.`, link: "/officer/market" });
    notified++;
  }
  const workshops = alerts.slice(0, 5).map((r) => ({ skill: r.skill, title: `${r.name} workshop — batch ${batch}`, studentsAffected: r.studentsAffected,
    reason: `${r.demandPct}% of demand vs ${r.supplyPct}% verified (gap ${r.gap} pts)${r.rising ? ", demand rising" : ""}` }));
  await audit({ collegeId: ctx.collegeId, actorId: null, actorType: "agent", action: "market_scan", entity: "market_trends", entityId: null,
    payload: { batch, scope, cohort: ids.length, alerts: alerts.length, notified, requested_by: ctx.userId, jds: jds.length } });
  return { batch, scope, cohort: ids.length, seasonJds: jds.length, adzuna: adzuna.size > 0, skills: rows, alerts: alerts.length, notified, workshops,
    method: "demand = 0.5 × share of this season's JDs + 0.3 × Adzuna (if any) + 0.2 × market trend; supply = % of the cohort with the skill Verified" };
}

/** % of the cohort NOT verified in the skill. */
async function notVerifiedPct(ctx: Ctx, slug: string, batch: number, branch?: string | null) {
  const ids = await cohort(ctx, batch, branch);
  if (!ids.length) throw new AppError(404, "No students in that cohort");
  const v = (await verifiedCounts(ids)).get(slug) ?? 0;
  return Math.round((1000 * (ids.length - v)) / ids.length) / 10;
}

export async function createWorkshop(ctx: Ctx, w: { skill: string; title: string; date: string; batch: number; branch?: string | null }) {
  const skillId = (await skillIdMap()).get(w.skill);
  if (!skillId) throw new AppError(400, `Unknown skill ${w.skill}`);
  const branch = ctx.role === "dept_coord" ? ctx.profile.dept : w.branch ?? null;
  const before = await notVerifiedPct(ctx, w.skill, w.batch, branch);
  const { data, error } = await ctx.db.from("workshops").insert({ college_id: ctx.collegeId, skill_id: skillId, title: w.title, date: w.date, batch: w.batch, branch, before_pct: before })
    .select().single();
  if (error) throw new AppError(500, "Could not create workshop", error.message);
  // Tell the students it's for: this batch (and branch), not yet verified in the skill.
  const ids = await cohort(ctx, w.batch, branch);
  const have = new Set<string>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data: rows } = await db().from("student_skills").select("student_id").in("student_id", ids.slice(i, i + 150)).eq("skill_id", skillId).eq("state", "verified");
    for (const r of rows ?? []) have.add(r.student_id as string);
  }
  const invite = ids.filter((id) => !have.has(id));
  const skillName = getStaticData().skills.find((s) => s.slug === w.skill)?.name ?? w.skill;
  const when = new Date(`${w.date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  await notify(invite, { title: `Workshop: ${w.title}`, body: `A ${skillName} workshop on ${when}, for students who haven't verified ${skillName} yet.`, link: "/student" });
  await auditUser(ctx, "workshop_created", "workshops", data.id as string, { skill: w.skill, batch: w.batch, branch, before_pct: before, notified: invite.length });
  return { ...data, notified: invite.length };
}

/** Workshops with impact: a recorded after_pct wins; otherwise it's computed live for the cohort. */
export async function listWorkshops(ctx: Ctx) {
  let q = ctx.db.from("workshops").select("*, skills(slug, name)").order("date", { ascending: false });
  if (ctx.role === "dept_coord") q = q.or(`branch.is.null,branch.eq.${ctx.profile.dept}`); // own department + college-wide
  const { data, error } = await q;
  if (error) throw new AppError(500, "Could not load workshops", error.message);
  return Promise.all(data.map(async ({ skills, ...w }) => {
    const k = skills as unknown as { slug: string; name: string } | null;
    const recorded = w.after_pct !== null;
    const after = recorded ? Number(w.after_pct) : k && w.batch ? await notVerifiedPct(ctx, k.slug, w.batch, w.branch).catch(() => null) : null;
    const before = w.before_pct === null ? null : Number(w.before_pct);
    return { ...w, skill: k, before_pct: before, after_pct: after, after_source: recorded ? "recorded" : "live",
      delta: before !== null && after !== null ? Math.round((before - after) * 10) / 10 : null,
      summary: k && before !== null && after !== null ? `${k.name}: ${before}% → ${after}% not verified` : null };
  }));
}
