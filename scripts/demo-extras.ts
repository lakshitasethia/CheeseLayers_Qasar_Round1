// Dummy data for the officer screens that start empty: uploads to check, old job descriptions, at-risk scores.
// Only adds, never wipes, and skips whatever is already there, so it is safe to run again: npm run demo:extras
// The seed calls it too, so npm run reset:demo keeps this data.
import { config } from "dotenv";
import PDFDocument from "pdfkit";
import type { SupabaseClient } from "@supabase/supabase-js";
import { jdText } from "./seed";

config({ path: ".env.local", quiet: true });

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const must = <T>(r: { data: T; error: { message: string } | null }, what: string): NonNullable<T> => {
  if (r.error || r.data === null || r.data === undefined) throw new Error(`${what}: ${r.error?.message ?? "no data"}`);
  return r.data;
};

// Issuers are made up. Each goes to a student who already claims the skill, so accepting it verifies that claim.
const UPLOADS: { skill: string; kind: string; title: string; issuer: string; rejected?: boolean }[] = [
  { skill: "sql", kind: "certificate", title: "SQL for Analysts: course certificate", issuer: "Deepstambh Learning (Demo)" },
  { skill: "docker", kind: "lab", title: "Docker lab record, 8 experiments", issuer: "Cloud Computing Lab (Demo)" },
  { skill: "python", kind: "certificate", title: "Python Programming, 40-hour course", issuer: "Vidyut Skills Academy (Demo)" },
  { skill: "java", kind: "project", title: "Library management system in Java: project report", issuer: "Department mini project (Demo)" },
  { skill: "data-structures", kind: "competition", title: "CodeUtsav 2026, 3rd place", issuer: "CodeUtsav Student Chapter (Demo)" },
  { skill: "excel", kind: "certificate", title: "Advanced Excel workshop certificate", issuer: "Ganana Analytics Club (Demo)" },
  { skill: "react", kind: "project", title: "Campus events portal in React: internship letter", issuer: "Nilgiri Web Studio (Demo)" },
  { skill: "machine-learning", kind: "lab", title: "Machine learning lab record", issuer: "Data Science Lab (Demo)" },
  { skill: "git", kind: "certificate", title: "Git basics certificate (name not readable)", issuer: "Vidyut Skills Academy (Demo)", rejected: true },
  { skill: "html", kind: "certificate", title: "Web design certificate (expired 2023)", issuer: "Deepstambh Learning (Demo)", rejected: true },
];

const ROLE_BY_SECTOR: Record<string, [role: string, slug: string]> = {
  analytics: ["Data Analyst", "data-analyst"], product: ["Full Stack Developer", "fullstack"], fintech: ["Backend Developer", "backend"],
  "core engineering": ["Test Automation Engineer", "qa-automation"], "IT services": ["Associate Software Engineer", "sde"],
};
const CITIES = ["Mumbai", "Pune", "Bengaluru", "Hyderabad", "Navi Mumbai"];

function samplePdf(u: (typeof UPLOADS)[number], student: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "A5", layout: "landscape", margin: 40 });
    const parts: Buffer[] = [];
    doc.on("data", (b: Buffer) => parts.push(b)).on("end", () => resolve(Buffer.concat(parts))).on("error", reject);
    doc.fontSize(10).fillColor("#7c1d17").text("SAMPLE DOCUMENT: demo data, not a real certificate", { align: "center" }).moveDown(3);
    doc.fontSize(20).fillColor("#14213d").text(u.title, { align: "center" }).moveDown(1);
    doc.fontSize(13).fillColor("#333333").text(student, { align: "center" }).moveDown(0.5).text(u.issuer, { align: "center" });
    doc.end();
  });
}

