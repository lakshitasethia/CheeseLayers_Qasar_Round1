import { ok, parseBody, withHandler } from "@/lib/api";
import { clientIp, limit } from "@/lib/accounts";
import { requestCode, SignupBody } from "@/lib/signup";

/**
 * Public student self-signup, step 1: checks the form and emails a one-time code. The college comes from the invite code, else
 * from the email's domain (colleges.email_domains). No account exists until POST /api/auth/signup/verify. Call again to resend
 * (once a minute, 5 an hour per email). Rate-limited per IP (10 per 10 min).
 */
export const POST = withHandler(async (req: Request) => {
  await limit(`signup:${clientIp(req)}`, 10, 600);
  return ok(await requestCode(await parseBody(req, SignupBody)), 202);
});
