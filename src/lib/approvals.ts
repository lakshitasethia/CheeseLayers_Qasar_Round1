// Human-in-the-loop approvals: agents propose, an officer decides, the caller executes.
import { AppError, requireRole, type AuthContext } from "@/lib/api";
import { audit, auditUser } from "@/lib/audit";
import { collegeOfficerIds, notify } from "@/lib/notify";
import { createAdminClient } from "@/lib/supabase/admin";

/** Known approval types. Later phases register an executor per type in `approvalExecutors`. */
export type ApprovalType = "shortlist" | "risk_flag" | "slot_allocation" | "eligibility_override" | "fairness_review" | "profile_edit";
export type Decision = "approved" | "rejected" | "overridden";
export type Approval = {
  id: string;
  college_id: string;
  type: ApprovalType;
  payload: Record<string, unknown>;
  /** Officer's edited payload, stored with the decision; executors use it instead of `payload` when set. */
  payload_override: Record<string, unknown> | null;
  proposed_by: string;
  status: "pending" | Decision;
  decided_by: string | null;
  decided_at: string | null;
  note: string | null;
  created_at: string;
};

/** Runs an approved/overridden proposal; the registry lives in src/lib/executors.ts. */
export type ApprovalExecutor = (approval: Approval, ctx: AuthContext) => Promise<unknown>;

/** Insert a pending approval (service role: proposers are agents), audit it, notify the college's officers. */
export async function proposeAction(p: { collegeId: string; type: ApprovalType; payload: Record<string, unknown>; proposedBy: string }) {
  const { data, error } = await createAdminClient()
    .from("approvals")
    .insert({ college_id: p.collegeId, type: p.type, payload: p.payload, proposed_by: p.proposedBy, status: "pending" })
    .select()
    .single<Approval>();
  if (error) throw new Error(`proposeAction: ${error.message}`);
  await audit({ collegeId: p.collegeId, actorId: null, actorType: "agent", action: "approval_proposed", entity: "approvals", entityId: data.id,
    payload: { type: p.type, proposed_by: p.proposedBy } });
  await notify(await collegeOfficerIds(p.collegeId), {
    title: `Approval needed: ${p.type.replace(/_/g, " ")}`,
    body: `Proposed by ${p.proposedBy}. Review it in the approvals queue.`,
    link: `/approvals/${data.id}`,
  });
  return data;
}

/**
 * Officer/college_admin decides a pending approval. Reads and updates through the user's RLS client,
 * so an approval from another college is simply "not found". Returns the decided row (payload included)
 * for the caller to execute. A dept_coord (HOD) may only decide their own students' edit requests, which edit-access.ts has checked.
 */
export async function decideAction(id: string, decision: Decision, note: string | null, ctx: AuthContext,
  payloadOverride: Record<string, unknown> | null = null): Promise<Approval> {
  const { data: current, error } = await ctx.db.from("approvals").select("*").eq("id", id).maybeSingle<Approval>();
  if (error) throw new AppError(500, "Could not load approval", error.message);
  if (!current) throw new AppError(404, "Approval not found");
  if (current.type !== "profile_edit" || ctx.role !== "dept_coord") requireRole(ctx, "officer", "college_admin");
  if (current.status !== "pending") throw new AppError(409, `Approval already ${current.status}`);

  const { data: updated, error: updErr } = await (ctx.role === "dept_coord" ? createAdminClient() : ctx.db)
    .from("approvals")
    .update({ status: decision, decided_by: ctx.userId, decided_at: new Date().toISOString(), note, payload_override: payloadOverride })
    .eq("id", id)
    .eq("college_id", ctx.collegeId)
    .eq("status", "pending") // optimistic guard against a concurrent decision
    .select()
    .maybeSingle<Approval>();
  if (updErr) throw new AppError(500, "Could not record decision", updErr.message);
  if (!updated) throw new AppError(409, "Approval was decided concurrently");

  await auditUser(ctx, `approval_${decision}`, "approvals", id, { type: updated.type, note, edited: payloadOverride !== null });
  return updated;
}
