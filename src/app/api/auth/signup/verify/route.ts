import { ok, parseBody, withHandler } from "@/lib/api";
import { clientIp, limit } from "@/lib/accounts";
import { confirmCode, ConfirmBody } from "@/lib/signup";

/**
 * Public student self-signup, step 2: the same form plus the emailed code. Creates the student account, which can then log in.
 * Codes work for 10 minutes; 5 tries per email per 10 min, 30 per IP.
 */
export const POST = withHandler(async (req: Request) => {
  await limit(`signup:verify:${clientIp(req)}`, 30, 600);
  return ok(await confirmCode(await parseBody(req, ConfirmBody)), 201);
});
