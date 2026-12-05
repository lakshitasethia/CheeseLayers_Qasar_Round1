// Sample data for preview mode. People, colleges, drives, CTCs, rule versions and the CGPA reason follow the seeded
// demo (scripts/seed.ts, docs/demo-logins.md). Handles, repos, scores and questions are made up for the preview.
import type { Drive, Evidence, Me, MockSummary, Notification, SkillView, Source, Student } from "@/components/student/types";

const DAY = 86_400_000;
export const daysFromNow = (d: number, hour = 9) => {
  const t = new Date(Date.now() + d * DAY);
  t.setHours(hour, 30, 0, 0);
  return t.toISOString();
};

export const STUDENT: Student = {
  id: "preview-rahul", college_id: "preview-sie", roll_no: "SIE27CSE042", full_name: "Rahul Sharma", dob: "2005-03-14", branch: "CSE", batch: 2027,
  cgpa: 7.4, active_backlogs: 0, past_backlogs: 0, pct_10: 88.2, pct_12: 81.6, gender: null, category: null, fairness_consent: false,
  target_role: "backend", outcome: null, ctc_lpa: null, is_minor: false,
};

export const PROFILE: Me["profile"] = {
  id: "preview-rahul", role: "student", college_id: "preview-sie", university_id: null, dept: "CSE", full_name: "Rahul Sharma", email: "rahul@sie.demo",
};
export const COLLEGE: Me["college"] = { id: "preview-sie", name: "Sanghvi Institute of Engineering (Demo)", code: "SIE", tier: null };

export const SOURCES: Source[] = [
  { id: "src-gh", type: "github", handle: "rahul-demo", consent_on: true, owner_verified: true, last_synced: daysFromNow(-1), consent_granted_at: daysFromNow(-40), revoked_at: null },
  { id: "src-cv", type: "resume", handle: null, consent_on: true, owner_verified: true, last_synced: daysFromNow(-20), consent_granted_at: daysFromNow(-20), revoked_at: null },
  { id: "src-lc", type: "leetcode", handle: "rahul_demo", consent_on: true, owner_verified: false, last_synced: null, consent_granted_at: daysFromNow(-3), revoked_at: null },
];

const ev = (id: string, type: string, title: string, url: string | null, observed: number, contribution: string) => ({
  id, type, title, url, observed_at: daysFromNow(observed), contribution,
});
const GH = "https://github.com/rahul-demo";

type Exp = NonNullable<SkillView["explanation"]>;
const skill = (
  slug: string, name: string, category: string, state: SkillView["state"], confidence: number, origin: string,
  verified: number | null, expires: number | null, summary: string, reasons: string[], evidence: Exp["evidence"], integrityNotes: string[] = [],
): SkillView => {
  const verified_at = verified === null ? null : daysFromNow(verified);
  const expires_at = expires === null ? null : daysFromNow(expires);
  return {
    slug, name, category, state, confidence, origin, verified_at, expires_at, expiring_soon: state === "verified" && expires !== null && expires <= 30,
    explanation: { state, confidence, summary, reasons, evidence, verified_at, expires_at, integrityNotes },
  };
};

