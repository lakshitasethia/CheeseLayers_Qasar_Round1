import { z } from "zod";
import { AppError, getCollegeContext, ok, withHandler } from "@/lib/api";
import { fetchAll } from "@/lib/placement";

const Query = z.object({ batch: z.coerce.number().int().optional(), role: z.string().optional() });

/** Completed mock attempts of my college (RLS; dept_coord sees own department), newest first. */
export const GET = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  const q = Query.parse(Object.fromEntries(new URL(req.url).searchParams));
  const rows = await fetchAll((a, b) => {
    let query = ctx.db.from("mock_attempts").select("id, role, aptitude_score, aptitude_max, coding_score, coding_max, interview_score, interview_max, weak_topics, completed_at, students!inner(id, full_name, roll_no, branch, batch)")
      .eq("status", "completed").order("completed_at", { ascending: false }).order("id");
    if (q.batch) query = query.eq("students.batch", q.batch);
    if (q.role) query = query.eq("role", q.role);
    return query.range(a, b);
  }).catch((e: Error) => { throw new AppError(500, "Could not load reports", e.message); });
  return ok(rows.map(({ students, ...r }) => ({ ...r, student: students })));
});
