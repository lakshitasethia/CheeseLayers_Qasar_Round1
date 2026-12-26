// Sync orchestrator: run a consented source's connector, upsert evidence rows (student_id + url),
// stamp last_synced, audit, then let the verification engine recompute skills.
import { AppError } from "@/lib/api";
import { audit } from "@/lib/audit";
import { nameMatch, normalizeSkills } from "@/lib/engines/taxonomy";
import { onEvidenceChanged, removedSkillIds } from "@/lib/skills";
import type { Source, SourceType } from "@/lib/sources";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchCodeforces } from "./codeforces";
import { fetchCourseraCert, fetchCredlyBadge, fetchCredlyUser, type Badge, type Cert } from "./credentials";
import type { LinkedinImport, ResumeImport } from "./documents";
import { fetchGithub } from "./github";
import { ConnectorError } from "./http";
import { fetchLeetcode } from "./leetcode";

export const SYNCABLE: SourceType[] = ["github", "leetcode", "codeforces", "credly", "coursera"];
const NAME_MATCH_MIN = 0.8;

type Actor = { actorId: string | null; actorType: "user" | "system" };
type EvidenceRow = {
  college_id: string; student_id: string; source_id: string; type: string; title: string; url: string | null;
  meta: Record<string, unknown>; observed_at: string | null; status?: string;
};
export type SyncSummary = { source: SourceType; evidence: number; removed: number; fetchedFrom?: string; warnings: string[]; skillsChanged: number };

const db = () => createAdminClient();

async function loadSource(studentId: string, type: SourceType): Promise<Source> {
  const { data, error } = await db().from("sources").select("*").eq("student_id", studentId).eq("type", type).maybeSingle<Source>();
  if (error) throw new Error(`sources: ${error.message}`);
  if (!data) throw new AppError(404, `No ${type} source connected`);
  return data;
}

/** Existing source with consent on, or a new consented one (the student is acting on it right now). 409 if revoked. */
export async function ensureSource(studentId: string, collegeId: string, type: SourceType, handle?: string): Promise<Source> {
  const { data: existing } = await db().from("sources").select("*").eq("student_id", studentId).eq("type", type).maybeSingle<Source>();
  if (existing) {
    if (!existing.consent_on) throw new AppError(409, `Consent for ${type} is off; turn it on first`);
    if (handle && existing.handle !== handle) {
      const { data, error } = await db().from("sources").update({ handle, owner_verified: false }).eq("id", existing.id).select().single<Source>();
      if (error) throw new Error(`sources: ${error.message}`);
      return data;
    }
    return existing;
  }
  const { data, error } = await db().from("sources").insert({ college_id: collegeId, student_id: studentId, type, handle: handle ?? null,
    consent_on: true, consent_granted_at: new Date().toISOString() }).select().single<Source>();
  if (error) throw new Error(`sources: ${error.message}`);
  return data;
}

async function upsertEvidence(rows: EvidenceRow[]) {
  if (!rows.length) return;
  const { error } = await db().from("evidence").upsert(rows, { onConflict: "student_id,url" });
  if (error) throw new Error(`evidence upsert: ${error.message}`);
}

async function studentName(studentId: string) {
  const { data } = await db().from("students").select("full_name").eq("id", studentId).single();
  return (data?.full_name as string | undefined) ?? "";
}

const base = (s: Source) => ({ college_id: s.college_id, student_id: s.student_id, source_id: s.id });

export function badgeRow(s: Source, b: Badge, fullName: string): EvidenceRow {
  const match = b.recipientName ? nameMatch(b.recipientName, fullName) : 0;
  return { ...base(s), type: "badge", title: b.name, url: b.url, observed_at: b.issuedAt,
    meta: { ...b, name_match: match, owner_verified: match >= NAME_MATCH_MIN } };
}
export function certRow(s: Source, c: Cert, fullName: string): EvidenceRow {
  const match = c.learnerName ? nameMatch(c.learnerName, fullName) : 0;
  return { ...base(s), type: "cert", title: c.course ?? "Coursera certificate", url: c.url, observed_at: null,
    meta: { ...c, name_match: match, owner_verified: c.valid && match >= NAME_MATCH_MIN } };
}

