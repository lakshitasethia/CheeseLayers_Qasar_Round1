// Student self-signup with an emailed one-time code. Supabase Auth makes, stores and checks the code; we mail it.
//   requestCode: checks the form, creates (or reuses) an UNCONFIRMED auth user and mails the code. No profile or students row yet,
//                so an unfinished signup can't log in and doesn't hold a roll number.
//   confirmCode: right code → sets the password and role, creates the profile + students rows.
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { finishAccount, limit, profileByEmail } from "@/lib/accounts";
import { AppError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { env, integrations } from "@/lib/env";
import { esc } from "@/lib/engines/mail-text";
import { sendMail, undeliverable } from "@/lib/mail";
import { passwordProblems } from "@/lib/password";
import { createAdminClient } from "@/lib/supabase/admin";
import { resilientFetch } from "@/lib/supabase/fetch";

const CODE_MINUTES = 10;
const RESEND_SECONDS = 60;

// strict(): any extra key (e.g. "role") is a 400. Self-signup only ever creates students.
export const SignupBody = z.object({
  email: z.email().max(200).transform((e) => e.toLowerCase()),
  password: z.string().max(72).refine((p) => passwordProblems(p).length === 0, { message: "Password needs 8+ characters with an uppercase letter, a lowercase letter, a number and a special character" }),
  full_name: z.string().trim().min(2).max(100),
  invite_code: z.string().trim().min(3).max(40).optional(), roll_no: z.string().trim().min(1).max(30),
  branch: z.string().trim().min(2).max(12).transform((s) => s.toUpperCase()), batch: z.number().int().min(2000).max(2100),
}).strict();
// The length is a Supabase Auth setting (6 to 10 digits).
export const ConfirmBody = SignupBody.extend({ code: z.string().trim().regex(/^\d{6,10}$/, "Enter the code from the email") }).strict();
type Signup = z.infer<typeof SignupBody>;

const rollTaken = (roll: string, college: string) => new AppError(409, `Roll number ${roll} is already registered at ${college}`);

/** The college from the invite code, else from the email's domain (colleges.email_domains); refuses a taken email or roll number. */
async function check(body: Signup) {
  const db = createAdminClient();
  const colleges = db.from("colleges").select("id, university_id, name, code");
  const { data: college } = body.invite_code
    ? await colleges.eq("invite_code", body.invite_code.toUpperCase()).maybeSingle()
    : await colleges.contains("email_domains", [body.email.split("@")[1]]).maybeSingle();
  if (!college) throw new AppError(400, body.invite_code ? "Invalid invite code" : "Use your college email address or your college's invite code");
  if (await profileByEmail(body.email)) throw new AppError(409, "An account with this email already exists");
  const { data: roll } = await db.from("students").select("id").eq("college_id", college.id).eq("roll_no", body.roll_no).maybeSingle();
  if (roll) throw rollTaken(body.roll_no, college.code);
  return college;
}

export async function requestCode(body: Signup) {
  const college = await check(body);
  const canMail = !undeliverable(body.email) && (integrations.resend || integrations.smtp);
  if (!canMail && process.env.NODE_ENV === "production")
    throw undeliverable(body.email) ? new AppError(400, "This is a demo address, so it can't receive a code. Use a real email address.")
      : new AppError(503, "Sign-up is paused because email isn't set up. Contact your placement office.");
  await limit(`signup:code:${body.email}`, 1, RESEND_SECONDS);
  await limit(`signup:codes:${body.email}`, 5, 3600);

  // A throwaway password: Supabase keeps the FIRST one given for an unconfirmed email, and that may be a stranger's.
  // confirmCode sets the real one once the inbox is proven.
  const { data, error } = await createAdminClient().auth.admin.generateLink({ type: "signup", email: body.email, password: `Aa1!${randomUUID()}` });
  if (error || !data.properties) {
    if (/already|registered|exists/i.test(error?.message ?? "")) throw new AppError(409, "An account with this email already exists");
    throw new AppError(502, "Could not start the sign-up", error?.message);
  }
  const code = data.properties.email_otp;
  if (canMail) {
    const mail = await sendMail({ to: body.email, collegeId: college.id, template: "signup_code", subject: "Your Placify sign-up code",
      html: `<p>Hi ${esc(body.full_name)},</p><p>Your code to finish signing up at ${esc(college.name)}:</p><p style="font-size:28px;font-weight:700;letter-spacing:4px">${code}</p>`
        + `<p>It works for ${CODE_MINUTES} minutes. Don't share it with anyone.</p><p style="color:#666">If you didn't sign up for Placify, ignore this email.</p>` });
    if (mail.status !== "sent") throw new AppError(502, "We couldn't send the code. Check the email address and try again in a minute.");
  } else console.info(`[signup] development only, not mailed: code for ${body.email} is ${code}`);
  return { email: body.email, code_length: code.length, expires_in_minutes: CODE_MINUTES, resend_after_seconds: RESEND_SECONDS };
}

export async function confirmCode({ code, ...body }: z.infer<typeof ConfirmBody>) {
  const college = await check(body); // before the code is spent
  await limit(`signup:tries:${body.email}`, 5, CODE_MINUTES * 60);
  const db = createAdminClient();
  // Its own client: verifyOtp signs the client in, which must never happen to the shared service-role one.
  const auth = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: resilientFetch } }).auth;
  const { data, error } = await auth.verifyOtp({ email: body.email, token: code, type: "signup" });
  const expired = new AppError(400, "That code is wrong or has expired. Check it, or send a new one.");
  if (error || !data.user) {
    if (error && (!error.status || error.status >= 500 || error.status === 429)) throw new AppError(502, "Could not check the code. Try again in a minute.", error.message);
    throw expired;
  }
  const userId = data.user.id;
  // Supabase's own expiry is project-wide (it also covers invites), so the shorter limit is applied here.
  if (Date.now() - Date.parse(data.user.confirmation_sent_at ?? "") > CODE_MINUTES * 60_000) {
    await db.auth.admin.deleteUser(userId); // no profile yet: puts the email back to "not signed up"
    throw expired;
  }
  const rollback = await finishAccount(userId, { email: body.email, password: body.password, role: "student", collegeId: college.id, universityId: college.university_id, fullName: body.full_name });
  const { error: sErr } = await db.from("students").insert({ id: userId, college_id: college.id, full_name: body.full_name, roll_no: body.roll_no, branch: body.branch, batch: body.batch });
  if (sErr) {
    await rollback();
    if (sErr.code === "23505") throw rollTaken(body.roll_no, college.code);
    throw new AppError(500, "Could not create the student record", sErr.message);
  }
  await audit({ collegeId: college.id, actorId: userId, actorType: "user", action: "student_signup", entity: "students", entityId: userId,
    payload: { via: body.invite_code ? "invite_code" : "email_domain", email_verified: true, roll_no: body.roll_no, branch: body.branch, batch: body.batch } });
  return { user_id: userId, role: "student", college: { code: college.code, name: college.name } };
}
