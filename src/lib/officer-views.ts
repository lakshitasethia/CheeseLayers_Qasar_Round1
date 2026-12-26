// Read models for officer screens: drive list with funnel counts, drive detail, companies with history. All via ctx.db (RLS:
// own college; dept_coord sees only own-department students, so their counts are department counts).
import { AppError, type AuthContext } from "@/lib/api";
import { loadDrive } from "@/lib/drives";
import { reasonTexts } from "@/lib/eligibility";
import { match, requirementFromJd } from "@/lib/engines/matching";
import { fetchAll } from "@/lib/placement";

const REACHED = new Set(["shortlisted", "test", "interview", "offer"]);
type App = { id: string; drive_id: string; student_id: string; stage: string; stage_history: { stage: string }[] | null };
type Dec = { drive_id: string; student_id: string; eligible: boolean; failed_clauses: unknown; rule_version: number; created_at: string };
const reached = (a: App) => REACHED.has(a.stage) || (a.stage_history ?? []).some((h) => REACHED.has(h.stage));

/** Latest decision per (drive, student). */
function latestDecisions(rows: Dec[]) {
  const m = new Map<string, Dec>();
  for (const d of rows) { const k = `${d.drive_id}:${d.student_id}`; if ((m.get(k)?.created_at ?? "") < d.created_at) m.set(k, d); }
  return [...m.values()];
}

export async function listDrives(ctx: AuthContext) {
  const [drives, decisions, apps, offers] = await Promise.all([
    ctx.db.from("drives").select("id, title, status, drive_date, created_at, active_rule_id, companies(id, name), jds(role, ctc_lpa)").order("drive_date", { ascending: false }),
    fetchAll<Dec>((a, b) => ctx.db.from("eligibility_decisions").select("drive_id, student_id, eligible, failed_clauses, rule_version, created_at").order("id").range(a, b)),
    fetchAll<App>((a, b) => ctx.db.from("applications").select("id, drive_id, student_id, stage, stage_history").order("id").range(a, b)),
    fetchAll<{ application_id: string }>((a, b) => ctx.db.from("offers").select("application_id").order("id").range(a, b)),
  ]);
  if (drives.error) throw new AppError(500, "Could not load drives", drives.error.message);
  const offered = new Set(offers.map((o) => o.application_id));
  const counts = new Map<string, { eligible: number; applied: number; shortlisted: number; offers: number }>();
  const c = (id: string) => counts.get(id) ?? counts.set(id, { eligible: 0, applied: 0, shortlisted: 0, offers: 0 }).get(id)!;
  for (const d of latestDecisions(decisions)) if (d.eligible) c(d.drive_id).eligible++;
  for (const a of apps) {
    if (a.stage === "withdrawn") continue;
    c(a.drive_id).applied++;
    if (reached(a)) c(a.drive_id).shortlisted++;
    if (offered.has(a.id)) c(a.drive_id).offers++;
  }
  return drives.data.map((d) => ({ ...d, counts: counts.get(d.id) ?? { eligible: 0, applied: 0, shortlisted: 0, offers: 0 } }));
}

