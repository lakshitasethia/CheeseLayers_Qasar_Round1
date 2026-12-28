// Deterministic demo seed (faker seed 2026, locale en_IN). All institutions/companies are fictional.
// No LLM calls: every text comes from templates + faker.
//   npm run seed            wipe demo data (admin_reset_demo) and reseed
//   npm run seed -- --dry   generate only; print stats, touch nothing
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { config } from "dotenv";
import { fakerEN_IN as faker } from "@faker-js/faker";
import type { SupabaseClient } from "@supabase/supabase-js";
import postgres from "postgres";
import { getStaticData } from "@/lib/static-data";
import { randomUUID } from "node:crypto";
import { evaluate as evaluateRule, type Clause, type Rule } from "@/lib/engines/eligibility";
import { buildTasks, rankSkills, toGraph } from "@/lib/engines/learning-path";
import { requirementFromRole } from "@/lib/engines/matching";

config({ path: ".env.local", quiet: true });

type Row = Record<string, unknown>;
type AuthUser = { id: string; email: string; password: boolean; app_metadata: Row };
type Student = {
  id: string; college: College; branch: string; batch: number; ability: number; cgpa: number; backlogs: number;
  gender: string | null; category: string | null; role: string; name: string; email: string; row: Row;
  verified: Set<string>; sources: Map<string, Row>; states: Map<string, "claimed" | "verified" | "expired">;
};
type College = { id: string; code: string; domain: string; name: string };

// ── deterministic helpers ─────────────────────────────────────────────
const DAY = 86_400_000;
const today = new Date();
const NOW = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
const at = (days: number, hour = 10) => new Date(NOW + days * DAY + hour * 3_600_000).toISOString();
const dateOnly = (days: number) => at(days).slice(0, 10);
// Storyline clock: the platform was adopted ~14 months ago; records imported then carry ONBOARD.
const ONBOARD = at(-420);
const later = (a: string, b: string) => (a > b ? a : b);
const uuid = () => faker.string.uuid();
const rand = () => faker.number.float();
const chance = (p: number) => rand() < p;
const gauss = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
const round = (x: number, d = 2) => Number(x.toFixed(d));
const int = (min: number, max: number) => faker.number.int({ min, max });
const pick = <T>(a: readonly T[]) => faker.helpers.arrayElement(a);
const pickW = <T>(items: readonly (readonly [T, number])[]) =>
  faker.helpers.weightedArrayElement(items.map(([value, weight]) => ({ value, weight })));
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// ── static reference data ─────────────────────────────────────────────
const { skills, roles, coding } = getStaticData();
const skillName = new Map(skills.map((s) => [s.slug, s.name]));
const skillCat = new Map(skills.map((s) => [s.slug, s.category]));
const skillDetect = new Map(skills.map((s) => [s.slug, s.detect]));
const UMBRELLA = new Set(["data-structures", "algorithms"]);
/** Repo meta the verification engine detects for this skill (languages / deps / files), or null if it has no detect rule. */
function repoSignal(slug: string): Record<string, unknown> | null {
  const d = skillDetect.get(slug)!;
  if (d.languages?.length) return { languages: { [d.languages[0]]: 48_000 }, deps: [], files: [] };
  if (d.packages?.length) return { languages: {}, deps: [d.packages[0]], files: [] };
  if (d.files?.length) return { languages: {}, deps: [], files: [d.files[0].endsWith("/") ? `${d.files[0]}app.yaml` : d.files[0]] };
  return null;
}
const roleBySlug = new Map(roles.map((r) => [r.slug, r]));

const BRANCHES = [["CSE", 90], ["IT", 70], ["DS", 60], ["EXTC", 50], ["MECH", 30]] as const;
const ROLE_BY_BRANCH: Record<string, [string, number][]> = {
  CSE: [["sde", 35], ["backend", 20], ["fullstack", 15], ["frontend", 10], ["data-scientist-ml", 10], ["devops-cloud", 5], ["qa-automation", 5]],
  IT: [["sde", 25], ["backend", 20], ["fullstack", 20], ["frontend", 15], ["devops-cloud", 10], ["qa-automation", 10]],
  DS: [["data-scientist-ml", 40], ["data-analyst", 35], ["sde", 15], ["backend", 10]],
  EXTC: [["sde", 25], ["data-analyst", 25], ["qa-automation", 25], ["devops-cloud", 25]],
  MECH: [["data-analyst", 40], ["qa-automation", 30], ["devops-cloud", 15], ["sde", 15]],
};
const BRANCH_EXTRA: Record<string, string[]> = {
  CSE: ["data-structures", "algorithms", "arrays", "strings", "trees", "graphs", "dynamic-programming", "operating-systems", "computer-networks", "java", "cpp"],
  IT: ["data-structures", "algorithms", "arrays", "strings", "html", "css", "javascript", "computer-networks", "java"],
  DS: ["python", "pandas", "numpy", "statistics", "machine-learning", "data-visualization", "excel", "probability"],
  EXTC: ["c", "cpp", "python", "linux", "computer-networks", "computer-architecture", "excel"],
  MECH: ["excel", "python", "statistics", "c", "power-bi", "data-analysis"],
};
const GENERIC = ["git", "communication", "aptitude-quant", "aptitude-logical", "aptitude-verbal", "problem-solving", "oop", "dbms", "python", "java", "html", "teamwork"];
const SOURCE_P = { github: 0.8, leetcode: 0.6, codeforces: 0.25, credly: 0.3, coursera: 0.4, linkedin: 0.5 } as const;
const CATEGORIES = [["GEN", 45], ["OBC", 27], ["SC", 12], ["ST", 6], ["EWS", 10]] as const;

// ── generated tables ──────────────────────────────────────────────────
export const T: Record<string, Row[]> = {};
const add = (table: string, row: Row) => ((T[table] ??= []).push(row), row);
const authUsers: AuthUser[] = [];
const logins: { email: string; role: string; who: string }[] = [];
const csv: string[] = ["student_id,batch,branch,cgpa,active_backlogs,verified_coverage,mock_avg,mock_trend,path_completion,days_since_evidence,shortlist_rate,placed"];

function user(id: string, email: string, role: string, meta: Row, profile: Row, login?: string) {
  authUsers.push({ id, email, password: !!login, app_metadata: { role, ...meta } });
  add("profiles", { id, role, email, created_at: role === "recruiter" ? at(-30) : ONBOARD, ...profile });
  if (login) logins.push({ email, role, who: login });
}

function newStudent(c: College, universityId: string, branch: string, batch: number, seq: number, email?: string): Student {
  const ability = gauss();
  const sex = chance(0.62) ? "male" : "female";
  const consent = chance(0.85);
  const category = pickW(CATEGORIES);
  const name = `${faker.person.firstName(sex)} ${faker.person.lastName()}`;
  const cgpa = round(clamp(7.3 + 0.85 * ability + 0.35 * gauss(), 5.5, 9.8));
  const backlogs = chance(sigmoid(-2.4 - 1.6 * ability)) ? int(1, 3) : 0;
  const pastBacklogs = backlogs + (chance(sigmoid(-1.8 - 1.2 * ability)) ? int(1, 2) : 0);
  const role = pickW(ROLE_BY_BRANCH[branch]);
  const roll = `${c.code}${String(batch).slice(2)}${branch}${String(seq).padStart(3, "0")}`;
  const id = uuid();
  const dob = faker.date.between({ from: `${batch - 23}-07-01`, to: `${batch - 22}-06-30` }).toISOString().slice(0, 10);
  email ??= `${roll.toLowerCase()}@${c.domain}`;
  user(id, email, "student", { college_id: c.id, university_id: universityId }, { college_id: c.id, university_id: universityId, dept: branch, full_name: name });
  const row = add("students", {
    id, college_id: c.id, roll_no: roll, full_name: name, dob, branch, batch, cgpa, active_backlogs: backlogs, past_backlogs: pastBacklogs,
    pct_10: round(clamp(82 + 7 * ability + 5 * gauss(), 55, 99), 1), pct_12: round(clamp(78 + 8 * ability + 6 * gauss(), 50, 98), 1),
    gender: consent ? (sex === "male" ? "M" : "F") : null, category: consent ? category : null, fairness_consent: consent,
    target_role: role, outcome: null, ctc_lpa: null, created_at: ONBOARD,
  });
  return { id, college: c, branch, batch, ability, cgpa, backlogs, gender: row.gender as string | null, category: row.category as string | null,
    role, name, email, row, verified: new Set(), sources: new Map(), states: new Map() };
}

// ── skills, sources, evidence ─────────────────────────────────────────
function addSources(s: Student) {
  const base = slugify(s.name).replace(/-/g, "") + int(1, 99);
  for (const [type, p] of Object.entries(SOURCE_P)) {
    if (!chance(p)) continue;
    const handle = type === "linkedin" ? `in/${slugify(s.name)}-${int(100, 999)}` : type === "github" ? base : `${base}_${type.slice(0, 2)}`;
    const verified = chance(0.8);
    s.sources.set(type, add("sources", {
      id: uuid(), college_id: s.college.id, student_id: s.id, type, handle, consent_on: true, owner_verified: verified,
      ownership_code: `QSR-${faker.string.alphanumeric({ length: 6, casing: "upper" })}`,
      consent_granted_at: at(-int(60, 400)), last_synced: at(-int(0, 20)),
    }));
    s.sources.get(type)!.created_at = s.sources.get(type)!.consent_granted_at;
  }
}

