import { z } from "zod";
import { AppError, getCollegeContext, ok, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";

/** One student's mock attempts with full reports (RLS-scoped; audited view). */
export const GET = withHandler(async (_req: Request, { params }: RouteContext<"/api/officer/mock/reports/[studentId]">) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  const { studentId } = await params;
  if (!z.uuid().safeParse(studentId).success) throw new AppError(404, "Student not found");
  const { data: student } = await ctx.db.from("students").select("id, full_name, roll_no, branch, batch").eq("id", studentId).maybeSingle();
  if (!student) throw new AppError(404, "Student not found");
  const { data, error } = await ctx.db.from("mock_attempts").select("id, role, status, aptitude_score, aptitude_max, coding_score, coding_max, interview_score, interview_max, weak_topics, report, started_at, completed_at")
    .eq("student_id", studentId).order("created_at", { ascending: false });
  if (error) throw new AppError(500, "Could not load reports", error.message);
  await auditUser(ctx, "mock_reports_viewed", "students", studentId, { attempts: data.length });
  // In-progress attempts expose only their status (their draw/state is the student's live exam).
  return ok({ student, attempts: data.map((a) => (a.status === "completed" ? a : { ...a, report: null })) });
});
