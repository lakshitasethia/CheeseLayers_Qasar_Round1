// Generate docs/api.md from the route files (methods, auth, zod schemas, doc comments) + real example responses.
//   API_EXAMPLES=.api-examples.json npm run test:api   # records the first successful response per route (never the hero's)
//   npm run docs:api                                     # rebuilds docs/api.md (uses .api-examples.json if present)
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

const ROOT = "src/app/api";
const EXAMPLES = process.env.API_EXAMPLES ?? ".api-examples.json";
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const STAFF = ["officer", "college_admin", "tpo_staff", "dept_coord"];

type Route = { path: string; method: string; doc: string; auth: string; roles: string[]; schemas: string[]; file: string; download: string[] | null };

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : f === "route.ts" ? [p] : [];
  });
}

/** Top-level `const X = z...;` blocks (balanced parens) by name. */
function zodConsts(src: string) {
  const out = new Map<string, string>();
  for (const m of src.matchAll(/^const (\w+) = z\./gm)) {
    let depth = 0, i = m.index!;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === "(" || c === "{" || c === "[") depth++;
      else if (c === ")" || c === "}" || c === "]") depth--;
      else if (c === ";" && depth === 0) break;
    }
    out.set(m[1], src.slice(m.index!, i + 1));
  }
  return out;
}

