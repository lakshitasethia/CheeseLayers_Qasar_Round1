// Remove every test:api artefact without re-seeding. Idempotent and fast (a few queries).
//   npm run test:cleanup
// test:api writes .test-snapshot.json when it starts and calls this from its teardown (normal end, Ctrl-C, crash).
// If a run was killed hard (kill -9), `npm run test:cleanup` restores from that file. Without a file it still
// removes everything marked as test data and puts the demo accounts back to their known state.
import { existsSync, readFileSync, rmSync } from "node:fs";
import { config } from "dotenv";
import type { SupabaseClient } from "@supabase/supabase-js";

config({ path: ".env.local", quiet: true });

export const SNAPSHOT_FILE = ".test-snapshot.json";
type Row = Record<string, unknown>;
export type Snapshot = {
  startedAt: string;
  tester: { id: string; student: Row; sources: Row[]; evidence: Row[]; skills: Row[] };
  rahul: { id: string; sources: Row[] };
  coords: { id: string; dept: string | null }[];
};

const TESTER = "apitest@sie.demo";
const NONE = "00000000-0000-0000-0000-000000000000";
const inList = (ids: string[]) => `(${ids.join(",") || NONE})`;

/** Rows of a list query (or [] for a write without a returning select); throws on error. */
async function must<T>(p: PromiseLike<{ data: T | null; error: { message: string } | null }>, what: string): Promise<NonNullable<T>> {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message}`);
  return (data ?? []) as NonNullable<T>;
}

/**
 * Is a test:api run (this machine or another on the shared demo DB) in progress? Signals: the tester's last audited action
 * (active if < 2 min ago), "[TEST]" drives and "qtest.*" accounts (both exist only while a run is going, or after one died).
 */
export async function testActivity(db: SupabaseClient) {
  const { data: tester } = await db.from("profiles").select("id").eq("email", "apitest@sie.demo").maybeSingle();
  const [last, drives, qtest] = await Promise.all([
    tester ? db.from("audit_log").select("created_at").eq("actor_id", tester.id).order("id", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null }),
    db.from("drives").select("id", { count: "exact", head: true }).like("title", "[TEST]%"),
    db.from("profiles").select("id", { count: "exact", head: true }).like("email", "qtest.%"),
  ]);
  const lastAt = (last.data as { created_at: string } | null)?.created_at ?? null;
  const ageSec = lastAt ? Math.round((Date.now() - Date.parse(lastAt)) / 1000) : null;
  return { lastAt, ageSec, active: ageSec !== null && ageSec < 120, testDrives: drives.count ?? 0, qtestAccounts: qtest.count ?? 0 };
}

/** Delete test drives and everything hanging off them. */
async function dropTestDrives(db: SupabaseClient) {
  const drives = await must(db.from("drives").select("id").or("title.like.[TEST]%,title.like.api-test drive%"), "drives");
  const ids = drives.map((d) => d.id as string);
  if (!ids.length) return 0;
  const apps = (await must(db.from("applications").select("id").in("drive_id", ids), "applications")).map((a) => a.id as string);
  const decs = (await must(db.from("eligibility_decisions").select("id").in("drive_id", ids), "decisions")).map((d) => d.id as string);
  await must(db.from("approvals").delete().in("payload->>drive_id", ids), "approvals");
  if (apps.length) {
    for (let i = 0; i < apps.length; i += 200) {
      const ids = apps.slice(i, i + 200);
      await must(db.from("recruiter_feedback").delete().in("application_id", ids), "recruiter_feedback");
      await must(db.from("offers").delete().in("application_id", ids), "offers");
      await must(db.from("applications").delete().in("id", ids), "applications");
    }
  }
  for (let i = 0; i < decs.length; i += 200) await must(db.from("appeals").delete().in("decision_id", decs.slice(i, i + 200)), "appeals"); // keep URLs short
  await must(db.from("recruiter_access").delete().in("drive_id", ids), "recruiter_access");
  await must(db.from("drives").update({ active_rule_id: null }).in("id", ids), "drives");
  await must(db.from("eligibility_decisions").delete().in("drive_id", ids), "decisions");
  await must(db.from("eligibility_rules").delete().in("drive_id", ids), "rules");
  await must(db.from("drives").delete().in("id", ids), "drives");
  return ids.length;
}

/**
 * The tester's sources, evidence and skills exactly as the seed made them (the seed is deterministic). Used when the tester
 * carries the hero's GitHub repos: that happens when two test:api runs overlap on the shared DB and one run's snapshot
 * captures the other run's temporary state (Phase 6 borrows the hero's handle).
 */
export async function resetTesterToSeed(db: SupabaseClient) {
  const { env } = await import("@/lib/env");
  const tester = (await db.from("profiles").select("id").eq("email", TESTER).maybeSingle()).data;
  if (!tester) return false;
  const skills = await must(db.from("skills").select("id, slug"), "skills");
  const seed = await import("./seed");
  if (!seed.T.evidence?.length) seed.generate(new Map(skills.map((k) => [k.slug as string, k.id as string])),
    { hero: { github: env.HERO_GITHUB_USERNAME, leetcode: env.HERO_LEETCODE_USERNAME, codeforces: env.HERO_CODEFORCES_HANDLE } });
  const mine = (t: string) => (seed.T[t] ?? []).filter((r) => r.student_id === tester.id);
  const [sources, evidence, studentSkills, history] = ["sources", "evidence", "student_skills", "skill_state_history"].map(mine);
  if (!sources.length && !evidence.length) throw new Error("resetTesterToSeed: the generated seed has no rows for the tester (seed changed?); run npm run reset:demo");
  await must(db.from("skill_state_history").delete().eq("student_id", tester.id), "tester history");
  await must(db.from("removed_skills").delete().eq("student_id", tester.id), "tester removed skills");
  await must(db.from("student_skills").delete().eq("student_id", tester.id), "tester skills");
  await must(db.from("evidence").delete().eq("student_id", tester.id), "tester evidence");
  await must(db.from("sources").delete().eq("student_id", tester.id), "tester sources");
  await must(db.from("sources").insert(sources), "tester sources");
  if (evidence.length) await must(db.from("evidence").insert(evidence), "tester evidence");
  if (studentSkills.length) await must(db.from("student_skills").insert(studentSkills), "tester skills");
  if (history.length) await must(db.from("skill_state_history").insert(history), "tester history");
  const { recomputeStudentSkills } = await import("@/lib/skills");
  await recomputeStudentSkills(tester.id, { reason: "test:cleanup reset tester to seed" });
  return true;
}

/** True when the tester holds evidence from the hero's GitHub account (see resetTesterToSeed). */
export async function testerContaminated(db: SupabaseClient) {
  const { env } = await import("@/lib/env");
  const tester = (await db.from("profiles").select("id").eq("email", TESTER).maybeSingle()).data;
  if (!tester || !env.HERO_GITHUB_USERNAME) return false;
  const { count } = await db.from("evidence").select("id", { count: "exact", head: true }).eq("student_id", tester.id).ilike("url", `https://github.com/${env.HERO_GITHUB_USERNAME}/%`);
  return !!count;
}