function makeEvidence(s: Student, slug: string, daysAgo: number) {
  const name = skillName.get(slug)!;
  const cat = skillCat.get(slug)!;
  const src = (t: string) => (s.sources.get(t)?.owner_verified ? s.sources.get(t) : undefined);
  const base = { id: uuid(), college_id: s.college.id, student_id: s.id, observed_at: at(-daysAgo) };
  let ev: Row;
  let conf: number;
  if (cat === "dsa" && src("leetcode")) {
    const solved = int(30, 180);
    ev = { ...base, source_id: src("leetcode")!.id, type: "leetcode", title: `LeetCode: ${solved} ${name} problems solved`,
      url: `https://leetcode.com/u/${src("leetcode")!.handle}/#${slug}`,
      meta: { skill: slug, solved, owner_verified: true, totalSolved: UMBRELLA.has(slug) ? solved + 100 : solved, byTag: { [slug]: solved } } };
    conf = 0.7 + Math.min(solved, 150) / 750;
  } else if (cat === "dsa" && src("codeforces")) {
    const rating = int(1200, 1900);
    ev = { ...base, source_id: src("codeforces")!.id, type: "codeforces", title: `Codeforces rating ${rating}`,
      url: `https://codeforces.com/profile/${src("codeforces")!.handle}#${slug}`,
      meta: { skill: slug, rating, owner_verified: true, acceptedByTag: { [slug]: 10 + (rating % 30) } } };
    conf = 0.8;
  } else if (cat === "soft") {
    const score = int(70, 96);
    ev = slug.startsWith("aptitude")
      ? { ...base, source_id: null, type: "quiz", title: `Placify quiz: ${name} — ${score}%`, url: null, meta: { skill: slug, score } }
      : { ...base, source_id: null, type: "mentor", title: `Mentor sign-off: ${name}`, url: null, meta: { skill: slug, skills: [slug], mentor: `Prof. ${faker.person.lastName()}` } };
    conf = ev.type === "quiz" ? 0.6 : 0.7;
  } else if (src("github") && cat !== "core_cs" && repoSignal(slug)) {
    const repo = `${slug}-${pick(["portfolio", "api", "dashboard", "tracker", "clone", "toolkit", "service", "lab"])}`;
    const commits = int(5, 120);
    ev = { ...base, source_id: src("github")!.id, type: "repo", title: `${repo}: ${name} project (${commits} commits)`,
      url: `https://github.com/${src("github")!.handle}/${repo}`, meta: { skill: slug, repo, commits, stars: int(0, 40), fork: false, owner_verified: true,
        ...repoSignal(slug), coherence: { commitCount: commits, distinctDays: Math.max(2, Math.round(commits / 3)), spanDays: commits, singleDumpRisk: false,
          coherenceScore: Math.round((0.5 * Math.min(1, commits / 20) + 0.5 * Math.min(1, commits / 30)) * 100) / 100 } } };
    conf = 0.6 + Math.min(commits, 100) / 400;
  } else if (src("coursera") || src("credly")) {
    ev = src("coursera") && (!src("credly") || chance(0.5))
      ? { ...base, source_id: src("coursera")!.id, type: "cert", title: `Coursera certificate: ${name}`,
          url: `https://www.coursera.org/account/accomplishments/verify/${faker.string.alphanumeric({ length: 12, casing: "upper" })}`,
          meta: { skill: slug, name_match: 1, owner_verified: true, valid: true } }
      : { ...base, source_id: src("credly")!.id, type: "badge", title: `Credly badge: ${name} Fundamentals`,
          url: `https://www.credly.com/badges/${uuid()}`, meta: { skill: slug, name_match: 1, owner_verified: true } };
    conf = 0.7;
  } else {
    const score = int(70, 95);
    ev = { ...base, source_id: null, type: "quiz", title: `Placify quiz: ${name} — ${score}%`, url: null, meta: { skill: slug, score } };
    conf = 0.6;
  }
  ev.created_at = later(ev.observed_at as string, ONBOARD); // ingested at onboarding at the earliest
  add("evidence", ev);
  const origin = ev.source_id ? (ev.type === "repo" ? "github" : ev.type === "leetcode" ? "leetcode" : ev.type === "codeforces" ? "codeforces"
    : ev.type === "cert" ? "coursera" : "credly") : String(ev.type);
  return { ev, origin, conf: round(clamp(conf + 0.05 * gauss(), 0.6, 0.95)) };
}

function addSkill(s: Student, slug: string, state: "claimed" | "verified" | "expired", skillId: Map<string, string>) {
  const row: Row = { id: uuid(), college_id: s.college.id, student_id: s.id, skill_id: skillId.get(slug), state };
  if (state === "claimed") {
    Object.assign(row, { confidence: 0.2, evidence_ids: [], origin: s.sources.has("linkedin") && chance(0.4) ? "linkedin" : "resume",
      created_at: ONBOARD, updated_at: ONBOARD });
  } else {
    const daysAgo = Math.round(state === "verified" ? rand() * 350 : 380 + rand() * 165);
    const { ev, origin, conf } = makeEvidence(s, slug, daysAgo);
    const expires = new Date(Date.parse(ev.observed_at as string) + 365 * DAY).toISOString();
    // created/verified when the evidence was ingested; an expired skill was last updated when it expired.
    Object.assign(row, { confidence: conf, evidence_ids: [ev.id], origin, verified_at: ev.observed_at, expires_at: expires,
      created_at: ev.created_at, updated_at: state === "expired" ? expires : ev.created_at });
    // Only a quiz verifies, so evidence of any other kind comes with a quiz passed the same day. No RNG draws: later data is unchanged.
    if (ev.type !== "quiz") {
      const quizId = randomUUID();
      add("evidence", { id: quizId, college_id: s.college.id, student_id: s.id, source_id: null, type: "quiz", title: `Placify quiz: ${skillName.get(slug) ?? slug} — 80%`,
        url: null, observed_at: ev.observed_at, meta: { skill: slug, score: 80 }, created_at: ev.created_at });
      (row.evidence_ids as string[]).push(quizId);
    }
    add("skill_state_history", { id: uuid(), college_id: s.college.id, student_id: s.id, skill_id: row.skill_id, from_state: "claimed", to_state: "verified",
      reason: `evidence: ${ev.type}`, evidence_id: ev.id, created_at: ev.created_at });
    if (state === "expired") {
      add("skill_state_history", { id: uuid(), college_id: s.college.id, student_id: s.id, skill_id: row.skill_id, from_state: "verified", to_state: "expired",
        reason: "newest evidence older than 12 months", evidence_id: null, created_at: expires });
    } else s.verified.add(slug);
  }
  s.states.set(slug, state);
  add("student_skills", row);
}

function addSkills(s: Student, skillId: Map<string, string>) {
  const pool = new Map<string, number>();
  const bump = (slug: string, w: number) => pool.set(slug, (pool.get(slug) ?? 0) + w);
  roleBySlug.get(s.role)!.skills.forEach((x) => bump(x.slug, x.weight * 3));
  BRANCH_EXTRA[s.branch].forEach((x) => bump(x, 1));
  GENERIC.forEach((x) => bump(x, 0.6));
  pool.delete("sql");
  pool.delete("docker");

  const chosen: string[] = [];
  const n = clamp(Math.round(11 + 3 * s.ability + 1.5 * gauss()), 6, 18);
  while (chosen.length < n - 2 && pool.size) {
    const slug = pickW([...pool.entries()]);
    pool.delete(slug);
    chosen.push(slug);
  }
  const pVer = sigmoid(0.2 + 1.1 * s.ability);
  for (const slug of chosen) addSkill(s, slug, chance(pVer) ? (chance(0.12) ? "expired" : "verified") : "claimed", skillId);
  // Storyline: SQL weak across CSE/IT (~60% not verified), Docker rarely verified (~10%).
  if (s.branch === "CSE" || s.branch === "IT") addSkill(s, "sql", chance(0.4) ? "verified" : "claimed", skillId);
  else if (chance(0.5)) addSkill(s, "sql", chance(pVer) ? "verified" : "claimed", skillId);
  if (chance(0.1)) addSkill(s, "docker", "verified", skillId);
  else if (chance(0.3)) addSkill(s, "docker", "claimed", skillId);
}

// ── mock drive + learning path ────────────────────────────────────────
function addMock(s: Student, idx: number, daysAgo: number, f: number, fixed?: { apt: number; cod: number; int: number; weak: string[]; itv?: Record<string, number> }) {
  const role = roleBySlug.get(s.role)!;
  const problems = coding.filter((p) => p.roles.includes(s.role)).slice(0, 2);
  const passed = problems.map(() => clamp(Math.round(10 * (f - 0.05 + 0.1 * gauss())), 0, 10));
  const apt = fixed?.apt ?? clamp(Math.round(30 * (f + 0.05 * gauss())), 0, 30);
  const cod = fixed?.cod ?? passed.reduce((a, b) => a + b, 0);
  const itv = fixed?.int ?? clamp(Math.round(20 * (f + 0.06 * gauss())), 0, 20);
  const aptTopics = Object.fromEntries(["quant", "logical", "verbal"].map((t) => [t, Math.round(100 * clamp(apt / 30 + 0.12 * gauss(), 0, 1))]));
  const itvTopicSlugs = [...role.interviewTopics.filter((t) => t !== "communication").slice(0, 3),
    ...(["CSE", "IT"].includes(s.branch) && !role.interviewTopics.includes("sql") ? ["sql"] : [])];
  const itvTopics = Object.fromEntries(itvTopicSlugs.map((t) =>
    [t, Math.round(100 * clamp(itv / 20 + 0.12 * gauss() - (t === "sql" ? 0.15 : 0), 0, 1))]))
  Object.assign(itvTopics, fixed?.itv); // set after the draws so the RNG sequence is unchanged

  const weak = fixed?.weak ?? [
    ...Object.entries(aptTopics).filter(([, v]) => v < 60).map(([k]) => `aptitude-${k}`),
    ...(cod / 20 < 0.6 ? ["problem-solving"] : []),
    ...Object.entries(itvTopics).filter(([, v]) => v < 60).map(([k]) => k),
  ];
  const started = at(-daysAgo, 9 + idx);
  const completed = new Date(Date.parse(started) + 95 * 60_000).toISOString();
  add("mock_attempts", {
    id: uuid(), college_id: s.college.id, student_id: s.id, role: s.role,
    aptitude_score: apt, aptitude_max: 30, coding_score: cod, coding_max: 20, interview_score: itv, interview_max: 20,
    weak_topics: weak, status: "completed", started_at: started, completed_at: completed, created_at: started,
    report: {
      rounds: {
        aptitude: { score: apt, max: 30, byTopic: aptTopics },
        coding: { score: cod, max: 20, problems: problems.map((p, i) => ({ id: p.id, title: p.title, passed: fixed ? Math.round(cod / 2) : passed[i], total: 10 })) },
        interview: { score: itv, max: 20, byTopic: itvTopics },
      },
      weakTopics: weak,
      summary: weak.length
        ? `Marks were lost mainly in ${weak.map((w) => skillName.get(w) ?? w).join(", ")}. Focus there before the next attempt.`
        : "Strong all-round performance; keep practising to stay sharp.",
      source: "seed",
    },
  });
  return { weak, completed };
}

