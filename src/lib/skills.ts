// DB side of the verification engine: load a student's evidence + skills, run computeSkills, write back
// only what changed, record state transitions in skill_state_history, and audit one summary row.
import { audit } from "@/lib/audit";
import { computeSkills, type EvidenceInput, type ExistingSkill } from "@/lib/engines/verification";
import { getStaticData } from "@/lib/static-data";
import { createAdminClient } from "@/lib/supabase/admin";

let skillIds: Map<string, string> | undefined;
export async function skillIdMap(): Promise<Map<string, string>> {
  if (skillIds) return skillIds;
  const { data, error } = await createAdminClient().from("skills").select("id, slug");
  if (error) throw new Error(`skills: ${error.message}`);
  skillIds = new Map(data.map((s) => [s.slug as string, s.id as string]));
  return skillIds;
}

/** Skill ids the student took off their profile: recompute and imports must not bring them back. */
export async function removedSkillIds(studentId: string): Promise<Set<string>> {
  const { data, error } = await createAdminClient().from("removed_skills").select("skill_id").eq("student_id", studentId);
  if (error) throw new Error(`removed_skills: ${error.message}`);
  return new Set(data.map((r) => r.skill_id as string));
}

/** The student wants these skills back (added again, or proved by a quiz or project). Call before recomputing. */
export async function restoreSkills(studentId: string, slugs: string[]) {
  const ids = await skillIdMap();
  const { error } = await createAdminClient().from("removed_skills").delete().eq("student_id", studentId)
    .in("skill_id", slugs.flatMap((s) => ids.get(s) ?? []));
  if (error) throw new Error(`removed_skills: ${error.message}`);
}

/** Take a skill off the profile, whatever its state. The evidence stays. Returns false if it wasn't there. */
export async function removeSkill(studentId: string, collegeId: string, skillId: string): Promise<boolean> {
  const db = createAdminClient();
  const { data: row, error } = await db.from("student_skills").select("id").eq("student_id", studentId).eq("skill_id", skillId).maybeSingle();
  if (error) throw new Error(`student_skills: ${error.message}`);
  if (!row) return false;
  // Remember it first, so a failure in between never leaves a removal that the next sync undoes.
  const { error: rErr } = await db.from("removed_skills").upsert({ college_id: collegeId, student_id: studentId, skill_id: skillId }, { onConflict: "student_id,skill_id" });
  if (rErr) throw new Error(`removed_skills: ${rErr.message}`);
  const { error: dErr } = await db.from("student_skills").delete().eq("id", row.id);
  if (dErr) throw new Error(`student_skills: ${dErr.message}`);
  await reevaluate(studentId);
  return true;
}

/** Skill-based eligibility follows the skills. Fail-soft: the skills are already saved; a re-evaluation error must not undo that. */
async function reevaluate(studentId: string) {
  const { reevaluateStudent } = await import("@/lib/eligibility"); // lazy: eligibility imports this module
  await reevaluateStudent(studentId).catch((e) => console.error("[skills] eligibility re-evaluation failed", e));
}

type Row = ExistingSkill & { id: string; skill_id: string; expires_at: string | null; expiring_soon: boolean; explanation: unknown };
export type RecomputeResult = { changed: number; verified: number; expired: number; claimed: number };

export async function recomputeStudentSkills(studentId: string, opts: { reason?: string; actorId?: string | null } = {}): Promise<RecomputeResult> {
  const db = createAdminClient();
  const { data: student, error: sErr } = await db.from("students").select("college_id").eq("id", studentId).maybeSingle();
  if (sErr) throw new Error(`students: ${sErr.message}`);
  if (!student) throw new Error(`recompute: no student ${studentId}`);
  const collegeId = student.college_id as string;

  const [{ data: evidence, error: eErr }, { data: rows, error: rErr }, ids, removed] = await Promise.all([
    db.from("evidence").select("id, type, title, url, observed_at, created_at, status, meta").eq("student_id", studentId).returns<EvidenceInput[]>(),
    db.from("student_skills").select("id, skill_id, state, confidence, evidence_ids, origin, verified_at, expires_at, expiring_soon, explanation, skills(slug)")
      .eq("student_id", studentId),
    skillIdMap(),
    removedSkillIds(studentId),
  ]);
  if (eErr) throw new Error(`evidence: ${eErr.message}`);
  if (rErr) throw new Error(`student_skills: ${rErr.message}`);
  const existing: Row[] = (rows ?? []).map((r) => ({ ...(r as unknown as Row), slug: (r.skills as unknown as { slug: string }).slug,
    confidence: r.confidence === null ? null : Number(r.confidence) }));
  const bySlug = new Map(existing.map((r) => [r.slug, r]));

  const computed = computeSkills({ evidence: evidence ?? [], existing, skills: getStaticData().skills })
    .filter((c) => !removed.has(ids.get(c.slug) ?? ""));
  const now = new Date().toISOString();
  const upserts = [];
  const history = [];
  for (const c of computed) {
    const prev = bySlug.get(c.slug);
    const skillId = ids.get(c.slug);
    if (!skillId) continue;
    const same = prev && prev.state === c.state && prev.confidence === c.confidence && prev.expiring_soon === c.expiring_soon
      && sameTime(prev.expires_at, c.expires_at) && sameTime(prev.verified_at, c.verified_at)
      && [...prev.evidence_ids].sort().join() === [...c.evidence_ids].sort().join()
      && stable(prev.explanation) === stable(c.explanation);
    if (same) continue;
    upserts.push({ college_id: collegeId, student_id: studentId, skill_id: skillId, state: c.state, confidence: c.confidence, evidence_ids: c.evidence_ids,
      origin: c.origin, verified_at: c.verified_at, expires_at: c.expires_at, expiring_soon: c.expiring_soon, explanation: c.explanation, updated_at: now });
    if (prev?.state !== c.state) {
      history.push({ college_id: collegeId, student_id: studentId, skill_id: skillId, from_state: prev?.state ?? null, to_state: c.state,
        reason: opts.reason ?? c.explanation.summary, evidence_id: c.evidence_ids[0] ?? null });
    }
  }
  if (upserts.length) {
    const { error } = await db.from("student_skills").upsert(upserts, { onConflict: "student_id,skill_id" });
    if (error) throw new Error(`student_skills upsert: ${error.message}`);
  }
  if (history.length) {
    const { error } = await db.from("skill_state_history").insert(history);
    if (error) throw new Error(`skill_state_history: ${error.message}`);
  }
  if (upserts.length) await reevaluate(studentId);
  const count = (s: string) => computed.filter((c) => c.state === s).length;
  const result = { changed: upserts.length, verified: count("verified"), expired: count("expired"), claimed: count("claimed") };
  await audit({ collegeId, actorId: opts.actorId ?? null, actorType: "system", action: "skills_recomputed", entity: "students", entityId: studentId,
    payload: { ...result, stateChanges: history.length, reason: opts.reason ?? null } });
  return result;
}

/** Key-order-insensitive JSON (jsonb reorders object keys). */
const stable = (v: unknown): string =>
  Array.isArray(v) ? `[${v.map(stable).join(",")}]`
  : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`
  : JSON.stringify(v ?? null);

const sameTime = (a: string | null, b: string | null) => (a === null || b === null ? a === b : Date.parse(a) === Date.parse(b));

/** Hook for every evidence change (sync, attestation, consent revoke). */
export const onEvidenceChanged = (studentId: string, reason?: string) => recomputeStudentSkills(studentId, { reason });
