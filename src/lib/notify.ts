// In-app notifications; important ones (shortlist, round moves, offers) also go out by email (src/lib/mail.ts queueTemplated).
import { createAdminClient } from "@/lib/supabase/admin";

/** email: also mail each recipient with that template ({{student}}, {{drive}}, {{detail}} = body, {{link}}). */
export type Notice = { title: string; body?: string; link?: string; email?: { template: "shortlist" | "offer" | "reminder"; drive?: string } };
export type NotificationRow = { id: string; college_id: string; user_id: string; title: string; body: string | null; link: string | null };

/** Called after rows are inserted (e.g. Phase 16 pushes an email sender here). Hook errors are logged, never thrown. */
export const notifyHooks: ((rows: NotificationRow[]) => Promise<void>)[] = [];

/** Notify users; each row takes the user's college. Users without a college (recruiter, univ_admin) are skipped. */
export async function notify(userIds: string[], notice: Notice): Promise<NotificationRow[]> {
  if (userIds.length === 0) return [];
  const db = createAdminClient();
  const { data: profiles, error } = await db.from("profiles").select("id, college_id, email, full_name").in("id", userIds);
  if (error) throw new Error(`notify: ${error.message}`);
  const rows = (profiles ?? [])
    .filter((p) => p.college_id)
    .map((p) => ({ college_id: p.college_id, user_id: p.id, title: notice.title, body: notice.body ?? null, link: notice.link ?? null }));
  if (rows.length < userIds.length) console.warn(`[notify] skipped ${userIds.length - rows.length} user(s) without a college`);
  if (!rows.length) return [];
  const { data, error: insErr } = await db.from("notifications").insert(rows).select("id, college_id, user_id, title, body, link");
  if (insErr) throw new Error(`notify: ${insErr.message}`);
  for (const hook of notifyHooks) await hook(data as NotificationRow[]).catch((e) => console.error("[notify] hook failed", e));
  if (notice.email) {
    const [{ env }, { queueTemplated }] = await Promise.all([import("@/lib/env"), import("@/lib/mail")]); // lazy: keeps notify importable without env (unit tests)
    const link = `${env.APP_URL.replace(/\/$/, "")}${notice.link ?? "/"}`;
    const byCollege = new Map<string, { to: string; vars: Record<string, string> }[]>();
    for (const p of profiles ?? []) if (p.college_id && p.email) byCollege.set(p.college_id, [...(byCollege.get(p.college_id) ?? []),
      { to: p.email, vars: { student: p.full_name ?? "", drive: notice.email.drive ?? "", detail: notice.body ?? notice.title, link } }]);
    // Fail-soft: the in-app notification is what matters; a mail error is logged.
    for (const [collegeId, recipients] of byCollege) await queueTemplated(notice.email.template, collegeId, recipients).catch((e) => console.error("[notify] email failed", e));
  }
  return data as NotificationRow[];
}

/** HODs of one department. */
export async function departmentHodIds(collegeId: string, dept: string | null): Promise<string[]> {
  if (!dept) return [];
  const { data, error } = await createAdminClient().from("profiles").select("id").eq("college_id", collegeId).eq("role", "dept_coord").eq("dept", dept);
  if (error) throw new Error(`departmentHodIds: ${error.message}`);
  return (data ?? []).map((p) => p.id as string);
}

/** Everyone who may decide something about one student: officers, college admins and the student's HOD. */
export async function studentStaffIds(collegeId: string, studentId: string): Promise<string[]> {
  const { data } = await createAdminClient().from("students").select("branch").eq("id", studentId).maybeSingle();
  return [...await collegeOfficerIds(collegeId), ...await departmentHodIds(collegeId, (data?.branch as string | null) ?? null)];
}

/** Officers + college admins of a college (the people who decide approvals). */
export async function collegeOfficerIds(collegeId: string): Promise<string[]> {
  const { data, error } = await createAdminClient()
    .from("profiles").select("id").eq("college_id", collegeId).in("role", ["officer", "college_admin"]);
  if (error) throw new Error(`collegeOfficerIds: ${error.message}`);
  return (data ?? []).map((p) => p.id as string);
}
