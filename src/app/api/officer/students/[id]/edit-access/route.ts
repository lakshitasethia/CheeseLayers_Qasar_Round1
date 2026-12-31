import { z } from "zod";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { decideEditAccess } from "@/lib/edit-access";

const Body = z.object({ allow: z.boolean() }).strict();

/** Allow or decline a student's request to edit their on-file details. Allowing is good for one save. 409 without a waiting request. */
export const POST = withHandler(async (req: Request, { params }: RouteContext<"/api/officer/students/[id]/edit-access">) => {
  const ctx = await getCollegeContext("officer", "college_admin", "dept_coord");
  const { allow } = await parseBody(req, Body);
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) throw new AppError(404, "Student not found");
  const { data: student } = await ctx.db.from("students").select("id").eq("id", id).maybeSingle(); // RLS: own college / dept
  if (!student) throw new AppError(404, "Student not found");
  return ok(await decideEditAccess(ctx, id, allow));
});