export const SKILLS: SkillView[] = [
  skill("python", "Python", "backend", "verified", 0.9, "evidence", -200, 165, "Verified from your own GitHub repositories with commits spread over many days.",
    ["Python is the main language of 2 repositories you own", "41 commits on 23 different days"],
    [ev("e1", "repo", "rahul-demo/library-api", `${GH}/library-api`, -12, "Python 78% of the code, 29 commits on 17 days"),
     ev("e2", "repo", "rahul-demo/expense-bot", `${GH}/expense-bot`, -60, "Python 91% of the code, 12 commits on 6 days")]),
  skill("rest-apis", "REST APIs", "backend", "verified", 0.8, "evidence", -150, 215, "Verified from route handlers in your library-api repository.",
    ["Flask routes with GET/POST/PUT/DELETE handlers found in your code"], [ev("e1", "repo", "rahul-demo/library-api", `${GH}/library-api`, -12, "12 REST endpoints")]),
  skill("sql", "SQL", "backend", "verified", 0.75, "evidence", -30, 335, "Verified from a .sql schema file in a repository you own.",
    ["db_schema.sql defines 6 tables with keys and joins"], [ev("e1", "repo", "rahul-demo/library-api", `${GH}/library-api`, -12, "db_schema.sql found")]),
  skill("git", "Git", "cloud_devops", "verified", 0.8, "evidence", -200, 165, "Verified from branching and merge history across your repositories.",
    ["Branches and merges in 2 repositories"], [ev("e2", "repo", "rahul-demo/expense-bot", `${GH}/expense-bot`, -60, "4 branches, 3 merges")]),
  skill("data-structures", "Data Structures", "dsa", "verified", 0.85, "evidence", -90, 275, "Verified from your GitHub practice repo and mock-drive coding scores.",
    ["Mock drive coding round 71% on arrays and hashing"], [ev("e4", "mock", "Mock Drive (backend): 42/70", null, -9, "data-structures 71%")]),
  skill("javascript", "JavaScript", "frontend", "verified", 0.72, "evidence", -340, 24, "Verified from a JavaScript project, but the proof is close to a year old.",
    ["JavaScript is the main language of 1 repository you own", "Newest commit is 11 months old"],
    [ev("e3", "repo", "rahul-demo/portfolio", `${GH}/portfolio`, -340, "JavaScript 64% of the code")]),
  skill("docker", "Docker", "cloud_devops", "claimed", 0.3, "resume", null, null, "Listed on your resume, but nothing you've linked uses Docker yet.",
    ["Claimed from your resume import", "No Dockerfile or docker-compose.yml in your repositories"], []),
  skill("react", "React", "frontend", "claimed", 0.4, "evidence", null, null, "Found in one repository, but almost all of it arrived in a single upload.",
    ["react is a dependency of portfolio", "2 commits on 1 day"], [ev("e3", "repo", "rahul-demo/portfolio", `${GH}/portfolio`, -340, "react dependency, 2 commits on 1 day")],
    ["Most of this code was added in one commit. Keep building in this repo, or take the quiz, to verify it."]),
  skill("java", "Java", "backend", "claimed", 0.2, "resume", null, null, "Listed on your imported resume. A resume alone never verifies a skill.", ["Claimed from your resume import"], []),
  skill("linux", "Linux", "cloud_devops", "expired", 0.3, "evidence", -420, -55, "Was verified, but the newest proof is more than 12 months old.",
    ["Shell scripts in a repository last touched 14 months ago"], []),
];

export const EVIDENCE: (Evidence & { source: string })[] = [
  { id: "e1", source: "github", type: "repo", title: "rahul-demo/library-api", url: `${GH}/library-api`, observed_at: daysFromNow(-12), status: "accepted", created_at: daysFromNow(-40),
    meta: { languages: ["Python", "HTML"], commits: 29, distinctDays: 17, singleDumpRisk: false, owner_verified: true } },
  { id: "e2", source: "github", type: "repo", title: "rahul-demo/expense-bot", url: `${GH}/expense-bot`, observed_at: daysFromNow(-60), status: "accepted", created_at: daysFromNow(-40),
    meta: { languages: ["Python"], commits: 12, distinctDays: 6, singleDumpRisk: false, owner_verified: true } },
  { id: "e3", source: "github", type: "repo", title: "rahul-demo/portfolio", url: `${GH}/portfolio`, observed_at: daysFromNow(-340), status: "accepted", created_at: daysFromNow(-40),
    meta: { languages: ["JavaScript", "CSS"], commits: 2, distinctDays: 1, singleDumpRisk: true, owner_verified: true } },
  { id: "e4", source: "mock", type: "mock", title: "Mock Drive (backend): 42/70", url: null, observed_at: daysFromNow(-9), status: "accepted", created_at: daysFromNow(-9), meta: {} },
  { id: "e5", source: "resume", type: "resume", title: "Resume import (rahul_resume.pdf)", url: null, observed_at: daysFromNow(-20), status: "accepted", created_at: daysFromNow(-20),
    meta: { skills: ["python", "java", "docker", "sql"], claimedOnly: true } },
];

