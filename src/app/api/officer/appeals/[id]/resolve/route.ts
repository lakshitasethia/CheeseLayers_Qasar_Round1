import { z } from "zod";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { notify } from "@/lib/notify";
import { createAdminClient } from "@/lib/supabase/admin";

const Body = z.object({ decision: z.enum(["approved", "rejected"]), comment: z.string().trim().max(2000).optional() });

/**
 * Resolve a pending appeal. Approved → a new eligibility decision (eligible, same rule version) whose
 * inputs carry override = { appeal_id, by, comment }; the original decision stays as it was. dept_coord: own department.
 */
export const POST = withHandler(async (req: Request, { params }: RouteContext<"/api/officer/appeals/[id]/resolve">) => {
  const ctx = await getCollegeContext("officer", "college_admin", "dept_coord");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) throw new AppError(404, "Appeal not found");
  const { decision, comment = null } = await parseBody(req, Body);

  const { data: appeal } = await ctx.db.from("appeals").select("id, status, student_id, decision_id").eq("id", id).maybeSingle();
  if (!appeal) throw new AppError(404, "Appeal not found");
  if (appeal.status !== "pending") throw new AppError(409, `Appeal already ${appeal.status}`);
  // Row-level security has no direct writes for HODs (0025), so once the read above has proved the student is theirs, the server writes.
  const write = ctx.role === "dept_coord" ? createAdminClient() : ctx.db;
  const { data: updated, error } = await write.from("appeals")
    .update({ status: decision, comment, resolved_by: ctx.userId, resolved_at: new Date().toISOString() })
    .eq("id", id).eq("college_id", ctx.collegeId).eq("status", "pending").select("id, status, comment, resolved_at").maybeSingle();
  if (error) throw new AppError(500, "Could not resolve appeal", error.message);
  if (!updated) throw new AppError(409, "Appeal was resolved concurrently");

  const { data: orig } = await ctx.db.from("eligibility_decisions").select("drive_id, rule_id, rule_version, inputs, failed_clauses, drives(title)")
    .eq("id", appeal.decision_id).single();
  const title = (orig?.drives as unknown as { title: string } | null)?.title ?? "the drive";
  let overrideDecisionId: string | null = null;
  if (decision === "approved" && orig) {
    const { data: dec, error: dErr } = await write.from("eligibility_decisions").insert({
      college_id: ctx.collegeId, student_id: appeal.student_id, drive_id: orig.drive_id, rule_id: orig.rule_id, rule_version: orig.rule_version,
      eligible: true, failed_clauses: orig.failed_clauses,
      inputs: { ...(orig.inputs as object), override: { appeal_id: id, by: ctx.userId, comment } },
    }).select("id").single();
    if (dErr) throw new AppError(500, "Could not record override decision", dErr.message);
    overrideDecisionId = dec.id;
  }
  await auditUser(ctx, `appeal_${decision}`, "appeals", id, { decision_id: appeal.decision_id, override_decision_id: overrideDecisionId, comment });
  await notify([appeal.student_id], decision === "approved"
    ? { title: "Appeal approved", body: `You are now eligible for ${title} (your appeal was accepted).${comment ? ` Note: ${comment}` : ""}`, link: "/drives" }
    : { title: "Appeal not approved", body: `Your appeal for ${title} was not approved.${comment ? ` Note: ${comment}` : ""}`, link: "/drives" });
  return ok({ appeal: updated, overrideDecisionId });
});