export async function cleanupTestArtefacts(db: SupabaseClient, snapshot?: Snapshot | null) {
  const t0 = Date.now();
  const log: string[] = [];
  const { env } = await import("@/lib/env");

  // Phase 16: "[TEST]" companies → their invites, slot approvals (+ their notifications), then (after the drives) JDs and the companies.
  const testCos = (await must(db.from("companies").select("id").like("name", "[TEST]%"), "companies")).map((c) => c.id as string);
  if (testCos.length) {
    const appr = (await must(db.from("approvals").select("id").in("payload->>company_id", testCos), "approvals")).map((a) => a.id as string);
    if (appr.length) await must(db.from("notifications").delete().in("link", appr.map((id) => `/approvals/${id}`)), "notifications");
    await must(db.from("approvals").delete().in("payload->>company_id", testCos), "approvals");
    await must(db.from("invites").delete().in("company_id", testCos), "invites");
  }
  log.push(`[TEST]/api-test drives: ${await dropTestDrives(db)}`);
  if (testCos.length) {
    await must(db.from("jds").delete().in("company_id", testCos), "jds");
    await must(db.from("companies").delete().in("id", testCos), "companies");
  }
  log.push(`[TEST] companies: ${testCos.length}`);
  // Uploads titled "api-test…" (+ storage files, + mentor evidence attesting them) and their notifications.
  const uploads = await must(db.from("evidence").select("id, meta, student_id").like("title", "api-test upload%"), "evidence");
  const paths = uploads.map((e) => (e.meta as { storagePath?: string } | null)?.storagePath).filter((p): p is string => !!p);
  if (paths.length) await db.storage.from("evidence").remove(paths);
  if (uploads.length) {
    await must(db.from("evidence").delete().in("meta->>attests", uploads.map((e) => e.id as string)), "mentor evidence");
    await must(db.from("evidence").delete().in("id", uploads.map((e) => e.id as string)), "evidence");
  }
  log.push(`api-test uploads: ${uploads.length}`);
  const touched = [...new Set(uploads.map((e) => e.student_id as string))];
  await must(db.from("notifications").delete().or("body.like.%api-test upload%,body.like.%[TEST]%,title.like.%[TEST]%"), "notifications");
  await must(db.from("jds").delete().like("text", "%Quantum Basket Weaving%"), "jds");
  await must(db.from("questions").delete().eq("content->>question", "The average of 4, 6 and 8 is?"), "questions");
  await must(db.from("workshops").delete().like("title", "[TEST]%"), "workshops");
  await must(db.from("approvals").delete().eq("proposed_by", "test-api"), "approvals");
  await must(db.from("email_templates").delete().like("name", "qtest_%"), "email_templates");
  // STEP 4 test accounts ("qtest.*": signups, invited staff and recruiters), their mail and the signup rate-limit counters.
  const qtest: string[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`listUsers: ${error.message}`);
    qtest.push(...data.users.filter((u) => u.email?.startsWith("qtest.")).map((u) => u.id));
    if (data.users.length < 1000) break;
  }
  for (const id of qtest) {
    const { error } = await db.auth.admin.deleteUser(id); // cascades to profiles → students / recruiters → recruiter_access
    if (error) throw new Error(`deleteUser ${id}: ${error.message}`);
  }
  log.push(`qtest accounts: ${qtest.length}`);
  await must(db.from("outbox").delete().or("to_email.like.qtest.%,subject.like.%[TEST]%"), "outbox");
  await must(db.from("rate_limits").delete().or("key.like.signup:%,key.like.invite%,key.like.export:%,key.like.resume:%,key.like.search:%"), "rate_limits");

  // Demo accounts back to their known state.
  for (const [email, dept] of [["coord.cse@sie.demo", "CSE"], ["coord.test@sie.demo", "TEST"]] as const) {
    await must(db.from("profiles").update({ dept }).eq("email", email), `profiles ${email}`);
  }
  const rahul = (await db.from("profiles").select("id").eq("email", "rahul@sie.demo").maybeSingle()).data;
  if (rahul) {
    const known: Record<string, string | undefined> = { github: env.HERO_GITHUB_USERNAME, leetcode: env.HERO_LEETCODE_USERNAME, codeforces: env.HERO_CODEFORCES_HANDLE };
    if (snapshot?.rahul.sources.length) {
      await must(db.from("sources").delete().eq("student_id", rahul.id).not("id", "in", inList(snapshot.rahul.sources.map((s) => s.id as string))), "rahul sources");
      await must(db.from("sources").upsert(snapshot.rahul.sources, { onConflict: "id" }), "rahul sources");
    } else {
      for (const [type, handle] of Object.entries(known)) {
        if (handle) await must(db.from("sources").update({ handle }).eq("student_id", rahul.id).eq("type", type).neq("handle", handle), `rahul ${type}`);
      }
    }
  }

  // The test student: everything created since the run started (or since the last seed) goes; snapshot rows come back.
  const tester = (await db.from("profiles").select("id").eq("email", TESTER).maybeSingle()).data;
  if (tester) {
    const seededAt = (await must(db.from("audit_log").select("created_at").eq("action", "SEED").order("created_at", { ascending: false }).limit(1), "seed time"))[0]?.created_at as string | undefined;
    const since = snapshot?.startedAt ?? seededAt;
    if (since) {
      for (const table of ["appeals", "applications", "eligibility_decisions", "mock_attempts", "quiz_attempts", "risk_scores", "learning_paths", "share_consents", "skill_state_history"]) {
        await must(db.from(table).delete().eq("student_id", tester.id).gte("created_at", since), table);
      }
      await must(db.from("notifications").delete().eq("user_id", tester.id).gte("created_at", since), "notifications");
    }
    // Resume PDFs stored when the tester applied through the API.
    const resumes = (await db.storage.from("evidence").list(`${tester.id}/resumes`, { limit: 1000 })).data ?? [];
    if (resumes.length) await db.storage.from("evidence").remove(resumes.map((f) => `${tester.id}/resumes/${f.name}`));
    if (snapshot) {
      const t = snapshot.tester;
      await must(db.from("evidence").delete().eq("student_id", tester.id).not("id", "in", inList(t.evidence.map((e) => e.id as string))), "tester evidence");
      await must(db.from("sources").delete().eq("student_id", tester.id).not("id", "in", inList(t.sources.map((s) => s.id as string))), "tester sources");
      if (t.sources.length) await must(db.from("sources").upsert(t.sources, { onConflict: "id" }), "tester sources");
      if (t.evidence.length) await must(db.from("evidence").upsert(t.evidence, { onConflict: "id" }), "tester evidence");
      await must(db.from("removed_skills").delete().eq("student_id", tester.id), "tester removed skills");
      await must(db.from("student_skills").delete().eq("student_id", tester.id), "tester skills");
      if (t.skills.length) await must(db.from("student_skills").insert(t.skills), "tester skills");
      await must(db.from("students").update(t.student).eq("id", tester.id), "tester student");
    } else if (since) {
      const extra = await must(db.from("evidence").select("id").eq("student_id", tester.id).gte("created_at", since), "tester evidence");
      if (extra.length) {
        await must(db.from("evidence").delete().in("id", extra.map((e) => e.id as string)), "tester evidence");
        const { recomputeStudentSkills } = await import("@/lib/skills");
        await recomputeStudentSkills(tester.id, { reason: "test:cleanup" });
      }
      await must(db.from("students").update({ outcome: null, ctc_lpa: null, mentor_id: null }).eq("id", tester.id), "tester student");
    }
  }
  if (snapshot) {
    // Agent output of the interrupted run (proposals, scores, alerts), by time: the demo DB has no other writers during a test run.
    await must(db.from("approvals").delete().in("type", ["shortlist", "risk_flag", "fairness_review"]).gte("created_at", snapshot.startedAt), "approvals");
    await must(db.from("risk_scores").delete().gte("created_at", snapshot.startedAt), "risk_scores");
    await must(db.from("notifications").delete().gte("created_at", snapshot.startedAt).or("title.like.Skill gap:%,title.like.Approval needed:%"), "notifications");
  }
  // Skills that leaned on removed evidence (the tester is restored from its snapshot above).
  const { recomputeStudentSkills } = await import("@/lib/skills");
  for (const id of touched.filter((x) => x !== tester?.id || !snapshot)) await recomputeStudentSkills(id, { reason: "test:cleanup removed test evidence" });
  if (await testerContaminated(db)) log.push(`tester carried the hero's repos → reset to seed: ${await resetTesterToSeed(db)}`);
  log.push(`done in ${Date.now() - t0} ms${snapshot ? " (restored from snapshot)" : ""}`);
  return log;
}

if (require.main === module) {
  (async () => {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const snapshot = existsSync(SNAPSHOT_FILE) ? (JSON.parse(readFileSync(SNAPSHOT_FILE, "utf8")) as Snapshot) : null;
    for (const line of await cleanupTestArtefacts(createAdminClient(), snapshot)) console.log(`[test:cleanup] ${line}`);
    if (snapshot) rmSync(SNAPSHOT_FILE);
  })().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