async function addUploads(db: SupabaseClient, collegeId: string, officerId: string) {
  const have = must(await db.from("evidence").select("title").eq("college_id", collegeId).eq("type", "upload"), "evidence");
  const titles = new Set(have.map((e) => e.title as string));
  // Never the hero, whose storyline is scripted, nor the test account.
  const used = new Set(must(await db.from("profiles").select("id").in("email", ["rahul@sie.demo", "apitest@sie.demo"]), "profiles").map((p) => p.id as string));
  let added = 0;
  for (const [i, u] of UPLOADS.entries()) {
    if (titles.has(u.title)) continue;
    const claims = must(await db.from("student_skills").select("student_id, skills!inner(slug), students!inner(full_name, batch)")
      .eq("college_id", collegeId).eq("state", "claimed").eq("skills.slug", u.skill).in("students.batch", [2027, 2028]).order("student_id")
      .returns<{ student_id: string; students: { full_name: string } }[]>(), "student_skills");
    const who = claims.find((c) => !used.has(c.student_id));
    if (!who) continue;
    used.add(who.student_id);
    const source = must(await db.from("sources").upsert({ college_id: collegeId, student_id: who.student_id, type: "manual", consent_on: true },
      { onConflict: "student_id,type" }).select("id").single(), "sources");
    const storagePath = `${who.student_id}/demo-${u.skill}.pdf`; // fixed name: a re-seed overwrites it instead of piling up files
    const { error } = await db.storage.from("evidence").upload(storagePath, await samplePdf(u, who.students.full_name), { contentType: "application/pdf", upsert: true });
    if (error) throw new Error(`storage: ${error.message}`);
    const when = ago(2 + i);
    must(await db.from("evidence").insert({ college_id: collegeId, student_id: who.student_id, source_id: source.id, type: "upload", title: u.title, url: null,
      observed_at: when, created_at: when, status: u.rejected ? "rejected" : "pending_attestation",
      ...(u.rejected ? { attested_by: officerId, attested_at: ago(1) } : {}),
      meta: { kind: u.kind, claimed_skills: [u.skill], storagePath, fileName: `${u.skill}.pdf`, mime: "application/pdf", demo: true } }).select("id"), "evidence");
    added++;
  }
  return added;
}

/** Companies that hired in earlier years (they have a history) but have no JD and no drive: one old JD each, from last season. */
async function addOldJds(db: SupabaseClient, collegeId: string) {
  const { getStaticData } = await import("@/lib/static-data");
  const roles = new Map(getStaticData().roles.map((r) => [r.slug, r]));
  const companies = must(await db.from("companies").select("id, name, sector, history, jds(id), drives(id)").eq("college_id", collegeId).order("name")
    .returns<{ id: string; name: string; sector: string | null; history: Record<string, { avg_ctc_lpa?: number }> | null; jds: unknown[]; drives: unknown[] }[]>(), "companies");
  const rows = companies.filter((c) => Object.keys(c.history ?? {}).length && !c.jds.length && !c.drives.length).map((c, i) => {
    const [role, roleSlug] = ROLE_BY_SECTOR[c.sector ?? ""] ?? ROLE_BY_SECTOR["IT services"];
    const ctc = c.history!["2026"]?.avg_ctc_lpa ?? 6;
    return { college_id: collegeId, company_id: c.id, role, ctc_lpa: ctc,
      created_at: ago(200 + i * 9), // older than the 180-day season, so market demand and reports don't count them
      text: jdText(c.name, role, roleSlug, ctc, CITIES[i % CITIES.length], 2026),
      extracted: { role, roleSlug, ctc_lpa: ctc, skills: roles.get(roleSlug)!.skills.map((x) => ({ slug: x.slug, weight: x.weight, required: x.required })), source: "seed" } };
  });
  if (rows.length) must(await db.from("jds").insert(rows).select("id"), "jds");
  return rows.length;
}

export async function addDemoExtras(log: (m: string) => void = console.log) {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { runRisk } = await import("@/lib/risk");
  const db = createAdminClient();
  const colleges = must(await db.from("colleges").select("id, code").in("code", ["SIE", "WIT"]), "colleges");
  await Promise.all(colleges.map(async ({ id, code }) => {
    const officer = must(await db.from("profiles").select("id").eq("email", `officer@${String(code).toLowerCase()}.demo`).single(), "officer");
    log(`${code}: ${await addOldJds(db, id)} old job descriptions added`);
    // Scores come from the real risk model over the seeded students; the run also leaves its usual proposal for the officer.
    for (const batch of [2027, 2028]) {
      const { count, error } = await db.from("risk_scores").select("id, students!inner(batch)", { count: "exact", head: true }).eq("college_id", id).eq("students.batch", batch);
      if (error) throw new Error(`risk_scores: ${error.message}`);
      const { count: open } = await db.from("students").select("id", { count: "exact", head: true }).eq("college_id", id).eq("batch", batch).is("outcome", null);
      if (count || !open) continue;
      const r = await runRisk({ db, userId: officer.id, collegeId: id } as unknown as Parameters<typeof runRisk>[0], batch);
      log(`${code} ${batch}: ${r.scored} students scored, bands ${JSON.stringify(r.bands)}`);
    }
    if (code === "SIE") log(`SIE: ${await addUploads(db, id, officer.id)} uploads added to evidence checks`);
  }));
}

if (require.main === module) {
  addDemoExtras().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