export async function driveDetail(ctx: AuthContext, id: string) {
  await loadDrive(ctx, id); // 404 outside my college
  const { data: drive, error } = await ctx.db.from("drives")
    .select("id, title, status, drive_date, rounds, created_at, active_rule_id, companies(id, name, sector), jds(id, role, ctc_lpa, extracted)").eq("id", id).single();
  if (error) throw new AppError(500, "Could not load drive", error.message);
  const [rules, apps, decisions] = await Promise.all([
    ctx.db.from("eligibility_rules").select("id, version, rule, created_at, created_by").eq("drive_id", id).order("version"),
    fetchAll<App & { created_at: string; students: { full_name: string; roll_no: string | null; branch: string | null; batch: number | null; cgpa: number | null } }>((a, b) =>
      ctx.db.from("applications").select("id, drive_id, student_id, stage, stage_history, created_at, students(full_name, roll_no, branch, batch, cgpa)").eq("drive_id", id).order("id").range(a, b).returns<(App & { created_at: string; students: { full_name: string; roll_no: string | null; branch: string | null; batch: number | null; cgpa: number | null } })[]>()),
    fetchAll<Dec>((a, b) => ctx.db.from("eligibility_decisions").select("drive_id, student_id, eligible, failed_clauses, rule_version, created_at").eq("drive_id", id).order("id").range(a, b)),
  ]);
  const appIds = apps.map((a) => a.id);
  const studentIds = apps.map((a) => a.student_id);
  const [offerRows, skills] = await Promise.all([
    appIds.length ? fetchAll<{ application_id: string; ctc_lpa: number | null; accepted: boolean | null }>((a, b) =>
      ctx.db.from("offers").select("application_id, ctc_lpa, accepted").in("application_id", appIds).order("id").range(a, b)) : [],
    studentIds.length ? fetchAll<{ student_id: string; state: string; confidence: number | null; skills: { slug: string } }>((a, b) =>
      ctx.db.from("student_skills").select("student_id, state, confidence, skills(slug)").in("student_id", studentIds).order("id").range(a, b)
        .returns<{ student_id: string; state: string; confidence: number | null; skills: { slug: string } }[]>()) : [],
  ]);
  const req = drive.jds ? requirementFromJd(drive.jds as unknown as Parameters<typeof requirementFromJd>[0]) : null;
  const byStudent = new Map<string, { slug: string; state: "claimed"; confidence: number | null }[]>();
  for (const s of skills) byStudent.set(s.student_id, [...(byStudent.get(s.student_id) ?? []), { slug: s.skills.slug, state: s.state as "claimed", confidence: s.confidence }]);
  const latest = new Map(latestDecisions(decisions).map((d) => [d.student_id, d]));
  const offerOf = new Map(offerRows.map((o) => [o.application_id, o]));
  const applicants = apps.map((a) => {
    const m = req ? match(byStudent.get(a.student_id) ?? [], req) : null;
    const dec = latest.get(a.student_id);
    return {
      application_id: a.id, student_id: a.student_id, student: a.students, stage: a.stage, applied_at: a.created_at,
      match: m && { score: m.score, explanation: m.explanation, missing: m.missing.map((x) => x.slug), unproven: m.unproven.map((x) => x.slug) },
      eligibility: dec ? { eligible: dec.eligible, rule_version: dec.rule_version, reasons: reasonTexts(dec.failed_clauses) } : null,
      offer: offerOf.get(a.id) ?? null,
    };
  }).sort((x, y) => (y.match?.score ?? 0) - (x.match?.score ?? 0));
  const jd = drive.jds ? Object.fromEntries(Object.entries(drive.jds).filter(([k]) => k !== "extracted")) : null;
  return {
    ...drive, jds: jd,
    rule_versions: (rules.data ?? []).map((r) => ({ ...r, active: r.id === drive.active_rule_id })),
    counts: { eligible: [...latest.values()].filter((d) => d.eligible).length, applied: apps.filter((a) => a.stage !== "withdrawn").length,
      shortlisted: apps.filter((a) => a.stage !== "withdrawn" && reached(a)).length, offers: offerRows.length },
    applicants,
  };
}

export async function listCompanies(ctx: AuthContext) {
  const [companies, drives, offers, jds] = await Promise.all([
    ctx.db.from("companies").select("id, name, sector, contact_name, contact_email, history, created_at").order("name"),
    fetchAll<{ id: string; company_id: string; status: string | null; drive_date: string | null }>((a, b) =>
      ctx.db.from("drives").select("id, company_id, status, drive_date").order("id").range(a, b)),
    fetchAll<{ ctc_lpa: number | null; applications: { drive_id: string } }>((a, b) =>
      ctx.db.from("offers").select("ctc_lpa, applications!inner(drive_id)").order("id").range(a, b).returns<{ ctc_lpa: number | null; applications: { drive_id: string } }[]>()),
    fetchAll<{ id: string; company_id: string; role: string; text: string | null; ctc_lpa: number | null; created_at: string }>((a, b) =>
      ctx.db.from("jds").select("id, company_id, role, text, ctc_lpa, created_at").order("created_at", { ascending: false }).order("id").range(a, b)),
  ]);
  if (companies.error) throw new AppError(500, "Could not load companies", companies.error.message);
  const companyOf = new Map(drives.map((d) => [d.id, d.company_id]));
  const now = new Date().toISOString();
  return companies.data.map((co) => {
    const ds = drives.filter((d) => d.company_id === co.id);
    const mine = offers.filter((o) => companyOf.get(o.applications.drive_id) === co.id);
    const ctc = mine.map((o) => Number(o.ctc_lpa)).filter((x) => x > 0);
    return { ...co, jds: jds.filter((j) => j.company_id === co.id), summary: {
      drives: ds.length, completed: ds.filter((d) => d.status === "completed").length,
      upcoming: ds.filter((d) => d.status !== "completed" && (d.drive_date ?? "") >= now).length,
      last_drive_date: ds.map((d) => d.drive_date).filter(Boolean).sort().at(-1) ?? null,
      hires: mine.length,
      avg_ctc_lpa: ctc.length ? Math.round((ctc.reduce((a, b) => a + b, 0) / ctc.length) * 10) / 10 : null,
      max_ctc_lpa: ctc.length ? Math.max(...ctc) : null,
    } };
  });
}