function addPath(s: Student, mock: { weak: string[]; completed: string }, completion: number, skillId: Map<string, string>) {
  const { weak } = mock;
  const created = new Date(Date.parse(mock.completed) + 10 * 60_000).toISOString();
  // RNG budget of the pre-Phase-11 path generator, kept so every later draw (drives, fairness, past outcomes) is unchanged.
  const role = roleBySlug.get(s.role)!;
  const legacy = [...new Set([...weak, ...role.skills.filter((x) => x.required && !s.verified.has(x.slug)).map((x) => x.slug)])].filter((x) => skillName.has(x)).slice(0, 6);
  if (!legacy.length) return;
  const pathId = uuid();
  legacy.forEach(() => pick(["practice", "project", "quiz"] as const));
  for (let i = 0; i < 2 * legacy.length + 1; i++) uuid();

  // The real Phase 11 engine (no market boost here: trends are generated later); ids via crypto so the RNG stays put.
  const nodes = rankSkills({ role: requirementFromRole(s.role), skills: [...s.states].map(([slug, state]) => ({ slug, state })), weakTopics: weak, trends: new Map() });
  const tasks = buildTasks(nodes, randomUUID);
  const done = Math.round(completion * tasks.length);
  tasks.forEach((t, i) => add("path_tasks", { id: t.id, college_id: s.college.id, path_id: pathId, skill_id: t.skill ? skillId.get(t.skill) : null, kind: t.kind,
    title: t.title, resource_url: t.resource_url, status: i < done ? "done" : "todo", order_index: t.order_index, created_at: created }));
  add("learning_paths", { id: pathId, college_id: s.college.id, student_id: s.id, role: s.role, status: done === tasks.length ? "completed" : "active", created_at: created,
    graph: toGraph(nodes, tasks) });
}

// ── drives & eligibility ──────────────────────────────────────────────
// Decisions use the real eligibility engine, so seeded reasons/inputs match live ones ("CGPA 7.4 < 7.5 (rule v2)").
function evaluate(s: Student, rule: Rule, version: number) {
  const e = evaluateRule({ cgpa: s.cgpa, active_backlogs: s.backlogs, past_backlogs: s.row.past_backlogs as number, pct_10: (s.row.pct_10 ?? null) as number | null, pct_12: (s.row.pct_12 ?? null) as number | null, branch: s.branch, batch: s.batch },
    [...s.verified].map((slug) => ({ slug, state: "verified" as const, confidence: 0.8 })), rule, version);
  return { inputs: e.inputs, eligible: e.eligible, failed: e.failed };
}
const R = {
  cgpa: (v: number): Clause => ({ field: "cgpa", op: ">=", value: v }),
  noBacklogs: { field: "active_backlogs", op: "==", value: 0 } as Clause,
  maxBacklogs: (v: number): Clause => ({ field: "active_backlogs", op: "<=", value: v }),
  branch: (...v: string[]): Clause => ({ field: "branch", op: "in", value: v }),
  batch: (v: number): Clause => ({ field: "batch", op: "==", value: v }),
  skill: (slug: string): Clause => ({ skill: slug, state: "verified" }),
};

/** applied → … → final stage, spread evenly between created and updated (time-to-shortlist reads this). */
function stageHistory(stage: string, created: string, updated: string) {
  const ORDER = ["applied", "shortlisted", "test", "interview", "offer"];
  const path = ORDER.includes(stage) ? ORDER.slice(0, ORDER.indexOf(stage) + 1) : ["applied", stage];
  const t0 = Date.parse(created), t1 = Date.parse(updated);
  return path.map((st, i) => ({ stage: st, at: new Date(path.length === 1 ? t0 : t0 + ((t1 - t0) * i) / (path.length - 1)).toISOString(), by: null }));
}

export function jdText(company: string, role: string, slug: string, ctc: number, city: string, batch = 2027) {
  const r = roleBySlug.get(slug)!;
  const req = r.skills.filter((x) => x.required).map((x) => skillName.get(x.slug));
  const nice = r.skills.filter((x) => !x.required).slice(0, 4).map((x) => skillName.get(x.slug));
  return [
    `${company} is hiring ${/^[aeiou]/i.test(role) ? "an" : "a"} ${role} (${r.name} track) for its ${city} office. Fresh graduates of the ${batch} batch are welcome to apply.`,
    "", "Responsibilities:",
    `- ${r.description}`, "- Write clean, tested code and take part in code reviews.", "- Collaborate with product, design and QA to ship features end to end.",
    "", `Required skills: ${req.join(", ")}.`, `Good to have: ${nice.join(", ")}.`,
    "", `CTC: ₹${ctc} LPA. Bond: none. Location: ${city}.`,
  ].join("\n");
}

function addDrive(c: College, company: Row, officerId: string, d: { role: string; slug: string; ctc: number; day: number; status: string; rules: Clause[][] }) {
  const city = pick(["Mumbai", "Pune", "Bengaluru", "Hyderabad", "Navi Mumbai"]);
  const r = roleBySlug.get(d.slug)!;
  const created = at(Math.min(d.day, 0) - 21);
  const jd = add("jds", { id: uuid(), college_id: c.id, company_id: company.id, role: d.role, ctc_lpa: d.ctc, created_at: created,
    text: jdText(company.name as string, d.role, d.slug, d.ctc, city),
    extracted: { role: d.role, roleSlug: d.slug, ctc_lpa: d.ctc, skills: r.skills.map((x) => ({ slug: x.slug, weight: x.weight, required: x.required })), source: "seed" } });
  const drive = add("drives", { id: uuid(), college_id: c.id, company_id: company.id, jd_id: jd.id, title: `${company.name} – ${d.role}`,
    drive_date: at(d.day, 9), status: d.status, active_rule_id: null, created_at: created,
    rounds: [{ name: "Online assessment", type: "test" }, { name: "Technical interview", type: "interview" }, { name: "HR interview", type: "interview" }] });
  const rules = d.rules.map((all, i) => add("eligibility_rules", { id: uuid(), college_id: c.id, drive_id: drive.id, version: i + 1, rule: { all }, created_by: officerId,
    created_at: at(Math.min(d.day, 0) - 20 + i * 3) }));
  drive.active_rule_id = rules[rules.length - 1].id;
  return { drive, rule: rules[rules.length - 1], version: rules.length, all: d.rules[d.rules.length - 1] };
}

