import { z } from "zod";
import { AppError, getCollegeContext, ok, withHandler } from "@/lib/api";
import { match, requirementFromJd, type Match, type StudentSkill } from "@/lib/engines/matching";
import { fetchAll } from "@/lib/placement";
import { skillIdMap } from "@/lib/skills";

type Student = { id: string; full_name: string; roll_no: string | null; branch: string | null; batch: number | null; cgpa: number | null };

/**
 * Which batch × branch fits this JD: per group counts, score ≥ 70, average score, top missing skills; plus the
 * top 50 students with match objects. Analytics only, not a shortlist. One pass: the college's current
 * students and only the JD's skills are loaded once (RLS-scoped; dept_coord sees own department).
 */
export const GET = withHandler(async (_req: Request, { params }: RouteContext<"/api/officer/jds/[id]/batch-match">) => {
  const { id } = await params;
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  if (!z.uuid().safeParse(id).success) throw new AppError(404, "JD not found");
  const t0 = Date.now();
  const { data: jd } = await ctx.db.from("jds").select("id, role, extracted, companies(name)").eq("id", id).maybeSingle();
  if (!jd) throw new AppError(404, "JD not found");
  const requirement = requirementFromJd(jd);
  if (!requirement.skills.length) throw new AppError(422, "This JD has no mapped skills to match against");

  const ids = await skillIdMap();
  const slugOf = new Map([...ids].map(([s, sid]) => [sid, s]));
  const skillIds = requirement.skills.map((s) => ids.get(s.slug)).filter((x): x is string => !!x);
  const [students, rows] = await Promise.all([
    fetchAll<Student>((a, b) => ctx.db.from("students").select("id, full_name, roll_no, branch, batch, cgpa").is("outcome", null).order("id").range(a, b)),
    fetchAll<{ student_id: string; skill_id: string; state: StudentSkill["state"]; confidence: number | null; explanation: StudentSkill["explanation"] }>((a, b) =>
      ctx.db.from("student_skills").select("student_id, skill_id, state, confidence, explanation").in("skill_id", skillIds).order("id").range(a, b)),
  ]);
  const bySt = new Map<string, StudentSkill[]>();
  for (const r of rows) bySt.set(r.student_id, [...(bySt.get(r.student_id) ?? []), { slug: slugOf.get(r.skill_id)!, state: r.state,
    confidence: r.confidence === null ? null : Number(r.confidence), explanation: r.explanation }]);

  const scored = students.map((s) => ({ student: s, match: match(bySt.get(s.id) ?? [], requirement) }));
  const groups = new Map<string, { batch: number | null; branch: string | null; items: { match: Match }[] }>();
  for (const x of scored) {
    const key = `${x.student.batch}|${x.student.branch}`;
    if (!groups.has(key)) groups.set(key, { batch: x.student.batch, branch: x.student.branch, items: [] });
    groups.get(key)!.items.push(x);
  }
  const rowsOut = [...groups.values()].map((g) => {
    const missing = new Map<string, number>();
    for (const { match: m } of g.items) for (const s of [...m.missing, ...m.unproven]) missing.set(s.name, (missing.get(s.name) ?? 0) + 1);
    return {
      batch: g.batch, branch: g.branch, students: g.items.length,
      strongFit: g.items.filter((i) => i.match.score >= 70).length,
      avgScore: Math.round((g.items.reduce((a, i) => a + i.match.score, 0) / g.items.length) * 10) / 10,
      topMissing: [...missing].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([skill, count]) => ({ skill, students: count })),
    };
  }).sort((a, b) => b.avgScore - a.avgScore);
  const top = scored.sort((a, b) => b.match.score - a.match.score).slice(0, 50);
  return ok({ jd: { id: jd.id, role: jd.role, company: (jd.companies as unknown as { name: string } | null)?.name ?? null }, requirement,
    groups: rowsOut, topStudents: top, note: "Analytics only, not a shortlist.", ms: Date.now() - t0 });
});
