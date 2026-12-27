// Demo pre-flight: one command that says whether the demo storyline is ready. Read-only (apart from the audit rows and
// profile views that normal GETs write). Prints a PASS/FAIL table; exits 1 on any FAIL. Run: npm run demo:check
// Starts `next dev` if nothing answers at APP_URL, and stops it afterwards.
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

type Row = { area: string; check: string; status: "PASS" | "FAIL" | "INFO" | "WAIT"; detail: string };
const rows: Row[] = [];
const add = (area: string, check: string, ok: boolean | "info" | "wait", detail = "") =>
  rows.push({ area, check, status: ok === "info" ? "INFO" : ok === "wait" ? "WAIT" : ok ? "PASS" : "FAIL", detail });
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 120);

const LOGINS = ["rahul@sie.demo", "officer@sie.demo", "admin@sie.demo", "coord.cse@sie.demo", "recruiter@nimbus.demo", "univ@mtu.demo", "officer@wit.demo"];
const SLOW_MS = 5000;

async function main() {
  // ── env
  let env: typeof import("@/lib/env").env, integrations: typeof import("@/lib/env").integrations;
  try {
    ({ env, integrations } = await import("@/lib/env"));
    add("env", "required variables present and valid", true);
  } catch (e) {
    add("env", "required variables present and valid", false, errMsg(e));
    return;
  }
  add("env", "CRON_SECRET set (crons need it)", !!env.CRON_SECRET);
  add("env", "mail provider", "info", integrations.resend ? "resend" : integrations.smtp ? "smtp" : "outbox (recorded only)");
  add("env", "code runner", "info", integrations.judge0 ? "judge0" : "local-dev runner here, Vercel Sandbox on Vercel");
  add("env", "DEMO_FREEZE", "info", env.DEMO_FREEZE === "1" ? "on: only scripted demo actions can write" : "off");

  // ── DB
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const db = createAdminClient();
  const t0 = Date.now();
  const { data: colleges, error: dbErr } = await db.from("colleges").select("id, code");
  add("db", "Supabase reachable", !dbErr && !!colleges?.length, dbErr ? errMsg(dbErr.message) : `${colleges!.length} colleges, ${Date.now() - t0} ms`);
  if (dbErr) return;
  const sie = colleges!.find((c) => c.code === "SIE");
  if (!sie) return add("db", "SIE college seeded", false, "run npm run seed");

  // ── audit chain
  for (const c of colleges!) {
    const { data: v } = await db.rpc("verify_audit_chain", { p_college: c.id }).single<{ ok: boolean; total: number; first_broken_id: number | null }>();
    add("audit", `chain valid (${c.code})`, !!v?.ok, v ? `${v.total} entries${v.ok ? "" : `, broken at #${v.first_broken_id}`}` : "no result");
  }

  // ── logins
  const { createClient } = await import("@supabase/supabase-js");
  const tokens = new Map<string, string>();
  for (const email of LOGINS) {
    const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, { auth: { persistSession: false } });
    const { data, error } = await sb.auth.signInWithPassword({ email, password: env.DEMO_PASSWORD });
    if (data.session) tokens.set(email, data.session.access_token);
    add("login", email, !!data.session, error ? errMsg(error.message) : "");
  }

  // ── server
  const base = env.APP_URL.replace(/\/$/, "");
  const server = await ensureServer(base).catch((e) => (add("server", `app answers at ${base}`, false, errMsg(e)), undefined));
  if (server === undefined) return;
  add("server", `app answers at ${base}`, true, server ? "started next dev for this check" : "");
  try {
    const call = async (email: string, path: string) => {
      const t = Date.now();
      const res = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${tokens.get(email) ?? ""}` }, signal: AbortSignal.timeout(30_000) });
      const json = (res.headers.get("content-type") ?? "").includes("json") ? await res.json().catch(() => null) : null;
      if (!json) await res.arrayBuffer();
      return { status: res.status, ms: Date.now() - t, json };
    };

    // ── hero (Rahul)
    const rahul = (await db.from("profiles").select("id").eq("email", "rahul@sie.demo").maybeSingle()).data;
    add("hero", "Rahul exists", !!rahul);
    if (rahul) {
      const drives = await call("rahul@sie.demo", "/api/students/me/drives");
      const orb = (drives.json?.data ?? []).find((d: { title: string }) => d.title.startsWith("ZS Associates"));
      const reasons: string[] = orb?.decision?.reasons ?? [];
      add("hero", 'ZS Associates ineligible: "CGPA 7.4 < 7.5 (rule v2)"', orb?.decision?.eligible === false && reasons.includes("CGPA 7.4 < 7.5 (rule v2)"), reasons.join("; ") || `status ${drives.status}`);
      const appeals = (await db.from("appeals").select("id", { count: "exact", head: true }).eq("student_id", rahul.id)).count;
      add("hero", "no appeal filed", appeals === 0, `${appeals} appeals`);
      // The seed gives Rahul no applications; one made by hand (UI testing) doesn't break the script, so INFO, not FAIL.
      const apps = (await db.from("applications").select("stage, created_at, drives(title)").eq("student_id", rahul.id)).data ?? [];
      add("hero", "no applications (seed state)", apps.length ? "info" : true, apps.map((a) => `${(a.drives as unknown as { title: string } | null)?.title}: ${a.stage}, ${String(a.created_at).slice(0, 10)}; not from the seed, npm run reset:demo clears it`).join("; "));
      const skills = (await db.from("student_skills").select("state, skills!inner(slug)").eq("student_id", rahul.id).in("skills.slug", ["sql", "docker"])).data ?? [];
      const state = (slug: string) => skills.find((s) => (s.skills as unknown as { slug: string }).slug === slug)?.state ?? "missing";
      add("hero", "SQL verified", state("sql") === "verified", state("sql"));
      add("hero", "Docker claimed", state("docker") === "claimed", state("docker"));
    }

    // ── storyline data
    const kavach = (await db.from("drives").select("id").eq("college_id", sie.id).eq("title", "Jio Star – Analyst").maybeSingle()).data;
    const fair = kavach ? await call("officer@sie.demo", `/api/officer/fairness?drive_id=${kavach.id}`) : null;
    const f = fair?.json?.data?.stages?.find((s: { stage: string }) => s.stage === "shortlisted")?.attributes
      ?.find((a: { attribute: string }) => a.attribute === "gender")?.groups?.find((g: { group: string }) => g.group === "F");
    add("story", "Jio Star Analyst gender impact ratio ≈ 0.54 (flagged)", !!f?.flagged && Math.abs(f.impactRatio - 0.54) <= 0.02, f ? `ratio ${f.impactRatio}` : "drive or fairness data missing");
    const pending = (await db.from("approvals").select("id", { count: "exact", head: true }).eq("college_id", sie.id).eq("status", "pending")).count ?? 0;
    add("story", "≥ 3 pending approvals in the queue", pending >= 3, `${pending} pending`);
    const boot = (await db.from("workshops").select("before_pct, after_pct").eq("college_id", sie.id).like("title", "SQL Bootcamp%").maybeSingle()).data;
    add("story", "SQL Bootcamp 60 → 25", Number(boot?.before_pct) === 60 && Number(boot?.after_pct) === 25, boot ? `${boot.before_pct} → ${boot.after_pct}` : "missing");
    const model = existsSync("ml/risk_model.json") ? JSON.parse(readFileSync("ml/risk_model.json", "utf8")) as { metrics?: { auc?: number } } : null;
    add("story", "risk model present with AUC", typeof model?.metrics?.auc === "number", model?.metrics?.auc ? `AUC ${model.metrics.auc}` : "ml/risk_model.json missing");
    // A test:api run in progress legitimately has [TEST] drives / qtest accounts: WAIT, not FAIL. Leftovers with no activity: FAIL.
    const { testActivity } = await import("./test-cleanup");
    const act = await testActivity(db);
    const age = act.ageSec === null ? "never" : act.ageSec < 120 ? `${act.ageSec}s ago` : `${Math.round(act.ageSec / 60)} min ago`;
    const left = `${act.testDrives} [TEST] drives, ${act.qtestAccounts} qtest accounts`;
    if (act.active && (act.testDrives || act.qtestAccounts)) add("story", "no test leftovers ([TEST] drives, qtest accounts)", "wait", `a test run is active (last tester activity ${age}; ${left}): re-run demo:check when it finishes`);
    else add("story", "no test leftovers ([TEST] drives, qtest accounts)", !act.testDrives && !act.qtestAccounts, act.testDrives || act.qtestAccounts ? `${left}, no test activity (last ${age}): run npm run test:cleanup` : "");

    // ── demo-critical routes (status 200, under 5 s)
    const today = new Date().toISOString().slice(0, 10);
    const in60 = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
    const routes: [string, string][] = [
      ["rahul@sie.demo", "/api/me"], ["rahul@sie.demo", "/api/students/me/skills"], ["rahul@sie.demo", "/api/students/me/gap"], ["rahul@sie.demo", "/api/students/me/mock"],
      ["rahul@sie.demo", "/api/students/me/privacy"], ["rahul@sie.demo", "/api/students/me/resume.pdf"],
      ["officer@sie.demo", "/api/officer/overview"], ["officer@sie.demo", "/api/officer/kpis"], ["officer@sie.demo", "/api/officer/heatmap"],
      ["officer@sie.demo", "/api/approvals"], ["officer@sie.demo", "/api/officer/appeals"], ["officer@sie.demo", "/api/officer/risk"],
      ["officer@sie.demo", "/api/officer/fairness/summary"], ["officer@sie.demo", "/api/audit/verify"], ["officer@sie.demo", "/api/officer/drives"],
      ["officer@sie.demo", `/api/calendar?from=${today}&to=${in60}`], ["officer@sie.demo", "/api/officer/export/naac.xlsx"],
      ["recruiter@nimbus.demo", "/api/recruiter/search?skills=sql,python"], ["univ@mtu.demo", "/api/university/rollup"], ["officer@wit.demo", "/api/officer/overview"],
    ];
    for (const [who, path] of routes) {
      const get = () => call(who, path).catch((e) => ({ status: 0, ms: 0, json: null, err: errMsg(e) }));
      let r = await get();
      let note = "";
      // A slow first hit is usually next dev compiling the route or a cold LLM cache: retry once, which also warms it for the demo.
      if (r.status === 200 && r.ms >= SLOW_MS) { note = ` (first hit ${r.ms} ms, warmed)`; r = await get(); }
      add("route", `${who.split("@")[0]} GET ${path.split("?")[0]}`, r.status === 200 && r.ms < SLOW_MS, `${r.status} in ${r.ms} ms${note}${"err" in r ? ` ${r.err}` : ""}`);
    }
  } finally {
    if (server) try { process.kill(-server.pid!); } catch { /* already gone */ }
  }
}

async function ensureServer(base: string): Promise<ChildProcess | null> {
  const up = () => fetch(`${base}/api/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false);
  if (await up()) return null;
  const child = spawn("npx", ["next", "dev", "-p", new URL(base).port || "3000"], { stdio: "ignore", detached: true });
  for (let i = 0; i < 90; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    if (await up()) return child;
  }
  throw new Error("next dev did not start within 90s");
}

main()
  .catch((e) => add("run", "demo:check crashed", false, errMsg(e)))
  .finally(() => {
    const w = [Math.max(...rows.map((r) => r.area.length)), Math.max(...rows.map((r) => r.check.length))];
    console.log(`\n${"AREA".padEnd(w[0])}  ${"CHECK".padEnd(w[1])}  STATUS  DETAIL`);
    for (const r of rows) console.log(`${r.area.padEnd(w[0])}  ${r.check.padEnd(w[1])}  ${({ PASS: "✅ PASS", FAIL: "❌ FAIL", INFO: "ℹ️  INFO", WAIT: "⏳ WAIT" }[r.status]).padEnd(6)}  ${r.detail}`);
    const failed = rows.filter((r) => r.status === "FAIL").length;
    const waiting = rows.some((r) => r.status === "WAIT");
    console.log(`\n${failed ? `❌ ${failed} check(s) FAILED` : waiting ? "⏳ WAIT: a test run is active; re-run npm run demo:check when it finishes" : "✅ demo ready"} (${rows.filter((r) => r.status === "PASS").length} passed)`);
    process.exit(failed ? 1 : waiting ? 2 : 0);
  });