const ROUNDS = [{ name: "Online assessment", type: "test" }, { name: "Technical interview", type: "interview" }, { name: "HR interview", type: "interview" }];
const drive = (id: string, company: string, role: string, ctc: number, day: number, eligible: boolean, ruleVersion: number, reasons: string[]): Drive => ({
  id, title: `${company} – ${role}`, driveDate: daysFromNow(day), status: "published", rounds: ROUNDS,
  company: { id: `co-${id}`, name: company }, jd: { role, ctc_lpa: ctc },
  decision: { id: `dec-${id}`, eligible, ruleVersion, decidedAt: daysFromNow(-2), reasons, viaOverride: false, overrideComment: null, appeal: null },
  application: null,
});
/** Role slug of each drive's JD (seed UPCOMING list). */
export const DRIVE_ROLE: Record<string, string> = { kavach: "fullstack", nimbus: "backend", orbitly: "sde", pixelcraft: "frontend" };
export const DRIVES: Drive[] = [
  drive("kavach", "Jio Star", "Software Engineer", 8, 14, true, 1, []),
  drive("nimbus", "Frappe", "Backend Developer", 9.5, 21, true, 1, []),
  drive("orbitly", "ZS Associates", "Software Development Engineer", 14, 28, false, 2, ["CGPA 7.4 < 7.5 (rule v2)"]),
  drive("pixelcraft", "Nomura", "Frontend Developer", 7, 35, true, 1, []),
];

export const NOTIFICATIONS: Notification[] = [
  { id: "n1", title: "Eligibility checked for 4 drives", body: "You're eligible for Jio Star, Frappe and Nomura.", link: "/student/drives", read: false, created_at: daysFromNow(-2) },
  { id: "n2", title: "JavaScript proof expires soon", body: "Your JavaScript evidence is almost 12 months old. Push new work or take the quiz.", link: "/student/skills", read: false, created_at: daysFromNow(-1) },
];

export const PAST_MOCK: MockSummary & { report: unknown } = {
  id: "mock-past", role: "backend", status: "completed", aptitude_score: 21, aptitude_max: 30, coding_score: 10, coding_max: 20, interview_score: 11, interview_max: 20,
  weak_topics: ["docker", "problem-solving"], started_at: daysFromNow(-9, 10), completed_at: daysFromNow(-9, 12),
  report: {
    rounds: {
      aptitude: { score: 21, max: 30, byTopic: { quant: 80, logical: 70, verbal: 60 } },
      coding: { score: 10, max: 20, problems: [{ title: "Pair With Target Sum", passed: 7, total: 10 }, { title: "Merge Meeting Slots", passed: 3, total: 10 }] },
      interview: { score: 11, max: 20, byTopic: { "rest-apis": 75, sql: 62, docker: 35 } },
    },
    weakTopics: ["docker", "problem-solving"],
    summary: "Marks were lost mainly in Docker and problem solving. Focus there before the next attempt.",
  },
};

// Copied from GET /api/students/me/privacy (WHAT_WE_STORE).
export const WHAT_WE_STORE = [
  { category: "Academic record", data: "Name, DOB, roll no, branch, batch, 10th/12th %, CGPA, backlogs",
    why: "To check drive eligibility. Your college supplies or confirms these; only your college's placement staff can see them." },
  { category: "Fairness data (optional)", data: "Gender and category, only if you consent",
    why: "Used only to check that shortlists treat groups fairly. Never used to rank you, never shown to recruiters." },
  { category: "Connected sources", data: "Public profiles you connect (GitHub, LeetCode, Codeforces, Credly, Coursera, LinkedIn)",
    why: "Read-only, to turn your real work into verified skills. Turn consent off and we delete the evidence from that source." },
  { category: "Skills and evidence", data: "Skills with their state (claimed / verified / expired) and the links proving them",
    why: "So you, your college and (with your consent) recruiters can see why a skill is verified." },
  { category: "Mock drives and learning paths", data: "Scores, weak topics, tasks you complete",
    why: "To show where you lose marks and what to practise next." },
  { category: "Sharing with companies", data: "Which companies may view your profile",
    why: "Recruiters see your profile only if you said yes to their company AND your college approved their access." },
  { category: "Activity log", data: "Who changed or viewed your records, and when",
    why: "A tamper-evident audit trail, so every decision about you can be checked later." },
];

