import { z } from "zod";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { notify, studentStaffIds } from "@/lib/notify";

const Body = z.object({ decision_id: z.uuid(), reason: z.string().trim().min(10).max(2000) });

/** Appeal one of my ineligible decisions (one open appeal per decision). */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("student");
  const { decision_id, reason } = await parseBody(req, Body);
  const { data: dec } = await ctx.db.from("eligibility_decisions").select("id, eligible, drive_id, rule_version, drives(title)")
    .eq("id", decision_id).eq("student_id", ctx.userId).maybeSingle();
  if (!dec) throw new AppError(404, "Decision not found");
  if (dec.eligible) throw new AppError(409, "You are already eligible under this decision");
  const { data: open } = await ctx.db.from("appeals").select("id").eq("decision_id", decision_id).eq("status", "pending").maybeSingle();
  if (open) throw new AppError(409, "An appeal for this decision is already open", { appeal_id: open.id });

  const { data: appeal, error } = await ctx.db.from("appeals").insert({ college_id: ctx.collegeId, decision_id, student_id: ctx.userId, reason })
    .select("id, decision_id, status, reason, created_at").single();
  if (error) throw new AppError(500, "Could not file appeal", error.message);
  const title = (dec.drives as unknown as { title: string } | null)?.title ?? "a drive";
  await auditUser(ctx, "appeal_filed", "appeals", appeal.id, { decision_id, drive_id: dec.drive_id, rule_version: dec.rule_version });
  await notify(await studentStaffIds(ctx.collegeId, ctx.userId), { title: "New eligibility appeal", body: `${ctx.profile.full_name ?? "A student"} appealed for ${title}.`,
    link: `/appeals/${appeal.id}` });
  return ok(appeal, 201);
});
