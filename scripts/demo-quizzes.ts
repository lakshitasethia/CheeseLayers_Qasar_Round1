// One-off for the quiz-only rule: gives DEMO students (@*.demo) a quiz pass for each skill that is verified today without one, dated so
// the skill expires when it did before. Real accounts and the API test account are never touched. Safe to run again.
//   npx tsx scripts/demo-quizzes.ts           # trial: counts only
//   npx tsx scripts/demo-quizzes.ts --write
// Undo: delete from evidence where type = 'quiz' and meta->>'demoBackfill' = 'true'
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function main() {
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { computeSkills } = await import("@/lib/engines/verification");
  const { getStaticData } = await import("@/lib/static-data");
  const { audit } = await import("@/lib/audit");
  const db = createAdminClient();
  const all = async (table: string, cols: string) => {
    const out: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from(table).select(cols).order("id").range(from, from + 999);
      if (error) throw new Error(`${table}: ${error.message}`);
      out.push(...(data as Row[]));
      if (data.length < 1000) return out;
    }
  };
  const load = () => Promise.all([all("profiles", "id, email, role"), all("student_skills", "id, college_id, student_id, state, confidence, evidence_ids, origin, verified_at, expires_at, skills(slug, name)"),
    all("evidence", "id, student_id, type, title, url, observed_at, created_at, status, meta")]);
  const [profiles, skills, evidence] = await load();
  const demo = new Set(profiles.filter((p) => p.role === "student" && /@[a-z0-9.-]+\.demo$/i.test(p.email) && p.email !== "apitest@sie.demo").map((p) => p.id));
  const known = getStaticData().skills;
  /** Skills per student that the new rule would leave verified. */
  const verifiedNow = (ev: Row[]) => {
    const byStudent = Map.groupBy(ev, (e) => e.student_id as string);
    return new Set([...demo].flatMap((id) => computeSkills({ evidence: (byStudent.get(id) ?? []) as never, existing: [], skills: known })
      .filter((c) => c.state === "verified").map((c) => `${id}:${c.slug}`)));
  };
  const have = verifiedNow(evidence);
  const target = skills.filter((s) => demo.has(s.student_id) && s.state === "verified" && Date.parse(s.expires_at) > Date.now());
  const rows = target.filter((s) => !have.has(`${s.student_id}:${s.skills.slug}`)).map((s) => {
    const at = new Date(Date.parse(s.expires_at) - 365 * 86_400_000).toISOString();
    return { college_id: s.college_id, student_id: s.student_id, source_id: null, type: "quiz", title: `Placify quiz: ${s.skills.name} — 80%`, url: null,
      observed_at: at, status: "accepted", meta: { skill: s.skills.slug, score: 80, demoBackfill: true } };
  });
  console.log(`demo students ${demo.size}; verified skills ${target.length}; already have a quiz ${target.length - rows.length}; to add ${rows.length}`);
  if (!process.argv.includes("--write")) return console.log("trial only, nothing written");
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from("evidence").insert(rows.slice(i, i + 500));
    if (error) throw new Error(`evidence (after ${i} rows): ${error.message}`);
  }
  for (const [collegeId, added] of Map.groupBy(rows, (r) => r.college_id as string))
    await audit({ collegeId, actorId: null, actorType: "system", action: "demo_quizzes_added", entity: "evidence", entityId: null, payload: { count: added.length } });
  const after = verifiedNow((await load())[2]);
  console.log(`added ${rows.length}; under the new rule ${target.filter((s) => after.has(`${s.student_id}:${s.skills.slug}`)).length}/${target.length} stay verified`);
}

main().then(() => process.exit(0), (e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