// ── preview question bank (written for the preview; the real bank never reaches the browser) ──
export type PQ = { id: string; topic: string; question: string; options: string[]; answer: number };
export const APTITUDE: PQ[] = [
  { id: "pa1", topic: "quant", question: "A laptop's price rises from ₹40,000 to ₹46,000. By what percentage did it rise?", options: ["12%", "15%", "18%", "20%"], answer: 1 },
  { id: "pa2", topic: "quant", question: "A train covers 180 km in 2 hours 30 minutes. What is its average speed?", options: ["64 km/h", "70 km/h", "72 km/h", "75 km/h"], answer: 2 },
  { id: "pa3", topic: "logical", question: "If all coders are thinkers and some thinkers are writers, which must be true?", options: ["All writers are coders", "Some coders are writers", "All coders are thinkers", "No thinker is a coder"], answer: 2 },
  { id: "pa4", topic: "logical", question: "Find the next number: 3, 8, 15, 24, 35, ?", options: ["46", "48", "49", "50"], answer: 1 },
  { id: "pa5", topic: "verbal", question: "Choose the word closest in meaning to 'meticulous'.", options: ["Careless", "Thorough", "Hasty", "Generous"], answer: 1 },
  { id: "pa6", topic: "verbal", question: "Pick the correctly punctuated sentence.", options: ["Its a good plan, isnt it?", "It's a good plan, isn't it?", "Its' a good plan, isn't it?", "It's a good plan isnt it?"], answer: 1 },
];
export const CODING = [
  { id: "pc1", topic: "arrays", title: "Second Largest Distinct Value", difficulty: 1, marks: 10, tags: ["arrays"],
    statement: "Given n integers, print the second largest distinct value. If it doesn't exist, print -1.",
    inputFormat: "Line 1: n. Line 2: n space-separated integers.", outputFormat: "One integer.", constraints: "1 ≤ n ≤ 10^5; |a[i]| ≤ 10^9",
    sampleTests: [{ stdin: "5\n4 9 2 9 7\n", stdout: "7\n" }, { stdin: "3\n5 5 5\n", stdout: "-1\n" }] },
];
export const INTERVIEW = [
  { id: "pi1", topic: "rest-apis", question: "How would you design the API for a library's book-borrowing feature? Walk through the endpoints and status codes.",
    points: ["Resource-oriented endpoints", "Correct HTTP methods", "Meaningful status codes", "Validation and error responses", "Idempotency or concurrency on borrowing"] },
  { id: "pi2", topic: "docker", question: "What problem does Docker solve for a backend team, and how would you containerise a Flask API?",
    points: ["Consistent environments", "Dockerfile with a slim base image", "Dependency install layer caching", "Exposing the port and running with a WSGI server", "Using docker-compose for the database"] },
];
export const QUIZZES: Record<string, PQ[]> = {
  sql: [
    { id: "qs1", topic: "sql", question: "Which clause filters groups after aggregation?", options: ["WHERE", "HAVING", "ORDER BY", "LIMIT"], answer: 1 },
    { id: "qs2", topic: "sql", question: "A LEFT JOIN returns…", options: ["Only matching rows", "All rows from the right table", "All rows from the left table, matched where possible", "A cross product"], answer: 2 },
    { id: "qs3", topic: "sql", question: "Which constraint stops duplicate values in a column?", options: ["CHECK", "DEFAULT", "UNIQUE", "FOREIGN KEY"], answer: 2 },
    { id: "qs4", topic: "sql", question: "COUNT(column) ignores…", options: ["Zeros", "NULLs", "Duplicates", "Negative numbers"], answer: 1 },
    { id: "qs5", topic: "sql", question: "Which statement removes a table and its definition?", options: ["DELETE", "TRUNCATE", "DROP", "REMOVE"], answer: 2 },
  ],
  docker: [
    { id: "qd1", topic: "docker", question: "What does a Dockerfile describe?", options: ["A running container", "How to build an image", "A network", "A volume backup"], answer: 1 },
    { id: "qd2", topic: "docker", question: "Which command lists running containers?", options: ["docker images", "docker ps", "docker build", "docker pull"], answer: 1 },
    { id: "qd3", topic: "docker", question: "Why copy requirements.txt before the app code in a Dockerfile?", options: ["It's required by Docker", "To reuse the cached dependency layer", "To shrink the image", "To run as root"], answer: 1 },
    { id: "qd4", topic: "docker", question: "docker-compose is mainly used to…", options: ["Write Dockerfiles", "Run several related containers together", "Push images", "Scan images"], answer: 1 },
    { id: "qd5", topic: "docker", question: "Data that must survive a container restart belongs in…", options: ["The image", "A volume", "An environment variable", "The build cache"], answer: 1 },
  ],
};
