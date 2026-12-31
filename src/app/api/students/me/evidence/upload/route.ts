import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AppError, getCollegeContext, ok, parseUpload, withHandler } from "@/lib/api";
import { auditUser } from "@/lib/audit";
import { addClaimedSkills, ensureSource } from "@/lib/connectors/sync";
import { collegeOfficerIds, departmentHodIds, notify } from "@/lib/notify";
import { getStaticData } from "@/lib/static-data";
import { createAdminClient } from "@/lib/supabase/admin";

const Fields = z.object({
  title: z.string().trim().min(2).max(200),
  kind: z.enum(["lab", "competition", "certificate", "project", "other"]),
  claimed_skills: z.array(z.string()).max(20),
});

/**
 * Manual evidence (lab work, competition certificate, …): stored privately at <uid>/<uuid>.<ext> in the
 * "evidence" bucket, pending a mentor's attestation. Claimed skills are added as 'claimed' only.
 */
export const POST = withHandler(async (req: Request) => {
  const ctx = await getCollegeContext("student");
  const up = await parseUpload(req, ["pdf", "png", "jpg", "zip"]);
  const f = Fields.parse({
    title: up.form.get("title"),
    kind: up.form.get("kind"),
    claimed_skills: up.form.getAll("claimed_skills").flatMap((v) => String(v).split(",")).map((s) => s.trim()).filter(Boolean),
  });
  const known = new Set(getStaticData().skills.map((s) => s.slug));
  const bad = f.claimed_skills.filter((s) => !known.has(s));
  if (bad.length) throw new AppError(400, `Unknown skill slugs: ${bad.join(", ")}`);

  const admin = createAdminClient();
  const source = await ensureSource(ctx.userId, ctx.collegeId, "manual");
  const storagePath = `${ctx.userId}/${randomUUID()}.${up.ext}`;
  const { error: upErr } = await admin.storage.from("evidence").upload(storagePath, up.bytes, { contentType: up.mime });
  if (upErr) throw new AppError(500, "Upload failed", upErr.message);

  const { data: ev, error } = await admin.from("evidence").insert({ college_id: ctx.collegeId, student_id: ctx.userId, source_id: source.id, type: "upload",
    title: f.title, url: null, observed_at: new Date().toISOString(), status: "pending_attestation",
    meta: { kind: f.kind, claimed_skills: f.claimed_skills, storagePath, fileName: up.name, mime: up.mime } }).select("id").single();
  if (error) {
    await admin.storage.from("evidence").remove([storagePath]);
    throw new AppError(500, "Could not save evidence", error.message);
  }
  const claimedAdded = await addClaimedSkills(ctx.userId, ctx.collegeId, f.claimed_skills, "self");

  // Attestation request → the student's HOD(s); officers if the department has none.
  const { data: me } = await admin.from("students").select("branch, full_name").eq("id", ctx.userId).single();
  const hods = await departmentHodIds(ctx.collegeId, me?.branch ?? null);
  const reviewers = hods.length ? hods : await collegeOfficerIds(ctx.collegeId);
  await notify(reviewers, { title: "Attestation requested", body: `${me?.full_name ?? "A student"} uploaded "${f.title}" (${f.kind}).`, link: `/attestations/${ev.id}` });
  await auditUser(ctx, "evidence_uploaded", "evidence", ev.id, { kind: f.kind, claimed_skills: f.claimed_skills, size: up.bytes.length });
  return ok({ evidenceId: ev.id, status: "pending_attestation", claimedSkillsAdded: claimedAdded }, 201);
});
