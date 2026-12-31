import { getCollegeContext, ok, withHandler } from "@/lib/api";

/** Quick counts for the caller's college. RLS scopes everything; dept_coord sees only their dept's students. */
export const GET = withHandler(async () => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff", "dept_coord");
  const { db } = ctx;
  const now = new Date();
  // Final-year batch: placement season runs Jul–Jun, so from July the graduating batch is next year's.
  const finalBatch = now.getUTCMonth() >= 6 ? now.getUTCFullYear() + 1 : now.getUTCFullYear();
  const head = { count: "exact" as const, head: true };

  const results = await Promise.all([
    db.from("students").select("id", head),
    db.from("students").select("id", head).gte("batch", finalBatch),
    db.from("student_skills").select("id", head).eq("state", "verified"),
    db.from("approvals").select("id", head).eq("status", "pending").neq("type", "profile_edit"),
    db.from("appeals").select("id", head).eq("status", "pending"),
    db.from("drives").select("id", head).gte("drive_date", now.toISOString()).in("status", ["published", "open", "scheduled"]),
    db.from("colleges").select("name, code").eq("id", ctx.collegeId).single(),
  ]);
  const failed = results.find((r) => r.error);
  if (failed?.error) throw new Error(failed.error.message);
  const [students, current, verified, approvals, appeals, drives, college] = results;

  return ok({
    college: college.data,
    scope: ctx.role === "dept_coord" ? { dept: ctx.profile.dept } : { dept: null },
    finalBatch,
    counts: {
      students: students.count, currentStudents: current.count, verifiedSkills: verified.count,
      pendingApprovals: approvals.count, pendingAppeals: appeals.count, upcomingDrives: drives.count,
    },
  });
});
