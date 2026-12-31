import { z } from "zod";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { limitBucket } from "@/lib/accounts";
import { parseReply } from "@/lib/invites";

const Body = z.object({ company_id: z.uuid(), text: z.string().trim().min(10).max(20_000) }).strict();

/** A company's free-text email reply → ONE LLM call → { decision, dates[], roles[], headcount, contact } as an editable draft. Nothing is saved. 20/h per user. */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("officer", "college_admin", "tpo_staff");
  const body = await parseBody(req, Body);
  const { data: co } = await ctx.db.from("companies").select("name").eq("id", body.company_id).maybeSingle();
  if (!co) throw new AppError(404, "Company not found");
  await limitBucket("llm:parse-reply", ctx.userId);
  return ok({ company_id: body.company_id, draft: await parseReply(body.text, co.name as string) });
});
