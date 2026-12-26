import { z } from "zod";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { editAccess, requestEditAccess } from "@/lib/edit-access";

const Body = z.object({ reason: z.string().trim().min(5).max(500) }).strict();

/** Where my request to edit on-file details stands: none, pending, allowed (one save left), used or rejected. */
export const GET = withHandler(async () => {
  const ctx = await getCollegeContext("student");
  return ok(await editAccess(ctx.userId));
});

/** Ask the T&P officer for one-time access to edit my on-file academics. 409 while a request is open or access is unused. */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("student");
  const { reason } = await parseBody(req, Body);
  const { data: student } = await ctx.db.from("students").select("id").eq("id", ctx.userId).maybeSingle();
  if (!student) throw new AppError(409, "Fill in your profile first; nothing is on file yet");
  return ok(await requestEditAccess(ctx, reason), 201);
});
