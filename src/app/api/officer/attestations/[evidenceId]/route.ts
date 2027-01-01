import { z } from "zod";
import { AppError, getCollegeContext, ok, parseBody, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { onEvidenceChanged } from "@/lib/skills";
import { notify } from "@/lib/notify";
import { getStaticData } from "@/lib/static-data";
import { createAdminClient } from "@/lib/supabase/admin";

const Body = z.object({
  decision: z.enum(["accept", "reject"]),
  skills: z.array(z.string()).max(20).optional(),
  note: z.string().max(1000).optional(),
});

/** Accept → upload accepted + a 'mentor' evidence row (meta.attests, meta.skills). Reject → upload rejected. An achievement is only accepted or rejected (it proves no skill), and only by the HOD of the student's department. */
export const POST = withHandler(async (req: Request, { params }: RouteContext<"/api/officer/attestations/[evidenceId]">) => {
  const { evidenceId } = await params;
  const body = await parseBody(req, Body);
  const ctx = await getCollegeContext("officer", "college_admin", "dept_coord");
  if (!z.uuid().safeParse(evidenceId).success) throw new AppError(404, "Evidence not found");

  // RLS read: outside the caller's college/department → not found.
  const { data: ev, error } = await ctx.db.from("evidence").select("id, college_id, student_id, source_id, type, title, status, meta")
    .eq("id", evidenceId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!ev || ev.type !== "upload") throw new AppError(404, "Evidence not found");
  const meta = (ev.meta ?? {}) as { kind?: string; claimed_skills?: string[] };
  const achievement = meta.kind === "achievement";
  if (achievement && ctx.role !== "dept_coord") throw new AppError(403, "Only the HOD of the student's department can check an achievement");
  if (ev.status !== "pending_attestation") throw new AppError(409, `Already ${ev.status}`);

  const skills = achievement ? [] : (body.skills ?? meta.claimed_skills ?? []);
  const known = new Set(getStaticData().skills.map((s) => s.slug));
  const bad = skills.filter((s) => !known.has(s));
  if (bad.length) throw new AppError(400, `Unknown skill slugs: ${bad.join(", ")}`);
  if (body.decision === "accept" && !achievement && !skills.length) throw new AppError(400, "Name at least one skill to attest");

  const admin = createAdminClient();
  const now = new Date().toISOString();
  const status = body.decision === "accept" ? "accepted" : "rejected";
  const { data: upd, error: updErr } = await admin.from("evidence").update({ status, attested_by: ctx.userId, attested_at: now })
    .eq("id", ev.id).eq("status", "pending_attestation").select("id");
  if (updErr) throw new Error(updErr.message);
  if (!upd?.length) throw new AppError(409, "Decided concurrently");

  let mentorEvidenceId: string | null = null;
  if (body.decision === "accept" && !achievement) {
    const { data: m, error: mErr } = await admin.from("evidence").insert({ college_id: ev.college_id, student_id: ev.student_id, source_id: ev.source_id,
      type: "mentor", title: `Mentor attestation: ${ev.title}`, url: null, observed_at: now, status: "accepted",
      meta: { attests: ev.id, skills, note: body.note ?? null, mentor: ctx.profile.full_name, mentorId: ctx.userId } }).select("id").single();
    if (mErr) throw new Error(mErr.message);
    mentorEvidenceId = m.id;
  }
  await auditUser(ctx, `attestation_${status}`, "evidence", ev.id, { skills, note: body.note, mentorEvidenceId });
  await notify([ev.student_id], { title: `${achievement ? "Achievement" : "Evidence"} ${status}`, body: `"${ev.title}" was ${status} by ${ctx.profile.full_name ?? "your mentor"}.${body.note ? ` ${body.note}` : ""}`, link: achievement ? "/profile" : "/profile/evidence" });
  const recompute = body.decision === "accept" && !achievement ? await onEvidenceChanged(ev.student_id) : { changed: 0 };
  return ok({ evidenceId: ev.id, status, mentorEvidenceId, skills, skillsChanged: recompute.changed });
});