// ── generation ────────────────────────────────────────────────────────
export function generate(skillId: Map<string, string>, env: { hero: Record<"github" | "leetcode" | "codeforces", string | undefined> }) {
  faker.seed(2026);
  const universityId = uuid();
  add("universities", { id: universityId, name: "Mumbai Technical University (Demo)", created_at: ONBOARD });
  const A: College = { id: uuid(), code: "SIE", domain: "sie.demo", name: "Sanghvi Institute of Engineering (Demo)" };
  const B: College = { id: uuid(), code: "WIT", domain: "wit.demo", name: "Western Institute of Technology (Demo)" };
  add("colleges", { id: A.id, university_id: universityId, name: A.name, code: A.code, tier: 1, created_at: ONBOARD, email_domains: [A.domain], invite_code: "SIE-2027" });
  add("colleges", { id: B.id, university_id: universityId, name: B.name, code: B.code, tier: 2, created_at: ONBOARD, email_domains: [B.domain], invite_code: "WIT-2027" });

  const staff = (email: string, role: string, c: College | null, dept: string | null, who: string) => {
    const id = uuid();
    const meta = { college_id: c?.id ?? null, university_id: universityId };
    user(id, email, role, meta, { ...meta, dept, full_name: `${faker.person.firstName()} ${faker.person.lastName()}` }, who);
    return id;
  };
  const officerA = staff("officer@sie.demo", "officer", A, null, "T&P officer, College A (SIE)");
  staff("coord.cse@sie.demo", "dept_coord", A, "CSE", "CSE department coordinator, College A");
  staff("admin@sie.demo", "college_admin", A, null, "College admin, College A");
  const officerB = staff("officer@wit.demo", "officer", B, null, "T&P officer, College B (WIT) — isolation demo");
  staff("univ@mtu.demo", "univ_admin", null, null, "University admin (roll-up only)");

  // Companies (College A)
  const COMPANIES: [string, string][] = [
    ["Frappe", "product"], ["Jio Star", "media"], ["ZS Associates", "consulting"], ["TCS Prime", "analytics"],
    ["Nomura", "financial services"], ["LPL Financial", "financial services"], ["Purplle", "e-commerce"], ["Quantiphi", "analytics"],
    ["Bluepeak Technologies", "IT services"], ["Sahyadri Softworks", "IT services"], ["Indus Dataworks", "analytics"], ["Vayu Mobility", "core engineering"],
    ["Lumen Health Tech", "product"], ["Arcadia Consulting", "IT services"], ["Konkan Logistics Tech", "product"], ["Zenith Payments", "fintech"],
    ["Trident Motors", "core engineering"], ["Mitra Retail Tech", "product"], ["Granite Infosystems", "IT services"], ["Saffron Cloud", "IT services"],
    ["Ganga Power Systems", "core engineering"], ["Helix BioAnalytics", "analytics"], ["Pragati IT Services", "IT services"], ["Northstar Insurance Tech", "fintech"],
    ["Deccan Robotics", "core engineering"], ["Monsoon Media Labs", "product"], ["Shikshaloop EduTech", "product"], ["Coral Analytics", "analytics"],
    ["Kotwal Security Labs", "product"], ["Garuda Aero Systems", "core engineering"],
  ];
  const company = new Map<string, Row>();
  for (const [name, sector] of COMPANIES) {
    const hist = Object.fromEntries([2024, 2025, 2026].map((y) => [y, { hires: int(2, 25), avg_ctc_lpa: round(4 + rand() * 9, 1) }]));
    company.set(name, add("companies", { id: uuid(), college_id: A.id, name, sector, contact_name: `${faker.person.firstName()} ${faker.person.lastName()}`,
      contact_email: `campus@${slugify(name).replace(/-/g, "")}.demo`, history: hist, created_at: ONBOARD }));
  }
  const recruiterId = uuid();
  user(recruiterId, "recruiter@nimbus.demo", "recruiter", { college_id: null, university_id: null },
    { college_id: null, university_id: null, dept: null, full_name: `${faker.person.firstName()} ${faker.person.lastName()}` }, "Recruiter, Frappe");
  add("recruiters", { id: recruiterId, company_id: company.get("Frappe")!.id, created_at: at(-30) });

  // Current students (College A): 300 = 180 × 2027 + 120 × 2028
  const current: Student[] = [];
  for (const [branch, total] of BRANCHES) {
    const n27 = Math.round(total * 0.6);
    for (let i = 1; i <= total; i++) {
      const batch = i <= n27 ? 2027 : 2028;
      const seq = batch === 2027 ? i : i - n27;
      current.push(newStudent(A, universityId, branch, batch, seq, branch === "CSE" && i === 1 ? "rahul@sie.demo" : undefined));
    }
  }
  // Hero: Rahul Sharma — overrides on the generated CSE-2027 #1 row.
  const hero = current[0];
  Object.assign(hero, { name: "Rahul Sharma", cgpa: 7.4, backlogs: 0, role: "backend", gender: "M", category: "GEN", ability: 0.2 });
  Object.assign(hero.row, { full_name: "Rahul Sharma", cgpa: 7.4, active_backlogs: 0, past_backlogs: 0, target_role: "backend", gender: "M", category: "GEN", fairness_consent: true });
  (T.profiles.find((p) => p.id === hero.id)!).full_name = "Rahul Sharma";
  logins.push({ email: "rahul@sie.demo", role: "student", who: "HERO student Rahul Sharma (CSE 2027, CGPA 7.4)" });
  authUsers.find((u) => u.id === hero.id)!.password = true;
  // student1..5: first five non-hero CSE/IT 2027 students
  current.filter((s) => s !== hero && s.batch === 2027 && ["CSE", "IT"].includes(s.branch)).slice(0, 5).forEach((s, i) => {
    const email = `student${i + 1}@sie.demo`;
    s.email = email;
    (T.profiles.find((p) => p.id === s.id)!).email = email;
    Object.assign(authUsers.find((u) => u.id === s.id)!, { email, password: true });
    logins.push({ email, role: "student", who: `${s.name} (${s.branch} ${s.batch}, CGPA ${s.cgpa})` });
  });
  // Test-only student for test:api's mutating flows (appeals, applications, offers, mocks, quizzes), so the
  // demo hero never accumulates test leftovers. Mirrors Rahul's eligibility (CSE 2027, CGPA 7.4, no backlogs).
  const tester = current.filter((s) => s !== hero && s.batch === 2027 && s.branch === "CSE")[5];
  Object.assign(tester, { name: "API Test Student", cgpa: 7.4, backlogs: 0, email: "apitest@sie.demo" });
  Object.assign(tester.row, { full_name: "API Test Student", cgpa: 7.4, active_backlogs: 0, past_backlogs: 0, target_role: "backend" });
  Object.assign(T.profiles.find((p) => p.id === tester.id)!, { full_name: "API Test Student", email: "apitest@sie.demo" });
  Object.assign(authUsers.find((u) => u.id === tester.id)!, { email: "apitest@sie.demo", password: true });
  logins.push({ email: "apitest@sie.demo", role: "student", who: "TEST-ONLY student used by npm run test:api (CSE 2027, CGPA 7.4); not for demos" });
  /** Hero + tester: kept out of seeded applications, appeals, approvals and past placements. */
  const special = new Set([hero, tester]);

  for (const s of current) {
    if (s === hero) continue;
    addSources(s);
    addSkills(s, skillId);
  }
  // Hero: real handles for live ingestion; claimed skills only; one mock weak on Docker/deployment (his repos already prove SQL
  // via db_schema.sql; no Dockerfile, so Docker stays claimed until a docker project brief is done — Phase 11); path with a Docker node.
  for (const type of ["github", "leetcode", "codeforces"] as const) {
    // Draw id/code even when the handle is unset so the rest of the dataset doesn't depend on .env.
    const id = uuid();
    const code = `QSR-${faker.string.alphanumeric({ length: 6, casing: "upper" })}`;
    const handle = env.hero[type];
    if (!handle) continue;
    void code;
    // Unverified on purpose: linking GitHub / bio-code verification flips these live in the demo (Phase 5).
    hero.sources.set(type, add("sources", { id, college_id: A.id, student_id: hero.id, type, handle, consent_on: true, owner_verified: false,
      ownership_code: null, consent_granted_at: at(-3), last_synced: null, created_at: at(-3) }));
  }
  for (const slug of ["python", "java", "sql", "docker", "rest-apis", "react"]) {
    hero.states.set(slug, "claimed");
    add("student_skills", { id: uuid(), college_id: A.id, student_id: hero.id, skill_id: skillId.get(slug), state: "claimed", confidence: 0.2, evidence_ids: [], origin: "resume",
      created_at: at(-20), updated_at: at(-20) });
  }
  addPath(hero, addMock(hero, 0, 14, 0.6, { apt: 21, cod: 12, int: 11, weak: ["docker", "problem-solving"], itv: { docker: 35 } }), 0.15, skillId);

  // Mock attempts + paths: 70% of batch 2027
  for (const s of current) {
    if (s === hero || s.batch !== 2027 || !chance(0.7)) continue;
    const k = int(1, 3);
    let last = { weak: [] as string[], completed: "" };
    for (let i = 0; i < k; i++) last = addMock(s, i, 100 - i * 30 - int(0, 10), clamp(0.58 + 0.14 * s.ability + 0.06 * i + 0.06 * gauss(), 0.15, 0.97));
    addPath(s, last, clamp(sigmoid(0.4 + 1.3 * s.ability + 0.6 * gauss()), 0, 1), skillId);
  }

  // Past students (College A): 900 with outcomes + ml/training_data.csv
  const TARGET: Record<number, number> = { 2024: 0.65, 2025: 0.70, 2026: 0.74 };
  for (const batch of [2024, 2025, 2026]) {
    const cohort = BRANCHES.flatMap(([branch, total]) => Array.from({ length: total }, (_, i) => newStudent(A, universityId, branch, batch, i + 1)));
    const feats = cohort.map((s) => {
      const f = {
        cov: round(clamp(sigmoid(0.2 + 1.1 * s.ability + 0.4 * gauss()), 0, 1)),
        mock: round(clamp(55 + 12 * s.ability + 8 * gauss(), 10, 98), 1),
        trend: round(3 + 3 * s.ability + 4 * gauss(), 1),
        path: round(clamp(sigmoid(0.3 + 1.2 * s.ability + 0.5 * gauss()), 0, 1)),
        days: Math.round(clamp(60 - 35 * s.ability + 30 * gauss(), 0, 365)),
        shortlist: round(clamp(0.3 + 0.12 * s.ability + 0.1 * gauss(), 0, 1)),
        r: rand(),
      };
      const z = 1.2 * (s.cgpa - 7.2) - 0.9 * s.backlogs + 2 * (f.cov - 0.5) + 0.03 * (f.mock - 55) + 1 * (f.path - 0.5) + 2 * (f.shortlist - 0.3) + 0.5 * gauss();
      const other = f.r < 0.10 ? "higher_studies" : f.r < 0.13 ? "competitive_exam" : f.r < 0.15 ? "entrepreneur" : null;
      return { s, f, z, other };
    });
    // Calibrate the intercept so expected placements hit the batch target.
    const seekers = feats.filter((x) => !x.other);
    const want = (TARGET[batch] * cohort.length) / seekers.length;
    let lo = -10, hi = 10;
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (seekers.reduce((a, x) => a + sigmoid(mid + x.z), 0) / seekers.length < want) lo = mid; else hi = mid;
    }
    for (const { s, f, z, other } of feats) {
      const placed = !other && chance(sigmoid(lo + z));
      s.row.outcome = other ?? (placed ? "placed" : "unplaced");
      if (placed) s.row.ctc_lpa = round(clamp(Math.exp(Math.log(6.5) + 0.45 * gauss() + 0.25 * s.ability), 3.5, 28), 1);
      csv.push([s.id, batch, s.branch, s.cgpa, s.backlogs, f.cov, f.mock, f.trend, f.path, f.days, f.shortlist, placed ? 1 : 0].join(","));
    }
  }

  // Upcoming drives: 4 open (eligibility computed), 4 scheduled (computed live in the demo)
  const b27 = R.batch(2027);
  const UPCOMING = [
    { co: "Frappe", role: "Backend Developer", slug: "backend", ctc: 9.5, day: 21, status: "published", rules: [[R.cgpa(7), R.noBacklogs, R.branch("CSE", "IT", "DS"), b27]] },
    { co: "ZS Associates", role: "Software Development Engineer", slug: "sde", ctc: 14, day: 28, status: "published",
      rules: [[R.cgpa(8), R.noBacklogs, R.branch("CSE", "IT"), b27], [R.cgpa(7.5), R.noBacklogs, R.branch("CSE", "IT"), b27]] },
    { co: "Jio Star", role: "Software Engineer", slug: "fullstack", ctc: 8, day: 14, status: "published", rules: [[R.cgpa(6.5), R.maxBacklogs(1), R.branch("CSE", "IT", "DS", "EXTC"), b27]] },
    { co: "Nomura", role: "Frontend Developer", slug: "frontend", ctc: 7, day: 35, status: "published", rules: [[R.cgpa(6.5), R.noBacklogs, R.branch("CSE", "IT"), b27]] },
    { co: "TCS Prime", role: "Data Analyst", slug: "data-analyst", ctc: 6.5, day: 42, status: "scheduled", rules: [[R.cgpa(6.5), b27, R.skill("sql"), R.skill("python")]] },
    { co: "LPL Financial", role: "DevOps Engineer", slug: "devops-cloud", ctc: 8.5, day: 49, status: "scheduled", rules: [[R.cgpa(7), R.noBacklogs, b27, R.skill("docker"), R.skill("linux")]] },
    { co: "Purplle", role: "Graduate Engineer Trainee", slug: "data-analyst", ctc: 5.5, day: 56, status: "scheduled", rules: [[R.cgpa(6), R.branch("MECH", "EXTC"), b27, R.skill("excel")]] },
    { co: "Quantiphi", role: "QA Automation Engineer", slug: "qa-automation", ctc: 6, day: 70, status: "scheduled", rules: [[R.cgpa(6), R.maxBacklogs(1), b27, R.skill("sql")]] },
  ];
  const final = current.filter((s) => s.batch === 2027);
  const upcoming = UPCOMING.map((d) => ({ ...addDrive(A, company.get(d.co)!, officerA, d), status: d.status }));
  const decisions = new Map<string, Row>();
  for (const d of upcoming.filter((x) => x.status === "published")) {
    for (const s of final) {
      const e = evaluate(s, { all: d.all }, d.version);
      decisions.set(`${s.id}:${d.drive.id}`, add("eligibility_decisions", { id: uuid(), college_id: A.id, student_id: s.id, drive_id: d.drive.id,
        rule_id: d.rule.id, rule_version: d.version, inputs: e.inputs, eligible: e.eligible, failed_clauses: e.failed, created_at: at(-2) }));
    }
  }

  // Past drives (last 6 months), chronological; one accepted offer takes a student out of later drives.
  const PAST = [
    { co: "Granite Infosystems", role: "Systems Engineer", slug: "sde", ctc: 4.2, day: -170 },
    { co: "Bluepeak Technologies", role: "Graduate Engineer – IT Services", slug: "sde", ctc: 4.5, day: -140 },
    { co: "Sahyadri Softworks", role: "Associate Software Engineer", slug: "fullstack", ctc: 5.5, day: -110 },
    { co: "Jio Star", role: "Analyst", slug: "data-analyst", ctc: 7, day: -80, fairness: true },
    { co: "Indus Dataworks", role: "Data Engineer", slug: "data-scientist-ml", ctc: 9, day: -50 },
    { co: "Zenith Payments", role: "Backend Engineer", slug: "backend", ctc: 12, day: -25 },
  ];
  const placedNow = new Set<string>();
  let fairness = { drive: "", rates: {} as Record<string, [number, number]> };
  for (const p of PAST) {
    const minCgpa = p.ctc >= 9 ? 7.5 : 6.5;
    const { drive } = addDrive(A, company.get(p.co)!, officerA,
      { ...p, status: "completed", rules: [[R.cgpa(minCgpa), R.maxBacklogs(p.ctc >= 9 ? 0 : 1), b27]] });
    const pool = final.filter((s) => !special.has(s) && !placedNow.has(s.id) && s.cgpa >= minCgpa && s.backlogs <= (p.ctc >= 9 ? 0 : 1));
    const applicants = p.fairness ? pool.filter((s) => s.gender).slice(0, 90) : pool.filter(() => chance(0.45));
    // Fairness demo: every category is shortlisted at the same rate (~43%); inside each category women are
    // shortlisted at ~0.5× the men's rate → gender impact ratio ≈ 0.54 (< 0.8, flagged); category min/max ≈ 0.90 (fine).
    const shortlisted = new Set<string>();
    if (p.fairness) {
      for (const cat of ["GEN", "OBC", "SC", "ST", "EWS"]) {
        const group = applicants.filter((s) => s.category === cat).sort((a, b) => b.ability - a.ability);
        const men = group.filter((s) => s.gender === "M");
        const women = group.filter((s) => s.gender === "F");
        const total = Math.round(0.43 * group.length);
        const nWomen = Math.round((0.5 * total * women.length) / (men.length + 0.5 * women.length || 1));
        [...women.slice(0, nWomen), ...men.slice(0, total - nWomen)].forEach((s) => shortlisted.add(s.id));
      }
      // [shortlisted, applicants] per gender and per category, for the log.
      const tally = (key: (s: Student) => string | null) => applicants.reduce((acc, s) => {
        const k = key(s)!;
        acc[k] = [(acc[k]?.[0] ?? 0) + (shortlisted.has(s.id) ? 1 : 0), (acc[k]?.[1] ?? 0) + 1];
        return acc;
      }, {} as Record<string, [number, number]>);
      fairness = { drive: drive.title as string, rates: { ...tally((s) => s.gender), ...tally((s) => s.category) } };
    } else applicants.forEach((s) => chance(sigmoid(-0.3 + 1.2 * s.ability)) && shortlisted.add(s.id));

    for (const s of applicants) {
      // stage = furthest stage reached; "rejected" = not shortlisted at screening.
      let stage = "rejected";
      if (chance(0.03) && !p.fairness) stage = "withdrawn"; // draw kept for the RNG sequence; the fairness drive has no withdrawals
      else if (shortlisted.has(s.id)) {
        stage = "shortlisted";
        if (chance(sigmoid(0.3 + 1.0 * s.ability))) {
          stage = "test";
          if (chance(sigmoid(0.2 + 1.0 * s.ability))) {
            stage = "interview";
            if (chance(0.55)) stage = "offer";
          }
        }
      }
      const app = add("applications", { id: uuid(), college_id: A.id, student_id: s.id, drive_id: drive.id, stage,
        resume_url: null, created_at: at(p.day - 14), updated_at: at(p.day + 3), stage_history: stageHistory(stage, at(p.day - 14), at(p.day + 3)) });
      if (stage === "offer") {
        const accepted = chance(0.85);
        add("offers", { id: uuid(), college_id: A.id, application_id: app.id, ctc_lpa: p.ctc, accepted, created_at: at(p.day + 5) });
        if (accepted) {
          placedNow.add(s.id);
          Object.assign(s.row, { outcome: "placed", ctc_lpa: p.ctc });
        }
      }
    }
  }

  // Open drives: some eligible students already applied (not the hero).
  for (const d of upcoming.filter((x) => x.status === "published")) {
    for (const s of final) {
      if (special.has(s) || placedNow.has(s.id) || !decisions.get(`${s.id}:${d.drive.id}`)!.eligible || !chance(0.3)) continue;
      const created = at(-int(1, 6));
      add("applications", { id: uuid(), college_id: A.id, student_id: s.id, drive_id: d.drive.id, stage: "applied", resume_url: null, created_at: created, updated_at: created,
        stage_history: stageHistory("applied", created, created) });
    }
  }

  // Recruiter (Frappe): approved access to the Frappe drive; 70% of its eligible students consent to share.
  const nimbus = upcoming[0];
  add("recruiter_access", { id: uuid(), college_id: A.id, recruiter_id: recruiterId, drive_id: nimbus.drive.id, approved_by: officerA, approved_at: at(-1), created_at: at(-2) });
  for (const s of final) {
    if (s !== hero && decisions.get(`${s.id}:${nimbus.drive.id}`)!.eligible && chance(0.7)) {
      add("share_consents", { id: uuid(), college_id: A.id, student_id: s.id, company_id: nimbus.drive.company_id, granted: true, created_at: at(-2), updated_at: at(-2) });
    }
  }

  // Invites: 20 companies, mixed statuses.
  const statuses = ["sent", "clicked", "accepted", "declined"] as const;
  const invites = [...company.values()].slice(10, 30).map((co, i) => {
    const status = statuses[i % 4];
    const slots = [int(20, 30), int(31, 45), int(46, 60)].map((d) => at(d, 10));
    const invite = add("invites", { id: uuid(), college_id: A.id, company_id: co.id, token: faker.string.alphanumeric(24), status, proposed_slots: slots,
      picked_slot: status === "accepted" ? slots[1] : null, sent_at: at(-int(10, 25)),
      clicked_at: status === "sent" ? null : at(-int(5, 9)), responded_at: ["accepted", "declined"].includes(status) ? at(-int(1, 4)) : null });
    invite.created_at = invite.sent_at;
    return invite;
  });

  add("workshops", { id: uuid(), college_id: A.id, skill_id: skillId.get("sql"), title: "SQL Bootcamp — CSE batch 2027", date: dateOnly(-42), batch: 2027, branch: "CSE", before_pct: 60, after_pct: 25, created_at: at(-50) });

  // Approvals (pending) + appeals (pending)
  const nimbusApplicants = final.filter((s) => !special.has(s) && decisions.get(`${s.id}:${nimbus.drive.id}`)!.eligible)
    .sort((a, b) => b.ability - a.ability).slice(0, 15);
  add("approvals", { id: uuid(), college_id: A.id, type: "shortlist", proposed_by: "shortlist-agent", status: "pending", created_at: at(-1),
    payload: { drive_id: nimbus.drive.id, drive: nimbus.drive.title, method: "explainable match score; no hidden factors", students: nimbusApplicants.map((s, i) => ({
      id: s.id, name: s.name, score: Math.round(92 - i * 2), reasons: [`${s.verified.size} verified skills`, `Eligible under rule v${nimbus.version}`] })) } });
  const orbitly = upcoming[1];
  const nearMiss = final.filter((s) => !special.has(s) && s.backlogs === 0 && ["CSE", "IT"].includes(s.branch) && s.cgpa >= 7.2 && s.cgpa < 7.5);
  add("approvals", { id: uuid(), college_id: A.id, type: "eligibility_override", proposed_by: "eligibility-agent", status: "pending", created_at: at(-1),
    payload: { student_id: nearMiss[0].id, drive_id: orbitly.drive.id, rule_version: orbitly.version,
      reason: `CGPA ${nearMiss[0].cgpa} is just below 7.5, but the student has ${nearMiss[0].verified.size} verified skills; coordinator requests an exception.` } });
  const accepted = invites.find((v) => v.status === "accepted")!;
  add("approvals", { id: uuid(), college_id: A.id, type: "slot_allocation", proposed_by: "scheduler-agent", status: "pending", created_at: at(0),
    payload: { invite_id: accepted.id, company_id: accepted.company_id, slot: accepted.picked_slot, venue: "Seminar Hall 2", note: "No clash with other drives that week." } });
  for (const s of nearMiss.slice(1, 3)) {
    add("appeals", { id: uuid(), college_id: A.id, created_at: at(-1), decision_id: decisions.get(`${s.id}:${orbitly.drive.id}`)!.id, student_id: s.id, status: "pending",
      reason: `My CGPA is ${s.cgpa}, only slightly below the 7.5 cut-off. I have verified projects in ${[...s.verified].slice(0, 2).map((x) => skillName.get(x)).join(" and ") || "my core subjects"}; please consider my application.` });
  }

  // Market trends (global): 12 months for 40 skills.
  const TREND: Record<string, [number, number]> = { docker: [24, 40], kubernetes: [12, 22], "generative-ai": [8, 30], "llm-orchestration": [2, 12],
    "prompt-engineering": [3, 10], typescript: [18, 28], jquery: [10, 4], php: [12, 7] };
  const TOP = ["python", "java", "javascript", "sql", "react", "nodejs", "aws", "git", "linux", "spring-boot", "rest-apis", "machine-learning",
    "data-structures", "excel", "power-bi", "pandas", "html", "css", "mongodb", "postgresql", "azure", "ci-cd", "c", "cpp", "django", "angular",
    "tableau", "communication", "system-design", "microservices", "redis", "fastapi", ...Object.keys(TREND)];
  for (const slug of TOP) {
    const [start, end] = TREND[slug] ?? [int(6, 35), 0];
    for (let m = 11; m >= 0; m--) {
      const month = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - m, 1)).toISOString().slice(0, 10);
      const v = TREND[slug] ? start + ((end - start) * (11 - m)) / 11 + gauss() : start + 1.2 * gauss();
      add("market_trends", { id: uuid(), skill_id: skillId.get(slug), month, demand_pct: round(Math.max(0.5, v), 1), source: "seed", created_at: `${month}T00:00:00.000Z` });
    }
  }

  // College B: 40 students, 3 companies, 2 drives — isolation demo only.
  for (let i = 1; i <= 40; i++) newStudent(B, universityId, i <= 25 ? "CSE" : "IT", 2027, i <= 25 ? i : i - 25);
  const bCompanies = ["Westcoast Softlabs", "Arabian Sea Analytics", "Sahyog Systems"].map((name) =>
    add("companies", { id: uuid(), college_id: B.id, name, sector: "IT services", contact_name: `${faker.person.firstName()} ${faker.person.lastName()}`,
      contact_email: `campus@${slugify(name).replace(/-/g, "")}.demo`, history: {}, created_at: ONBOARD }));
  addDrive(B, bCompanies[0], officerB, { role: "Software Engineer", slug: "sde", ctc: 6, day: 20, status: "published", rules: [[R.cgpa(6.5), b27]] });
  addDrive(B, bCompanies[1], officerB, { role: "Data Analyst", slug: "data-analyst", ctc: 5.5, day: 30, status: "published", rules: [[R.cgpa(6), b27]] });

  // Test-only coordinator for test:api (dept TEST: owns no students). Created after every other draw so nothing else shifts.
  staff("coord.test@sie.demo", "dept_coord", A, "TEST", "TEST-ONLY dept coordinator (dept TEST) used by npm run test:api; not for demos");

  return { A, B, hero, upcoming, decisions, fairness, current, final, placedNow };
}

