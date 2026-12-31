import { z } from "zod";
import { AppError, getCollegeContext, ok, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { groupByCategory, loadSkills } from "@/lib/skill-views";

/** A student's skills with explanations (RLS: own college; dept_coord only own department). */
export const GET = withHandler(async (_req: Request, { params }: RouteContext<"/api/officer/students/[id]/skills">) => {
  const { id } = await params;
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  if (!z.uuid().safeParse(id).success) throw new AppError(404, "Student not found");
  const { data: student, error } = await ctx.db.from("students").select("id, full_name, roll_no, branch, batch").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!student) throw new AppError(404, "Student not found");
  await auditUser(ctx, "student_skills_viewed", "students", id);
  return ok({ student, ...groupByCategory(await loadSkills(ctx.db, id)) });
});
