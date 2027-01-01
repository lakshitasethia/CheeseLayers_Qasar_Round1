// API tests for every phase, as each demo user (Bearer tokens).
// Run: npm run test:api — uses the dev server at APP_URL, or starts `next dev` itself.
// Isolation: every mutating flow runs as apitest@sie.demo / coord.test@sie.demo on "[TEST] …" drives. A snapshot is
// written to .test-snapshot.json first; teardown (normal end, Ctrl-C, crash) undoes everything via scripts/test-cleanup.ts,
// then the hero guard fails loudly if Rahul's or coord.cse's demo state changed. Refuses to run when DEMO_FREEZE=1.
import { spawn, type ChildProcess } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { config } from "dotenv";
import { cleanupTestArtefacts, resetTesterToSeed, SNAPSHOT_FILE, testActivity, testerContaminated, type Snapshot } from "./test-cleanup";

config({ path: ".env.local", quiet: true });
if (process.env.DEMO_FREEZE === "1") {
  console.error("DEMO_FREEZE=1: test:api refuses to touch the demo database. Unset it to run the tests.");
  process.exit(2);
}

type Res = { status: number; body: { ok: boolean; data?: any; error?: { message: string } } }; // eslint-disable-line @typescript-eslint/no-explicit-any
let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) passed++;
  else failed++;
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${!cond && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 300)}` : ""}`);
}