/** Fetch + convert one source. Throws AppError 404/409 for missing/revoked, ConnectorError for upstream failures. */
export async function syncSource(studentId: string, type: SourceType, actor: Actor = { actorId: studentId, actorType: "user" }): Promise<SyncSummary> {
  const s = await loadSource(studentId, type);
  if (!s.consent_on) throw new AppError(409, `Consent for ${type} is off; sync refused`);
  if (!SYNCABLE.includes(type)) throw new AppError(400, `${type} is import-only (upload a file instead)`);
  if (type !== "coursera" && !s.handle) throw new AppError(400, `No ${type} handle set; claim it first`);

  const rows: EvidenceRow[] = [];
  const warnings: string[] = [];
  let fetchedFrom: string | undefined;
  let removed = 0;

  if (type === "github") {
    const r = await fetchGithub(s.handle!);
    fetchedFrom = r.source;
    warnings.push(...r.warnings);
    for (const repo of r.repos) {
      rows.push({ ...base(s), type: "repo", title: repo.name, url: repo.url, observed_at: repo.commits.last ?? repo.pushedAt,
        meta: { languages: repo.languages, files: repo.files, deps: repo.deps, commits: repo.commits, coherence: repo.coherence,
          owner_verified: s.owner_verified, description: repo.description, stars: repo.stars, pushedAt: repo.pushedAt, sizeKb: repo.sizeKb, fetchedFrom } });
    }
    if (!r.warnings.length) {
      // Repos deleted / made private / turned into forks since the last sync no longer count.
      const keep = new Set(rows.map((x) => x.url));
      const { data: old } = await db().from("evidence").select("id, url").eq("source_id", s.id).eq("type", "repo");
      const stale = (old ?? []).filter((e) => !keep.has(e.url)).map((e) => e.id as string);
      if (stale.length) {
        const { error } = await db().from("evidence").delete().in("id", stale);
        if (error) throw new Error(`evidence delete: ${error.message}`);
        removed = stale.length;
      }
    }
  } else if (type === "leetcode") {
    const r = await fetchLeetcode(s.handle!);
    fetchedFrom = r.source;
    rows.push({ ...base(s), type: "leetcode", title: `LeetCode: ${r.totalSolved} problems solved`, url: r.profileUrl, observed_at: r.lastAcceptedAt,
      meta: { ...r, owner_verified: s.owner_verified } });
  } else if (type === "codeforces") {
    const r = await fetchCodeforces(s.handle!);
    fetchedFrom = r.source;
    rows.push({ ...base(s), type: "codeforces", title: `Codeforces: rating ${r.rating ?? "unrated"}`, url: r.profileUrl, observed_at: r.lastAcceptedAt,
      meta: { ...r, owner_verified: s.owner_verified } });
  } else if (type === "credly") {
    const name = await studentName(studentId);
    for (const b of await fetchCredlyUser(s.handle!)) rows.push(badgeRow(s, b, name));
  } else {
    // coursera: re-check the certificate URLs the student submitted earlier.
    const name = await studentName(studentId);
    const { data: certs } = await db().from("evidence").select("url").eq("source_id", s.id).eq("type", "cert");
    for (const { url } of certs ?? []) if (url) rows.push(certRow(s, await fetchCourseraCert(url as string), name));
  }

  await upsertEvidence(rows);
  return finish(s, actor, { source: type, evidence: rows.length, removed, fetchedFrom, warnings });
}

async function finish(s: Source, actor: Actor, summary: Omit<SyncSummary, "skillsChanged">): Promise<SyncSummary> {
  const { error } = await db().from("sources").update({ last_synced: new Date().toISOString() }).eq("id", s.id);
  if (error) throw new Error(`sources: ${error.message}`);
  await audit({ collegeId: s.college_id, ...actor, action: "source_synced", entity: "sources", entityId: s.id, payload: summary });
  const { changed } = await onEvidenceChanged(s.student_id);
  return { ...summary, skillsChanged: changed };
}

