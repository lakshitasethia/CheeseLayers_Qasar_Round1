import { z } from "zod";
import { AppError, ok, parseBody, withHandler } from "@/lib/api";
import { clientIp, createAccount, limit } from "@/lib/accounts";
import { audit } from "@/lib/audit";
import { passwordProblems } from "@/lib/password";
import { createAdminClient } from "@/lib/supabase/admin";

// strict(): any extra key (e.g. "role") is a 400. Self-signup only ever creates students.
const Body = z.object({
  email: z.email().max(200),
  password: z.string().max(72).refine((p) => passwordProblems(p).length === 0, { message: "Password needs 8+ characters with an uppercase letter, a lowercase letter, a number and a special character" }),
  full_name: z.string().trim().min(2).max(100),
  invite_code: z.string().trim().min(3).max(40).optional(), roll_no: z.string().trim().min(1).max(30),
  branch: z.string().trim().min(2).max(12).transform((s) => s.toUpperCase()), batch: z.number().int().min(2000).max(2100),
}).strict();

/**
 * Public student self-signup. The college comes from the invite code, else from the email's domain (colleges.email_domains).
 * The account works straight away (no email confirmation). Rate-limited per IP (10 per 10 min).
 */
export const POST = withHandler(async (req: Request) => {
  await limit(`signup:${clientIp(req)}`, 10, 600);
  const body = await parseBody(req, Body);
  const db = createAdminClient();
  const domain = body.email.split("@")[1].toLowerCase();
  const { data: college } = body.invite_code
    ? await db.from("colleges").select("id, university_id, name, code").eq("invite_code", body.invite_code.toUpperCase()).maybeSingle()
    : await db.from("colleges").select("id, university_id, name, code").contains("email_domains", [domain]).maybeSingle();
  if (!college) throw new AppError(400, body.invite_code ? "Invalid invite code" : "Use your college email address or your college's invite code");

  const acc = await createAccount({ email: body.email, password: body.password, role: "student", collegeId: college.id, universityId: college.university_id,
    fullName: body.full_name });
  const { error } = await db.from("students").insert({ id: acc.userId, college_id: college.id, full_name: body.full_name, roll_no: body.roll_no,
    branch: body.branch, batch: body.batch });
  if (error) {
    await acc.rollback();
    if (error.code === "23505") throw new AppError(409, `Roll number ${body.roll_no} is already registered at ${college.code}`);
    throw new AppError(500, "Could not create the student record", error.message);
  }
  await audit({ collegeId: college.id, actorId: acc.userId, actorType: "user", action: "student_signup", entity: "students", entityId: acc.userId,
    payload: { via: body.invite_code ? "invite_code" : "email_domain", roll_no: body.roll_no, branch: body.branch, batch: body.batch } });
  return ok({ user_id: acc.userId, role: "student", college: { code: college.code, name: college.name } }, 201);
});
