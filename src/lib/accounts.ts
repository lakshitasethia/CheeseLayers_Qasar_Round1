// Account creation for self-signup (confirmed straight away) and invites: Supabase Auth user (invites via a link that we mail
// ourselves) + server-set app_metadata {role, college_id, university_id} + profile row. Rolls the auth user back on failure.
import { AppError } from "@/lib/api";
import type { Role } from "@/types/roles";
import { env } from "@/lib/env";
import { createAdminClient } from "@/lib/supabase/admin";

export type NewAccount = { email: string; password?: string; role: Role; collegeId: string | null; universityId: string | null; fullName: string; dept?: string | null };

export async function createAccount(a: NewAccount): Promise<{ userId: string; link: string; rollback: () => Promise<void> }> {
  const admin = createAdminClient();
  const email = a.email.toLowerCase();
  // generateLink hands back the EXISTING user for a known email (no error), and the rollback below would then delete
  // someone's account: refuse any email that already has a profile before touching Auth.
  if (await profileByEmail(email)) throw new AppError(409, "An account with this email already exists");
  // Self-signups are created already confirmed: no email step, so they work wherever mail isn't set up. Staff and recruiter
  // invites still go through a mailed link, which lands on the plain log-in page.
  let userId: string;
  let link = "";
  if (a.password) {
    const { data, error } = await admin.auth.admin.createUser({ email, password: a.password, email_confirm: true });
    if (error || !data.user) {
      if (/already|registered|exists/i.test(error?.message ?? "")) throw new AppError(409, "An account with this email already exists");
      throw new AppError(502, "Could not create the account", error?.message);
    }
    userId = data.user.id;
  } else {
    const { data, error } = await admin.auth.admin.generateLink({ type: "invite", email, options: { redirectTo: `${env.APP_URL.replace(/\/$/, "")}/login` } });
    if (error || !data.user) {
      if (/already|registered|exists/i.test(error?.message ?? "")) throw new AppError(409, "An account with this email already exists");
      throw new AppError(502, "Could not create the account", error?.message);
    }
    userId = data.user.id;
    link = data.properties.action_link;
  }
  const rollback = async () => { await admin.auth.admin.deleteUser(userId); }; // cascades to profiles → students/recruiters
  try {
    const { error: mErr } = await admin.auth.admin.updateUserById(userId, { app_metadata: { role: a.role, college_id: a.collegeId, university_id: a.universityId } });
    if (mErr) throw new AppError(502, "Could not set the account role", mErr.message);
    const { error: pErr } = await admin.from("profiles").insert({ id: userId, role: a.role, college_id: a.collegeId, university_id: a.universityId,
      dept: a.dept ?? null, full_name: a.fullName, email });
    if (pErr) throw new AppError(500, "Could not create the profile", pErr.message);
  } catch (e) {
    await rollback();
    throw e;
  }
  return { userId, link, rollback };
}

/** Existing profile for an email (any role), via the service role. */
export async function profileByEmail(email: string) {
  const { data } = await createAdminClient().from("profiles").select("id, role, college_id").eq("email", email.toLowerCase()).maybeSingle();
  return data as { id: string; role: Role; college_id: string | null } | null;
}

/** Fixed-window limit on any key (e.g. "signup:<ip>"); 429 when over. Fails open if the counter itself errors. */
// ponytail: fail-open keeps signup up when the DB hiccups; flip to fail-closed if abuse shows up.
/** Fixed-window limit (fail-open if the counter errors). Over → 429 with details.retryAfter (seconds), sent as a Retry-After header. */
export async function limit(key: string, max: number, windowSec: number) {
  const { data, error } = await createAdminClient().rpc("hit_rate_limit", { p_key: key, p_window_sec: windowSec });
  if (!error && (data as number) > max) {
    const retryAfter = windowSec - (Math.floor(Date.now() / 1000) % windowSec);
    throw new AppError(429, `Too many requests; try again in ${retryAfter < 120 ? `${retryAfter} seconds` : `${Math.ceil(retryAfter / 60)} minutes`}`, { retryAfter });
  }
}

/** Per-user / per-college budgets (max, window seconds). LLM buckets count only real model calls (cache hits are free). */
export const LIMITS = {
  "llm:interview-answer": [30, 3600], "llm:quiz-generate": [5, 3600], "llm:jd-extract": [30, 3600], "llm:parse-reply": [20, 3600],
  "llm:heatmap-summary": [10, 3600], "llm:interview-generate": [10, 3600], "llm:document-import": [10, 3600], "llm:mock-summary": [30, 3600], "llm:resume-project": [20, 3600],
  "code-run": [80, 3600], export: [30, 600], search: [120, 3600], resume: [30, 600],
} as const satisfies Record<string, readonly [number, number]>;
export type Bucket = keyof typeof LIMITS;
export const limitBucket = (bucket: Bucket, who: string) => limit(`${bucket}:${who}`, LIMITS[bucket][0], LIMITS[bucket][1]);

export const clientIp = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
