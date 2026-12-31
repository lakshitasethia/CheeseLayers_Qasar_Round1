import { z } from "zod";
import { STAFF_ROLES } from "@/types/roles";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { createAdminClient } from "@/lib/supabase/admin";

const Body = z.object({ mentor_id: z.uuid().nullable() });

/** Assign (or clear) a student's mentor: a staff member of the same college. */
export const POST = withHandler(async (req: Request, { params }: RouteContext<"/api/officer/students/[id]/mentor">) => {
  const ctx = await getCollegeContext("officer", "college_admin", "dept_coord");
  const { id } = await params;
  const { mentor_id } = await parseBody(req, Body);
  const { data: student } = await ctx.db.from("students").select("id, mentor_id").eq("id", id).maybeSingle(); // RLS: own college / dept
  if (!student) throw new AppError(404, "Student not found");
  let mentorName: string | null = null;
  if (mentor_id) {
    const { data: mentor } = await ctx.db.from("profiles").select("id, role, full_name").eq("id", mentor_id).maybeSingle();
    if (!mentor || !STAFF_ROLES.includes(mentor.role as string)) throw new AppError(400, "Mentor must be a staff member of your college");
    mentorName = (mentor.full_name as string | null) ?? null;
  }
  const { data, error } = await createAdminClient().from("students").update({ mentor_id }).eq("id", id).eq("college_id", ctx.collegeId).select("id, mentor_id").single();
  if (error) throw new AppError(500, "Could not assign mentor", error.message);
  await auditUser(ctx, "mentor_assigned", "students", id, { from: student.mentor_id, to: mentor_id });
  if (mentor_id) await notify([id], { title: mentorName ? `${mentorName} is now your mentor` : "A mentor has been assigned to you", body: "Your mentor will help you plan your preparation for placements. You'll see them on your overview.", link: "/student" });
  return ok(data);
});
