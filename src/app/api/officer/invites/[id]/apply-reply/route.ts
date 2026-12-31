import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { Respond, respond } from "@/lib/invites";

/** Apply a (checked, possibly edited) reply draft to an invite: same path as the company's own response on the invite link. */
export const POST = withHandler(async (req: Request, { params }: RouteContext<"/api/officer/invites/[id]/apply-reply">) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff");
  const { id } = await params;
  const body = await parseBody(req, Respond);
  const { data: inv } = await ctx.db.from("invites").select("id").eq("id", id).maybeSingle();
  if (!inv) throw new AppError(404, "Invite not found");
  return ok(await respond(id, body, { userId: ctx.userId }));
});