/** All consented, syncable sources of a student, sequentially; one failure doesn't stop the rest. */
export async function syncAll(studentId: string, actor?: Actor) {
  const { data, error } = await db().from("sources").select("type, handle").eq("student_id", studentId).eq("consent_on", true);
  if (error) throw new Error(`sources: ${error.message}`);
  const results: (SyncSummary | { source: SourceType; error: string; status: number })[] = [];
  for (const { type, handle } of data ?? []) {
    if (!SYNCABLE.includes(type) || (type !== "coursera" && !handle)) continue;
    try {
      results.push(await syncSource(studentId, type, actor));
    } catch (e) {
      const status = e instanceof AppError || e instanceof ConnectorError ? e.status : 500;
      results.push({ source: type, error: e instanceof Error ? e.message : String(e), status });
    }
  }
  return results;
}

/** Credly/Coursera URLs submitted by the student → badge/cert evidence with name-match ownership. */
export async function addCertificates(studentId: string, collegeId: string, type: "credly" | "coursera", urls: string[]) {
  const s = await ensureSource(studentId, collegeId, type);
  const name = await studentName(studentId);
  const rows: EvidenceRow[] = [];
  const errors: { url: string; error: string }[] = [];
  for (const url of urls) {
    try {
      rows.push(type === "credly" ? badgeRow(s, await fetchCredlyBadge(url), name) : certRow(s, await fetchCourseraCert(url), name));
    } catch (e) {
      errors.push({ url, error: e instanceof Error ? e.message : String(e) });
    }
  }
  await upsertEvidence(rows);
  const summary = await finish(s, { actorId: studentId, actorType: "user" }, { source: type, evidence: rows.length, removed: 0, warnings: [] });
  return { ...summary, items: rows.map((r) => ({ title: r.title, url: r.url, name_match: r.meta.name_match, owner_verified: r.meta.owner_verified })), errors };
}

/**
 * LinkedIn/resume import: replaces the previous import's evidence row and adds CLAIMED skills
 * (origin linkedin/resume, confidence 0.2) the student doesn't already have. Never verifies anything.
 */
export async function importDocument(studentId: string, collegeId: string, type: "linkedin" | "resume", parsed: LinkedinImport | ResumeImport,
  extra: { fileName: string; fileHash: string; format: string }) {
  const s = await ensureSource(studentId, collegeId, type);
  const names = [...parsed.skills, ...("experience" in parsed ? parsed.projects.flatMap((p) => p.tech) : [])]; // resume: project tech too
  const { slugs, unknown } = normalizeSkills(names);

  const { error: delErr } = await db().from("evidence").delete().eq("source_id", s.id).eq("type", type);
  if (delErr) throw new Error(`evidence delete: ${delErr.message}`);
  const { data: ev, error } = await db().from("evidence").insert({ ...base(s), type, title: `${type === "linkedin" ? "LinkedIn" : "Resume"} import (${extra.fileName})`,
    url: null, observed_at: new Date().toISOString(), meta: { ...parsed, ...extra, skillSlugs: slugs, unmappedSkills: unknown, claimedOnly: true } })
    .select("id").single();
  if (error) throw new Error(`evidence insert: ${error.message}`);

  const added = await addClaimedSkills(studentId, collegeId, slugs, type);
  return finish(s, { actorId: studentId, actorType: "user" }, { source: type, evidence: 1, removed: 0, warnings: [] })
    .then((sum) => ({ ...sum, evidenceId: ev.id as string, claimedSkillsAdded: added, skills: slugs, unmappedSkills: unknown }));
}

/** Insert 'claimed' rows (confidence 0.2) for slugs the student has no row for yet and hasn't removed. Returns the slugs added. */
export async function addClaimedSkills(studentId: string, collegeId: string, slugs: string[], origin: string): Promise<string[]> {
  if (!slugs.length) return [];
  const { data: skills, error } = await db().from("skills").select("id, slug").in("slug", slugs);
  if (error) throw new Error(`skills: ${error.message}`);
  const { data: have } = await db().from("student_skills").select("skill_id").eq("student_id", studentId);
  const owned = new Set([...(have ?? []).map((h) => h.skill_id as string), ...await removedSkillIds(studentId)]);
  const fresh = (skills ?? []).filter((k) => !owned.has(k.id as string));
  if (!fresh.length) return [];
  const { error: insErr } = await db().from("student_skills").insert(fresh.map((k) => ({ college_id: collegeId, student_id: studentId, skill_id: k.id,
    state: "claimed", confidence: 0.2, evidence_ids: [], origin })));
  if (insErr) throw new Error(`student_skills: ${insErr.message}`);
  return fresh.map((k) => k.slug as string);
}