// ── DB I/O ────────────────────────────────────────────────────────────
const INSERT_ORDER = ["universities", "colleges", "profiles", "companies", "recruiters", "students", "sources", "evidence", "student_skills",
  "skill_state_history", "mock_attempts", "learning_paths", "path_tasks", "jds", "drives", "eligibility_rules", "eligibility_decisions",
  "appeals", "applications", "offers", "approvals", "invites", "workshops", "recruiter_access", "share_consents", "market_trends"];
const TENANT_TABLES = INSERT_ORDER.filter((t) => !["universities", "colleges", "market_trends", "recruiters"].includes(t)).concat("audit_log");

async function insertAll(db: SupabaseClient, log: (m: string) => void) {
  for (const table of INSERT_ORDER) {
    let rows = T[table] ?? [];
    if (table === "drives") rows = rows.map((r) => ({ ...r, active_rule_id: null })); // rules reference drives; set after
    if (table === "market_trends") {
      // Global, survives resets: replace the seed's own rows (ids shift whenever the RNG sequence changes, so upsert-by-id duplicated them).
      const { error } = await db.from(table).delete().eq("source", "seed");
      if (error) throw new Error(`${table} (clear seed rows): ${error.message}`);
    }
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500);
      // defaultToNull: false → a key missing from some rows gets the column DEFAULT, not NULL.
      const opts = { defaultToNull: false };
      const { error } = await db.from(table).insert(chunk, opts);
      if (error) throw new Error(`${table}: ${error.message}`);
    }
    if (table === "eligibility_rules") {
      const { error } = await db.from("drives").upsert(T.drives, { defaultToNull: false });
      if (error) throw new Error(`drives.active_rule_id: ${error.message}`);
    }
    log(`${table}: ${rows.length}`);
  }
}