function parse(file: string): Route[] {
  const src = readFileSync(file, "utf8");
  const path = "/" + file.replace(/^src\/app\//, "").replace(/\/route\.ts$/, "").replace(/\[(\w+)\]/g, ":$1");
  const schemas = zodConsts(src);
  const exports = [...src.matchAll(/^export const (GET|POST|PUT|PATCH|DELETE) = /gm)];
  return exports.map((m, i) => {
    const start = m.index!;
    const end = exports[i + 1]?.index ?? src.length;
    const body = src.slice(start, end);
    const before = src.slice(i ? exports[i - 1].index! : 0, start);
    const doc = (before.match(/\/\*\*([\s\S]*?)\*\/\s*$/)?.[1] ?? "").split("\n").map((l) => l.replace(/^\s*\*\s?/, "").trim()).filter(Boolean).join(" ");
    // Auth inside the handler, else in a file-level helper the handler calls (e.g. a shared load()).
    const authIn = /getCollegeContext\(|getAuthContext\(|requireRole\(|getRecruiterContext\(/.test(body) ? body : src;
    const cc = authIn.match(/getCollegeContext\(([^)]*)\)/);
    const rr = authIn.match(/requireRole\(ctx,\s*([^)]*)\)/);
    const list = (s?: string) => (s ?? "").split(",").map((x) => x.trim().replace(/"/g, "")).filter(Boolean);
    let roles: string[] = [];
    let auth: string;
    if (cc) { roles = list(cc[1]); auth = roles.length ? roles.join(", ") : "any college-scoped user"; }
    else if (rr) { roles = list(rr[1]); auth = roles.join(", "); }
    else if (/getRecruiterContext\(/.test(authIn)) { roles = ["recruiter"]; auth = "recruiter (with a recruiters row)"; }
    else if (/cronAuth|CRON_SECRET|requireCron/.test(src)) auth = "cron: `Authorization: Bearer $CRON_SECRET`";
    else if (/getAuthContext\(\)/.test(authIn)) auth = "any signed-in user";
    else auth = "public (no auth)";
    if (cc && rr) roles = list(rr[1]);
    const used = [...schemas.keys()].filter((k) => new RegExp(`\\b${k}\\b`).test(body)).map((k) => schemas.get(k)!);
    const types = [...new Set([...src.matchAll(/"((?:application|text)\/[\w.+-]+)/g)].map((t) => t[1]))];
    const file_ = /new Response\(/.test(body) ? (types.length ? types : ["see source"]) : null;
    return { path, method: m[1], doc, auth, roles, schemas: used, file, download: file_ };
  });
}

function group(r: Route) {
  if (r.auth.startsWith("public")) return "Public";
  if (r.auth.startsWith("cron")) return "Cron";
  if (r.path.startsWith("/api/students/")) return "Student";
  if (r.roles.length && r.roles.every((x) => x === "student")) return "Student";
  if (r.roles.length && r.roles.every((x) => x === "recruiter")) return "Recruiter";
  if (r.roles.includes("univ_admin")) return r.roles.length === 1 ? "University admin" : "College admin / university admin";
  if (r.roles.length && r.roles.every((x) => STAFF.includes(x))) return "Officer / college_admin / tpo_staff / dept_coord";
  if (r.path.startsWith("/api/officer/") || r.path.startsWith("/api/approvals") || r.path.startsWith("/api/audit")) return "Officer / college_admin / tpo_staff / dept_coord";
  return "Any signed-in user";
}

// ── examples
const hero = [process.env.HERO_GITHUB_USERNAME, process.env.HERO_LEETCODE_USERNAME, process.env.HERO_CODEFORCES_HANDLE].filter((x): x is string => !!x && !x.startsWith("your-"));
const reEsc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// The hero's repo names are personal too (tests borrow the hero's GitHub handle): every repo under a hero handle → hero-repo-N.
const heroRepos = existsSync(EXAMPLES) ? [...new Set(hero.flatMap((h) => [...readFileSync(EXAMPLES, "utf8").matchAll(new RegExp(`github\\.com/${reEsc(h)}/([\\w.-]+)`, "gi"))].map((m) => m[1])))] : [];
const scrub = (s: string) => heroRepos.reduce((a, r, i) => a.replace(new RegExp(`\\b${reEsc(r)}\\b`, "g"), `hero-repo-${i + 1}`),
  hero.reduce((a, h) => a.replace(new RegExp(reEsc(h), "gi"), "<hero-handle>"), s));
function trim(v: unknown, items: number, depth = 0): unknown {
  if (Array.isArray(v)) {
    const out: unknown[] = v.slice(0, items).map((x) => trim(x, items, depth + 1));
    if (v.length > items) out.push(`… ${v.length - items} more`);
    return out;
  }
  if (v && typeof v === "object") {
    if (depth > 5) return "{…}";
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trim(x, items, depth + 1)]));
  }
  if (typeof v === "string" && v.length > 120) return v.slice(0, 117) + "…";
  return v;
}
function show(v: unknown) {
  for (const n of [2, 1]) {
    const s = JSON.stringify(trim(v, n), null, 2);
    if (s.length < 2500 || n === 1) return scrub(s.length < 4000 ? s : s.slice(0, 4000) + "\n… (truncated)");
  }
}

const examples: Record<string, { as: string | null; request?: unknown; status: number; response: unknown }> =
  existsSync(EXAMPLES) ? JSON.parse(readFileSync(EXAMPLES, "utf8")) : {};
function exampleFor(r: Route) {
  const re = new RegExp(`^${r.method} ${r.path.replace(/:\w+/g, "[^/]+")}$`);
  const key = Object.keys(examples).find((k) => re.test(k));
  return key ? { key, ...examples[key] } : null;
}

// ── output
const routes = files(ROOT).flatMap(parse).sort((a, b) => a.path.localeCompare(b.path) || METHODS.indexOf(a.method as never) - METHODS.indexOf(b.method as never));
const ORDER = ["Public", "Student", "Officer / college_admin / tpo_staff / dept_coord", "Recruiter", "College admin / university admin", "University admin", "Any signed-in user", "Cron"];
const out: string[] = [];
const p = (...l: string[]) => out.push(...l);

p("# Placify API", "",
  `Generated by \`npm run docs:api\` from the route files and real responses recorded by \`API_EXAMPLES=.api-examples.json npm run test:api\` (${Object.keys(examples).length} recorded). ` +
  "Don't edit by hand: change the route's doc comment / zod schema, or the hand-written sections in `scripts/gen-api-docs.ts`.", "",
  "## Conventions", "",
  "- **Base URL**: the app (`APP_URL`, e.g. `http://localhost:3000`). Every route is under `/api`.",
  "- **Auth**: the Supabase session cookie (browser), or `Authorization: Bearer <access_token>` (scripts, mobile). Roles come from server-set `app_metadata` and are cross-checked against `profiles`.",
  "- **Tenancy**: reads go through the caller's RLS client, so another college's id is a **404**, never a 403 leak. dept_coord sees only own-department students.",
  "- **Envelope**: success `{ \"ok\": true, \"data\": … }`; error `{ \"ok\": false, \"error\": { \"message\": \"…\", \"details\"?: … } }`.",
  "- **Status codes**: 400 invalid body/query (`details` = zod issues: `[{ code, path, message }]`), 401 not signed in, 403 wrong role, 404 not found / not yours, 409 conflict (duplicate, already decided, wrong state), 422 evidence check failed, 423 demo mode (`DEMO_FREEZE=1`: only the scripted demo actions can write), 429 rate limited (with a `Retry-After` header and `details.retryAfter` seconds), 502 upstream (GitHub, LeetCode, Gemini…) failed, 503 integration not configured, 500 bug.",
  "- **Request schemas** below are the route's zod source (zod 4). `.strict()` = unknown keys are a 400.",
  "- **Examples** are real, trimmed responses (arrays cut to 1–2 items, long strings to 120 chars).",
  "",
  "### Error example", "", "```json",
  JSON.stringify({ ok: false, error: { message: "Invalid request", details: [{ origin: "string", code: "too_small", minimum: 2, path: ["full_name"], message: "Too small: expected string to have >=2 characters" }] } }, null, 2),
  "```", "");

p("## Contents", "");
for (const g of ORDER) {
  const rs = routes.filter((r) => group(r) === g);
  if (rs.length) p(`- [${g}](#${g.toLowerCase().replace(/[^a-z0-9 -]/g, "").replace(/ /g, "-")}) (${rs.length})`);
}
p("- [Approval types and payloads](#approval-types-and-payloads)", "- [Screen map](#screen-map)", "");

for (const g of ORDER) {
  const rs = routes.filter((r) => group(r) === g);
  if (!rs.length) continue;
  p(`## ${g}`, "");
  for (const r of rs) {
    p(`### \`${r.method} ${r.path}\``, "", `**Auth:** ${r.auth}  `, `**Source:** \`${r.file}\``, "");
    if (r.doc) p(r.doc, "");
    if (r.download) p(`**Response**: a file or page, not the JSON envelope (\`${r.download.join("`, `")}\`). Errors still use the JSON error envelope.`, "");
    if (r.schemas.length) p("**Request schema**", "", "```ts", ...r.schemas, "```", "");
    const ex = exampleFor(r);
    if (ex) {
      if (ex.request !== undefined) p(`**Example request**${ex.as ? ` (as \`${ex.as}\`)` : ""}`, "", "```json", scrub(typeof ex.request === "string" ? JSON.stringify(ex.request) : JSON.stringify(ex.request, null, 2)), "```", "");
      p(`**Example response** (${ex.status}${r.download ? ", headers of the recorded download" : ""})`, "", "```json", show(ex.response)!, "```", "");
    } else p("_No recorded example (not exercised by test:api with a successful response)._", "");
  }
}

p("## Approval types and payloads", "",
  "Every AI action that affects candidacy is a **proposal** in `approvals` (status `pending`); an officer/college_admin decides it with",
  "`POST /api/approvals/:id/decide { decision: \"approved\" | \"rejected\", note?, payloadOverride? }`. On approval the type's executor runs",
  "(`src/lib/executors.ts`); `payloadOverride` (if given) is what executes, so the officer can edit before approving. Every proposal and decision is audited.", "",
  "| type | proposed by | payload | on approve |", "|---|---|---|---|",
  "| `shortlist` | `shortlist-agent` (`POST /api/officer/drives/:id/propose-shortlist`) | `{ drive_id, drive, requirement, applicants, method, filters, students: [{ id, name, score, reasons[] }], warnings?: { noLongerEligible } }` | moves the listed students (override: `students`) to `shortlisted`, notifies them, then runs the fairness hook |",
  "| `shortlist` | `recruiter:<recruiter id>` (`POST /api/recruiter/drives/:id/shortlist`) | `{ drive_id, drive, method: \"selected by the recruiter\", note, students: [{ id, name, reasons[] }] }` | same executor as above: nothing changes until an officer approves |",
  "| `risk_flag` | `risk-agent` (`POST /api/officer/risk/run`) | `{ batch, forecast, interval, students, highRisk: [{ student_id, name, branch, prob, reasons[] }], model_version, note, method }` | stamps + gently notifies only the listed students (override: `highRisk`); students can read their score only after this |",
  "| `fairness_review` | `fairness-agent` (after a shortlist or an offer, only for NEW flags) | `{ drive_id, drive, flags: [{ stage, attribute, group, n, rate, impactRatio, pValue }], flagKeys, newFlags, methodology }` | acknowledge-only: audits the officer's note; never changes selections |",
  "| `eligibility_override` | seeded / coordinator request | `{ drive_id, student_id, rule_version, reason }` | informational; overrides are decided through appeals (`POST /api/officer/appeals/:id/resolve`) |",
  "| `slot_allocation` | `scheduler-agent` (on accept: `POST /api/public/invites/:token/respond` or `POST /api/officer/invites/:id/apply-reply`) | `{ invite_id, company_id, company, slot (YYYY-MM-DD), preferred[], clashes[], alternatives[], roles[], headcount, jd_id, venue, note }` | re-checks the day (a day taken meanwhile moves to the nearest free weekday, reported as `moved`), creates a **draft** drive, mails the company a confirmation with an `.ics`, notifies officers. Override: `slot` |",
  "");

const built = new Set(routes.map((r) => `${r.method} ${r.path}`));
const isBuilt = (m: string, path: string) => built.has(`${m} ${path}`)
  || routes.some((r) => r.method === m && new RegExp(`^${r.path.replace(/[.]/g, "\\.").replace(/:\w+/g, "[^/]+")}$`).test(path));
const s = (m: string, path: string, phase?: number) => `\`${m} ${path}\`${isBuilt(m, path) ? "" : ` **(not built: Phase ${phase})**`}`;
const screens: [string, string, [string, string, number?][]][] = [
  ["Officer", "Dashboard / KPI cards (A1)", [["GET", "/api/officer/overview"], ["GET", "/api/officer/kpis", 15]]],
  ["Officer", "Skill heatmap + AI summary + downloads (A2)", [["GET", "/api/officer/heatmap", 15], ["GET", "/api/officer/export/heatmap.xlsx", 15], ["GET", "/api/officer/export/report.pdf", 15]]],
  ["Officer", "Industry skill-gap profiler (A3)", [["POST", "/api/officer/market/scan"], ["POST", "/api/officer/market/refresh"]]],
  ["Officer", "Workshops + before/after (A4)", [["GET", "/api/officer/workshops"], ["POST", "/api/officer/workshops"]]],
  ["Officer", "At-risk students / forecast (A5)", [["POST", "/api/officer/risk/run"], ["GET", "/api/officer/risk"], ["GET", "/api/officer/risk/model"], ["POST", "/api/officer/students/:id/mentor"], ["GET", "/api/officer/export/at-risk.xlsx", 15]]],
  ["Officer", "Companies DB + invites tracking (A6)", [["GET", "/api/officer/companies"], ["POST", "/api/officer/companies"], ["PATCH", "/api/officer/companies/:id"], ["GET", "/api/officer/invites", 16], ["POST", "/api/officer/invites/send", 16], ["GET", "/api/officer/email-templates", 16], ["POST", "/api/officer/email-templates", 16], ["POST", "/api/officer/recruiters/invite"]]],
  ["Officer", "Smart invite link / slot picker (A7)", [["GET", "/api/public/invites/:token", 16], ["POST", "/api/public/invites/:token/respond", 16]]],
  ["Officer", "Parse reply (A8)", [["POST", "/api/officer/invites/parse-reply", 16], ["POST", "/api/officer/invites/:id/apply-reply", 16]]],
  ["Officer", "JD upload + extraction, company-vs-batch match (A9, A10)", [["POST", "/api/officer/jds"], ["GET", "/api/officer/jds/:id/batch-match"]]],
  ["Officer", "Drives list + pipeline (A13)", [["GET", "/api/officer/drives"], ["POST", "/api/officer/drives"], ["GET", "/api/officer/drives/:id"], ["PATCH", "/api/officer/drives/:id"], ["POST", "/api/officer/drives/:id/publish"], ["POST", "/api/officer/drives/:id/propose-shortlist"], ["POST", "/api/officer/drives/:id/stage"], ["POST", "/api/officer/applications/:id/offer"], ["POST", "/api/officer/drives/:id/complete"]]],
  ["Officer", "Eligibility rule builder (A11)", [["GET", "/api/officer/drives/:id/rules"], ["POST", "/api/officer/drives/:id/rules"], ["POST", "/api/officer/drives/:id/evaluate"]]],
  ["Officer", "Appeals inbox (A12)", [["GET", "/api/officer/appeals"], ["POST", "/api/officer/appeals/:id/resolve"]]],
  ["Officer", "Calendar (A14)", [["GET", "/api/calendar", 16]]],
  ["Student", "Calendar (drives applied to, batch workshops)", [["GET", "/api/calendar", 16]]],
  ["Officer", "Mock drive setup + reports (A15)", [["GET", "/api/officer/questions"], ["POST", "/api/officer/questions"], ["POST", "/api/officer/questions/generate-interview"], ["GET", "/api/officer/mock/reports"], ["GET", "/api/officer/mock/reports/:studentId"], ["GET", "/api/officer/mock/summary", 15], ["GET", "/api/officer/export/mock-report.xlsx", 15]]],
  ["Officer", "AI approval queue (A16)", [["GET", "/api/approvals"], ["POST", "/api/approvals/:id/decide"]]],
  ["Officer", "Audit log + verify chain (A17)", [["GET", "/api/audit"], ["GET", "/api/audit/verify"]]],
  ["Officer", "Recruiter access control (A18)", [["POST", "/api/officer/recruiters/invite"], ["POST", "/api/officer/recruiters/:id/access", 17]]],
  ["Officer", "Fairness check (A19)", [["GET", "/api/officer/fairness"], ["GET", "/api/officer/fairness/summary"]]],
  ["Officer", "NAAC / NIRF export (A20)", [["GET", "/api/officer/export/naac.xlsx", 15], ["GET", "/api/officer/export/students.xlsx", 15]]],
  ["Officer", "Students list / profile (verify academics, skills, attestations, paths)", [["GET", "/api/officer/students"], ["GET", "/api/officer/students/:id/skills"], ["PATCH", "/api/officer/students/:id/academics-verify"], ["POST", "/api/officer/students/:id/edit-access"], ["GET", "/api/officer/attestations"], ["POST", "/api/officer/attestations/:evidenceId"], ["GET", "/api/officer/paths/summary"]]],
  ["Recruiter", "Search by verified skills, why matched (R1, R2)", [["GET", "/api/recruiter/search", 17], ["GET", "/api/recruiter/students/:id", 17]]],
  ["Recruiter", "My drives, shortlist proposal, requirements (R4)", [["GET", "/api/recruiter/drives", 17], ["POST", "/api/recruiter/drives/:id/shortlist", 17], ["POST", "/api/recruiter/drives/:id/requirements", 17]]],
  ["Recruiter", "Round feedback (R4)", [["POST", "/api/recruiter/applications/:id/feedback"]]],
  ["Student", "Resume: PDF, LaTeX, Open in Overleaf (S-resume)", [["GET", "/api/students/me/resume.pdf", 17], ["GET", "/api/students/me/resume.tex", 17], ["GET", "/api/students/me/resume/overleaf", 17]]],
  ["Student", "Privacy: who viewed my profile", [["GET", "/api/students/me/privacy"], ["PUT", "/api/students/me/share-consents/:companyId"]]],
  ["Recruiter", "Company calendar (R3)", [["GET", "/api/calendar", 16]]],
  ["College admin", "Staff invites (officers, dept coordinators) + everything an officer sees", [["POST", "/api/admin/users/invite"]]],
  ["University admin", "Roll-up across colleges", [["GET", "/api/university/rollup"], ["GET", "/api/university/export/rollup.xlsx", 15]]],
  ["University admin", "Fairness by college tier", [["GET", "/api/university/fairness"]]],
  ["University admin", "Invite college admins", [["POST", "/api/admin/users/invite"]]],
  ["Any", "Header: me, notifications, feature flags (incl. `demoFreeze` for a demo-mode banner)", [["GET", "/api/me"], ["GET", "/api/me/notifications"], ["GET", "/api/meta/features"]]],
  ["Ops", "Crons (Vercel, daily; `Authorization: Bearer $CRON_SECRET`)", [["GET", "/api/cron/expire"], ["GET", "/api/cron/sync"], ["GET", "/api/cron/market", 18], ["GET", "/api/cron/outbox", 18], ["GET", "/api/cron/audit-verify", 18]]],
];
p("## Screen map", "", "Which routes each officer / recruiter / admin screen uses. **(not built: Phase N)** = planned in `docs/except_frontend.md` and not implemented yet.", "",
  "| Role | Screen | Routes |", "|---|---|---|", ...screens.map(([role, screen, rs]) => `| ${role} | ${screen} | ${rs.map(([m, path, ph]) => s(m, path, ph)).join("<br>")} |`), "");

writeFileSync("docs/api.md", out.join("\n"));
console.log(`docs/api.md: ${routes.length} endpoints, ${routes.filter((r) => exampleFor(r)).length} with real examples`);
