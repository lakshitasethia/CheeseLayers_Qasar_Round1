import { z } from "zod";
import { getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { sendInvites } from "@/lib/invites";

const Body = z.union([
  z.object({ company_ids: z.array(z.uuid()).min(1).max(100), template_id: z.uuid().optional() }).strict(),
  z.object({ allPrevious: z.literal(true), template_id: z.uuid().optional() }).strict(),
]);

/**
 * Bulk invite: { company_ids } or { allPrevious: true } (companies that ran a drive or hired here before). Each gets a
 * unique 24-char link token (status 'sent') and an invite mail (template_id, else the built-in 'invite' template).
 */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff");
  return ok(await sendInvites(ctx, await parseBody(req, Body)), 201);
});