/**
 * The fast path (SUPABASE_DB_URL set): wipe + every insert + hero proof + SEED audit rows in ONE transaction over the
 * pooler. Each chunk is one statement: json_populate_recordset casts the JSON to the table's column types, and rows
 * are grouped by key set, so a missing key still gets the column DEFAULT. A dropped connection rolls the whole
 * transaction back and it's retried (up to 3 attempts), so a flaky network never leaves a half-seeded demo.
 */
async function sqlLoad(dbUrl: string, heroProof: { sources: Row[]; evidence: Row[] }, heroId: string, seedAudit: [string, Row][], log: (m: string) => void) {
  const insert = async (tx: postgres.TransactionSql, table: string, rows: Row[]) => {
    const groups = new Map<string, Row[]>();
    for (const r of rows) {
      const k = Object.keys(r).filter((c) => r[c] !== undefined).sort().join(",");
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    for (const [k, rs] of groups) {
      const cols = k.split(",");
      for (let i = 0; i < rs.length; i += 2000) {
        const chunk = tx.json(rs.slice(i, i + 2000) as postgres.JSONValue);
        await tx`insert into ${tx("public." + table)} ${tx(cols)} select ${tx(cols)} from jsonb_populate_recordset(null::${tx("public." + table)}, ${chunk})`;
      }
    }
  };
  for (let attempt = 1; ; attempt++) {
    const sql = postgres(dbUrl, { max: 1, connect_timeout: 10, idle_timeout: 5, prepare: false, onnotice: () => {} });
    const t = Date.now();
    try {
      await sql.begin(async (tx) => {
        await tx`delete from public.outbox where true`; // references colleges; not in admin_reset_demo (added in 0014)
        await tx`select public.admin_reset_demo()`;
        await tx`select public.admin_set_audit_triggers(false)`;
        await tx`delete from public.market_trends where source = 'seed'`;
        for (const table of INSERT_ORDER) {
          const t1 = Date.now();
          const rows = T[table] ?? [];
          await insert(tx, table, table === "drives" ? rows.map((r) => ({ ...r, active_rule_id: null })) : rows);
          if (table === "eligibility_rules") {
            const links = tx.json(T.drives.filter((d) => d.active_rule_id).map((d) => ({ id: d.id, active_rule_id: d.active_rule_id })) as postgres.JSONValue);
            await tx`update public.drives d set active_rule_id = x.active_rule_id from jsonb_to_recordset(${links}) as x(id uuid, active_rule_id uuid) where d.id = x.id`;
          }
          if (Date.now() - t1 > 300) log(`  ${table}: ${rows.length} rows in ${Date.now() - t1} ms`);
        }
        if (heroProof.sources.length) {
          await tx`delete from public.sources where student_id = ${heroId} and type in ${tx(heroProof.sources.map((x) => x.type as string))}`;
          await insert(tx, "sources", heroProof.sources);
          await insert(tx, "evidence", heroProof.evidence);
        }
        await tx`select public.admin_set_audit_triggers(true)`;
        for (const [college, payload] of seedAudit) {
          await tx`select public.log_audit(${college}::uuid, null, 'system', 'SEED', 'demo', ${payload.code as string}, ${tx.json(payload.body as postgres.JSONValue)})`;
        }
      });
      log(`bulk SQL load: wipe + ${INSERT_ORDER.reduce((a, t2) => a + (T[t2]?.length ?? 0), 0)} rows in one transaction, ${((Date.now() - t) / 1000).toFixed(1)}s (attempt ${attempt})`);
      return sql;
    } catch (e) {
      await sql.end({ timeout: 1 }).catch(() => {});
      const transient = /ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|CONNECT_TIMEOUT|CONNECTION_(CLOSED|ENDED|DESTROYED)|terminat/i.test(String((e as { code?: string }).code ?? "") + String(e));
      if (!transient || attempt >= 3) throw e;
      log(`bulk SQL load failed (${(e as Error).message}); rolled back, retrying (${attempt}/3)…`);
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
}

const AUTH_CONCURRENCY = 10;

/** Columns per table from the generated Insert types: required = NOT NULL without default; nullable = accepts null. */
function insertColumns(source: string, table: string) {
  const block = new RegExp(`\\n {6}${table}: \\{\\n {8}Row: \\{[\\s\\S]*?\\n {8}Insert: \\{\\n([\\s\\S]*?)\\n {8}\\}`).exec(source);
  if (!block) throw new Error(`preflight: table "${table}" not found in src/types/database.ts (run npm run db:types)`);
  const cols = [...block[1].matchAll(/^ {10}(\w+)(\??): (.*)$/gm)].map(([, name, opt, type]) => ({ name, optional: opt === "?", nullable: type.includes("null") }));
  return new Map(cols.map((c) => [c.name, c]));
}

/** Fail fast, before any write: missing required columns, NULLs into NOT NULL columns, unknown columns. */
function preflight(log: (m: string) => void) {
  const source = readFileSync("src/types/database.ts", "utf8");
  const problems: string[] = [];
  for (const table of INSERT_ORDER) {
    const rows = T[table] ?? [];
    if (!rows.length) continue;
    const cols = insertColumns(source, table);
    const keys = new Set(rows.flatMap((r) => Object.keys(r)));
    [...keys].filter((k) => !cols.has(k)).forEach((k) => problems.push(`${table}.${k}: not a column`));
    for (const c of cols.values()) {
      const missing = c.optional ? 0 : rows.filter((r) => r[c.name] === undefined).length;
      const nulls = c.nullable ? 0 : rows.filter((r) => r[c.name] === null).length;
      if (missing) problems.push(`${table}.${c.name}: missing in ${missing}/${rows.length} rows (NOT NULL, no default)`);
      if (nulls) problems.push(`${table}.${c.name}: null in ${nulls}/${rows.length} rows (NOT NULL)`);
    }
  }
  if (problems.length) throw new Error(`preflight failed — nothing was written:\n- ${problems.join("\n- ")}`);
  log(`preflight ok: ${INSERT_ORDER.filter((t) => T[t]?.length).length} tables match src/types/database.ts`);
}

/** Run fn over items with AUTH_CONCURRENCY workers, logging progress every 250. */
async function pool<T>(items: T[], label: string, log: (m: string) => void, fn: (item: T) => Promise<void>) {
  let next = 0;
  let done = 0;
  await Promise.all(Array.from({ length: AUTH_CONCURRENCY }, async () => {
    while (next < items.length) {
      await fn(items[next++]);
      if (++done % 250 === 0) log(`${label}: ${done}/${items.length}`);
    }
  }));
}

/** Owner-verified sources of the hero and their evidence, as stored (null-safe on a fresh DB). */
async function snapshotHeroProof(db: SupabaseClient, heroId: string) {
  const { data: sources, error } = await db.from("sources").select("*").eq("student_id", heroId).eq("owner_verified", true);
  if (error) throw new Error(`snapshot hero sources: ${error.message}`);
  const ids = (sources ?? []).map((s) => s.id as string);
  const { data: evidence, error: evErr } = ids.length
    ? await db.from("evidence").select("*").in("source_id", ids)
    : { data: [] as Row[], error: null };
  if (evErr) throw new Error(`snapshot hero evidence: ${evErr.message}`);
  return { sources: (sources ?? []) as Row[], evidence: (evidence ?? []) as Row[] };
}

async function restoreHeroProof(db: SupabaseClient, heroId: string, proof: { sources: Row[]; evidence: Row[] }) {
  const types = proof.sources.map((s) => s.type as string);
  const { error: delErr } = await db.from("sources").delete().eq("student_id", heroId).in("type", types);
  if (delErr) throw new Error(`restore hero sources (delete seeded): ${delErr.message}`);
  const { error } = await db.from("sources").insert(proof.sources);
  if (error) throw new Error(`restore hero sources: ${error.message}`);
  if (proof.evidence.length) {
    const { error: evErr } = await db.from("evidence").insert(proof.evidence);
    if (evErr) throw new Error(`restore hero evidence: ${evErr.message}`);
  }
}

/** Wipe tenant data + audit log (SQL; demo auth users are synced separately). */
async function cleanDemo(db: SupabaseClient, log: (m: string) => void) {
  await db.from("outbox").delete().not("id", "is", null); // references colleges; not in admin_reset_demo (added in 0014)
  const { error } = await db.rpc("admin_reset_demo");
  if (error) throw new Error(`admin_reset_demo: ${error.message} (are migrations 0006/0007 applied?)`);
  log("cleaned demo data");
}

/**
 * Make *.demo auth users match the generated set. User ids are deterministic (faker seed), so a re-seed
 * keeps every matching user instead of deleting and recreating ~1,250 of them (~110s of auth API calls).
 * Stale demo users (unknown id, or email moved to another id) are deleted first, so duplicates can't happen.
 */
async function syncAuthUsers(db: SupabaseClient, password: string, log: (m: string) => void) {
  const existing = new Map<string, { email?: string; app_metadata: Row }>();
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`listUsers: ${error.message}`);
    data.users.filter((u) => u.email?.endsWith(".demo")).forEach((u) => existing.set(u.id, u));
    if (data.users.length < 1000) break;
  }
  const wanted = new Map(authUsers.map((u) => [u.id, u]));
  const stale = [...existing.keys()].filter((id) => wanted.get(id)?.email !== existing.get(id)!.email);
  const keep = new Set([...existing.keys()].filter((id) => !stale.includes(id)));
  const missing = authUsers.filter((u) => !keep.has(u.id));
  const sameMeta = (a: Row, b: Row) => ["role", "college_id", "university_id"].every((k) => (a[k] ?? null) === (b[k] ?? null));
  // Login users always get the current DEMO_PASSWORD; others only if their app_metadata drifted.
  const refresh = authUsers.filter((u) => keep.has(u.id) && (u.password || !sameMeta(existing.get(u.id)!.app_metadata, u.app_metadata)));

  await pool(stale, "deleted stale auth users", log, async (id) => {
    const { error } = await db.auth.admin.deleteUser(id);
    if (error) throw new Error(`deleteUser ${id}: ${error.message}`);
  });
  await pool(missing, "created auth users", log, async (u) => {
    const { error } = await db.auth.admin.createUser({ id: u.id, email: u.email, email_confirm: true, app_metadata: u.app_metadata,
      ...(u.password ? { password } : {}) });
    if (error) throw new Error(`createUser ${u.email}: ${error.message}`);
  });
  await pool(refresh, "refreshed auth users", log, async (u) => {
    const { error } = await db.auth.admin.updateUserById(u.id, { app_metadata: u.app_metadata, ...(u.password ? { password } : {}) });
    if (error) throw new Error(`updateUser ${u.email}: ${error.message}`);
  });
  return { kept: keep.size, deleted: stale.length, created: missing.length, refreshed: refresh.length };
}

export async function runSeed() {
  const t0 = Date.now();
  const log = (m: string) => console.log(`[seed +${((Date.now() - t0) / 1000).toFixed(1)}s] ${m}`);
  const dry = process.argv.includes("--dry");
  const { env } = await import("@/lib/env");
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const db = createAdminClient();

  let skillId: Map<string, string>;
  if (dry) skillId = new Map(skills.map((s) => [s.slug, s.slug]));
  else {
    const { data, error } = await db.from("skills").select("id, slug");
    if (error || !data?.length) throw new Error(`skills not loaded (run npm run load:static): ${error?.message ?? "0 rows"}`);
    skillId = new Map(data.map((r) => [r.slug as string, r.id as string]));
  }
  const g = generate(skillId, { hero: { github: env.HERO_GITHUB_USERNAME, leetcode: env.HERO_LEETCODE_USERNAME, codeforces: env.HERO_CODEFORCES_HANDLE } });
  log(`generated ${authUsers.length} users, ${Object.values(T).reduce((a, r) => a + r.length, 0)} rows`);

  // Explanations from the real verification engine, so seeded skills read like recomputed ones.
  const { computeSkills } = await import("@/lib/engines/verification");
  const slugOf = new Map([...skillId].map(([slug, id]) => [id, slug]));
  const group = (rows: Row[]) => rows.reduce((m, r) => m.set(r.student_id as string, [...(m.get(r.student_id as string) ?? []), r]), new Map<string, Row[]>());
  const evBy = group(T.evidence);
  let mismatched = 0;
  for (const [studentId, rows] of group(T.student_skills)) {
    const computed = computeSkills({
      evidence: (evBy.get(studentId) ?? []).map((e) => ({ ...e, created_at: (e.created_at ?? e.observed_at) as string }) as never),
      existing: rows.map((r) => ({ slug: slugOf.get(r.skill_id as string)!, state: r.state, confidence: r.confidence, evidence_ids: r.evidence_ids,
        origin: r.origin, verified_at: r.verified_at ?? null }) as never),
      skills, now: new Date(NOW),
    });
    const bySlug = new Map(computed.map((c) => [c.slug, c]));
    for (const r of rows) {
      const c = bySlug.get(slugOf.get(r.skill_id as string)!);
      if (!c) continue;
      // e.g. a Codeforces rating ≥ 1200 logged for one DSA topic also proves the DSA umbrella skills: trust the engine.
      if (c.state !== r.state) {
        mismatched++;
        Object.assign(r, { state: c.state, confidence: c.confidence, evidence_ids: c.evidence_ids, expires_at: c.expires_at,
          verified_at: c.verified_at ?? r.verified_at ?? null });
      }
      Object.assign(r, { explanation: c.explanation, expiring_soon: c.expiring_soon, confidence: c.confidence });
    }
  }
  log(`skill explanations attached (${mismatched} seeded states corrected to the engine's)`);

  const f = g.fairness.rates;
  const r = (k: string) => f[k][0] / f[k][1];
  const cats = ["GEN", "OBC", "SC", "ST", "EWS"].filter((k) => f[k]);
  log(`fairness drive "${g.fairness.drive}": shortlisted M ${f.M.join("/")}, F ${f.F.join("/")} → gender impact ratio ${(r("F") / r("M")).toFixed(2)}; ` +
    `category rates ${cats.map((k) => `${k} ${f[k].join("/")}`).join(", ")} → min/max ${(Math.min(...cats.map(r)) / Math.max(...cats.map(r))).toFixed(2)}`);
  const heroDecisions = g.upcoming.filter((d) => d.status === "published").map((d) => {
    const e = g.decisions.get(`${g.hero.id}:${d.drive.id}`)!;
    return `${d.drive.title}: ${e.eligible ? "eligible" : `INELIGIBLE (${(e.failed_clauses as { text: string }[]).map((x) => x.text).join("; ")})`}`;
  });
  log(`hero eligibility:\n  ${heroDecisions.join("\n  ")}`);
  const placed27 = g.final.filter((s) => s.row.outcome === "placed").length;
  const cseIt = g.current.filter((s) => s !== g.hero && ["CSE", "IT"].includes(s.branch));
  const others = g.current.filter((s) => s !== g.hero);
  log(`storyline: SQL not verified for ${Math.round((100 * cseIt.filter((s) => !s.verified.has("sql")).length) / cseIt.length)}% of current CSE/IT; ` +
    `Docker verified for ${Math.round((100 * others.filter((s) => s.verified.has("docker")).length) / others.length)}% of current students`);
  log(`batch 2027 already placed via past drives: ${placed27}/${g.final.length}`);

  preflight(log);
  mkdirSync("ml", { recursive: true });
  writeFileSync("ml/training_data.csv", csv.join("\n") + "\n");
  log(`ml/training_data.csv: ${csv.length - 1} rows`);
  if (dry) {
    console.table(Object.fromEntries(Object.entries(T).map(([k, v]) => [k, v.length])));
    return;
  }

  // Rahul's real proof (sources he verified live + their evidence) survives re-seeds; restored after the insert below.
  const heroProof = await snapshotHeroProof(db, g.hero.id);
  log(`hero proof snapshot: ${heroProof.sources.length} sources, ${heroProof.evidence.length} evidence`);
  const seedAudit = [g.A, g.B].map((c) => [c.id, { code: c.code, body: { message: "demo data seeded", faker_seed: 2026,
    counts: Object.fromEntries(TENANT_TABLES.filter((t) => t !== "audit_log").map((t) => [t, (T[t] ?? []).filter((r) => r.college_id === c.id).length])) } }] as [string, Row]);
  let sql: postgres.Sql | null = null;
  if (env.SUPABASE_DB_URL) {
    const tAuth = Date.now();
    const a = await syncAuthUsers(db, env.DEMO_PASSWORD, log);
    log(`auth users synced in ${((Date.now() - tAuth) / 1000).toFixed(1)}s: ${a.kept} kept, ${a.deleted} stale deleted, ${a.created} created, ${a.refreshed} refreshed`);
    sql = await sqlLoad(env.SUPABASE_DB_URL, heroProof, g.hero.id, seedAudit, log);
  } else await restLoad();

  async function restLoad() {
    log("SUPABASE_DB_URL not set: slow path over the REST API (set it for the bulk SQL load)");
    await cleanDemo(db, log);
    const { error: offErr } = await db.rpc("admin_set_audit_triggers", { p_enabled: false });
    if (offErr) throw new Error(`admin_set_audit_triggers: ${offErr.message}`);
    try {
      const tAuth = Date.now();
      const a = await syncAuthUsers(db, env.DEMO_PASSWORD, log);
      log(`auth users synced in ${((Date.now() - tAuth) / 1000).toFixed(1)}s (concurrency ${AUTH_CONCURRENCY}): ` +
        `${a.kept} kept, ${a.deleted} stale deleted, ${a.created} created, ${a.refreshed} refreshed`);
      await insertAll(db, log);
    } finally {
      // ponytail: a crash between disable and here would leave row auditing off; this finally (and admin_reset_demo) re-enables it.
      const { error } = await db.rpc("admin_set_audit_triggers", { p_enabled: true });
      if (error) console.error(`!! failed to re-enable audit triggers: ${error.message}`);
    }

    if (heroProof.sources.length) await restoreHeroProof(db, g.hero.id, heroProof);
    for (const [college, payload] of seedAudit) {
      const { error } = await db.rpc("log_audit", { p_college: college, p_actor: null, p_actor_type: "system", p_action: "SEED", p_entity: "demo",
        p_entity_id: payload.code, p_payload: payload.body });
      if (error) throw new Error(`log_audit: ${error.message}`);
    }
  }

  if (heroProof.sources.length) {
    const { recomputeStudentSkills } = await import("@/lib/skills");
    const rc = await recomputeStudentSkills(g.hero.id, { reason: "re-seed: restored owner-verified sources" });
    log(`hero proof restored: ${heroProof.sources.map((s) => s.type).join(", ")} + ${heroProof.evidence.length} evidence rows → ` +
      `${rc.changed} skills recomputed (${rc.verified} verified)`);
  }
  // Hero path from his real (restored) skill states + market trends, so the demo shows the Docker node with its project brief.
  const { generatePath } = await import("@/lib/learning-path");
  await generatePath(g.hero.id, "backend", { id: null, type: "system" });
  log("hero learning path regenerated (backend)");

  // Uploads to check, old JDs, at-risk scores.
  const { addDemoExtras } = await import("./demo-extras");
  await addDemoExtras(log);

  // Summary: counts per table per college, read back from the DB (one SQL query on the fast path).
  const summary: Record<string, { [k: string]: number }> = {};
  let globals: (readonly [string, number])[];
  if (sql) {
    const q = TENANT_TABLES.map((t) => `select '${t}' t, college_id::text c, count(*)::int n from public.${t} group by 2`)
      .concat(["universities", "recruiters", "market_trends"].map((t) => `select '${t}', null, count(*)::int from public.${t}`)).join(" union all ");
    const rows = await sql.unsafe<{ t: string; c: string | null; n: number }[]>(q);
    await sql.end({ timeout: 5 });
    const code = new Map([[g.A.id, g.A.code], [g.B.id, g.B.code]]);
    for (const t of TENANT_TABLES) summary[t] = { [g.A.code]: 0, [g.B.code]: 0 };
    for (const r of rows) if (r.c && code.has(r.c) && summary[r.t]) summary[r.t][code.get(r.c)!] = r.n;
    globals = rows.filter((r) => r.c === null && !TENANT_TABLES.includes(r.t)).map((r) => [r.t, r.n] as const);
  } else {
    const count = async (table: string, college: string) =>
      (await db.from(table).select("*", { count: "exact", head: true }).eq("college_id", college)).count ?? 0;
    await Promise.all(TENANT_TABLES.map(async (t) => {
      summary[t] = { [g.A.code]: await count(t, g.A.id), [g.B.code]: await count(t, g.B.id) };
    }));
    globals = await Promise.all(["universities", "recruiters", "market_trends"].map(async (t) =>
      [t, (await db.from(t).select("*", { count: "exact", head: true })).count ?? 0] as const));
  }
  console.log("\nRows per college:");
  console.table(Object.fromEntries(TENANT_TABLES.map((t) => [t, summary[t]])));
  console.log("Global:", Object.fromEntries(globals), "| auth users:", authUsers.length);

  const lines = [
    "# Demo logins", "",
    `Generated by \`npm run seed\` (faker seed 2026). Password for every login below: the \`DEMO_PASSWORD\` value in \`.env.local\` (default \`Quasar@2026\`).`,
    "Other students (`<rollno>@sie.demo`, `<rollno>@wit.demo`) exist for data only and have no password.", "",
    "| Email | Role | Who |", "|---|---|---|", ...logins.map((l) => `| ${l.email} | ${l.role} | ${l.who} |`), "",
    "## Hero eligibility (open drives)", "", ...heroDecisions.map((d) => `- ${d}`), "",
  ];
  writeFileSync("docs/demo-logins.md", lines.join("\n"));
  console.log("\nDemo logins (password = DEMO_PASSWORD):");
  console.table(logins);
  log("done → docs/demo-logins.md");
}

if (require.main === module) {
  runSeed().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
