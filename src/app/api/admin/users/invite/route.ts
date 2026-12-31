import { z } from "zod";
import { AppError, getAuthContext, ok, parseBody, requireRole, withHandler } from "@/lib/api";
import { createAccount } from "@/lib/accounts";
import { auditUser } from "@/lib/audit";
import { linkMail, sendMail } from "@/lib/mail";
import { createAdminClient } from "@/lib/supabase/admin";
import { BRANCHES } from "@/types/roles";

const Body = z.object({
  email: z.email().max(200), full_name: z.string().trim().min(2).max(100), role: z.enum(["officer", "dept_coord", "college_admin"]),
  dept: z.string().trim().toUpperCase().pipe(z.enum(BRANCHES)).optional(), college_id: z.uuid().optional(),
}).strict();

/** officer invites Department HODs (dept_coord); college_admin invites officers and HODs, both into their own college; univ_admin invites college admins into its colleges.
 * Inviting someone again before they first sign in sends a fresh link (and corrects the name and department). */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getAuthContext();
  requireRole(ctx, "officer", "college_admin", "univ_admin");
  const body = await parseBody(req, Body);
  let collegeId: string;
  if (ctx.role === "officer" && body.role !== "dept_coord") throw new AppError(403, "A T&P officer can only invite Department HODs");
  if (ctx.role !== "univ_admin") {
    if (body.role === "college_admin") throw new AppError(403, "Only the university admin can invite college admins");
    if (body.college_id && body.college_id !== ctx.collegeId) throw new AppError(403, "You can only invite into your own college");
    collegeId = ctx.collegeId!;
  } else {
    if (body.role !== "college_admin") throw new AppError(403, "The university admin invites college admins; they invite their own staff");
    if (!body.college_id) throw new AppError(400, "college_id is required");
    collegeId = body.college_id;
  }
  if (body.role === "dept_coord" && !body.dept) throw new AppError(400, "Choose the HOD's department");
  const { data: college } = await createAdminClient().from("colleges").select("id, name, university_id").eq("id", collegeId).maybeSingle();
  if (!college || college.university_id !== ctx.universityId) throw new AppError(404, "College not found");

  const acc = await createAccount({ email: body.email, role: body.role, collegeId, universityId: college.university_id, fullName: body.full_name,
    dept: body.role === "dept_coord" ? body.dept : null });
  await auditUser({ ...ctx, collegeId }, "user_invited", "profiles", acc.userId, { role: body.role, dept: body.dept ?? null });
  const label = { officer: "placement officer", dept_coord: `Head of Department, ${body.dept}`, college_admin: "college admin" }[body.role];
  const mail = await sendMail({ to: body.email.toLowerCase(), collegeId, subject: `You're invited to Placify as ${label} (${college.name})`,
    html: linkMail([`Hi ${body.full_name},`, `${ctx.profile.full_name ?? "Your administrator"} invited you to join ${college.name} on Placify as ${label}.`],
      "Accept the invite and set a password", acc.link) });
  return ok({ user_id: acc.userId, email: body.email.toLowerCase(), role: body.role, college_id: collegeId, mail }, 201);
});