async function ensureServer(base: string): Promise<ChildProcess | null> {
  const up = () => fetch(`${base}/api/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
  if (await up()) return null;
  const port = new URL(base).port || "3000";
  console.log(`no server at ${base}; starting next dev on :${port}…`);
  const child = spawn("npx", ["next", "dev", "-p", port], { stdio: "ignore", detached: true });
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (await up()) return child;
  }
  throw new Error("next dev did not start within 90s");
}

async function main() {
  const { env } = await import("@/lib/env");
  const { createClient } = await import("@supabase/supabase-js");
  const { resilientFetch } = await import("@/lib/supabase/fetch");
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const { proposeAction } = await import("@/lib/approvals");
  const admin = createAdminClient();
  const base = env.APP_URL.replace(/\/$/, "");
  const server = await ensureServer(base);

  const tokens = new Map<string, string>();
  const login = async (email: string) => {
    if (!tokens.has(email)) {
      const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false }, global: { fetch: resilientFetch } });
      const { data, error } = await sb.auth.signInWithPassword({ email, password: env.DEMO_PASSWORD });
      if (error || !data.session) throw new Error(`login ${email}: ${error?.message}`);
      tokens.set(email, data.session.access_token);
    }
    return tokens.get(email)!;
  };
  // API_EXAMPLES=<file>: record the first successful response per method + path (never the hero's) for npm run docs:api.
  const examples = new Map<string, { as: string | null; request?: unknown; status: number; response: unknown }>();
  const record = (as: string | null, method: string, path: string, body: unknown, r: Res) => {
    const key = `${method} ${path.split("?")[0]}`;
    const empty = (d: unknown) => (Array.isArray(d) && !d.length) || (!!d && typeof d === "object" && (d as { total?: number }).total === 0);
    if (process.env.API_EXAMPLES && r.status < 300 && r.body?.ok && as !== "rahul@sie.demo" && (!examples.has(key) || empty((examples.get(key)!.response as { data?: unknown }).data)))
      examples.set(key, { as, request: body ?? (path.includes("?") ? `?${path.split("?")[1]}` : undefined), status: r.status, response: r.body });
    return r;
  };
  const api = async (email: string | null, method: string, path: string, body?: unknown): Promise<Res> => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (email) headers.authorization = `Bearer ${await login(email)}`;
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    return record(email, method, path, body, { status: res.status, body: await res.json().catch(() => ({ ok: false })) });
  };
  const cleanup: (() => PromiseLike<unknown>)[] = [];
  const hooks: (() => Promise<void>)[] = []; // post-cleanup checks
  const sieId = (await admin.from("colleges").select("id").eq("code", "SIE").single()).data!.id as string;
  const TESTER = "apitest@sie.demo";
  const COORD = "coord.test@sie.demo"; // test-only dept_coord (dept TEST, owns no students)
  const idOf = async (email: string) => (await admin.from("profiles").select("id").eq("email", email).single()).data!.id as string;
  const [testerId, rahulId, coordCseId, coordTestId] = await Promise.all([TESTER, "rahul@sie.demo", "coord.cse@sie.demo", COORD].map(idOf));

  // The demo DB is shared: another test:api run (another machine) uses the same test accounts, and overlapping runs break
  // each other. Wait until no run looks active: no tester activity for 2 min, no [TEST] drives, no qtest.* accounts.
  for (let waited = 0; ; waited += 15) {
    const a = await testActivity(admin);
    if (!a.active && !a.testDrives && !a.qtestAccounts) break;
    if (waited >= Number(process.env.TEST_WAIT_SEC ?? 900)) throw new Error("another test:api run still looks active (tester activity / [TEST] drives / qtest accounts); run npm run test:cleanup if it died");
    if (!waited) console.log("another test:api run looks active on the shared demo DB; waiting for it to finish…");
    await new Promise((r) => setTimeout(r, 15_000));
  }

  // A tester left holding the hero's repos by an earlier overlapping run would be "restored" that way by this run too.
  if (await testerContaminated(admin)) console.log(`[preflight] tester carried the hero's repos → reset to seed: ${await resetTesterToSeed(admin)}`);

  const snapshot: Snapshot = {
    startedAt: new Date().toISOString(),
    tester: {
      id: testerId,
      student: (await admin.from("students").select("outcome, ctc_lpa, mentor_id, gender, category, fairness_consent, target_role, academics_verified").eq("id", testerId).single()).data!,
      sources: (await admin.from("sources").select("*").eq("student_id", testerId)).data ?? [],
      evidence: (await admin.from("evidence").select("*").eq("student_id", testerId)).data ?? [],
      skills: (await admin.from("student_skills").select("*").eq("student_id", testerId)).data ?? [],
    },
    rahul: { id: rahulId, sources: (await admin.from("sources").select("*").eq("student_id", rahulId)).data ?? [] },
    coords: (await admin.from("profiles").select("id, dept").in("id", [coordCseId, coordTestId])).data ?? [],
  };
  writeFileSync(SNAPSHOT_FILE, JSON.stringify(snapshot));

  // Hero guard: Rahul's demo-facing state + coord.cse's department, compared after teardown.
  const heroState = async () => {
    const n = async (table: string, col = "student_id") => (await admin.from(table).select("id", { count: "exact", head: true }).eq(col, rahulId)).count;
    const sources = ((await admin.from("sources").select("type, handle, owner_verified, consent_on").eq("student_id", rahulId).order("type")).data ?? []);
    return {
      sources, evidence: await n("evidence"), applications: await n("applications"), appeals: await n("appeals"), mocks: await n("mock_attempts"),
      quizzes: await n("quiz_attempts"), decisions: await n("eligibility_decisions"), notifications: await n("notifications", "user_id"), paths: await n("learning_paths"),
      skills: ((await admin.from("student_skills").select("state, skills(slug)").eq("student_id", rahulId)).data ?? [])
        .map((k) => `${(k.skills as unknown as { slug: string }).slug}:${k.state}`).sort().join(","),
      drives: (await api("rahul@sie.demo", "GET", "/api/students/me/drives")).body.data,
      coordCseDept: (await admin.from("profiles").select("dept").eq("id", coordCseId).single()).data!.dept,
    };
  };
  const heroBefore = await heroState();

  let tornDown = false;
  const teardown = async () => {
    if (tornDown) return;
    tornDown = true;
    for (const fn of cleanup.reverse()) await Promise.resolve(fn()).catch((e) => console.error("cleanup failed", e));
    for (const line of await cleanupTestArtefacts(admin, snapshot)) console.log(`[teardown] ${line}`);
    rmSync(SNAPSHOT_FILE, { force: true });
  };
  const abort = (code: number) => (e?: unknown) => {
    if (e) console.error("aborting test:api:", e);
    teardown().catch((err) => console.error("teardown failed; run npm run test:cleanup", err)).finally(() => process.exit(code));
  };
  process.once("SIGINT", abort(130));
  process.once("SIGTERM", abort(143));
  process.once("uncaughtException", abort(1));
  process.once("unhandledRejection", abort(1));

  try {
    // ── auth basics
    check("unauthenticated /api/me → 401", (await api(null, "GET", "/api/me")).status === 401);

    // ── student
    const me = await api("rahul@sie.demo", "GET", "/api/me");
    check("student gets own /api/me", me.status === 200 && me.body.data.role === "student" && me.body.data.student?.id === me.body.data.profile.id
      && me.body.data.student.full_name === "Rahul Sharma", me.body);
    check("student /api/officer/overview → 403", (await api("rahul@sie.demo", "GET", "/api/officer/overview")).status === 403);
    check("student /api/approvals → 403", (await api("rahul@sie.demo", "GET", "/api/approvals")).status === 403);
    const notes = await api("rahul@sie.demo", "GET", "/api/me/notifications");
    check("student notifications list", notes.status === 200 && Array.isArray(notes.body.data), notes.body);
    const privacy = await api("rahul@sie.demo", "GET", "/api/students/me/privacy");
    check("student privacy page data", privacy.status === 200 && privacy.body.data.whatWeStore.length > 0 && Array.isArray(privacy.body.data.sources), privacy.body);

    const s = (await api(TESTER, "GET", "/api/me")).body.data.student;
    const form = { full_name: s.full_name, dob: s.dob, roll_no: s.roll_no, branch: s.branch, batch: s.batch, pct_10: Number(s.pct_10),
      pct_12: Number(s.pct_12), cgpa: Number(s.cgpa), active_backlogs: s.active_backlogs, past_backlogs: s.past_backlogs, target_role: s.target_role };
    check("profile: cgpa 11 → 400", (await api(TESTER, "PUT", "/api/students/me/profile", { ...form, cgpa: 11 })).status === 400);
    check("profile: unknown branch → 400", (await api(TESTER, "PUT", "/api/students/me/profile", { ...form, branch: "XYZ" })).status === 400);
    const locked = await api(TESTER, "PUT", "/api/students/me/profile", { ...form, cgpa: 9.9 });
    check("profile: raising CGPA on file → 409 locked", locked.status === 409, locked.body);
    // One-time edit access: ask → officer allows → exactly one save → locked again.
    cleanup.push(() => admin.from("approvals").delete().eq("type", "profile_edit").eq("payload->>student_id", s.id));
    const ASK = "/api/students/me/profile/edit-request";
    const DECIDE = `/api/officer/students/${s.id}/edit-access`;
    check("edit access: officer can't allow without a request → 409", (await api("officer@sie.demo", "POST", DECIDE, { allow: true })).status === 409);
    const ask = await api(TESTER, "POST", ASK, { reason: "CGPA changed after semester 6" });
    check("edit access: request → pending, a second one → 409", ask.status === 201 && ask.body.data.status === "pending"
      && (await api(TESTER, "POST", ASK, { reason: "CGPA changed after semester 6" })).status === 409, ask.body);
    const asking = await api("officer@sie.demo", "GET", "/api/officer/students?requests=1");
    check("edit access: officer sees the request on that student, not in the AI approvals", asking.body.data?.items.some((x: { id: string; edit_request: unknown }) => x.id === s.id && x.edit_request)
      && !(await api("officer@sie.demo", "GET", "/api/approvals?status=pending")).body.data.some((a: { type: string }) => a.type === "profile_edit"), asking.body);
    check("edit access: other college or department → 404, student → 403, still locked while pending",
      (await api("officer@wit.demo", "POST", DECIDE, { allow: true })).status === 404 && (await api(COORD, "POST", DECIDE, { allow: true })).status === 404
      && (await api(TESTER, "POST", DECIDE, { allow: true })).status === 403 && (await api(TESTER, "PUT", "/api/students/me/profile", { ...form, cgpa: 9.9 })).status === 409);
    check("edit access: officer allows", (await api("officer@sie.demo", "POST", DECIDE, { allow: true })).status === 200);
    check("edit access: a save that changes nothing on file keeps it", (await api(TESTER, "PUT", "/api/students/me/profile", form)).status === 200
      && (await api(TESTER, "GET", ASK)).body.data.status === "allowed");
    cleanup.push(() => admin.from("students").update({ cgpa: s.cgpa, academics_verified: s.academics_verified }).eq("id", s.id));
    const twice = await Promise.all([9.8, 9.9].map((cgpa) => api(TESTER, "PUT", "/api/students/me/profile", { ...form, cgpa })));
    check("edit access: two saves at once → only one gets through", twice.map((r) => r.status).sort().join() === "200,409", twice.map((r) => r.body));
    const saved = twice.find((r) => r.status === 200)?.body.data?.student;
    check("edit access: used up, academics unchecked, locked again", saved?.academics_verified === false && (await api(TESTER, "GET", ASK)).body.data.status === "used"
      && (await api(TESTER, "PUT", "/api/students/me/profile", { ...form, cgpa: 9.5 })).status === 409, saved);
    await admin.from("students").update({ cgpa: s.cgpa, academics_verified: s.academics_verified }).eq("id", s.id);
    const noConsent = await api(TESTER, "PUT", "/api/students/me/profile",
      { ...form, fairness: { gender: "M", category: "GEN", fairness_consent: false } });
    check("profile: fairness without consent stores no gender/category", noConsent.status === 200
      && noConsent.body.data.student.gender === null && noConsent.body.data.student.category === null
      && noConsent.body.data.parent_consent_required === false, noConsent.body);
    const withConsent = await api(TESTER, "PUT", "/api/students/me/profile",
      { ...form, fairness: { gender: s.gender ?? "M", category: s.category ?? "GEN", fairness_consent: true } });
    check("profile: fairness with consent stored (restores seed values)", withConsent.status === 200
      && withConsent.body.data.student.gender === (s.gender ?? "M") && withConsent.body.data.student.fairness_consent === true, withConsent.body);

    // ── officers: tenant isolation
    const sie = await api("officer@sie.demo", "GET", "/api/officer/overview");
    const wit = await api("officer@wit.demo", "GET", "/api/officer/overview");
    // Compared with the DB, not constants: sign-ups made through the UI on the shared demo DB add students.
    const current = async (code: string) => (await admin.from("students").select("id, colleges!inner(code)", { count: "exact", head: true })
      .eq("colleges.code", code).gte("batch", sie.body.data?.finalBatch ?? 2027)).count;
    const [sieNow, witNow] = await Promise.all([current("SIE"), current("WIT")]);
    check("officer@sie overview = SIE counts", sie.status === 200 && sie.body.data.college.code === "SIE" && sie.body.data.counts.currentStudents === sieNow && sieNow! >= 300, { body: sie.body, sieNow });
    check("officer@wit overview = WIT counts", wit.status === 200 && wit.body.data.college.code === "WIT" && wit.body.data.counts.currentStudents === witNow && witNow! >= 40, { body: wit.body, witNow });
    check("SIE and WIT counts differ", JSON.stringify(sie.body.data?.counts) !== JSON.stringify(wit.body.data?.counts));
    const coord = await api("coord.cse@sie.demo", "GET", "/api/officer/overview");
    check("dept_coord (CSE) sees only CSE students", coord.status === 200 && coord.body.data.scope.dept === "CSE"
      && coord.body.data.counts.students > 0 && coord.body.data.counts.students < sie.body.data.counts.students, coord.body);

    // ── recruiter + university admin
    check("recruiter /api/officer/overview → 403", (await api("recruiter@nimbus.demo", "GET", "/api/officer/overview")).status === 403);
    check("recruiter /api/approvals → 403", (await api("recruiter@nimbus.demo", "GET", "/api/approvals")).status === 403);
    check("recruiter /api/audit → 403", (await api("recruiter@nimbus.demo", "GET", "/api/audit")).status === 403);
    const rollup = await api("univ@mtu.demo", "GET", "/api/university/rollup");
    check("univ_admin rollup has 2 colleges", rollup.status === 200 && rollup.body.data.length === 2, rollup.body);
    check("univ_admin /api/officer/overview → 403", (await api("univ@mtu.demo", "GET", "/api/officer/overview")).status === 403);
    check("officer /api/university/rollup → 403", (await api("officer@sie.demo", "GET", "/api/university/rollup")).status === 403);

    // ── approvals: propose (lib) → isolation → decide → no double decision
    const pending = await api("officer@sie.demo", "GET", "/api/approvals?status=pending");
    check("officer@sie sees seeded pending approvals", pending.status === 200 && pending.body.data.length >= 3, pending.body);
    const witPending = await api("officer@wit.demo", "GET", "/api/approvals?status=pending");
    check("officer@wit sees none of SIE's approvals", witPending.status === 200 && witPending.body.data.length === 0, witPending.body);
    const proposal = await proposeAction({ collegeId: sieId, type: "risk_flag", payload: { test: true }, proposedBy: "test-api" });
    cleanup.push(() => admin.from("notifications").delete().eq("link", `/approvals/${proposal.id}`));
    cleanup.push(() => admin.from("approvals").delete().eq("id", proposal.id));
    const officerNote = (await api("officer@sie.demo", "GET", "/api/me/notifications")).body.data
      ?.find((n: { link: string }) => n.link === `/approvals/${proposal.id}`);
    check("proposeAction notifies SIE officers", !!officerNote);
    if (officerNote) {
      const read = await api("officer@sie.demo", "PATCH", `/api/me/notifications/${officerNote.id}`, { read: true });
      check("mark notification read", read.status === 200 && read.body.data.read === true, read.body);
    }
    check("officer@wit cannot decide SIE approval → 404",
      (await api("officer@wit.demo", "POST", `/api/approvals/${proposal.id}/decide`, { decision: "approved" })).status === 404);
    check("dept_coord cannot decide → 403",
      (await api(COORD, "POST", `/api/approvals/${proposal.id}/decide`, { decision: "approved" })).status === 403);
    const decided = await api("officer@sie.demo", "POST", `/api/approvals/${proposal.id}/decide`, { decision: "approved", note: "test" });
    check("officer@sie decides approval", decided.status === 200 && decided.body.data.approval.status === "approved", decided.body);
    check("second decision → 409",
      (await api("officer@sie.demo", "POST", `/api/approvals/${proposal.id}/decide`, { decision: "rejected" })).status === 409);

    // ── consent OFF on the tester's GitHub: evidence deleted, skills downgraded; then restored from snapshot
    const stu = { id: testerId };
    const src = (await admin.from("sources").select("*").eq("student_id", stu.id).eq("type", "github").single()).data!;
    const evSnap = (await admin.from("evidence").select("*").eq("source_id", src.id)).data!;
    const skillSnap = (await admin.from("student_skills").select("*").eq("student_id", stu.id)).data!;
    const histBefore = new Set(((await admin.from("skill_state_history").select("id").eq("student_id", stu.id)).data ?? []).map((h) => h.id));
    const evIds = new Set(evSnap.map((e) => e.id));
    const onlyGithub = skillSnap.filter((k) => k.evidence_ids.length && k.evidence_ids.every((id: string) => evIds.has(id)));
    cleanup.push(async () => {
      await admin.from("evidence").insert(evSnap, { defaultToNull: false });
      await admin.from("student_skills").upsert(skillSnap, { onConflict: "id", defaultToNull: false });
      const extra = ((await admin.from("student_skills").select("id").eq("student_id", stu.id)).data ?? []).filter((k) => !skillSnap.some((x) => x.id === k.id));
      if (extra.length) await admin.from("student_skills").delete().in("id", extra.map((k) => k.id));
      const hist = (await admin.from("skill_state_history").select("id").eq("student_id", stu.id)).data ?? [];
      const added = hist.map((h) => h.id).filter((id) => !histBefore.has(id));
      if (added.length) await admin.from("skill_state_history").delete().in("id", added);
      await admin.from("sources").update({ consent_on: src.consent_on, consent_granted_at: src.consent_granted_at, revoked_at: src.revoked_at }).eq("id", src.id);
    });

    const off = await api(TESTER, "PATCH", "/api/students/me/sources/github", { consent_on: false });
    check("consent OFF → 200", off.status === 200 && off.body.data.evidenceDeleted === evSnap.length, off.body);
    const evAfter = (await admin.from("evidence").select("id", { count: "exact", head: true }).eq("source_id", src.id)).count;
    check(`consent OFF deleted ${evSnap.length} GitHub evidence rows`, evSnap.length > 0 && evAfter === 0, { before: evSnap.length, after: evAfter });
    const after = (await admin.from("student_skills").select("id, state, confidence, evidence_ids").in("id", onlyGithub.map((k) => k.id))).data ?? [];
    check(`consent OFF downgraded ${onlyGithub.length} GitHub-only skills to claimed/0.2`, onlyGithub.length > 0
      && after.every((k) => k.state === "claimed" && Number(k.confidence) === 0.2 && k.evidence_ids.length === 0), after);
    const hist = (await admin.from("skill_state_history").select("id").eq("student_id", stu.id).eq("reason", "consent revoked")).data ?? [];
    check("skill_state_history rows 'consent revoked' written", hist.length === onlyGithub.filter((k) => k.state !== "claimed").length, hist.length);
    const meOff = await api(TESTER, "GET", "/api/me");
    check("/api/me shows github consent off", meOff.body.data.sources.find((x: { type: string }) => x.type === "github")?.consent_on === false);
    const on = await api(TESTER, "PATCH", "/api/students/me/sources/github", { consent_on: true });
    check("consent ON → 200", on.status === 200 && on.body.data.consentOn === true, on.body);
    check("unknown source type → 400", (await api(TESTER, "PATCH", "/api/students/me/sources/myspace", { consent_on: false })).status === 400);

    // ── share consent (RLS-bound upsert)
    const nimbus = (await admin.from("companies").select("id").eq("name", "Frappe").single()).data!;
    const share = await api(TESTER, "PUT", `/api/students/me/share-consents/${nimbus.id}`, { granted: true });
    check("share consent upsert", share.status === 200 && share.body.data.granted === true, share.body);
    cleanup.push(() => admin.from("share_consents").delete().eq("student_id", testerId).eq("company_id", nimbus.id));
    const witCo = (await admin.from("companies").select("id").eq("name", "Westcoast Softlabs").single()).data!;
    check("share consent for another college's company → 404",
      (await api(TESTER, "PUT", `/api/students/me/share-consents/${witCo.id}`, { granted: true })).status === 404);

    // ── identity sync (no OAuth identities on email users → nothing linked)
    const sync = await api(TESTER, "POST", "/api/students/me/identities/sync");
    check("identity sync runs (email-only user → nothing linked)", sync.status === 200 && Array.isArray(sync.body.data.linked), sync.body);

    // ── Phase 5: connectors, ownership, uploads, attestation
    const p5Sources = (await admin.from("sources").select("*").eq("student_id", testerId)).data ?? [];
    const p5SkillSnap = (await admin.from("student_skills").select("*").eq("student_id", testerId)).data ?? [];
    const p5HistBefore = new Set(((await admin.from("skill_state_history").select("id").eq("student_id", testerId)).data ?? []).map((h) => h.id));
    cleanup.push(async () => {
      await admin.from("removed_skills").delete().eq("student_id", testerId);
      await admin.from("student_skills").delete().eq("student_id", testerId);
      if (p5SkillSnap.length) await admin.from("student_skills").insert(p5SkillSnap, { defaultToNull: false });
      const h = ((await admin.from("skill_state_history").select("id").eq("student_id", testerId)).data ?? []).filter((x) => !p5HistBefore.has(x.id));
      if (h.length) await admin.from("skill_state_history").delete().in("id", h.map((x) => x.id));
    });
    const p5EvBefore = new Set(((await admin.from("evidence").select("id").eq("student_id", testerId)).data ?? []).map((e) => e.id));
    cleanup.push(async () => {
      const ev = (await admin.from("evidence").select("id, meta").eq("student_id", testerId)).data ?? [];
      const added = ev.filter((e) => !p5EvBefore.has(e.id));
      const paths = added.map((e) => e.meta?.storagePath).filter(Boolean);
      if (paths.length) await admin.storage.from("evidence").remove(paths);
      if (added.length) await admin.from("evidence").delete().in("id", added.map((e) => e.id));
      await admin.from("sources").delete().eq("student_id", testerId).not("id", "in", `(${p5Sources.map((s) => s.id).join(",") || "00000000-0000-0000-0000-000000000000"})`);
      if (p5Sources.length) await admin.from("sources").upsert(p5Sources, { onConflict: "id", defaultToNull: false });
      await admin.from("notifications").delete().eq("title", "Attestation requested").like("body", "%api-test upload%");
      await admin.from("notifications").delete().eq("user_id", testerId).like("body", "%api-test upload%");
    });
    // The tester borrows the hero's public handles (fixture-backed) for live connector checks; the snapshot restores its own.
    const cfSrc = env.HERO_CODEFORCES_HANDLE ? (await admin.from("sources").insert({ college_id: sieId, student_id: testerId, type: "codeforces",
      handle: env.HERO_CODEFORCES_HANDLE, consent_on: true, consent_granted_at: new Date().toISOString() }).select().single()).data : null;
    if (cfSrc) {
      await admin.from("sources").update({ consent_on: false }).eq("id", cfSrc.id);
      const refused = await api(TESTER, "POST", "/api/students/me/sources/codeforces/sync");
      check("consent off → sync refused (409)", refused.status === 409, refused.body);
      await admin.from("sources").update({ consent_on: true }).eq("id", cfSrc.id);
      const cf = await api(TESTER, "POST", "/api/students/me/sources/codeforces/sync");
      check("codeforces sync → 1 evidence row", cf.status === 200 && cf.body.data.evidence === 1, cf.body);
      const evList = await api(TESTER, "GET", "/api/students/me/evidence");
      check("GET my evidence lists codeforces with rating", evList.status === 200
        && evList.body.data.some((e: { type: string; meta: { rating?: number } }) => e.type === "codeforces" && typeof e.meta.rating === "number"), evList.body);
    } else console.log("SKIP codeforces sync checks: HERO_CODEFORCES_HANDLE not set");
    const claim = await api(TESTER, "POST", "/api/students/me/sources/leetcode/claim", { handle: "placify_test_handle" });
    check("claim returns a QSR code", claim.status === 200 && /^QSR-[A-Z0-9]{4}$/.test(claim.body.data.code ?? ""), claim.body);
    check("claim with a bad handle → 400",
      (await api(TESTER, "POST", "/api/students/me/sources/leetcode/claim", { handle: "bad handle!" })).status === 400);
    check("cron sync without secret → 401", (await api(null, "POST", "/api/cron/sync")).status === 401);

    const pdf = new Blob([Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n")], { type: "application/pdf" });
    const upForm = new FormData();
    upForm.set("file", pdf, "lab.pdf");
    upForm.set("title", "api-test upload: DBMS lab record");
    upForm.set("kind", "lab");
    upForm.set("claimed_skills", "sql,python");
    const upRes = await fetch(`${base}/api/students/me/evidence/upload`, { method: "POST", headers: { authorization: `Bearer ${await login(TESTER)}` }, body: upForm });
    const up = { status: upRes.status, body: await upRes.json() };
    check("upload → pending_attestation", up.status === 201 && up.body.data.status === "pending_attestation", up.body);
    const evId = up.body.data?.evidenceId as string;
    const badForm = new FormData();
    badForm.set("file", new Blob(["not a pdf"], { type: "application/pdf" }), "x.pdf");
    badForm.set("title", "x"); badForm.set("kind", "lab");
    const bad = await fetch(`${base}/api/students/me/evidence/upload`, { method: "POST", headers: { authorization: `Bearer ${await login(TESTER)}` }, body: badForm });
    check("upload with fake PDF bytes → 415", bad.status === 415);

    const coordList = await api("coord.cse@sie.demo", "GET", "/api/officer/attestations?status=pending");
    const item = coordList.body.data?.find((e: { id: string }) => e.id === evId);
    check("CSE coord sees the attestation with a signed URL", coordList.status === 200 && !!item?.fileUrl, coordList.body);
    const otherList = await api(COORD, "GET", "/api/officer/attestations?status=pending");
    const otherDecide = await api(COORD, "POST", `/api/officer/attestations/${evId}`, { decision: "accept" });
    check("dept_coord of another branch cannot see it", otherList.status === 200 && !otherList.body.data.some((e: { id: string }) => e.id === evId), otherList.body);
    check("dept_coord of another branch cannot decide it → 404", otherDecide.status === 404, otherDecide.body);
    check("officer@wit cannot see SIE attestations",
      !((await api("officer@wit.demo", "GET", "/api/officer/attestations")).body.data ?? []).some((e: { id: string }) => e.id === evId));
    check("student cannot list attestations → 403", (await api(TESTER, "GET", "/api/officer/attestations")).status === 403);
    const accept = await api("officer@sie.demo", "POST", `/api/officer/attestations/${evId}`, { decision: "accept", skills: ["sql"], note: "Lab record checked" });
    check("officer accepts → mentor evidence created", accept.status === 200 && !!accept.body.data.mentorEvidenceId, accept.body);
    const mentor = (await admin.from("evidence").select("type, meta").eq("id", accept.body.data?.mentorEvidenceId ?? "00000000-0000-0000-0000-000000000000").maybeSingle()).data;
    check("mentor evidence row links the upload", mentor?.type === "mentor" && mentor.meta.attests === evId && mentor.meta.skills.includes("sql"), mentor);
    check("second decision → 409", (await api("officer@sie.demo", "POST", `/api/officer/attestations/${evId}`, { decision: "reject" })).status === 409);
    // Achievements: only the HOD of the student's department decides; officers can see them.
    const achForm = new FormData();
    achForm.set("title", "api-test upload: chess winner");
    achForm.set("date", "2026-01-15");
    const achRes = await fetch(`${base}/api/students/me/achievements`, { method: "POST", headers: { authorization: `Bearer ${await login(TESTER)}` }, body: achForm });
    const achId = (await achRes.json()).data?.id as string;
    const decideAch = (email: string) => api(email, "POST", `/api/officer/attestations/${achId}`, { decision: "accept" });
    const told = (await admin.from("notifications").select("profiles(role, dept)").eq("link", `/attestations/${achId}`)).data as unknown as { profiles: { role: string; dept: string } }[] | null;
    check("achievement notifies only the student's HOD", achRes.status === 201 && !!told?.length && told.every((n) => n.profiles.role === "dept_coord" && n.profiles.dept === "CSE"), told);
    check("officer and college admin can't decide an achievement → 403", (await decideAch("officer@sie.demo")).status === 403 && (await decideAch("admin@sie.demo")).status === 403);
    check("HOD of another department can't decide it → 404", (await decideAch(COORD)).status === 404);
    const achOk = await decideAch("coord.cse@sie.demo");
    check("the department's HOD verifies it", achOk.status === 200 && achOk.body.data.status === "accepted", achOk.body);
    const sqlAfter = await api(TESTER, "GET", "/api/students/me/skills/sql");
    check("attested SQL is claimed, backed by the mentor (only a quiz verifies)", sqlAfter.status === 200 && sqlAfter.body.data.state === "claimed"
      && /mentor/.test(sqlAfter.body.data.explanation.summary), sqlAfter.body);

    // ── Phase 6: verification engine end-to-end on the tester (GitHub ownership simulated as linked)
    const ghSrc = p5Sources.find((x) => x.type === "github");
    if (ghSrc) {
      await admin.from("sources").update({ owner_verified: true, handle: env.HERO_GITHUB_USERNAME ?? ghSrc.handle }).eq("id", ghSrc.id);
      const gh = await api(TESTER, "POST", "/api/students/me/sources/github/sync");
      // skillsChanged may be 0: a re-seed keeps Rahul's live-verified sources, so his skills can already be up to date.
      check("github sync → repo evidence + recompute", gh.status === 200 && gh.body.data.evidence > 0 && typeof gh.body.data.skillsChanged === "number", gh.body);
      const mine = await api(TESTER, "GET", "/api/students/me/skills");
      const all = (mine.body.data?.groups ?? []).flatMap((g: { skills: unknown[] }) => g.skills) as { slug: string; state: string; explanation: { summary: string } }[];
      const py = all.find((k) => k.slug === "python");
      check("tester: Python from GitHub isn't verified without a quiz; plain-English summary", !!py && py.state !== "verified" && py.explanation.summary.length > 10, py ?? mine.body);
      check("skills grouped by category with counts", mine.body.data?.counts?.claimed > 0 && mine.body.data.groups.every((g: { category: string }) => !!g.category));
      const pyOne = await api(TESTER, "GET", "/api/students/me/skills/python");
      check("skill detail has history + evidence links", pyOne.status === 200 && pyOne.body.data.history.length > 0
        && pyOne.body.data.explanation.evidence.some((e: { url: string }) => e.url?.startsWith("https://github.com/")), pyOne.body);
      await admin.from("sources").update({ handle: ghSrc.handle }).eq("id", ghSrc.id); // back to the tester's own handle (Phase 11 fixtures)
    } else console.log("SKIP github verification checks: HERO_GITHUB_USERNAME not set");
    const claimSk = await api(TESTER, "POST", "/api/students/me/skills/claim", { slugs: ["figma"] });
    check("self-claim a skill", claimSk.status === 200 && claimSk.body.data.added.includes("figma"), claimSk.body);
    check("claim unknown slug → 400", (await api(TESTER, "POST", "/api/students/me/skills/claim", { slugs: ["basket-weaving"] })).status === 400);
    check("delete self-claimed skill", (await api(TESTER, "DELETE", "/api/students/me/skills/figma")).status === 200);
    check("remove an evidence-backed skill", (await api(TESTER, "DELETE", "/api/students/me/skills/python")).status === 200);
    check("remove it twice → 404", (await api(TESTER, "DELETE", "/api/students/me/skills/python")).status === 404);
    await api(TESTER, "POST", "/api/students/me/skills/claim", { slugs: ["figma"] }); // recomputes every skill
    check("a removed skill stays off after a recompute", (await api(TESTER, "GET", "/api/students/me/skills/python")).status === 404);
    await api(TESTER, "DELETE", "/api/students/me/skills/figma");
    await api(TESTER, "POST", "/api/students/me/skills/claim", { slugs: ["python"] });
    check("adding it again brings it back", (await api(TESTER, "GET", "/api/students/me/skills/python")).status === 200);
    const offSkills = await api("officer@sie.demo", "GET", `/api/officer/students/${testerId}/skills`);
    check("officer sees Rahul's skills with explanations", offSkills.status === 200 && offSkills.body.data.student.id === testerId
      && offSkills.body.data.groups.length > 0, offSkills.body);
    check("officer@wit cannot see Rahul's skills → 404", (await api("officer@wit.demo", "GET", `/api/officer/students/${testerId}/skills`)).status === 404);
    // ── Phase 7: gap, targets, priority skills, JD extraction, batch match
    const gap = await api("rahul@sie.demo", "GET", "/api/students/me/gap?role=backend");
    check("gap: matched/unproven/missing + explanation", gap.status === 200 && typeof gap.body.data.score === "number"
      && Array.isArray(gap.body.data.unproven) && Array.isArray(gap.body.data.missing) && /^Matches \d+ of \d+/.test(gap.body.data.explanation), gap.body);
    check("gap: unknown role → 400", (await api("rahul@sie.demo", "GET", "/api/students/me/gap?role=astronaut")).status === 400);
    const targets = await api("rahul@sie.demo", "GET", "/api/students/me/targets");
    const t0 = targets.body.data?.targets?.[0];
    check("targets: Frappe (upcoming backend drive) first, with gap list", targets.status === 200 && t0?.company.name === "Frappe"
      && Array.isArray(t0.match.missing) && targets.body.data.targets.length <= 8, targets.body.data?.targets?.map((t: { company: { name: string } }) => t.company.name));
    const prio = await api("rahul@sie.demo", "GET", "/api/students/me/priority-skills");
    check("priority skills ranked with reasons, none verified", prio.status === 200 && prio.body.data.items.length > 0
      && prio.body.data.items.every((i: { state: string; reason: string }) => i.state !== "verified" && i.reason.length > 0)
      && prio.body.data.items[0].priority >= prio.body.data.items[prio.body.data.items.length - 1].priority, prio.body);
    check("student cannot post JDs → 403", (await api("rahul@sie.demo", "POST", "/api/officer/jds", {})).status === 403);
    const nimbusJd = (await admin.from("drives").select("jd_id").eq("college_id", sieId).eq("title", "Frappe – Backend Developer").single()).data!;
    const t1 = Date.now();
    const bm = await api("officer@sie.demo", "GET", `/api/officer/jds/${nimbusJd.jd_id}/batch-match`);
    const ms = Date.now() - t1;
    check(`batch-match returns a CSE row (${ms} ms)`, bm.status === 200 && bm.body.data.groups.some((g: { branch: string }) => g.branch === "CSE")
      && bm.body.data.topStudents.length > 0 && bm.body.data.topStudents.length <= 50, bm.body.data?.groups);
    check("batch-match under 3 s", ms < 3000, ms);
    const coordBm = await api("coord.cse@sie.demo", "GET", `/api/officer/jds/${nimbusJd.jd_id}/batch-match`);
    check("dept_coord batch-match only sees CSE", coordBm.status === 200 && coordBm.body.data.groups.every((g: { branch: string }) => g.branch === "CSE"), coordBm.body.data?.groups);
    check("officer@wit batch-match on SIE JD → 404", (await api("officer@wit.demo", "GET", `/api/officer/jds/${nimbusJd.jd_id}/batch-match`)).status === 404);
    const jdText = "Frappe is hiring a Backend Developer (2027 batch). Must have: Java, Spring Boot, SQL and REST APIs. "
      + "Good to have: Docker, Redis and Kafka, plus exposure to Quantum Basket Weaving. Eligibility: B.E. Computer Engineering or IT, "
      + "minimum CGPA 7.0, no active backlogs. CTC 9.5 LPA, Pune. Rounds: online test, technical interview, HR interview.";
    const jdRes = await api("officer@sie.demo", "POST", "/api/officer/jds", { company_id: nimbus.id, role: "Backend Developer", text: jdText });
    if (jdRes.body.data?.jd?.id) cleanup.push(() => admin.from("jds").delete().eq("id", jdRes.body.data.jd.id));
    const ex = jdRes.body.data?.jd?.extracted;
    check("JD extraction (1 live LLM call): skills normalized + suggested rule", jdRes.status === 201
      && ex.skills.some((x: { slug: string; weight: number }) => x.slug === "java" && x.weight === 1)
      && ex.skills.some((x: { slug: string; weight: number }) => x.slug === "docker" && x.weight === 0.5)
      && jdRes.body.data.suggestedRule.all.some((c: { field: string }) => c.field === "cgpa"), jdRes.body);
    check("JD for another college's company → 404",
      (await api("officer@sie.demo", "POST", "/api/officer/jds", { company_id: witCo.id, role: "Backend Developer", text: jdText })).status === 404);
    // ── Test-only student for every mutating flow below (Phases 8–10). The demo hero is only read.
    const tStart = new Date().toISOString();
    const testerSkills = (await admin.from("student_skills").select("*").eq("student_id", testerId)).data ?? [];
    const testerEv = new Set(((await admin.from("evidence").select("id").eq("student_id", testerId)).data ?? []).map((e) => e.id));
    const testerStudent = (await admin.from("students").select("outcome, ctc_lpa").eq("id", testerId).single()).data!;
    cleanup.push(async () => {
      for (const table of ["appeals", "eligibility_decisions", "applications", "mock_attempts", "quiz_attempts", "skill_state_history"]) {
        await admin.from(table).delete().eq("student_id", testerId).gte("created_at", tStart);
      }
      const ev = ((await admin.from("evidence").select("id").eq("student_id", testerId)).data ?? []).filter((e) => !testerEv.has(e.id));
      if (ev.length) await admin.from("evidence").delete().in("id", ev.map((e) => e.id));
      await admin.from("student_skills").delete().eq("student_id", testerId);
      if (testerSkills.length) await admin.from("student_skills").insert(testerSkills, { defaultToNull: false });
      await admin.from("notifications").delete().eq("user_id", testerId).gte("created_at", tStart);
      await admin.from("students").update(testerStudent).eq("id", testerId);
    });
    // Read-only hero check (the mutating version runs on the tester below).
    const rahulOrb = (await api("rahul@sie.demo", "GET", "/api/students/me/drives")).body.data?.find((d: { title: string }) => d.title.startsWith("ZS Associates"));
    check("Rahul ineligible for ZS Associates: \"CGPA 7.4 < 7.5 (rule v2)\", no appeal", rahulOrb?.decision?.eligible === false
      && rahulOrb.decision.reasons.some((r: string) => r.includes("7.4 < 7.5")) && rahulOrb.decision.appeal === null, rahulOrb?.decision);

    // ── Phase 8/9 run on "[TEST]" copies of the seeded Frappe / ZS Associates drives (same company, JD and rules), never the real ones.
    const realDrive = async (title: string) => (await admin.from("drives").select("id, company_id, jd_id").eq("college_id", sieId).eq("title", title).single()).data!;
    const [nimbusReal, orbitlyReal] = await Promise.all([realDrive("Frappe – Backend Developer"), realDrive("ZS Associates – Software Development Engineer")]);
    const b27 = { field: "batch", op: "==", value: 2027 };
    const cseIt = { field: "branch", op: "in", value: ["CSE", "IT"] };
    const noBacklogs = { field: "active_backlogs", op: "==", value: 0 };
    /** Draft via the API → rule versions → published without the publish fan-out (no student notifications) → evaluated. */
    const testDrive = async (title: string, src: { company_id: string; jd_id: string }, rules: unknown[][]) => {
      const d = await api("officer@sie.demo", "POST", "/api/officer/drives", { company_id: src.company_id, jd_id: src.jd_id, title,
        drive_date: new Date(Date.now() + 21 * 86400_000).toISOString(), rounds: [{ name: "Online test", type: "aptitude" }, { name: "Tech interview", type: "interview" }] });
      if (!d.body.data?.id) throw new Error(`create ${title}: ${JSON.stringify(d.body)}`);
      for (const all of rules) await api("officer@sie.demo", "POST", `/api/officer/drives/${d.body.data.id}/rules`, { rule: { all } });
      await admin.from("drives").update({ status: "published" }).eq("id", d.body.data.id);
      await api("officer@sie.demo", "POST", `/api/officer/drives/${d.body.data.id}/evaluate`);
      return { id: d.body.data.id as string, title };
    };
    const nimbusDrive = await testDrive("[TEST] Backend Developer", nimbusReal,
      [[{ field: "cgpa", op: ">=", value: 7 }, noBacklogs, { field: "branch", op: "in", value: ["CSE", "IT", "DS"] }, b27]]);
    const orbitlyDrive = await testDrive("[TEST] Software Development Engineer", orbitlyReal,
      [[{ field: "cgpa", op: ">=", value: 8 }, noBacklogs, cseIt, b27], [{ field: "cgpa", op: ">=", value: 7.5 }, noBacklogs, cseIt, b27]]);
    // Two other eligible applicants (never the hero), so the shortlist edit has someone to leave out.
    const others = ((await admin.from("eligibility_decisions").select("student_id").eq("drive_id", nimbusDrive.id).eq("eligible", true)
      .not("student_id", "in", `(${rahulId},${testerId})`).limit(2)).data ?? []).map((d) => d.student_id as string);
    await admin.from("applications").insert(others.map((id) => ({ college_id: sieId, student_id: id, drive_id: nimbusDrive.id, stage: "applied" })));
    const nimbusRecruiter = (await admin.from("profiles").select("id").eq("email", "recruiter@nimbus.demo").single()).data!.id;
    await admin.from("recruiter_access").insert({ college_id: sieId, recruiter_id: nimbusRecruiter, drive_id: nimbusDrive.id, approved_by: null, approved_at: new Date().toISOString() });
    const p9Start = new Date().toISOString();
    const testerRow = (await admin.from("students").select("outcome, ctc_lpa").eq("id", testerId).single()).data!;
    const testDrives: string[] = [];
    cleanup.push(async () => {
      // "[TEST]" drives (and their applications, offers, rules, decisions, access) are dropped by the teardown.
      await admin.from("students").update(testerRow).eq("id", testerId);
      await admin.from("approvals").delete().in("type", ["shortlist", "fairness_review"]).gte("created_at", p9Start);
      await admin.from("notifications").delete().gte("created_at", p9Start).eq("title", "Approval needed: fairness review");
      for (const id of testDrives) {
        await admin.from("drives").update({ active_rule_id: null }).eq("id", id);
        await admin.from("eligibility_decisions").delete().eq("drive_id", id);
        await admin.from("eligibility_rules").delete().eq("drive_id", id);
        await admin.from("drives").delete().eq("id", id);
      }
      await admin.from("notifications").delete().gte("created_at", p9Start).in("title", ["Approval needed: shortlist", "You're shortlisted", "You've moved to the interview round",
        "You have an offer!", "Offer accepted", "New drive open for you"]);
    });
    const blocked = await api(TESTER, "POST", `/api/students/me/drives/${orbitlyDrive.id}/apply`);
    check("apply blocked when ineligible (403 + reasons)", blocked.status === 403 && JSON.stringify(blocked.body.error).includes("7.4 < 7.5"), blocked.body);
    const applied = await api(TESTER, "POST", `/api/students/me/drives/${nimbusDrive.id}/apply`);
    check("apply works when eligible", applied.status === 201 && applied.body.data.stage === "applied", applied.body);
    check("apply twice → 409", (await api(TESTER, "POST", `/api/students/me/drives/${nimbusDrive.id}/apply`)).status === 409);
    check("withdraw → withdrawn", (await api(TESTER, "POST", `/api/students/me/drives/${nimbusDrive.id}/withdraw`)).body.data?.stage === "withdrawn");
    check("re-apply after withdraw → applied", (await api(TESTER, "POST", `/api/students/me/drives/${nimbusDrive.id}/apply`)).body.data?.stage === "applied");
    const testerApp = (await admin.from("applications").select("id, stage_history").eq("drive_id", nimbusDrive.id).eq("student_id", testerId).single()).data!;
    check("stage_history records applied → withdrawn → applied", testerApp.stage_history.map((h: { stage: string }) => h.stage).join() === "applied,withdrawn,applied"
      && testerApp.stage_history.every((h: { by: string | null }) => h.by === testerId), testerApp.stage_history);
    check("student cannot propose shortlists → 403", (await api(TESTER, "POST", `/api/officer/drives/${nimbusDrive.id}/propose-shortlist`, {})).status === 403);
    const slProposal = await api("officer@sie.demo", "POST", `/api/officer/drives/${nimbusDrive.id}/propose-shortlist`, {});
    const proposed = (slProposal.body.data?.approval?.payload?.students ?? []) as { id: string; name: string; score: number; reasons: string[] }[];
    check("propose-shortlist → pending approval, ranked with reasons", slProposal.status === 201 && slProposal.body.data.approval.status === "pending"
      && proposed.length === slProposal.body.data.applicants && proposed.every((s) => s.reasons.length > 0 && /^Matches \d+ of/.test(s.reasons[0]))
      && proposed.every((s, i) => i === 0 || proposed[i - 1].score >= s.score) && slProposal.body.data.approval.payload.method.includes("no hidden factors"),
      slProposal.body.data && { ...slProposal.body.data, approval: { ...slProposal.body.data.approval, payload: { ...slProposal.body.data.approval.payload, students: proposed.length } } });
    const other = proposed.find((s) => s.id !== testerId)!;
    const approve = await api("officer@sie.demo", "POST", `/api/approvals/${slProposal.body.data?.approval?.id}/decide`,
      { decision: "approved", note: "Edited list", payloadOverride: { students: [{ id: testerId }, { id: other?.id }] } });
    check("approve with edited list → executor shortlists exactly those 2", approve.status === 200 && approve.body.data.executed && approve.body.data.result.shortlisted === 2, approve.body);
    const stagesNow = (await admin.from("applications").select("student_id, stage").eq("drive_id", nimbusDrive.id)).data ?? [];
    const shortlistedNow = stagesNow.filter((a) => a.stage === "shortlisted").map((a) => a.student_id).sort();
    check("only the edited students are shortlisted; the rest stay applied", shortlistedNow.join() === [testerId, other?.id].sort().join()
      && stagesNow.filter((a) => a.stage === "applied").length === proposed.length - 2, { shortlistedNow, applied: stagesNow.filter((a) => a.stage === "applied").length });
    const storedOverride = (await admin.from("approvals").select("payload_override").eq("id", slProposal.body.data?.approval?.id).single()).data;
    check("officer edit stored with the decision", (storedOverride?.payload_override as { students: unknown[] } | null)?.students.length === 2, storedOverride);
    const staged = await api("officer@sie.demo", "POST", `/api/officer/drives/${nimbusDrive.id}/stage`, { application_ids: [testerApp.id], stage: "interview" });
    check("officer moves tester to interview", staged.status === 200 && staged.body.data.updated === 1, staged.body);
    const fb = await api("recruiter@nimbus.demo", "POST", `/api/recruiter/applications/${testerApp.id}/feedback`, { round: "Technical interview", rating: 4, comment: "Solid SQL" });
    check("recruiter feedback on own drive → 201", fb.status === 201 && fb.body.data.rating === 4, fb.body);
    const orbApp = (await admin.from("applications").select("id").eq("drive_id", orbitlyReal.id).limit(1).maybeSingle()).data;
    if (orbApp) check("recruiter feedback on another drive → 404", (await api("recruiter@nimbus.demo", "POST", `/api/recruiter/applications/${orbApp.id}/feedback`, { round: "HR", rating: 3 })).status === 404);
    check("student cannot post recruiter feedback → 403", (await api(TESTER, "POST", `/api/recruiter/applications/${testerApp.id}/feedback`, { round: "HR", rating: 3 })).status === 403);
    const offer = await api("officer@sie.demo", "POST", `/api/officer/applications/${testerApp.id}/offer`, { ctc_lpa: 9.5 });
    check("offer recorded → stage offer", offer.status === 201, offer.body);
    const tMail = (await admin.from("outbox").select("template, status, subject, html").eq("to_email", TESTER).gte("created_at", snapshot.startedAt)).data ?? [];
    const tpl = (n: string) => tMail.find((m) => m.template === n);
    check("16C: shortlist, round move and offer also mail the student (outbox; demo domain → skipped, never delivered)",
      ["shortlist", "reminder", "offer"].every((n) => tpl(n)?.status === "skipped") && tpl("offer")!.html.includes("9.5") && /\[TEST\]/.test(tpl("shortlist")!.subject),
      tMail.map((m) => [m.template, m.status, m.subject]));
    check("16C: the mails are audited (mail_queued, no addresses in the payload)", ((await admin.from("audit_log").select("payload").eq("action", "mail_queued")
      .gte("created_at", snapshot.startedAt)).data ?? []).filter((a) => !JSON.stringify(a.payload).includes("@")).length >= 3);
    check("second offer on same application → 409", (await api("officer@sie.demo", "POST", `/api/officer/applications/${testerApp.id}/offer`, { ctc_lpa: 10 })).status === 409);
    const myOffer = (await api(TESTER, "GET", "/api/students/me/drives")).body.data?.find((d: { id: string }) => d.id === nimbusDrive.id)?.application;
    check("/drives shows the application at 'offer' with the offer", myOffer?.stage === "offer" && myOffer.offer?.id === offer.body.data?.id, myOffer);
    check("officer@wit cannot see the offer's student → other student can't respond (404)",
      (await api("student1@sie.demo", "POST", `/api/students/me/offers/${offer.body.data?.id}/respond`, { accept: true })).status === 404);
    const acc = await api(TESTER, "POST", `/api/students/me/offers/${offer.body.data?.id}/respond`, { accept: true });
    const placed = (await admin.from("students").select("outcome, ctc_lpa").eq("id", testerId).single()).data;
    check("tester accepts → outcome placed, ctc 9.5", acc.status === 200 && placed?.outcome === "placed" && Number(placed.ctc_lpa) === 9.5, { acc: acc.body, placed });
    check("respond twice → 409", (await api(TESTER, "POST", `/api/students/me/offers/${offer.body.data?.id}/respond`, { accept: false })).status === 409);
    // Drive lifecycle: draft → rule → publish (notifies eligible) → complete
    const nimbusCo = (await admin.from("drives").select("company_id, jd_id").eq("id", nimbusDrive.id).single()).data!;
    const created = await api("officer@sie.demo", "POST", "/api/officer/drives", { company_id: nimbusCo.company_id, jd_id: nimbusCo.jd_id, title: "[TEST] lifecycle drive",
      drive_date: new Date(Date.now() + 30 * 86400_000).toISOString(), rounds: [{ name: "Online test", type: "aptitude" }, { name: "Tech interview", type: "interview" }] });
    if (created.body.data?.id) testDrives.push(created.body.data.id);
    const td = created.body.data?.id as string;
    check("create drive → draft", created.status === 201 && created.body.data.status === "draft", created.body);
    check("PATCH drive title", (await api("officer@sie.demo", "PATCH", `/api/officer/drives/${td}`, { title: "[TEST] lifecycle drive (edited)" })).body.data?.title === "[TEST] lifecycle drive (edited)");
    check("publish without a rule → 409", (await api("officer@sie.demo", "POST", `/api/officer/drives/${td}/publish`)).status === 409);
    await api("officer@sie.demo", "POST", `/api/officer/drives/${td}/rules`, { rule: { all: [{ field: "batch", op: "==", value: 2027 }, { field: "cgpa", op: ">=", value: 8.5 }] } });
    const pub = await api("officer@sie.demo", "POST", `/api/officer/drives/${td}/publish`);
    check("publish → evaluates + notifies eligible students", pub.status === 200 && pub.body.data.notified > 0 && pub.body.data.notified === pub.body.data.evaluation?.eligible, pub.body);
    check("complete drive", (await api("officer@sie.demo", "POST", `/api/officer/drives/${td}/complete`)).body.data?.status === "completed");
    check("apply to a completed drive → 409", (await api(TESTER, "POST", `/api/students/me/drives/${td}/apply`)).status === 409);
    check("officer@wit cannot publish SIE drive → 404", (await api("officer@wit.demo", "POST", `/api/officer/drives/${td}/publish`)).status === 404);

    // ── Phase 8: eligibility rules, decisions, appeals, re-evaluation
    const orbitly = (await admin.from("drives").select("id, active_rule_id").eq("id", orbitlyDrive.id).single()).data!;
    const p8Start = new Date().toISOString();
    cleanup.push(async () => {
      await admin.from("drives").update({ active_rule_id: orbitly.active_rule_id }).eq("id", orbitly.id);
      await admin.from("appeals").delete().gte("created_at", p8Start); // explicit: appeals reference the seeded decision, so nothing cascades
      await admin.from("eligibility_decisions").delete().eq("drive_id", orbitly.id).gte("created_at", p8Start);
      await admin.from("eligibility_rules").delete().eq("drive_id", orbitly.id).gte("created_at", p8Start);
      await admin.from("notifications").delete().gte("created_at", p8Start).in("title", ["New eligibility appeal", "Appeal approved", "You are now eligible", "You're now eligible"]);
    });
    const myDrives = await api(TESTER, "GET", "/api/students/me/drives");
    const orb = myDrives.body.data?.find((d: { id: string }) => d.id === orbitly.id);
    check("tester ineligible for ZS Associates: \"CGPA 7.4 < 7.5 (rule v2)\"", myDrives.status === 200 && orb?.decision?.eligible === false
      && orb.decision.ruleVersion === 2 && orb.decision.reasons.some((r: string) => r.includes("7.4 < 7.5")), orb ?? myDrives.body);
    const v2DecisionId = orb?.decision?.id as string;
    const appeal = await api(TESTER, "POST", "/api/students/me/appeals", { decision_id: v2DecisionId, reason: "My CGPA is 7.4, just below 7.5; I have verified SQL and Python projects." });
    check("appeal filed", appeal.status === 201 && appeal.body.data.status === "pending", appeal.body);
    check("second open appeal on the same decision → 409", (await api(TESTER, "POST", "/api/students/me/appeals",
      { decision_id: v2DecisionId, reason: "Please reconsider my application again." })).status === 409);
    const nimbusDec = myDrives.body.data?.find((d: { title: string }) => d.title === "Frappe – Backend Developer")?.decision;
    check("appeal on an eligible decision → 409", (await api(TESTER, "POST", "/api/students/me/appeals",
      { decision_id: nimbusDec?.id, reason: "This should not be allowed at all." })).status === 409);
    const pendingAppeals = await api("officer@sie.demo", "GET", "/api/officer/appeals?status=pending");
    check("officer sees the pending appeal with its reasons", pendingAppeals.status === 200 && pendingAppeals.body.data.some((a: { id: string; decision: { reasons: string[] } }) =>
      a.id === appeal.body.data?.id && a.decision.reasons.some((r) => r.includes("7.4 < 7.5"))), pendingAppeals.body);
    check("officer@wit cannot resolve SIE appeal → 404", (await api("officer@wit.demo", "POST", `/api/officer/appeals/${appeal.body.data?.id}/resolve`, { decision: "approved" })).status === 404);
    check("student cannot resolve appeals → 403", (await api(TESTER, "POST", `/api/officer/appeals/${appeal.body.data?.id}/resolve`, { decision: "approved" })).status === 403);
    const resolved = await api("officer@sie.demo", "POST", `/api/officer/appeals/${appeal.body.data?.id}/resolve`, { decision: "approved", comment: "Strong verified projects" });
    check("officer approves appeal → override decision", resolved.status === 200 && !!resolved.body.data.overrideDecisionId, resolved.body);
    const afterAppeal = (await api(TESTER, "GET", "/api/students/me/drives")).body.data?.find((d: { id: string }) => d.id === orbitly.id);
    check("/drives shows ZS Associates eligible via override (rule v2)", afterAppeal?.decision?.eligible === true && afterAppeal.decision.viaOverride
      && afterAppeal.decision.ruleVersion === 2, afterAppeal);
    check("/drives returns the LATEST decision: override id, comment, appeal approved", afterAppeal?.decision?.id === resolved.body.data?.overrideDecisionId
      && afterAppeal.decision.overrideComment === "Strong verified projects" && afterAppeal.decision.appeal?.status === "approved", afterAppeal?.decision);
    const applyAfterAppeal = await api(TESTER, "POST", `/api/students/me/drives/${orbitly.id}/apply`);
    check("apply uses the latest decision: allowed after an approved appeal", applyAfterAppeal.status === 201, applyAfterAppeal.body);
    check("resolving twice → 409", (await api("officer@sie.demo", "POST", `/api/officer/appeals/${appeal.body.data?.id}/resolve`, { decision: "rejected" })).status === 409);
    const testerNote = (await admin.from("notifications").select("id").eq("user_id", testerId).eq("title", "Appeal approved").gte("created_at", p8Start)).data ?? [];
    check("student notified of the approved appeal", testerNote.length === 1);

    // Eligibility exception proposed by the agent → officer approves → override decision + student notified (like an appeal).
    await admin.from("eligibility_decisions").insert({ college_id: sieId, student_id: testerId, drive_id: orbitly.id, rule_id: orbitly.active_rule_id,
      rule_version: 2, eligible: false, failed_clauses: [], inputs: { trigger: "test-override" } });
    const exc = await proposeAction({ collegeId: sieId, type: "eligibility_override", payload: { student_id: testerId, drive_id: orbitly.id, reason: "test" }, proposedBy: "test-api" });
    cleanup.push(() => admin.from("notifications").delete().eq("link", `/approvals/${exc.id}`));
    cleanup.push(() => admin.from("approvals").delete().eq("id", exc.id));
    const excDecided = await api("officer@sie.demo", "POST", `/api/approvals/${exc.id}/decide`, { decision: "approved", note: "Test exception" });
    const excLatest = (await admin.from("eligibility_decisions").select("eligible, inputs").eq("student_id", testerId).eq("drive_id", orbitly.id)
      .order("created_at", { ascending: false }).limit(1).single()).data;
    const excNote = (await admin.from("notifications").select("id").eq("user_id", testerId).eq("title", "You're now eligible").gte("created_at", p8Start)).data ?? [];
    check("approving an eligibility exception → eligible via override, student notified", excDecided.status === 200 && excDecided.body.data.executed === true
      && excLatest?.eligible === true && excLatest.inputs?.override?.approval_id === exc.id && excNote.length === 1, { decided: excDecided.body, excLatest, notes: excNote.length });

    check("invalid rule → 400", (await api("officer@sie.demo", "POST", `/api/officer/drives/${orbitly.id}/rules`, { rule: { all: [{ field: "cgpa", op: ">=", value: "7" }] } })).status === 400);
    const v3 = await api("officer@sie.demo", "POST", `/api/officer/drives/${orbitly.id}/rules`, { rule: { all: [
      { field: "cgpa", op: ">=", value: 7 }, { field: "active_backlogs", op: "==", value: 0 }, { field: "batch", op: "==", value: 2027 },
      { any: [{ field: "branch", op: "in", value: ["CSE", "IT"] }, { skill: "docker", state: "verified" }] }, { skill: "sql", state: "verified" }] } });
    check("rule v3 created and active", v3.status === 201 && v3.body.data.rule.version === 3, v3.body);
    const versions = await api("coord.cse@sie.demo", "GET", `/api/officer/drives/${orbitly.id}/rules`);
    check("rules list: 3 versions, v3 active", versions.status === 200 && versions.body.data.versions.length === 3 && versions.body.data.versions[0].active, versions.body);
    // Skill change → single-student re-evaluation for published drives whose rule has skill clauses.
    await api(TESTER, "POST", "/api/students/me/skills/claim", { slugs: ["figma"] });
    const reev = (await admin.from("eligibility_decisions").select("rule_version, eligible, inputs").eq("student_id", testerId).eq("drive_id", orbitly.id)
      .order("created_at", { ascending: false }).limit(1).single()).data;
    check("skill change re-evaluates tester under v3", reev?.rule_version === 3 && reev.inputs?.trigger === "skills_changed", reev);
    await api(TESTER, "DELETE", "/api/students/me/skills/figma");
    const t8 = Date.now();
    const ev = await api("officer@sie.demo", "POST", `/api/officer/drives/${orbitly.id}/evaluate`);
    const ms8 = Date.now() - t8;
    check(`evaluate v3: counts + diff vs v2 (${ms8} ms, ${ev.body.data?.evaluated} students)`, ev.status === 200 && ev.body.data.ruleVersion === 3
      && ev.body.data.previousVersion === 2 && ev.body.data.gained.length > 0 && ev.body.data.evaluated >= 100, ev.body.data && { ...ev.body.data, gained: ev.body.data.gained.length, lost: ev.body.data.lost.length });
    check("evaluate under 5 s", ms8 < 5000, ms8);
    const oldDec = (await admin.from("eligibility_decisions").select("rule_version, rule_id").eq("id", v2DecisionId).single()).data;
    check("old decision still references v2", oldDec?.rule_version === 2 && oldDec.rule_id === orbitly.active_rule_id, oldDec);
    check("dept_coord cannot create rules → 403", (await api(COORD, "POST", `/api/officer/drives/${orbitly.id}/rules`, { rule: { all: [{ field: "cgpa", op: ">=", value: 6 }] } })).status === 403);
    check("officer@wit evaluate SIE drive → 404", (await api("officer@wit.demo", "POST", `/api/officer/drives/${orbitly.id}/evaluate`)).status === 404);
    // ── Phase 11: learning path (Rahul read-only; the project task runs on the tester with fixture repos)
    const p11Start = new Date().toISOString();
    cleanup.push(() => admin.from("learning_paths").delete().eq("student_id", testerId).gte("created_at", p11Start)); // tasks cascade
    const rPath = await api("rahul@sie.demo", "GET", "/api/students/me/path?role=backend");
    const rDocker = rPath.body.data?.graph?.nodes?.find((x: { id: string }) => x.id === "skill:docker");
    const rDockerProject = rPath.body.data?.graph?.nodes?.find((x: { type: string; data: { kind: string; brief?: { detect: { files?: string[] } } } }) =>
      x.type === "task" && x.data.kind === "project" && x.data.brief?.detect.files?.includes("Dockerfile"));
    check("Rahul's path: Docker node (claimed) with a Dockerfile project task", rPath.status === 200 && rDocker?.data.skillState === "claimed" && !!rDockerProject
      && rPath.body.data.graph.edges.some((e: { source: string; target: string }) => e.source === "skill:docker" && e.target === rDockerProject?.id), rPath.body.data?.graph?.nodes?.map((x: { id: string }) => x.id));
    check("path graph ends with a mock retake milestone", rPath.body.data?.graph?.nodes?.some((x: { type: string; data: { kind: string } }) => x.type === "milestone" && x.data.kind === "retest"));
    check("path resources only from resources.json (no invented URLs)", (rPath.body.data?.tasks ?? []).every((t: { resource_url: string | null }) =>
      !t.resource_url || /^https:\/\//.test(t.resource_url)));
    // A completed mock weak on Docker drives the path (removed by the tester cleanup: created after tStart).
    await admin.from("mock_attempts").insert({ college_id: sieId, student_id: testerId, role: "devops-cloud", status: "completed", weak_topics: ["docker"],
      started_at: new Date(Date.now() - 3600_000).toISOString(), completed_at: new Date().toISOString(), report: { source: "test-api" } });
    const tPath = await api(TESTER, "POST", "/api/students/me/path/regenerate?role=devops-cloud");
    const tTasks = (tPath.body.data?.tasks ?? []) as { id: string; kind: string; title: string }[];
    const dockerTask = tPath.body.data?.graph?.nodes?.find((x: { type: string; data: { kind: string; brief?: { detect: { files?: string[] } } } }) =>
      x.type === "task" && x.data.kind === "project" && x.data.brief?.detect.files?.includes("Dockerfile"))?.data.taskId as string | undefined;
    check("tester regenerates a devops path with a Docker project task", tPath.status === 201 && !!dockerTask, tTasks.map((t) => t.title));
    const study = tTasks.find((t) => t.kind === "study")!;
    const studyDone = await api(TESTER, "POST", `/api/students/me/path/tasks/${study?.id}/complete`, {});
    check("study task self-marked; response says it doesn't verify", studyDone.status === 200 && /don't verify/.test(studyDone.body.data.note), studyDone.body);
    check("another student can't complete it → 404", (await api("student1@sie.demo", "POST", `/api/students/me/path/tasks/${dockerTask}/complete`, { repo_url: "https://github.com/x/y" })).status === 404);
    check("project without repo_url → 400", (await api(TESTER, "POST", `/api/students/me/path/tasks/${dockerTask}/complete`, {})).status === 400);
    check("project repo of someone else's account → 403", (await api(TESTER, "POST", `/api/students/me/path/tasks/${dockerTask}/complete`,
      { repo_url: "https://github.com/torvalds/linux" })).status === 403);
    const noDocker = await api(TESTER, "POST", `/api/students/me/path/tasks/${dockerTask}/complete`, { repo_url: "https://github.com/apiteststudent36/no-docker" });
    check("project repo without a Dockerfile → 422 'No Dockerfile found'", noDocker.status === 422 && noDocker.body.error?.message === "No Dockerfile found", noDocker.body);
    const withDocker = await api(TESTER, "POST", `/api/students/me/path/tasks/${dockerTask}/complete`, { repo_url: "https://github.com/apiteststudent36/docker-demo" });
    check("project repo with a Dockerfile (fixture) → task done, new evidence, Docker node waits for the quiz", withDocker.status === 200 && withDocker.body.data.task.status === "done"
      && !!withDocker.body.data.evidenceId && withDocker.body.data.node?.status !== "verified", withDocker.body);
    check("Docker claimed, backed by the repo", (await api(TESTER, "GET", "/api/students/me/skills/docker")).body.data?.state === "claimed");
    check("completing it twice → 409", (await api(TESTER, "POST", `/api/students/me/path/tasks/${dockerTask}/complete`, { repo_url: "https://github.com/apiteststudent36/docker-demo" })).status === 409);
    const pSum = await api("officer@sie.demo", "GET", "/api/officer/paths/summary?batch=2027");
    check("officer path summary: distribution + stuck skills", pSum.status === 200 && pSum.body.data.withPath > 0 && pSum.body.data.stuckSkills.length > 0, pSum.body);
    check("student can't read path summary → 403", (await api(TESTER, "GET", "/api/officer/paths/summary")).status === 403);

    // ── Phase 12: risk agent (one approval; only the tester is approved + notified)
    const p12Start = new Date().toISOString();
    const testerMentor = (await admin.from("students").select("mentor_id").eq("id", testerId).single()).data!.mentor_id;
    cleanup.push(async () => {
      await admin.from("risk_scores").delete().eq("college_id", sieId).gte("created_at", p12Start);
      await admin.from("approvals").delete().eq("type", "risk_flag").gte("created_at", p12Start);
      await admin.from("notifications").delete().gte("created_at", p12Start).in("title", ["Approval needed: risk flag",
        "A few steps to strengthen your placement chances", "A mentor has been assigned to you"]);
      await admin.from("students").update({ mentor_id: testerMentor }).eq("id", testerId);
    });
    await admin.from("students").update({ outcome: null, ctc_lpa: null }).eq("id", testerId); // Phase 9 placed the tester; unplaced students only are scored
    check("student cannot run the risk agent → 403", (await api(TESTER, "POST", "/api/officer/risk/run", { batch: 2027 })).status === 403);
    const t12 = Date.now();
    const riskRun = await api("officer@sie.demo", "POST", "/api/officer/risk/run", { batch: 2027 });
    const riskApproval = riskRun.body.data?.approval;
    check(`risk run → ONE pending risk_flag approval with forecast + reasons (${Date.now() - t12} ms)`, riskRun.status === 201 && riskApproval?.type === "risk_flag"
      && riskApproval.status === "pending" && riskApproval.payload.forecast > 0 && riskApproval.payload.interval[0] <= riskApproval.payload.forecast
      && riskApproval.payload.highRisk.every((h: { reasons: string[] }) => h.reasons.length > 0 && h.reasons.length <= 3)
      && /synthetic/.test(riskApproval.payload.note), riskRun.body.data && { ...riskRun.body.data, approval: riskApproval?.payload && { ...riskApproval.payload, highRisk: riskApproval.payload.highRisk.length } });
    check("risk reasons never say 'failing'", !/fail/i.test(JSON.stringify(riskApproval?.payload?.highRisk ?? [])));
    const pendingRisk = ((await api("officer@sie.demo", "GET", "/api/approvals?status=pending")).body.data ?? []).filter((a: { type: string; created_at: string }) => a.type === "risk_flag" && a.created_at >= p12Start);
    check("exactly one risk_flag approval per run", pendingRisk.length === 1, pendingRisk.length);
    const testerDb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
      { global: { headers: { Authorization: `Bearer ${await login(TESTER)}` }, fetch: resilientFetch }, auth: { persistSession: false } });
    const ownBefore = await testerDb.from("risk_scores").select("id");
    const storedTester = (await admin.from("risk_scores").select("id").eq("student_id", testerId).gte("created_at", p12Start)).data ?? [];
    check("RLS: student can't see their score before officer approval", !ownBefore.error && ownBefore.data?.length === 0 && storedTester.length === 1, { rls: ownBefore.data, stored: storedTester.length });
    const riskList = await api("officer@sie.demo", "GET", "/api/officer/risk?batch=2027");
    check("officer risk list: forecast + bands + model version", riskList.status === 200 && riskList.body.data.students.length === riskRun.body.data?.scored
      && riskList.body.data.model.version === riskApproval?.payload?.model_version, riskList.body.data && { ...riskList.body.data, students: riskList.body.data.students.length });
    const riskModelRes = await api("coord.cse@sie.demo", "GET", "/api/officer/risk/model");
    check("model card: AUC > 0.7 + synthetic-data note", riskModelRes.status === 200 && riskModelRes.body.data.metrics.auc > 0.7
      && riskModelRes.body.data.note.includes("synthetic demo data"), riskModelRes.body.data?.metrics);
    const riskDecide = await api("officer@sie.demo", "POST", `/api/approvals/${riskApproval?.id}/decide`,
      { decision: "approved", note: "Reviewed; flag only the tester", payloadOverride: { highRisk: [{ student_id: testerId }] } });
    check("approve with edited list → only that student notified", riskDecide.status === 200 && riskDecide.body.data.result?.notified === 1, riskDecide.body);
    const ownAfter = await testerDb.from("risk_scores").select("prob_placed, band, reasons, notified_at");
    check("RLS: after approval the student sees their own score", ownAfter.data?.length === 1 && !!ownAfter.data[0].notified_at, ownAfter);
    const riskNote = (await admin.from("notifications").select("body").eq("user_id", testerId).eq("title", "A few steps to strengthen your placement chances").gte("created_at", p12Start)).data ?? [];
    check("student got a gentle notification (no 'failing')", riskNote.length === 1 && !/fail/i.test(riskNote[0].body), riskNote);
    const othersNotified = (await admin.from("risk_scores").select("id", { count: "exact", head: true }).eq("college_id", sieId).gte("created_at", p12Start).not("notified_at", "is", null)).count;
    check("nobody else was stamped as notified", othersNotified === 1, othersNotified);
    const coordId = coordTestId;
    check("assign mentor (staff of same college)", (await api("officer@sie.demo", "POST", `/api/officer/students/${testerId}/mentor`, { mentor_id: coordId })).body.data?.mentor_id === coordId);
    const witOfficer = (await admin.from("profiles").select("id").eq("email", "officer@wit.demo").single()).data!.id;
    check("mentor from another college → 400", (await api("officer@sie.demo", "POST", `/api/officer/students/${testerId}/mentor`, { mentor_id: witOfficer })).status === 400);
    check("officer@wit can't assign SIE student's mentor → 404", (await api("officer@wit.demo", "POST", `/api/officer/students/${testerId}/mentor`, { mentor_id: witOfficer })).status === 404);

    // ── Phase 13: industry skill-gap agent + workshops
    const p13Start = new Date().toISOString();
    cleanup.push(async () => {
      await admin.from("notifications").delete().like("title", "Skill gap:%").gte("created_at", p13Start);
      await admin.from("notifications").delete().like("title", "Workshop:%").gte("created_at", p13Start);
      await admin.from("workshops").delete().eq("college_id", sieId).gte("created_at", p13Start);
    });
    check("student cannot scan the market → 403", (await api(TESTER, "POST", "/api/officer/market/scan", { batch: 2027 })).status === 403);
    const mScan = await api("officer@sie.demo", "POST", "/api/officer/market/scan", { batch: 2027 });
    const mDocker = mScan.body.data?.skills?.find((x: { skill: string }) => x.skill === "docker");
    check("scan: Docker gap ≥ 25 pts and rising on seed data", mScan.status === 200 && mDocker?.gap >= 25 && mDocker.rising === true
      && mDocker.studentsAffected > 0, mDocker ?? mScan.body);
    check("scan: sorted by criticality, workshop suggestions with reasons", mScan.body.data?.skills.every((x: { criticality: number }, i: number, a: { criticality: number }[]) => i === 0 || a[i - 1].criticality >= x.criticality)
      && mScan.body.data.workshops.length > 0 && mScan.body.data.workshops.every((w: { reason: string }) => /gap/.test(w.reason)), mScan.body.data?.workshops);
    // A scan made from the UI earlier this week already alerted (deduped for 7 days), so look back a week, not just this run.
    const gapNotes = (await admin.from("notifications").select("title").eq("college_id", sieId).like("title", "Skill gap: Docker%")
      .gte("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString())).data ?? [];
    check("officers alerted for Docker (this run or earlier this week)", mScan.body.data?.alerts > 0 && gapNotes.length > 0, { notified: mScan.body.data?.notified, gapNotes });
    const mScan2 = await api("officer@sie.demo", "POST", "/api/officer/market/scan", { batch: 2027 });
    check("second scan the same week → alerts deduped (0 new)", mScan2.status === 200 && mScan2.body.data.notified === 0, mScan2.body.data?.notified);
    const coordScan = await api(COORD, "POST", "/api/officer/market/scan", { batch: 2027 });
    check("dept_coord scan is scoped to own department (TEST dept has no students → 404)", coordScan.status === 404, coordScan.body);
    const wsList = await api("officer@sie.demo", "GET", "/api/officer/workshops");
    const sqlCamp = wsList.body.data?.find((w: { title: string }) => w.title.startsWith("SQL Bootcamp"));
    check("seeded SQL Bootcamp shows 60 → 25", wsList.status === 200 && sqlCamp?.before_pct === 60 && sqlCamp.after_pct === 25 && sqlCamp.delta === 35, sqlCamp);
    const newWs = await api("officer@sie.demo", "POST", "/api/officer/workshops", { skill: "docker", title: "[TEST] Docker workshop", date: new Date().toISOString().slice(0, 10), batch: 2027 });
    check("create workshop stores before_pct (= % not verified)", newWs.status === 201 && Math.abs(Number(newWs.body.data.before_pct) - (100 - mDocker?.supplyPct)) < 0.2, newWs.body);
    const wsNotes = (await admin.from("notifications").select("user_id").eq("title", "Workshop: [TEST] Docker workshop").gte("created_at", p13Start)).data ?? [];
    check("workshop tells the batch's students without the skill", newWs.body.data?.notified > 0 && wsNotes.length === newWs.body.data.notified, { notified: newWs.body.data?.notified, notes: wsNotes.length });
    const support = await api(TESTER, "GET", "/api/students/me/support");
    check("student support: mentor, academics flag, workshops list", support.status === 200 && "mentor" in support.body.data
      && typeof support.body.data.academicsVerified === "boolean" && Array.isArray(support.body.data.workshops), support.body);
    check("officer can't read a student's support view → 403", (await api("officer@sie.demo", "GET", "/api/students/me/support")).status === 403);
    const wsLive = (await api("officer@sie.demo", "GET", "/api/officer/workshops")).body.data?.find((w: { id: string }) => w.id === newWs.body.data?.id);
    check("new workshop: live after_pct + delta", wsLive?.after_source === "live" && typeof wsLive.after_pct === "number" && wsLive.delta === 0, wsLive);
    check("officer@wit doesn't see SIE workshops", !((await api("officer@wit.demo", "GET", "/api/officer/workshops")).body.data ?? []).some((w: { title: string }) => w.title.startsWith("SQL Bootcamp")));
    if (!(await import("@/lib/env")).integrations.adzuna) check("Adzuna refresh without keys → 503", (await api("officer@sie.demo", "POST", "/api/officer/market/refresh")).status === 503);

    // ── Phase 14: fairness (four-fifths)
    const p14Start = new Date().toISOString();
    cleanup.push(async () => {
      await admin.from("approvals").delete().eq("type", "fairness_review").gte("created_at", p14Start);
      await admin.from("notifications").delete().gte("created_at", p14Start).eq("title", "Approval needed: fairness review");
    });
    const kavach = (await admin.from("drives").select("id").eq("college_id", sieId).eq("title", "Jio Star – Analyst").single()).data!;
    const fk = await api("officer@sie.demo", "GET", `/api/officer/fairness?drive_id=${kavach.id}`);
    const fkShort = fk.body.data?.stages?.find((x: { stage: string }) => x.stage === "shortlisted");
    const fkAttr = (a: string) => fkShort?.attributes.find((x: { attribute: string }) => x.attribute === a);
    const fkF = fkAttr("gender")?.groups.find((g: { group: string }) => g.group === "F");
    check("Jio Star – Analyst: gender flagged, ratio ≈ 0.54, with p-value", fk.status === 200 && fkF?.flagged === true
      && Math.abs(fkF.impactRatio - 0.54) <= 0.02 && typeof fkF.pValue === "number", fkAttr("gender"));
    check("Jio Star – Analyst: category not flagged", fkAttr("category")?.flagged.length === 0 && fkAttr("category").worstRatio >= 0.8, fkAttr("category"));
    check("fairness result carries methodology + consent coverage", /1607\.4\(D\)/.test(fk.body.data?.methodology) && fkShort?.consentCoverage > 0);
    const fairDrive = (await admin.from("drives").select("id").eq("college_id", sieId).eq("title", "Jio Star – Software Engineer").single()).data!;
    const ff = await api("officer@sie.demo", "GET", `/api/officer/fairness?drive_id=${fairDrive.id}`);
    const ffGC = (ff.body.data?.flags ?? []).filter((x: { attribute: string }) => x.attribute === "gender" || x.attribute === "category");
    check("a fair drive (Jio Star – Software Engineer): no gender/category flags", ff.status === 200 && ffGC.length === 0, ff.body.data?.flags);
    check("dept_coord / student can't run fairness → 403", (await api(COORD, "GET", `/api/officer/fairness?drive_id=${kavach.id}`)).status === 403
      && (await api(TESTER, "GET", "/api/officer/fairness/summary")).status === 403);
    check("officer@wit fairness on SIE drive → 404", (await api("officer@wit.demo", "GET", `/api/officer/fairness?drive_id=${kavach.id}`)).status === 404);
    const fsum = await api("officer@sie.demo", "GET", "/api/officer/fairness/summary");
    const fsumK = fsum.body.data?.drives?.find((x: { drive: { id: string } }) => x.drive.id === kavach.id);
    check("summary: worst gender ratio per drive + flag counts", fsum.status === 200 && Math.abs(fsumK?.worstRatio.gender - 0.54) <= 0.02 && fsumK.flags > 0, fsumK);
    const uf = await api("univ@mtu.demo", "GET", "/api/university/fairness");
    check("university fairness: tier comparison + per-college counts, no student rows", uf.status === 200 && uf.body.data.tiers.shortlisted.groups.length > 0
      && uf.body.data.colleges.length === 2 && !/"id":"|student_id/.test(JSON.stringify(uf.body.data)), uf.body.data?.tiers?.shortlisted);
    check("officer → /api/university/fairness 403", (await api("officer@sie.demo", "GET", "/api/university/fairness")).status === 403);
    const { fairnessCheck } = await import("@/lib/fairness");
    const hook = await fairnessCheck(kavach.id);
    const review = hook?.proposed ? (await admin.from("approvals").select("*").eq("id", hook.proposed).single()).data : null;
    check("hook: new flags → one fairness_review approval with methodology", !!review && review.status === "pending" && review.payload.newFlags.includes("shortlisted:gender:F")
      && /four-fifths/i.test(review.payload.methodology), hook);
    check("hook again: no new flags → no second review", (await fairnessCheck(kavach.id))?.proposed === null);
    const kApps = JSON.stringify((await admin.from("applications").select("id, stage").eq("drive_id", kavach.id).order("id")).data);
    const ack = await api("officer@sie.demo", "POST", `/api/approvals/${review?.id}/decide`, { decision: "approved", note: "Reviewed with the recruiter; panel briefed." });
    check("officer acknowledges with a note; selections unchanged", ack.status === 200 && ack.body.data.result?.acknowledged === true
      && ack.body.data.result.changedSelections === false
      && JSON.stringify((await admin.from("applications").select("id, stage").eq("drive_id", kavach.id).order("id")).data) === kApps, ack.body);

    // ── STEP 4: signup, invites, academics verify, officer read routes, feature flags. Test accounts are "qtest.*" (deleted in teardown).
    const tag = Date.now().toString(36);
    const qmail = (who: string, domain = "sie.demo") => `qtest.${who}.${tag}@${domain}`;
    const anon = async (path: string, body?: unknown) => {
      const res = await fetch(`${base}${path}`, { method: body === undefined ? "GET" : "POST", headers: { "content-type": "application/json", "x-forwarded-for": `10.99.${tag.length}.1` },
        body: body === undefined ? undefined : JSON.stringify(body) });
      return record(null, body === undefined ? "GET" : "POST", path, body, { status: res.status, body: await res.json().catch(() => ({ ok: false })) } as Res);
    };
    const feat = await anon("/api/meta/features");
    check("GET /api/meta/features (public): codeRunner / mail / liveJobs", feat.status === 200 && ["judge0", "vercel-sandbox", "local-dev", "none"].includes(feat.body.data?.codeRunner)
      && ["resend", "smtp", "outbox"].includes(feat.body.data.mail) && typeof feat.body.data.liveJobs === "boolean", feat.body);
    const su = { password: "Placify-test-2026", full_name: "Q Test Student", roll_no: `QT-${tag}`, branch: "cse", batch: 2028 };
    // Test addresses never get mail, so the service role issues a fresh code (which replaces the one just requested).
    const freshCode = async (email: string) => (await admin.auth.admin.generateLink({ type: "signup", email, password: "Stranger-pass-1" })).data.properties?.email_otp ?? "";
    const pwLogin = (email: string, password: string) => createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } })
      .auth.signInWithPassword({ email, password });
    const verify = (body: Record<string, unknown>) => anon("/api/auth/signup/verify", body);
    const s0 = await anon("/api/auth/signup", { ...su, email: qmail("dom") });
    check("signup step 1 → 202, code requested, no profile yet and the code isn't in the response", s0.status === 202 && s0.body.data.code_length >= 6 && !("code" in s0.body.data)
      && !(await admin.from("profiles").select("id").eq("email", qmail("dom")).maybeSingle()).data, s0.body);
    check("asking for another code within a minute → 429 (or a new minute → 202)", [429, 202].includes((await anon("/api/auth/signup", { ...su, email: qmail("dom") })).status));
    const s1Code = await freshCode(qmail("dom"));
    check("can't log in before the code is entered", !!(await pwLogin(qmail("dom"), "Stranger-pass-1")).error && !!(await pwLogin(qmail("dom"), su.password)).error);
    const wrong = await verify({ ...su, email: qmail("dom"), code: s1Code.replace(/^./, (d) => String((Number(d) + 1) % 10)) });
    check("wrong code → 400, still no account", wrong.status === 400 && !(await admin.from("profiles").select("id").eq("email", qmail("dom")).maybeSingle()).data, wrong.body);
    const s1 = await verify({ ...su, email: qmail("dom"), code: s1Code });
    const s1User = s1.body.data?.user_id ? (await admin.auth.admin.getUserById(s1.body.data.user_id)).data.user : null;
    const s1Row = s1User ? (await admin.from("students").select("college_id, branch, batch, roll_no, academics_verified").eq("id", s1User.id).single()).data : null;
    check("signup by college email domain → 201 student at SIE (app_metadata + profile + students row)", s1.status === 201 && s1.body.data.college.code === "SIE"
      && s1User?.app_metadata.role === "student" && s1User.app_metadata.college_id === sieId && s1Row?.college_id === sieId && s1Row.branch === "CSE"
      && s1Row.academics_verified === false, s1.body);
    check("signup audits student_signup", !!(await admin.from("audit_log").select("id").eq("action", "student_signup").eq("entity_id", s1User?.id ?? "").maybeSingle()).data);
    const s1Login = await pwLogin(qmail("dom"), su.password);
    check("after the code the student can log in, and only with the password from the verified form", !s1Login.error && !!s1Login.data.session
      && !!(await pwLogin(qmail("dom"), "Stranger-pass-1")).error, s1Login.error?.message);
    const s2Body = { ...su, roll_no: `QT2-${tag}`, email: qmail("code", "placify-test.invalid"), invite_code: "wit-2027" };
    const s2Ask = await anon("/api/auth/signup", s2Body);
    const s2 = await verify({ ...s2Body, code: await freshCode(s2Body.email) });
    check("signup with an invite code (any email domain) → WIT", s2Ask.status === 202 && s2.status === 201 && s2.body.data.college.code === "WIT", s2.body);
    check("signup can't choose a role (extra key → 400)", (await anon("/api/auth/signup", { ...su, roll_no: `QT3-${tag}`, email: qmail("role"), role: "officer" })).status === 400);
    check("bad invite code → 400; unknown domain without code → 400",
      (await anon("/api/auth/signup", { ...su, email: qmail("bad"), invite_code: "NOPE-1" })).status === 400
      && (await anon("/api/auth/signup", { ...su, email: qmail("x", "placify-test.invalid") })).status === 400);
    check("duplicate email → 409", (await anon("/api/auth/signup", { ...su, roll_no: `QT4-${tag}`, email: qmail("dom") })).status === 409);
    const dupRoll = await anon("/api/auth/signup", { ...su, email: qmail("roll") });
    let tries = 0;
    for (let i = 0; i < 12 && tries !== 429; i++) tries = (await verify({ ...su, roll_no: `QT5-${tag}`, email: qmail("guess"), code: "000000" })).status;
    check("guessing codes is limited per email → 429", tries === 429);
    check("duplicate roll number in the college → 409, no orphan account", dupRoll.status === 409
      && !(await admin.from("profiles").select("id").eq("email", qmail("roll")).maybeSingle()).data, dupRoll.body);

    const inv = await api("admin@sie.demo", "POST", "/api/admin/users/invite", { email: qmail("officer"), full_name: "Q Test Officer", role: "officer" });
    const invUser = inv.body.data?.user_id ? (await admin.auth.admin.getUserById(inv.body.data.user_id)).data.user : null;
    check("college_admin invites an officer into own college (+ outbox mail)", inv.status === 201 && invUser?.app_metadata.role === "officer"
      && invUser.app_metadata.college_id === sieId && inv.body.data.mail.provider === "outbox", inv.body);
    check("college_admin can't invite a college_admin → 403; officer can't invite → 403; dept_coord needs dept → 400",
      (await api("admin@sie.demo", "POST", "/api/admin/users/invite", { email: qmail("ca"), full_name: "Q Admin", role: "college_admin" })).status === 403
      && (await api("officer@sie.demo", "POST", "/api/admin/users/invite", { email: qmail("o2"), full_name: "Q Two", role: "officer" })).status === 403
      && (await api("admin@sie.demo", "POST", "/api/admin/users/invite", { email: qmail("dc"), full_name: "Q Coord", role: "dept_coord" })).status === 400);
    // Department HOD (dept_coord): invited by the officer with a department; sees and decides only that department's students.
    const hodMail = qmail("hod");
    const hodInvite = (dept?: string) => api("officer@sie.demo", "POST", "/api/admin/users/invite", { email: hodMail, full_name: "Q Hod", role: "dept_coord", dept });
    const hInv = await hodInvite("CSE");
    const hAgain = await hodInvite("IT");
    const hodRow = (await admin.from("profiles").select("dept").eq("id", hInv.body.data?.user_id).single()).data;
    check("officer invites an HOD; inviting again before first sign-in reuses the login and corrects the department", hInv.status === 201 && hAgain.status === 201
      && hAgain.body.data.user_id === hInv.body.data.user_id && hodRow?.dept === "IT", hInv.body);
    check("HOD invite needs a real department → 400", (await hodInvite()).status === 400 && (await hodInvite("XYZ")).status === 400);
    await admin.auth.admin.updateUserById(hInv.body.data.user_id, { password: env.DEMO_PASSWORD, email_confirm: true });
    const hSt = await api(hodMail, "GET", "/api/officer/students?page_size=100");
    check("HOD sees only their department", hSt.status === 200 && hSt.body.data.total > 0 && hSt.body.data.items.every((x: { branch: string }) => x.branch === "IT")
      && (await api(hodMail, "GET", "/api/officer/overview")).body.data?.scope.dept === "IT", hSt.body.data?.total);
    const cseStudent = (await admin.from("students").select("id").eq("college_id", sieId).eq("branch", "CSE").limit(1).single()).data!.id as string;
    check("HOD can't decide about another department's student → 404; college-wide work → 403",
      (await api(hodMail, "POST", `/api/officer/students/${cseStudent}/edit-access`, { allow: true })).status === 404
      && (await api(hodMail, "POST", `/api/officer/students/${cseStudent}/mentor`, { mentor_id: null })).status === 404
      && (await api(hodMail, "PATCH", `/api/officer/students/${cseStudent}/academics-verify`, { verified: true })).status === 404
      && (await api(hodMail, "GET", "/api/approvals")).status === 403 && (await api(hodMail, "GET", "/api/officer/staff")).status === 403);
    const hDb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    await hDb.auth.signInWithPassword({ email: hodMail, password: env.DEMO_PASSWORD });
    const hidden = await Promise.all([hDb.from("approvals").select("id").neq("type", "profile_edit").limit(1), hDb.from("profiles").select("id").eq("id", cseStudent)]);
    check("HOD can't read other departments directly from the database either (0026)", hidden.every((r) => !r.error && !r.data?.length), hidden.map((r) => r.data?.length));
    const witId = (await admin.from("colleges").select("id").eq("code", "WIT").single()).data!.id;
    const uInv = await api("univ@mtu.demo", "POST", "/api/admin/users/invite", { email: qmail("cadmin"), full_name: "Q College Admin", role: "college_admin", college_id: witId });
    check("univ_admin invites a college_admin into WIT; univ_admin → officer 403", uInv.status === 201 && uInv.body.data.college_id === witId
      && (await api("univ@mtu.demo", "POST", "/api/admin/users/invite", { email: qmail("uo"), full_name: "Q Officer", role: "officer", college_id: witId })).status === 403, uInv.body);

    const nimbusRow = (await admin.from("drives").select("id, company_id").eq("college_id", sieId).eq("title", "Frappe – Backend Developer").single()).data!;
    const rInv = await api("officer@sie.demo", "POST", "/api/officer/recruiters/invite", { email: qmail("rec"), company_id: nimbusRow.company_id, drive_ids: [nimbusRow.id] });
    const rAccess = rInv.body.data?.recruiter_id ? (await admin.from("recruiter_access").select("drive_id, approved_by").eq("recruiter_id", rInv.body.data.recruiter_id)).data ?? [] : [];
    check("officer invites a recruiter: account + recruiters row + drive access + mail", rInv.status === 201 && rInv.body.data.created === true
      && rAccess.length === 1 && rAccess[0].drive_id === nimbusRow.id
      && !!(await admin.from("recruiters").select("id").eq("id", rInv.body.data.recruiter_id).eq("company_id", nimbusRow.company_id).maybeSingle()).data, rInv.body);
    check("re-inviting the same recruiter reuses the account", (await api("officer@sie.demo", "POST", "/api/officer/recruiters/invite",
      { email: qmail("rec"), company_id: nimbusRow.company_id, drive_ids: [nimbusRow.id] })).body.data?.created === false);
    const otherDrive = (await admin.from("drives").select("id").eq("college_id", sieId).neq("company_id", nimbusRow.company_id).limit(1).single()).data!;
    check("drive of another company → 400; dept_coord → 403; existing non-recruiter email → 409",
      (await api("officer@sie.demo", "POST", "/api/officer/recruiters/invite", { email: qmail("rec2"), company_id: nimbusRow.company_id, drive_ids: [otherDrive.id] })).status === 400
      && (await api(COORD, "POST", "/api/officer/recruiters/invite", { email: qmail("rec3"), company_id: nimbusRow.company_id })).status === 403
      && (await api("officer@sie.demo", "POST", "/api/officer/recruiters/invite", { email: "rahul@sie.demo", company_id: nimbusRow.company_id })).status === 409);

    const av = await api("officer@sie.demo", "PATCH", `/api/officer/students/${testerId}/academics-verify`, {});
    check("officer verifies a student's academics (+ audit)", av.status === 200 && av.body.data.academics_verified === true
      && (await admin.from("students").select("academics_verified").eq("id", testerId).single()).data?.academics_verified === true, av.body);
    check("academics-verify: other dept coord → 404, student → 403, WIT officer → 404",
      (await api(COORD, "PATCH", `/api/officer/students/${testerId}/academics-verify`, {})).status === 404
      && (await api(TESTER, "PATCH", `/api/officer/students/${testerId}/academics-verify`, {})).status === 403
      && (await api("officer@wit.demo", "PATCH", `/api/officer/students/${testerId}/academics-verify`, {})).status === 404);

    const dl = await api("officer@sie.demo", "GET", "/api/officer/drives");
    const dlK = dl.body.data?.find((d: { title: string }) => d.title === "Jio Star – Analyst");
    check("GET /api/officer/drives: every drive with eligible/applied/shortlisted/offers counts", dl.status === 200 && dl.body.data.length >= 16
      && dl.body.data.every((d: { counts: Record<string, number> }) => ["eligible", "applied", "shortlisted", "offers"].every((k) => typeof d.counts[k] === "number"))
      && dlK?.counts.applied === 90 && dlK.counts.shortlisted === 39, dlK);
    check("officer@wit sees no SIE drives", !((await api("officer@wit.demo", "GET", "/api/officer/drives")).body.data ?? []).some((d: { id: string }) => d.id === dlK?.id));
    const dd = await api("officer@sie.demo", "GET", `/api/officer/drives/${dlK?.id}`);
    check("GET /api/officer/drives/:id: rule versions (one active), applicants with stage + match score + reasons, best match first", dd.status === 200
      && dd.body.data.rule_versions.filter((r: { active: boolean }) => r.active).length === 1 && dd.body.data.applicants.length === 90
      && dd.body.data.applicants.every((a: { stage: string; match: { score: number }; eligibility: unknown }) => !!a.stage && typeof a.match?.score === "number" && "eligibility" in a)
      && dd.body.data.applicants[0].match.score >= dd.body.data.applicants.at(-1).match.score && !("extracted" in (dd.body.data.jds ?? {})), dd.body.data?.applicants?.[0]);
    check("drive detail: WIT officer → 404, student → 403", (await api("officer@wit.demo", "GET", `/api/officer/drives/${dlK?.id}`)).status === 404
      && (await api(TESTER, "GET", `/api/officer/drives/${dlK?.id}`)).status === 403);
    const cos = await api("officer@sie.demo", "GET", "/api/officer/companies");
    const nim = cos.body.data?.find((c: { id: string }) => c.id === nimbusRow.company_id);
    check("GET /api/officer/companies: history summary per company", cos.status === 200 && cos.body.data.length >= 10 && nim?.summary.drives >= 1
      && cos.body.data.some((c: { summary: { hires: number; avg_ctc_lpa: number | null } }) => c.summary.hires > 0 && c.summary.avg_ctc_lpa! > 0), nim);
    const coName = `[TEST] Custom Co ${Date.now()}`;
    cleanup.push(() => admin.from("companies").delete().eq("name", coName));
    const co1 = await api("officer@sie.demo", "POST", "/api/officer/companies", { name: ` ${coName} ` });
    const co2 = await api("officer@sie.demo", "POST", "/api/officer/companies", { name: coName.toUpperCase() });
    check("POST /api/officer/companies: adds a typed name; same name in other case → same company; coordinator → 403", co1.status === 201 && co1.body.data.name === coName
      && co2.status === 200 && co2.body.data.id === co1.body.data.id && (await api("coord.cse@sie.demo", "POST", "/api/officer/companies", { name: coName })).status === 403, co1.body);
    const coPath = `/api/officer/companies/${co1.body.data.id}`;
    const coEdit = await api("officer@sie.demo", "PATCH", coPath, { contact_name: "Asha", contact_email: "hr@acme.invalid" });
    check("PATCH /api/officer/companies/:id: saves the contact; bad email → 400, other college → 404, coordinator → 403", coEdit.status === 200 && coEdit.body.data.contact_email === "hr@acme.invalid"
      && (await api("officer@sie.demo", "PATCH", coPath, { contact_name: null, contact_email: "nope" })).status === 400
      && (await api("officer@wit.demo", "PATCH", coPath, { contact_name: null, contact_email: "x@acme.invalid" })).status === 404
      && (await api("coord.cse@sie.demo", "PATCH", coPath, { contact_name: null, contact_email: "x@acme.invalid" })).status === 403, coEdit.body);
    const st = await api("officer@sie.demo", "GET", "/api/officer/students?batch=2027&branch=cse&page=2&page_size=10");
    check("GET /api/officer/students: filters + pagination", st.status === 200 && st.body.data.page === 2 && st.body.data.items.length === 10 && st.body.data.total > 20
      && st.body.data.items.every((x: { batch: number; branch: string }) => x.batch === 2027 && x.branch === "CSE"), st.body.data?.total);
    const rahulName = (await admin.from("students").select("full_name").eq("id", rahulId).single()).data!.full_name as string;
    const sq = await api("officer@sie.demo", "GET", `/api/officer/students?q=${encodeURIComponent(rahulName.split(" ")[0])}`);
    check("students search by name finds Rahul", sq.body.data?.items.some((x: { id: string }) => x.id === rahulId), sq.body.data?.total);
    check("students: TEST dept coord sees none, student → 403", (await api(COORD, "GET", "/api/officer/students")).body.data?.total === 0
      && (await api(TESTER, "GET", "/api/officer/students")).status === 403);
    let limited = false;
    for (let i = 0; i < 12 && !limited; i++) limited = (await anon("/api/auth/signup", { email: "not-an-email" })).status === 429;
    check("signup is rate-limited per IP → 429", limited);

    // ── Phase 15A: KPIs, heatmap (≤ 1 live LLM call, then cached), mock summary. Read-only.
    const kp = await api("officer@sie.demo", "GET", "/api/officer/kpis?batch=2027");
    const k = kp.body.data?.kpis;
    const pctOk = (x: unknown) => x === null || (typeof x === "number" && x >= 0 && x <= 100);
    check("GET /api/officer/kpis: 2027 rates in 0–100, median days ≥ 0, engagement ≥ 0", kp.status === 200 && k?.students > 0
      && ["placement_rate", "verified_skill_coverage", "gap_closure_rate", "shortlist_to_offer"].every((f) => pctOk(k[f]))
      && (k.median_days_to_shortlist === null || k.median_days_to_shortlist >= 0) && k.recruiter_engagement >= 0
      && kp.body.data.byBatch.length >= 3 && Object.keys(kp.body.data.definitions).length === 6, k);
    check("kpis: TEST-dept coord sees no students (RLS), student → 403", (await api(COORD, "GET", "/api/officer/kpis?batch=2027")).body.data?.kpis === null
      && (await api(TESTER, "GET", "/api/officer/kpis")).status === 403);
    const hm = await api("officer@sie.demo", "GET", "/api/officer/heatmap?batch=2027");
    const hmCse = hm.body.data?.branches?.findIndex((b: { branch: string }) => b.branch === "CSE");
    const hmSql = hm.body.data?.skills?.find((x: { slug: string }) => x.slug === "sql");
    check("GET /api/officer/heatmap: ≤ 25 skills × branches; SQL is the most demanded and low for CSE-2027 (verified % < demand %)", hm.status === 200
      && hm.body.data.skills.length <= 25 && hmCse >= 0 && hmSql?.rank === 1 && hmSql.cells[hmCse] < hmSql.demand_pct && hm.body.data.gaps.some((g: { slug: string }) => g.slug === "sql"),
      hmSql && { sql: hmSql, cse: hmCse });
    check("heatmap ai_summary: 3 insights + 2 interventions", hm.body.data?.ai_summary?.insights?.length === 3 && hm.body.data.ai_summary.interventions.length === 2, hm.body.data?.ai_summary);
    const hmBranch = await api("coord.cse@sie.demo", "GET", "/api/officer/heatmap?batch=2027&branch=cse");
    check("heatmap ?branch=cse → CSE column only", hmBranch.status === 200 && hmBranch.body.data.branches.length === 1 && hmBranch.body.data.branches[0].branch === "CSE", hmBranch.body.data?.branches);
    check("heatmap: recruiter → 403", (await api("recruiter@nimbus.demo", "GET", "/api/officer/heatmap")).status === 403);
    const mks = await api("officer@sie.demo", "GET", "/api/officer/mock/summary?batch=2027");
    check("GET /api/officer/mock/summary: per-round averages, weak topics, students needing help, before-vs-after", mks.status === 200
      && ["aptitude", "coding", "interview"].every((r) => typeof mks.body.data.avgPerRound[r] === "number") && mks.body.data.topWeakTopics.length > 0
      && mks.body.data.needingHelp.every((x: { latest_pct: number }) => x.latest_pct < 50) && typeof mks.body.data.beforeVsAfter.retakers === "number", mks.body.data?.avgPerRound);

    // ── Phase 15B: Excel + PDF exports (attachments, audited; parsed back with xlsx). Read-only apart from audit rows.
    const XLSX = await import("xlsx");
    const download = async (email: string, path: string) => {
      const res = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${await login(email)}` } });
      const out = { status: res.status, type: res.headers.get("content-type") ?? "", disposition: res.headers.get("content-disposition") ?? "", buf: Buffer.from(await res.arrayBuffer()) };
      if (res.ok) record(email, "GET", path, undefined, { status: res.status, body: { ok: true, "Content-Type": out.type, ...(out.disposition ? { "Content-Disposition": out.disposition } : {}), bytes: out.buf.length } as Res["body"] });
      return out;
    };
    const sheets = (buf: Buffer) => {
      const wb = XLSX.read(buf);
      return Object.fromEntries(wb.SheetNames.map((n) => [n, XLSX.utils.sheet_to_json<(string | number | null)[]>(wb.Sheets[n], { header: 1, defval: null })]));
    };
    const exportsBefore = (await admin.from("audit_log").select("id", { count: "exact", head: true }).eq("action", "report_exported").eq("college_id", sieId)).count ?? 0;
    const hx = await download("officer@sie.demo", "/api/officer/export/heatmap.xlsx?batch=2027");
    const hxSheets = hx.status === 200 ? sheets(hx.buf) : {};
    check("export heatmap.xlsx: attachment, SQL row with a % per branch", hx.status === 200 && /spreadsheetml/.test(hx.type) && /attachment; filename="heatmap-2027.xlsx"/.test(hx.disposition)
      && hxSheets["Heatmap 2027"]?.some((r) => r[0] === "SQL" && r.length >= 3) && !!hxSheets["Biggest gaps"], Object.keys(hxSheets));
    const sx = await download("officer@sie.demo", "/api/officer/export/students.xlsx?batch=2027");
    const sxRows = sx.status === 200 ? Object.values(sheets(sx.buf))[0] : [];
    check("export students.xlsx: has rows, no gender/category column", sx.status === 200 && sxRows.length > 100
      && !sxRows[0].some((h) => /gender|category|date of birth|dob/i.test(String(h))), sxRows[0]);
    const rx = await download("officer@sie.demo", "/api/officer/export/at-risk.xlsx?batch=2027");
    const rxRows = rx.status === 200 ? sheets(rx.buf)["At risk (approved)"] ?? [] : [];
    const approvedFlags = (await admin.from("risk_scores").select("student_id, students!inner(batch)").eq("college_id", sieId).eq("students.batch", 2027).not("approval_id", "is", null)).data ?? [];
    check("export at-risk.xlsx: only approved flags", rx.status === 200 && rxRows.length - 1 === new Set(approvedFlags.map((r) => r.student_id)).size
      && rxRows.slice(1).every((r) => r[7] !== null), { rows: rxRows.length - 1, approved: approvedFlags.length });
    const mx = await download("officer@sie.demo", "/api/officer/export/mock-report.xlsx?batch=2027");
    check("export mock-report.xlsx: Summary, Weak topics, Needing help, Before vs after", mx.status === 200
      && ["Summary", "Weak topics", "Needing help", "Before vs after"].every((n) => n in sheets(mx.buf)));
    const rpdf = await download("officer@sie.demo", "/api/officer/export/report.pdf?batch=2027");
    const pages = (rpdf.buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    check("export report.pdf: application/pdf, 2 pages", rpdf.status === 200 && rpdf.type === "application/pdf" && rpdf.buf.subarray(0, 4).toString() === "%PDF" && pages === 2, { status: rpdf.status, pages, bytes: rpdf.buf.length });
    const exportsAfter = (await admin.from("audit_log").select("id", { count: "exact", head: true }).eq("action", "report_exported").eq("college_id", sieId)).count ?? 0;
    check("each export is audited (report_exported)", exportsAfter - exportsBefore === 5, { before: exportsBefore, after: exportsAfter });
    check("exports: unknown file → 404, student → 403, dept_coord students.xlsx → 403, dept_coord heatmap.xlsx → 200",
      (await download("officer@sie.demo", "/api/officer/export/secrets.xlsx")).status === 404 && (await download(TESTER, "/api/officer/export/report.pdf")).status === 403
      && (await download("coord.cse@sie.demo", "/api/officer/export/students.xlsx")).status === 403 && (await download("coord.cse@sie.demo", "/api/officer/export/heatmap.xlsx")).status === 200);
    const ux = await download("univ@mtu.demo", "/api/university/export/rollup.xlsx");
    const uxRows = ux.status === 200 ? sheets(ux.buf).Colleges ?? [] : [];
    check("export university rollup.xlsx: one aggregate row per college, no student names", ux.status === 200 && uxRows.length === 3
      && uxRows[0].join("|") === "College|Students|Placed|Placement %|Students with a verified skill %", uxRows);
    check("rollup.xlsx: officer → 403", (await download("officer@sie.demo", "/api/university/export/rollup.xlsx")).status === 403);

    {
    // ── Phase 15C: NAAC/NIRF workbook (parsed back), evidence → offer + audit hash, audited
    const naacAuditBefore = (await admin.from("audit_log").select("id", { count: "exact", head: true }).eq("action", "report_exported").eq("college_id", sieId).eq("payload->>report", "naac")).count ?? 0;
    const nx = await download("officer@sie.demo", "/api/officer/export/naac.xlsx");
    const nxs = nx.status === 200 ? sheets(nx.buf) : {};
    const NAAC_SHEETS = ["5.2.1 Placement", "5.2.2 Higher studies", "5.2.3 Competitive exams", "NIRF GO", "Branch outcomes", "Evidence"];
    check("export naac.xlsx: attachment with exactly the 6 sheets", nx.status === 200 && /attachment; filename="naac-nirf-\d{4}-\d{2}-\d{2}\.xlsx"/.test(nx.disposition)
      && JSON.stringify(Object.keys(nxs)) === JSON.stringify(NAAC_SHEETS), Object.keys(nxs));
    const p521 = nxs["5.2.1 Placement"] ?? [];
    const yearRows = p521.slice(0, p521.findIndex((r) => String(r[0]).startsWith("Annex"))).filter((r) => /^20\d\d–\d\d/.test(String(r[0])));
    const annex = p521.slice(p521.findIndex((r) => r[0] === "Year" && r[1] === "Name") + 1).filter((r) => r[1]);
    check("NAAC 5.2.1: 2023–24, 2024–25, 2025–26 + current season; annex lists every placed student", ["2023–24", "2024–25", "2025–26"].every((y) => yearRows.some((r) => r[0] === y))
      && yearRows.some((r) => /season in progress/.test(String(r[0]))) && annex.length === yearRows.reduce((n, r) => n + Number(r[2]), 0) && annex.every((r) => r[3] && r[4]),
      { years: yearRows.map((r) => r[0]), annex: annex.length });
    const nirf = (nxs["NIRF GO"] ?? []).filter((r) => /^B\.E\./.test(String(r[0])));
    check("NIRF GO: per programme × last 3 graduated years, with median salary", new Set(nirf.map((r) => r[1])).size === 3 && nirf.length === 3 * new Set(nirf.map((r) => r[0])).size
      && nirf.every((r) => typeof r[2] === "number" && (r[4] === null || typeof r[4] === "number")), nirf.length);
    const ev = (nxs.Evidence ?? []).filter((r) => /^[0-9a-f-]{36}$/.test(String(r[6])));
    const sieOffers = (await admin.from("offers").select("id", { count: "exact", head: true }).eq("college_id", sieId)).count;
    const firstEv = ev[0] ? (await admin.from("audit_log").select("hash").eq("id", ev[0][8] as number).single()).data : null;
    check("NAAC Evidence: every offer → offer id, application id, audit entry + hash that matches audit_log", ev.length === sieOffers && ev.length > 0
      && ev.every((r) => /^[0-9a-f-]{36}$/.test(String(r[7])) && typeof r[8] === "number" && /^[0-9a-f]{64}$/.test(String(r[9]))) && firstEv?.hash === ev[0][9],
      { rows: ev.length, sieOffers, first: ev[0] });
    const naacAuditAfter = (await admin.from("audit_log").select("id", { count: "exact", head: true }).eq("action", "report_exported").eq("college_id", sieId).eq("payload->>report", "naac")).count ?? 0;
    // >= : a concurrent demo:check (it downloads naac.xlsx as the same officer) adds its own audit row.
    check("NAAC export is audited", naacAuditAfter >= naacAuditBefore + 1, { naacAuditBefore, naacAuditAfter });
    const wx = await download("officer@wit.demo", "/api/officer/export/naac.xlsx");
    const witEv = wx.status === 200 ? (sheets(wx.buf).Evidence ?? []).map((r) => String(r[6])) : [];
    check("NAAC is tenant-scoped: WIT's workbook has none of SIE's offers; dept_coord → 403", wx.status === 200 && !ev.some((r) => witEv.includes(String(r[6])))
      && (await download("coord.cse@sie.demo", "/api/officer/export/naac.xlsx")).status === 403);
    check("existing /api/officer/reports/export/naac still works", (await download("officer@sie.demo", "/api/officer/reports/export/naac")).status === 200);
    }

    // ── Phase 17A: recruiter access, search, profile views, shortlist proposals, requirements (≤ 1 live LLM call).
    // A throwaway qtest.* recruiter of Frappe and a "[TEST]" drive; both are removed by the teardown.
    {
      const p17Drive = await testDrive("[TEST] Recruiter search", nimbusReal, [[b27]]);
      const recEmail = qmail("rsearch");
      const recInv = await api("officer@sie.demo", "POST", "/api/officer/recruiters/invite", { email: recEmail, company_id: nimbusReal.company_id, drive_ids: [] });
      const recId = recInv.body.data?.recruiter_id as string;
      await admin.auth.admin.updateUserById(recId, { password: env.DEMO_PASSWORD, email_confirm: true });
      const testerSkill = ((await admin.from("student_skills").select("state, explanation, skills(slug)").eq("student_id", testerId).eq("state", "verified")).data ?? [])
        .find((k) => (k.explanation as { evidence?: { type: string; url: string | null }[] } | null)?.evidence?.some((e) => ["repo", "leetcode", "codeforces", "badge", "cert"].includes(e.type) && e.url));
      const slug = (testerSkill?.skills as unknown as { slug: string } | undefined)?.slug ?? "sql";
      const nimbusCo = nimbusReal.company_id;
      const search = (q: string) => api(recEmail, "GET", `/api/recruiter/search?${q}`);

      check("17: recruiter without drive access → 0 results", recInv.status === 201 && (await search(`skills=${slug}`)).body.data?.total === 0);
      check("17: grant access — student → 403, other college's officer → 404",
        (await api(TESTER, "POST", `/api/officer/recruiters/${recId}/access`, { drive_id: p17Drive.id, grant: true })).status === 403
        && (await api("officer@wit.demo", "POST", `/api/officer/recruiters/${recId}/access`, { drive_id: p17Drive.id, grant: true })).status === 404);
      const grant = await api("officer@sie.demo", "POST", `/api/officer/recruiters/${recId}/access`, { drive_id: p17Drive.id, grant: true });
      const grantAudit = (await admin.from("audit_log").select("id").eq("action", "recruiter_access_granted").eq("entity_id", recId)).data ?? [];
      check("POST /api/officer/recruiters/:id/access grant → 200 + audited", grant.status === 200 && grant.body.data.granted === true && grantAudit.length === 1, grant.body);
      const rDrives = await api(recEmail, "GET", "/api/recruiter/drives");
      check("GET /api/recruiter/drives lists the granted drive with its college", rDrives.status === 200 && rDrives.body.data.length === 1
        && rDrives.body.data[0].id === p17Drive.id && /Sanghvi/.test(rDrives.body.data[0].college), rDrives.body.data);

      await api(TESTER, "PUT", `/api/students/me/share-consents/${nimbusCo}`, { granted: false });
      const noConsent = await search(`skills=${slug}&drive_id=${p17Drive.id}`);
      check("17: access but no share consent → tester not in results", noConsent.status === 200 && !noConsent.body.data.results.some((r: { id: string }) => r.id === testerId), noConsent.body.data?.total);
      await api(TESTER, "PUT", `/api/students/me/share-consents/${nimbusCo}`, { granted: true });
      const found = await search(`skills=${slug},kubernetes&minConfidence=0.3&drive_id=${p17Drive.id}&limit=100`);
      const me = found.body.data?.results?.find((r: { id: string }) => r.id === testerId);
      check("17: grant + consent → tester found with why, matchPct and public evidence", found.status === 200 && me?.matchedVerified?.[0]?.slug === slug
        && /^https?:\/\//.test(me.matchedVerified[0].topEvidence?.url ?? "") && /requested skills verified with proof/.test(me.why) && typeof me.matchPct === "number"
        && typeof found.body.data.sortExplanation === "string", me ?? found.body);
      const ranked = found.body.data?.results ?? [];
      check("17: sorted by verified count then mean confidence; no gender/category/dob in results", ranked.every((r: { matchedVerified: unknown[]; meanConfidence: number }, i: number) => i === 0
        || ranked[i - 1].matchedVerified.length > r.matchedVerified.length || (ranked[i - 1].matchedVerified.length === r.matchedVerified.length && ranked[i - 1].meanConfidence >= r.meanConfidence))
        && ranked.every((r: Record<string, unknown>) => !["gender", "category", "dob", "email"].some((k) => k in r)));
      const decs = (await admin.from("eligibility_decisions").select("student_id, eligible").eq("drive_id", p17Drive.id).in("student_id", ranked.map((r: { id: string }) => r.id))).data ?? [];
      check("17: drive_id → only students eligible for that drive", ranked.length > 0 && ranked.every((r: { id: string }) => decs.some((d) => d.student_id === r.id && d.eligible)));
      check("17: filtering on gender → 400; unknown skill → 400; student → 403", (await search("skills=sql&gender=F")).status === 400
        && (await search("skills=basket-weaving")).status === 400 && (await api(TESTER, "GET", "/api/recruiter/search?skills=sql")).status === 403);

      // A seeded (synthetic) student's profile first, so the recorded docs example never shows the tester's borrowed repos.
      const seededHit = ranked.find((r: { id: string }) => r.id !== testerId && r.id !== rahulId);
      check("17: profile of a consented seeded student → 200", !seededHit || (await api(recEmail, "GET", `/api/recruiter/students/${seededHit.id}`)).status === 200);
      const prof = await api(recEmail, "GET", `/api/recruiter/students/${testerId}`);
      check("GET /api/recruiter/students/:id: verified skills with explanations, public evidence only", prof.status === 200 && prof.body.data.verifiedSkills.some((k: { slug: string; summary: string }) => k.slug === slug && k.summary)
        && prof.body.data.evidence.every((e: { type: string }) => !["upload", "mentor", "resume"].includes(e.type)) && !Object.keys(prof.body.data.student).some((k) => ["gender", "category", "dob", "email", "roll_no"].includes(k)), prof.body);
      const priv = await api(TESTER, "GET", "/api/students/me/privacy");
      check("17: profile view shows on the student's privacy page (company + time)", priv.body.data?.profileViews?.[0]?.company === "Frappe"
        && Date.now() - Date.parse(priv.body.data.profileViews[0].viewedAt) < 5 * 60_000, priv.body.data?.profileViews?.slice(0, 2));
      check("17: profile_viewed audited", ((await admin.from("audit_log").select("id").eq("action", "profile_viewed").eq("entity_id", testerId).eq("actor_id", recId)).data ?? []).length === 1);
      const hidden = (await admin.from("students").select("id").eq("college_id", sieId).eq("batch", 2027).neq("id", rahulId).neq("id", testerId)
        .not("id", "in", `(${((await admin.from("share_consents").select("student_id").eq("company_id", nimbusCo).eq("granted", true)).data ?? []).map((x) => x.student_id).join(",")})`).limit(1).single()).data!.id as string;
      check("17: a student who didn't consent → 404", (await api(recEmail, "GET", `/api/recruiter/students/${hidden}`)).status === 404);

      await admin.from("applications").insert({ college_id: sieId, student_id: testerId, drive_id: p17Drive.id, stage: "applied" });
      const sl = await api(recEmail, "POST", `/api/recruiter/drives/${p17Drive.id}/shortlist`, { student_ids: [testerId, hidden], note: "Strong verified skills" });
      const slRow = sl.body.data ? (await admin.from("approvals").select("type, status, proposed_by, payload").eq("id", sl.body.data.approval_id).single()).data : null;
      check("POST /api/recruiter/drives/:id/shortlist → pending 'shortlist' approval by recruiter:<id>; non-consented id skipped", sl.status === 201
        && slRow?.type === "shortlist" && slRow.status === "pending" && slRow.proposed_by === `recruiter:${recId}` && sl.body.data.skipped.includes(hidden)
        && JSON.stringify(sl.body.data.proposed) === JSON.stringify([testerId]), { body: sl.body, slRow });
      const stageBefore = (await admin.from("applications").select("stage").eq("drive_id", p17Drive.id).eq("student_id", testerId).single()).data!.stage;
      const dec = await api("officer@sie.demo", "POST", `/api/approvals/${sl.body.data?.approval_id}/decide`, { decision: "approved" });
      const stageAfter = (await admin.from("applications").select("stage").eq("drive_id", p17Drive.id).eq("student_id", testerId).single()).data!.stage;
      check("17: nothing changes until the officer approves; approval runs the Phase 9 executor → shortlisted", stageBefore === "applied" && dec.status === 200 && stageAfter === "shortlisted", { stageBefore, stageAfter, dec: dec.body });
      check("17: shortlist on a drive without access → 404", (await api("recruiter@nimbus.demo", "POST", `/api/recruiter/drives/${p17Drive.id}/shortlist`, { student_ids: [testerId] })).status === 404);

      const reqText = "We need backend engineers comfortable with SQL, Python and REST APIs; Docker is a plus. Freshers with strong projects are welcome. CTC 9 LPA.";
      const rq = await api(recEmail, "POST", `/api/recruiter/drives/${p17Drive.id}/requirements`, { text: reqText });
      if (rq.body.data?.jd?.id) cleanup.push(() => admin.from("jds").delete().eq("id", rq.body.data.jd.id));
      check("POST /api/recruiter/drives/:id/requirements → jds row with extracted skills (1 LLM call)", rq.status === 201
        && rq.body.data.jd.extracted.skills.some((k: { slug: string }) => k.slug === "sql"), rq.body);

      const revoke = await api("officer@sie.demo", "POST", `/api/officer/recruiters/${recId}/access`, { drive_id: p17Drive.id, grant: false });
      check("17: revoke → drive gone, search with it → 404, search → 0", revoke.status === 200 && (await api(recEmail, "GET", "/api/recruiter/drives")).body.data?.length === 0
        && (await search(`skills=${slug}&drive_id=${p17Drive.id}`)).status === 404 && (await search(`skills=${slug}`)).body.data?.total === 0);
    }

    // ── Phase 17B: resume PDF / LaTeX / Open in Overleaf, and the PDF stored on apply. Read-only (storage files removed by the teardown).
    {
      const pdfR = await download(TESTER, "/api/students/me/resume.pdf");
      check("GET /api/students/me/resume.pdf → application/pdf > 2 KB", pdfR.status === 200 && pdfR.type === "application/pdf" && pdfR.buf.subarray(0, 4).toString() === "%PDF"
        && pdfR.buf.length > 2048, { status: pdfR.status, type: pdfR.type, bytes: pdfR.buf.length });
      const texR = await download(TESTER, "/api/students/me/resume.tex");
      const tex = texR.buf.toString("utf8");
      const testerEmail = TESTER;
      check("GET /api/students/me/resume.tex: \\section, no unescaped % or &, no email by default", texR.status === 200 && /\\section\{Technical Skills\}/.test(tex)
        && !/(?<!\\)[&%]/.test(tex.replace(/^% .*$/gm, "")) && !tex.includes(testerEmail) && tex.trim().endsWith("\\end{document}"), tex.slice(0, 400));
      const texContact = (await download(TESTER, "/api/students/me/resume.tex?include_contact=true")).buf.toString("utf8");
      check("resume.tex?include_contact=true adds the email", texContact.includes(testerEmail));
      const nimbusJdId = (await admin.from("drives").select("jd_id").eq("id", nimbusReal.id).single()).data!.jd_id as string;
      const witJd = (await admin.from("jds").select("id").neq("college_id", sieId).limit(1).single()).data!.id as string;
      check("resume tailored to a JD of my college → 200; another college's JD → 404; unknown option → 400",
        (await download(TESTER, `/api/students/me/resume.pdf?jd_id=${nimbusJdId}`)).status === 200 && (await download(TESTER, `/api/students/me/resume.tex?jd_id=${witJd}`)).status === 404
        && (await download(TESTER, "/api/students/me/resume.pdf?gender=F")).status === 400);
      const ol = await download(TESTER, "/api/students/me/resume/overleaf");
      const olHtml = ol.buf.toString("utf8");
      const snip = /name="encoded_snip" value="([^"]*)"/.exec(olHtml)?.[1] ?? "";
      check("GET /api/students/me/resume/overleaf → HTML form posting encoded_snip to overleaf.com/docs", ol.status === 200 && /text\/html/.test(ol.type)
        && /<form[^>]+method="post"[^>]+action="https:\/\/www\.overleaf\.com\/docs"/.test(olHtml) && /name="snip_name"/.test(olHtml)
        && decodeURIComponent(snip.replace(/&amp;/g, "&")).includes("\\documentclass"), olHtml.slice(0, 300));
      check("resume routes: officer → 403", (await download("officer@sie.demo", "/api/students/me/resume.pdf")).status === 403);
      const applied = (await admin.from("applications").select("id, resume_url, drives!inner(title)").eq("student_id", testerId).eq("drives.title", "[TEST] Backend Developer").maybeSingle()).data;
      const stored = applied?.resume_url ? await admin.storage.from("evidence").download(applied.resume_url) : null;
      check("apply stored the resume PDF at evidence/<uid>/resumes/<application>.pdf and set resume_url", applied?.resume_url === `${testerId}/resumes/${applied?.id}.pdf`
        && !!stored?.data && Buffer.from(await stored.data.arrayBuffer()).subarray(0, 4).toString() === "%PDF", applied);
    }

    // ── Phase 16A: bulk invites, public invite link, scheduler (slot_allocation) → draft drive + .ics mail, parse-reply (1 LLM call), calendar.
    // A "[TEST] Invite Co" company on a reserved demo domain (mail is recorded, never delivered); test:cleanup removes it and everything it made.
    {
      const { data: co } = await admin.from("companies").insert({ college_id: sieId, name: `[TEST] Invite Co ${tag}`, sector: "product", contact_email: qmail("company") }).select("id").single();
      const coId = co!.id as string;
      check("16: send invites — student → 403, other college's officer → 404, bad body → 400",
        (await api(TESTER, "POST", "/api/officer/invites/send", { company_ids: [coId] })).status === 403
        && (await api("officer@wit.demo", "POST", "/api/officer/invites/send", { company_ids: [coId] })).status === 404
        && (await api("officer@sie.demo", "POST", "/api/officer/invites/send", { company_ids: [coId], allPrevious: true })).status === 400);
      const sent = await api("officer@sie.demo", "POST", "/api/officer/invites/send", { company_ids: [coId] });
      const inv1 = sent.body.data?.invites?.[0];
      const ob1 = (await admin.from("outbox").select("template, status, html, to_email").eq("to_email", qmail("company"))).data ?? [];
      const mailAudit = inv1?.mail ? ((await admin.from("audit_log").select("payload").eq("action", "mail_sent").eq("entity_id", inv1.mail.id)).data ?? []) : [];
      check("POST /api/officer/invites/send → invite (24-char token link) + outbox mail (demo domain: recorded, skipped) + audited", sent.status === 201 && sent.body.data.sent === 1
        && /\/invite\/[A-Za-z0-9_-]{24}$/.test(inv1.link) && ob1.length === 1 && ob1[0].template === "invite" && ob1[0].status === "skipped" && ob1[0].html.includes(inv1.link)
        && mailAudit.length === 1 && !JSON.stringify(mailAudit[0].payload).includes("@"), { sent: sent.body, ob1, mailAudit });
      const token = inv1.link.split("/").pop() as string;
      const pub = await api(null, "GET", `/api/public/invites/${token}`);
      const row1 = (await admin.from("invites").select("status, clicked_at").eq("id", inv1.invite_id).single()).data!;
      const pub2 = await api(null, "GET", `/api/public/invites/${token}`);
      const row1b = (await admin.from("invites").select("clicked_at").eq("id", inv1.invite_id).single()).data!;
      const slots: string[] = pub.body.data?.availableSlots ?? [];
      check("GET /api/public/invites/:token (no auth) → clicked once, clash-free weekdays", pub.status === 200 && pub.body.data.status === "clicked" && row1.status === "clicked"
        && pub2.status === 200 && row1b.clicked_at === row1.clicked_at && slots.length > 20 && slots.every((d) => ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()))
        && pub.body.data.college.includes("Sanghvi"), pub.body);
      check("16: bad token → 400, unknown token → 404", (await api(null, "GET", "/api/public/invites/bad!")).status === 400
        && (await api(null, "GET", `/api/public/invites/${"x".repeat(24)}`)).status === 404);
      // Clash: a day that already has a drive at SIE inside the 10-week window, else a campus holiday.
      const { istDay } = await import("@/lib/engines/calendar");
      const future = ((await admin.from("drives").select("drive_date").eq("college_id", sieId).gt("drive_date", new Date().toISOString())).data ?? [])
        .map((d) => istDay(d.drive_date as string)).filter((d) => d <= slots[slots.length - 1] && ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()));
      const clashDay = future.sort()[0] ?? "2027-01-26";
      check("16: the clash day is not offered", !slots.includes(clashDay), { clashDay });
      const wanted = slots[3];
      check("16: respond accept without preferredSlots → 400; unknown key → 400",
        (await api(null, "POST", `/api/public/invites/${token}/respond`, { accept: true })).status === 400
        && (await api(null, "POST", `/api/public/invites/${token}/respond`, { accept: true, preferredSlots: [wanted], gender: "F" })).status === 400);
      const resp = await api(null, "POST", `/api/public/invites/${token}/respond`, { accept: true, preferredSlots: [clashDay, wanted], roles: ["SDE Intern"], headcount: 4, ctcRange: "6-8 LPA",
        contact: { name: "Campus Team", email: qmail("company") } });
      const prop = resp.body.data?.proposal;
      const appr = prop ? (await admin.from("approvals").select("type, status, payload").eq("id", prop.approval_id).single()).data : null;
      check("POST /api/public/invites/:token/respond accept → pending slot_allocation on the earliest clash-free preferred day", resp.status === 200 && resp.body.data.status === "accepted"
        && prop?.slot === wanted && appr?.type === "slot_allocation" && appr.status === "pending"
        && (appr.payload as { clashes: string[] }).clashes.includes(clashDay), { resp: resp.body, appr });
      check("16: answering twice → 409", (await api(null, "POST", `/api/public/invites/${token}/respond`, { accept: false })).status === 409);
      const cal = await api("officer@sie.demo", "GET", `/api/calendar?from=${slots[0]}&to=${slots[slots.length - 1]}`);
      check("GET /api/calendar (officer) shows the held slot and other drives", cal.status === 200 && cal.body.data.events.some((e: { kind: string; date: string; ref: string }) => e.kind === "invite_hold" && e.date === wanted && e.ref === inv1.invite_id)
        && cal.body.data.events.some((e: { kind: string; date: string }) => ["drive", "holiday"].includes(e.kind) && e.date === clashDay), cal.body.data?.events?.length);
      const dec = await api("officer@sie.demo", "POST", `/api/approvals/${prop?.approval_id}/decide`, { decision: "approved", note: "api-test" });
      const driveId = dec.body.data?.result?.drive_id as string | undefined;
      const drv = driveId ? (await admin.from("drives").select("status, drive_date, title, company_id").eq("id", driveId).single()).data : null;
      const ob2 = (await admin.from("outbox").select("template, attachments").eq("to_email", qmail("company")).eq("template", "slot_confirmed")).data ?? [];
      const ics = (ob2[0]?.attachments as { content: string }[] | null)?.[0]?.content ?? "";
      check("approve slot_allocation → draft drive on that day + confirmation mail with .ics", dec.status === 200 && dec.body.data.executed && drv?.status === "draft"
        && istDay(drv.drive_date as string) === wanted && drv.company_id === coId && ob2.length === 1 && ics.includes("BEGIN:VCALENDAR") && ics.includes(`DTSTART;VALUE=DATE:${wanted.replace(/-/g, "")}`),
        { dec: dec.body, drv, ics: ics.slice(0, 200) });
      const inv1c = (await admin.from("invites").select("drive_id").eq("id", inv1.invite_id).single()).data!;
      check("16: invite links the drive; the day is no longer offered", inv1c.drive_id === driveId
        && !((await api(null, "GET", `/api/public/invites/${token}`)).body.data?.availableSlots ?? []).includes(wanted));
      const stCal = await api(TESTER, "GET", `/api/calendar?from=${slots[0]}&to=${slots[slots.length - 1]}`);
      check("GET /api/calendar (student) → only drives they applied to (not the new draft)", stCal.status === 200 && !stCal.body.data.events.some((e: { ref?: string }) => e.ref === driveId)
        && (await api(TESTER, "GET", "/api/calendar?from=2027-01-02&to=2027-01-01")).status === 400);
      // parse-reply (1 live LLM call) → draft only; apply-reply on a second invite → declined.
      const pr = await api("officer@sie.demo", "POST", "/api/officer/invites/parse-reply", { company_id: coId,
        text: `Thanks for the invite! We would like to come on ${slots[5]} or ${slots[6]}. We are hiring 5 SDE interns. Contact: Campus Team, ${qmail("company")}` });
      check("POST /api/officer/invites/parse-reply → editable draft (nothing saved)", pr.status === 200 && pr.body.data.draft.decision === "accept"
        && pr.body.data.draft.dates.length >= 1 && pr.body.data.draft.roles.length >= 1, pr.body);
      const sent2 = await api("officer@sie.demo", "POST", "/api/officer/invites/send", { company_ids: [coId] });
      const inv2 = sent2.body.data?.invites?.[0]?.invite_id;
      const ap = await api("officer@sie.demo", "POST", `/api/officer/invites/${inv2}/apply-reply`, { accept: false, roles: [] });
      const row2 = inv2 ? (await admin.from("invites").select("status").eq("id", inv2).single()).data : null;
      check("POST /api/officer/invites/:id/apply-reply decline → declined; other college → 404", ap.status === 200 && row2?.status === "declined"
        && (await api("officer@wit.demo", "POST", `/api/officer/invites/${inv2}/apply-reply`, { accept: false })).status === 404, ap.body);
      const list = await api("officer@sie.demo", "GET", "/api/officer/invites");
      check("GET /api/officer/invites → tracking list with counts", list.status === 200 && list.body.data.invites.some((i: { id: string; drive_id: string }) => i.id === inv1.invite_id && i.drive_id === driveId)
        && typeof list.body.data.counts.accepted === "number");
    }

    // ── Phase 16B: mail templates (built-ins + the college's own), used by an invite; every send audited (checked in 16A).
    {
      const tl = await api("officer@sie.demo", "GET", "/api/officer/email-templates");
      const names = (tl.body.data?.templates ?? []).map((t: { name: string }) => t.name);
      check("GET /api/officer/email-templates → built-ins (invite, shortlist, offer, reminder, slot_confirmed)", tl.status === 200
        && ["invite", "shortlist", "offer", "reminder", "slot_confirmed"].every((n) => names.includes(n)), names);
      check("16B: template — student → 403, bad name → 400", (await api(TESTER, "GET", "/api/officer/email-templates")).status === 403
        && (await api("officer@sie.demo", "POST", "/api/officer/email-templates", { name: "Bad Name", subject: "x y z", html: "<p>hello there</p>" })).status === 400);
      const tname = `qtest_${tag}`;
      const mk = await api("officer@sie.demo", "POST", "/api/officer/email-templates", { name: tname, subject: "Hire at {{college}}, {{company}}", html: "<p>Pick a date: {{invite_link}}</p>" });
      const again = await api("officer@sie.demo", "POST", "/api/officer/email-templates", { name: tname, subject: "Hire at {{college}} ({{company}})", html: "<p>Pick a date: {{invite_link}}</p>" });
      check("POST /api/officer/email-templates → 201, same name → 200 (replaced)", mk.status === 201 && again.status === 200 && again.body.data.id === mk.body.data.id, again.body);
      check("16B: other college can't see it", !((await api("officer@wit.demo", "GET", "/api/officer/email-templates")).body.data?.templates ?? []).some((t: { name: string }) => t.name === tname));
      const { data: co } = await admin.from("companies").insert({ college_id: sieId, name: `[TEST] Template Co ${tag}`, contact_email: qmail("tplco") }).select("id").single();
      const sentT = await api("officer@sie.demo", "POST", "/api/officer/invites/send", { company_ids: [co!.id], template_id: mk.body.data?.id });
      const obT = (await admin.from("outbox").select("subject, template, html").eq("to_email", qmail("tplco"))).data ?? [];
      check("16B: invite with template_id uses the college's template (subject filled raw, link in body)", sentT.status === 201 && obT.length === 1 && obT[0].template === tname
        && obT[0].subject === `Hire at Sanghvi Institute of Engineering (Demo) ([TEST] Template Co ${tag})` && obT[0].html.includes(sentT.body.data.invites[0].link), obT);
    }

    // ── Phase 18A: security headers, UUID route params, 429 + Retry-After.
    {
      const h = await fetch(`${base}/api/health`);
      check("18A: security headers (nosniff, frame deny, HSTS, referrer, deny-all CSP on /api)", h.headers.get("x-content-type-options") === "nosniff"
        && h.headers.get("x-frame-options") === "DENY" && !!h.headers.get("strict-transport-security") && !!h.headers.get("referrer-policy")
        && h.headers.get("content-security-policy") === "default-src 'none'; frame-ancestors 'none'");
      const bad = await api("officer@sie.demo", "GET", "/api/officer/drives/not-a-uuid");
      check("18A: a non-UUID :id → 400 with the error envelope", bad.status === 400 && bad.body.ok === false && /UUID/.test(bad.body.error?.message ?? ""), bad.body);
      const win = Math.floor(Date.now() / 600_000) * 600;
      const keys = ["local", "::1", "127.0.0.1", "::ffff:127.0.0.1"].map((ip) => `invite:${ip}`);
      await admin.from("rate_limits").upsert(keys.map((key) => ({ key, window_start: new Date(win * 1000).toISOString(), count: 999 })), { onConflict: "key,window_start" });
      const lim = await fetch(`${base}/api/public/invites/${"x".repeat(24)}`);
      const limBody = await lim.json().catch(() => ({}));
      await admin.from("rate_limits").delete().in("key", keys);
      check("18A: over the limit → 429 + Retry-After + envelope", lim.status === 429 && Number(lim.headers.get("retry-after")) > 0 && limBody.ok === false
        && typeof limBody.error?.details?.retryAfter === "number", { status: lim.status, limBody });
    }

    // ── Phase 10: Mock Drive, skill quizzes, officer question bank (≤ 4 live LLM calls)
    const p10Start = new Date().toISOString();
    cleanup.push(async () => {
      await admin.from("mock_attempts").delete().eq("student_id", testerId).gte("created_at", p10Start);
      await admin.from("quiz_attempts").delete().eq("student_id", testerId).gte("created_at", p10Start);
      await admin.from("questions").delete().eq("college_id", sieId).gte("created_at", p10Start); // secrets cascade
    });
    const SECRET_KEYS = /"(answerIndex|explanation|hiddenTests|referenceSolution|idealPoints|rubric)"/;
    const mock = await api(TESTER, "POST", "/api/students/me/mock/start", { role: "backend" });
    const md = mock.body.data;
    check("mock start: 30 aptitude / 2 coding / 5 interview", mock.status === 201 && md.aptitude.length === 30 && md.coding.length === 2 && md.interview.length === 5,
      md ? { a: md.aptitude?.length, c: md.coding?.length, i: md.interview?.length } : mock);
    if (!md) throw new Error("mock start failed; later Phase 10 checks depend on it");
    check("mock content has no answer keys / hidden tests / rubrics", !SECRET_KEYS.test(JSON.stringify(md)));
    const mid = md?.attempt?.id as string;
    const keys = (await admin.from("question_secrets").select("question_id, answer").in("question_id", [...md.aptitude, ...md.coding].map((q: { id: string }) => q.id))).data ?? [];
    const keyOf = new Map(keys.map((k) => [k.question_id, k.answer]));
    // Quant right, logical/verbal wrong → weak aptitude topics in the report.
    const answers = Object.fromEntries(md.aptitude.map((q: { id: string; topic: string }) => [q.id, q.topic === "quant" ? keyOf.get(q.id).answerIndex : (keyOf.get(q.id).answerIndex + 1) % 4]));
    check("aptitude submit before the round starts → 409", (await api(TESTER, "POST", `/api/students/me/mock/${mid}/aptitude/submit`, { answers })).status === 409);
    const rs = await api(TESTER, "POST", `/api/students/me/mock/${mid}/round/aptitude/start`);
    check("round start returns a 30-min deadline", rs.status === 200 && Date.parse(rs.body.data.deadline) - Date.parse(rs.body.data.startedAt) === 30 * 60_000, rs.body);
    const apt = await api(TESTER, "POST", `/api/students/me/mock/${mid}/aptitude/submit`, { answers });
    check("aptitude graded server-side: 10/30, quant 100%", apt.status === 200 && apt.body.data.score === 10 && apt.body.data.byTopic.quant === 100 && apt.body.data.late === false, apt.body);
    check("aptitude submit twice → 409", (await api(TESTER, "POST", `/api/students/me/mock/${mid}/aptitude/submit`, { answers })).status === 409);
    const [p1, p2] = md.coding as { id: string }[];
    const ref = keyOf.get(p1.id).referenceSolution.code as string;
    check("coding run before round start → 409", (await api(TESTER, "POST", `/api/students/me/mock/${mid}/coding/${p1.id}/run`, { language: "python3", source: ref })).status === 409);
    await api(TESTER, "POST", `/api/students/me/mock/${mid}/round/coding/start`);
    const run = await api(TESTER, "POST", `/api/students/me/mock/${mid}/coding/${p1.id}/run`, { language: "python3", source: ref });
    check("run reference solution on samples (local runner) → all pass", run.status === 200 && run.body.data.runner === "local-dev" && run.body.data.tests.length === 2
      && run.body.data.tests.every((x: { passed: boolean }) => x.passed), run.body);
    check("local runner refuses java → 400", (await api(TESTER, "POST", `/api/students/me/mock/${mid}/coding/${p1.id}/run`, { language: "java", source: "class A{}" })).status === 400);
    const sub1 = await api(TESTER, "POST", `/api/students/me/mock/${mid}/coding/${p1.id}/submit`, { language: "python3", source: ref });
    check("submit reference → 10 marks, labels only (no hidden inputs)", sub1.status === 200 && sub1.body.data.marks === 10 && sub1.body.data.passed === sub1.body.data.total
      && !/stdin|stdout|expected/.test(JSON.stringify(sub1.body.data.labels)), sub1.body);
    const sub2 = await api(TESTER, "POST", `/api/students/me/mock/${mid}/coding/${p2.id}/submit`, { language: "python3", source: "print(0)" });
    check("wrong submission → partial marks (multiple of 0.5)", sub2.status === 200 && sub2.body.data.marks < 10 && sub2.body.data.marks * 2 === Math.round(sub2.body.data.marks * 2), sub2.body);
    check("coding problem outside the attempt → 404", (await api(TESTER, "POST", `/api/students/me/mock/${mid}/coding/${md.interview[0].id}/submit`, { language: "python3", source: ref })).status === 404);
    const iq = md.interview[0] as { id: string; question: string };
    const ans = await api(TESTER, "POST", `/api/students/me/mock/${mid}/interview/${iq.id}/answer`, { answer:
      "I would start by clarifying requirements, then explain my approach step by step with a concrete example from my project, covering trade-offs like performance versus simplicity, and how I tested it." });
    check("interview answer graded (1 live LLM call): score 0-3 → marks", ans.status === 200 && ans.body.data.score >= 0 && ans.body.data.score <= 3
      && ans.body.data.marks === Math.round((ans.body.data.score * 4 / 3) * 100) / 100 && typeof ans.body.data.feedback === "string", ans.body);
    const inProg = await api(TESTER, "GET", `/api/students/me/mock/${mid}`);
    check("in-progress GET has questions, no keys", inProg.status === 200 && inProg.body.data.questions.aptitude.length === 30 && !SECRET_KEYS.test(JSON.stringify(inProg.body.data)));
    check("another student can't read the attempt → 404", (await api("student1@sie.demo", "GET", `/api/students/me/mock/${mid}`)).status === 404);
    const evBefore = (await admin.from("evidence").select("id", { count: "exact", head: true }).eq("student_id", testerId).eq("type", "mock")).count ?? 0;
    const done = await api(TESTER, "POST", `/api/students/me/mock/${mid}/complete`);
    const rep = done.body.data?.report;
    check("complete → report with weakTopics, marksLost, summary (1 live LLM call)", done.status === 200 && rep.weakTopics.includes("aptitude-logical")
      && rep.marksLost.some((m: string) => m.includes("hidden test")) && rep.marksLost.some((m: string) => m.includes("not answered")) && rep.summary.length > 10
      && rep.rounds.aptitude.score === 10 && rep.rounds.coding.max === 20 && rep.rounds.interview.max === 20, rep ?? done.body);
    const mockEv = (await admin.from("evidence").select("id, meta").eq("student_id", testerId).eq("type", "mock").order("created_at", { ascending: false })).data ?? [];
    check("mock evidence created with skillScores", mockEv.length === evBefore + 1 && mockEv[0].meta.skillScores["aptitude-quant"] === 100, mockEv[0]);
    const quantSkill = await api(TESTER, "GET", "/api/students/me/skills/aptitude-quant");
    check("mock ≥ 70% backs the skill but doesn't verify it", quantSkill.body.data?.state === "claimed" && /Mock drive/i.test(JSON.stringify(quantSkill.body.data.explanation)), quantSkill.body.data);
    check("complete twice → 409", (await api(TESTER, "POST", `/api/students/me/mock/${mid}/complete`)).status === 409);
    const mockHist = await api(TESTER, "GET", "/api/students/me/mock");
    check("mock history lists the completed attempt", mockHist.body.data?.some((h: { id: string; status: string }) => h.id === mid && h.status === "completed"));
    const offRep = await api("officer@sie.demo", "GET", "/api/officer/mock/reports?batch=2027&role=backend");
    check("officer mock reports (batch filter) include tester's", offRep.status === 200 && offRep.body.data.some((r: { id: string; student: { batch: number } }) => r.id === mid && r.student.batch === 2027), offRep.body.error);
    const offOne = await api("officer@sie.demo", "GET", `/api/officer/mock/reports/${testerId}`);
    check("officer per-student reports", offOne.status === 200 && offOne.body.data.attempts.some((a: { id: string; report: { marksLost: string[] } }) => a.id === mid && a.report.marksLost.length > 0));
    check("officer@wit → tester's reports 404", (await api("officer@wit.demo", "GET", `/api/officer/mock/reports/${testerId}`)).status === 404);
    // Exam rules: leaving 5 times ends the attempt and blocks; unfinished attempts drop off after 24 h.
    const lk = (await api(TESTER, "POST", "/api/students/me/mock/start", { role: "backend" })).body.data.attempt.id as string;
    const listed = async () => (await api(TESTER, "GET", "/api/students/me/mock")).body.data.find((h: { id: string }) => h.id === lk)?.status;
    await admin.from("mock_attempts").update({ started_at: new Date(Date.now() - 25 * 3_600_000).toISOString() }).eq("id", lk);
    check("unfinished attempt older than 24 h: not listed, can't be opened or answered", (await listed()) === undefined
      && (await api(TESTER, "GET", `/api/students/me/mock/${lk}`)).status === 409 && (await api(TESTER, "POST", `/api/students/me/mock/${lk}/round/aptitude/start`)).status === 409);
    await admin.from("mock_attempts").update({ started_at: new Date().toISOString() }).eq("id", lk);
    const sw = [];
    for (let i = 0; i < 5; i++) sw.push((await api(TESTER, "POST", `/api/students/me/mock/${lk}/switch`)).body.data);
    check("leaving the exam: counted 1-5, blocked only on the 5th", sw.map((x) => x?.switches).join() === "1,2,3,4,5" && !sw[3].blockedUntil && !!sw[4].blockedUntil, sw);
    check("blocked: listed as locked, can't open it or start another (403)", (await listed()) === "locked" && (await api(TESTER, "GET", `/api/students/me/mock/${lk}`)).status === 403
      && (await api(TESTER, "POST", "/api/students/me/mock/start", { role: "backend" })).status === 403);
    await admin.from("mock_attempts").update({ completed_at: new Date(Date.now() - 25 * 3_600_000).toISOString() }).eq("id", lk);
    check("a day later: gone from the list, can start again", (await listed()) === undefined && (await api(TESTER, "POST", "/api/students/me/mock/start", { role: "backend" })).status === 201);
    // Skill quiz: Docker (bank has none → ONE generation call on the first run, reused afterwards).
    const quiz = await api(TESTER, "POST", "/api/students/me/quiz/start", { skill: "docker" });
    check("quiz start: 15 MCQs, no keys", quiz.status === 201 && quiz.body.data.questions.length === 15 && !SECRET_KEYS.test(JSON.stringify(quiz.body.data)), quiz.body.error ?? quiz.body.data?.questions?.length);
    const qKeys = (await admin.from("question_secrets").select("question_id, answer").in("question_id", (quiz.body.data?.questions ?? []).map((q: { id: string }) => q.id))).data ?? [];
    const qAnswers = Object.fromEntries(qKeys.map((k, i) => [k.question_id, i < 12 ? k.answer.answerIndex : (k.answer.answerIndex + 1) % 4]));
    const qs = await api(TESTER, "POST", `/api/students/me/quiz/${quiz.body.data?.attempt?.id}/submit`, { answers: qAnswers });
    check("quiz 80% → quiz evidence → Docker verified", qs.status === 200 && qs.body.data.pct === 80 && !!qs.body.data.evidenceId
      && (await api(TESTER, "GET", "/api/students/me/skills/docker")).body.data?.state === "verified", qs.body);
    check("quiz submit twice → 409", (await api(TESTER, "POST", `/api/students/me/quiz/${quiz.body.data?.attempt?.id}/submit`, { answers: qAnswers })).status === 409);
    // Officer question bank
    const newQ = await api("officer@sie.demo", "POST", "/api/officer/questions", { type: "aptitude", question: { topic: "quant", subtopic: "averages", difficulty: 1,
      question: "The average of 4, 6 and 8 is?", options: ["5", "6", "7", "8"], answerIndex: 1, explanation: "(4+6+8)/3 = 6" } });
    check("officer adds a college question (split into content + key)", newQ.status === 201, newQ.body);
    const qList = await api("officer@sie.demo", "GET", "/api/officer/questions?type=aptitude");
    check("officer list shows it with its answer key", qList.body.data?.some((q: { id: string; answer: { answerIndex: number } }) => q.id === newQ.body.data?.id && q.answer.answerIndex === 1));
    check("student cannot list officer questions → 403", (await api(TESTER, "GET", "/api/officer/questions")).status === 403);
    const stored = (await admin.from("questions").select("content").eq("id", newQ.body.data?.id).single()).data;
    check("stored content has no answer key", !!stored && !SECRET_KEYS.test(JSON.stringify(stored.content)), stored);
    const gen = await api("officer@sie.demo", "POST", "/api/officer/questions/generate-interview", { role: "backend", count: 2 });
    check("generate-interview (1 live LLM call) → stored approved=false", gen.status === 201 && gen.body.data.length === 2 && gen.body.data.every((q: { approved: boolean; idealPoints: string[] }) => !q.approved && q.idealPoints.length >= 4), gen.body);
    const appr = await api("officer@sie.demo", "PATCH", `/api/officer/questions/${gen.body.data?.[0]?.id}`, { approved: true });
    check("officer approves a generated question", appr.status === 200 && appr.body.data.approved === true, appr.body);
    check("global bank questions are read-only → 404", (await api("officer@sie.demo", "PATCH", `/api/officer/questions/${md.aptitude[0].id}`, { approved: false })).status === 404);
    check("cron expire without secret → 401", (await api(null, "POST", "/api/cron/expire")).status === 401);
    if (env.CRON_SECRET) {
      const exp = await fetch(`${base}/api/cron/expire`, { method: "POST", headers: { "x-cron-secret": env.CRON_SECRET } });
      const expBody = await exp.json();
      check("cron expire runs (set-based)", exp.status === 200 && typeof expBody.data.expired === "number", expBody);
      // ── Phase 18B: Vercel Cron auth (GET + Authorization: Bearer) and idempotency (a second run changes nothing).
      const cron = async (path: string, auth = `Bearer ${env.CRON_SECRET}`) => {
        const r = await fetch(`${base}/api/cron/${path}`, { headers: { authorization: auth } });
        return { status: r.status, body: await r.json().catch(() => ({})) };
      };
      check("18B: crons reject a wrong Bearer → 401", (await Promise.all(["market", "outbox", "audit-verify"].map((c) => cron(c, "Bearer nope")))).every((r) => r.status === 401));
      const exp2 = await cron("expire");
      check("18B: GET /api/cron/expire (Bearer) again → nothing more expires", exp2.status === 200 && exp2.body.data.expired === 0, exp2.body);
      const queuedBefore = (await admin.from("outbox").select("id", { count: "exact", head: true }).eq("status", "queued")).count;
      const ob1 = await cron("outbox");
      const ob2 = await cron("outbox");
      const queuedAfter = (await admin.from("outbox").select("id", { count: "exact", head: true }).eq("status", "queued")).count;
      check("18B: GET /api/cron/outbox twice → no provider: rows stay queued, nothing resent", ob1.status === 200 && ob2.status === 200 && ob2.body.data.sent === 0
        && (ob1.body.data.provider !== null || queuedAfter === queuedBefore), { ob1: ob1.body, ob2: ob2.body, queuedBefore, queuedAfter });
      const av = await cron("audit-verify");
      check("18B: GET /api/cron/audit-verify → every chain verifies", av.status === 200 && av.body.data.ok === true
        && av.body.data.results.some((r: { college: string; ok: boolean }) => r.college === "SIE" && r.ok), av.body);
      await cron("market");
      const mk2 = await cron("market");
      check("18B: GET /api/cron/market twice → the second run alerts nobody (7-day dedupe)", mk2.status === 200
        && mk2.body.data.results.every((r: { notified?: number }) => !r.notified), mk2.body);
    }
  } finally {
    await teardown();
  }

  for (const fn of hooks) await fn();
  // Teardown must leave nothing demo:check would flag: no [TEST] drives / companies, no qtest.* accounts.
  const left = await testActivity(admin);
  const testCos = (await admin.from("companies").select("id", { count: "exact", head: true }).like("name", "[TEST]%")).count ?? 0;
  check("teardown leaves no [TEST] drives, [TEST] companies or qtest.* accounts", !left.testDrives && !left.qtestAccounts && !testCos, { ...left, testCos });
  // Hero guard: fail loudly on any difference in Rahul's demo state or coord.cse's department.
  const heroAfter = await heroState();
  const diff = Object.keys(heroBefore).filter((k) => JSON.stringify(heroBefore[k as keyof typeof heroBefore]) !== JSON.stringify(heroAfter[k as keyof typeof heroAfter]));
  check("HERO GUARD: Rahul's sources/evidence/applications/appeals/mocks/notifications/skills/drives and coord.cse's dept unchanged", diff.length === 0,
    Object.fromEntries(diff.map((k) => [k, { before: heroBefore[k as keyof typeof heroBefore], after: heroAfter[k as keyof typeof heroAfter] }])));
  if (diff.length) console.error(`\n!!! HERO STATE CHANGED: ${diff.join(", ")} — run npm run test:cleanup, then npm run seed if it persists\n`);
  // ── audit log, after cleanup so restores are in the chain too
  const auditList = await api("officer@sie.demo", "GET", "/api/audit?limit=20");
  check("audit list is SIE-only", auditList.status === 200 && auditList.body.data.length > 0
    && auditList.body.data.every((r: { college_id?: string }) => r.college_id === undefined || r.college_id === sieId), auditList.body);
  const sourceAudit = await api("officer@sie.demo", "GET", "/api/audit?entity=sources&limit=50");
  check("audit has consent_revoked entry", sourceAudit.body.data?.some((r: { action: string }) => r.action === "consent_revoked"), sourceAudit.body);
  const verify = await api("officer@sie.demo", "GET", "/api/audit/verify");
  check("/api/audit/verify ok for SIE", verify.status === 200 && verify.body.data.ok === true, verify.body);
  check("student /api/audit/verify → 403", (await api("rahul@sie.demo", "GET", "/api/audit/verify")).status === 403);

  if (process.env.API_EXAMPLES) writeFileSync(process.env.API_EXAMPLES, JSON.stringify(Object.fromEntries(examples), null, 1));
  if (server?.pid) process.kill(-server.pid);
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
