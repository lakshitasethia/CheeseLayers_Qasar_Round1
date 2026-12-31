// One-time edit access to a student's on-file academics. The student asks, an officer allows it, and the next save that
// changes those details uses it up. Stored as an 'approvals' row of type 'profile_edit': payload = { student_id, reason, used_at? }.
// These come from students, not agents, so the AI approvals queue leaves them out; officers see them under Students.
import { AppError, type AuthContext } from "@/lib/api";
import { decideAction, type Approval } from "@/lib/approvals";
import { auditUser } from "@/lib/audit";
import { notify, studentStaffIds } from "@/lib/notify";
import { createAdminClient } from "@/lib/supabase/admin";

type Ctx = AuthContext & { collegeId: string };
export type EditAccess = { status: "none" | "pending" | "allowed" | "used" | "rejected"; reason: string | null; requested_at: string | null };

const db = () => createAdminClient();

/** The student's newest request. Service role (students can't read approvals): callers pass an id they already checked. */
async function latest(studentId: string): Promise<Approval | null> {
  const { data, error } = await db().from("approvals").select("*").eq("type", "profile_edit").eq("payload->>student_id", studentId)
    .order("created_at", { ascending: false }).limit(1).maybeSingle<Approval>();
  if (error) throw new AppError(500, "Could not load the edit request", error.message);
  return data;
}

const statusOf = (a: Approval | null): EditAccess["status"] =>
  !a ? "none" : a.status === "pending" || a.status === "rejected" ? a.status : a.payload.used_at ? "used" : "allowed";

export async function editAccess(studentId: string): Promise<EditAccess> {
  const a = await latest(studentId);
  return { status: statusOf(a), reason: (a?.payload.reason as string | undefined) ?? null, requested_at: a?.created_at ?? null };
}

export async function requestEditAccess(ctx: Ctx, reason: string): Promise<EditAccess> {
  const { status } = await editAccess(ctx.userId);
  if (status === "pending") throw new AppError(409, "You already have a request waiting for your T&P officer");
  if (status === "allowed") throw new AppError(409, "You already have access: edit your details and save");
  const { data, error } = await db().from("approvals").insert({ college_id: ctx.collegeId, type: "profile_edit", proposed_by: "student", status: "pending",
    payload: { student_id: ctx.userId, reason } }).select("id").single();
  if (error) throw new AppError(500, "Could not send the request", error.message);
  await auditUser(ctx, "profile_edit_requested", "approvals", data.id, { student_id: ctx.userId });
  await notify(await studentStaffIds(ctx.collegeId, ctx.userId), { title: "Student asks to edit on-file details",
    body: `${ctx.profile.full_name ?? "A student"}: ${reason}`, link: "/officer/students?requests=1" });
  return editAccess(ctx.userId);
}

/** Officer's answer to the student's pending request. The caller has checked the student is in the officer's college (HOD: department). */
export async function decideEditAccess(ctx: Ctx, studentId: string, allow: boolean) {
  const a = await latest(studentId);
  if (a?.status !== "pending") throw new AppError(409, "This student has no request waiting");
  const decided = await decideAction(a.id, allow ? "approved" : "rejected", null, ctx);
  await auditUser(ctx, allow ? "profile_edit_allowed" : "profile_edit_declined", "students", studentId, { approval_id: a.id });
  if (allow) await executeProfileEdit(decided);
  else await notify([studentId], { title: "Your request to edit on-file details was declined",
    body: "Talk to your T&P officer if something on your record is wrong.", link: "/student/profile" });
  return { status: allow ? "allowed" : "rejected" };
}

/** Tells the student they may edit. Also the 'profile_edit' executor of the generic approvals route. */
export async function executeProfileEdit(a: Approval) {
  await notify([a.payload.student_id as string], { title: "You can edit your on-file details once",
    body: "The placement office allowed it. Check everything before you save: your details lock again after one save.", link: "/student/profile" });
  return { allowed: true };
}

/** Use up the student's access. Atomic, so two saves at once can't both get through. Returns an undo for a failed save, or null without access. */
export async function consumeEditAccess(studentId: string): Promise<(() => Promise<void>) | null> {
  const a = await latest(studentId);
  if (!a || statusOf(a) !== "allowed") return null;
  const { data, error } = await db().from("approvals").update({ payload: { ...a.payload, used_at: new Date().toISOString() } })
    .eq("id", a.id).is("payload->>used_at", null).select("id");
  if (error) throw new AppError(500, "Could not use the edit access", error.message);
  if (!data.length) return null;
  return async () => {
    const { error: e } = await db().from("approvals").update({ payload: a.payload }).eq("id", a.id);
    if (e) console.error("[edit-access] could not give the access back", e.message);
  };
}
