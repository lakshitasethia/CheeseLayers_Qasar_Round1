// Preview-mode stand-in for the /api routes the student pages call. Same paths, methods and response shapes as
// the real route handlers; state lives in sessionStorage. Loaded only when PREVIEW is on.
import rolesJson from "../../../data/roles.json";
import { SKILLS as TAXONOMY } from "@/components/student/labels";
import type { Drive, Evidence, Match, Me, MockSummary, Notification, SkillView, Source, Student } from "@/components/student/types";
import { attemptEnds, blockedUntil, MAX_SWITCHES, QUIZ_MINUTES, QUIZ_RETRY_HOURS } from "@/lib/engines/mock-rules";
import * as D from "./data";

export class PreviewError {
  constructor(public status: number, public message: string, public details?: unknown) {}
}
const fail = (status: number, message: string, details?: unknown): never => {
  throw new PreviewError(status, message, details);
};

type Mock = MockSummary & {
  report: unknown;
  switches?: number;
  state?: {
    aptitude?: { startedAt: string; result?: { score: number; max: number; byTopic: Record<string, number>; late: boolean; submittedAt: string } };
    coding?: { startedAt: string; problems: Record<string, { id: string; title: string; tags: string[]; passed: number; total: number; marks: number; late: boolean; tests: boolean[] }> };
    interview?: { answers: Record<string, { id: string; topic: string; question: string; score: number; marks: number; covered: string[]; missed: string[]; feedback: string }> };
  };
};
type State = {
  student: Student; sources: Source[]; skills: SkillView[]; evidence: (Evidence & { source: string })[]; drives: Drive[]; notifications: Notification[];
  mocks: Mock[]; quizzes: Record<string, { skill: string; ids: string[]; done: boolean; switches: number }>; shares: { companyId: string; company: string; granted: boolean; updatedAt: string }[];
  codes: Record<string, string>;
  editAccess?: { status: "pending" | "allowed" | "used"; reason: string; requested_at: string };
};

const KEY = "placify-preview-v1";
const fresh = (): State => ({
  student: structuredClone(D.STUDENT), sources: structuredClone(D.SOURCES), skills: structuredClone(D.SKILLS), evidence: structuredClone(D.EVIDENCE),
  drives: structuredClone(D.DRIVES), notifications: structuredClone(D.NOTIFICATIONS), mocks: [structuredClone(D.PAST_MOCK)], quizzes: {}, shares: [], codes: {},
});
let state: State | null = null;
const st = (): State => {
  if (!state) {
    try {
      state = JSON.parse(sessionStorage.getItem(KEY) ?? "null") ?? fresh();
    } catch {
      state = fresh();
    }
  }
  return state!;
};
const save = () => sessionStorage.setItem(KEY, JSON.stringify(state));
export function resetPreview() {
  state = fresh();
  save();
}

const now = () => new Date().toISOString();
function omit<T extends object, K extends keyof T>(o: T, ...keys: K[]): Omit<T, K> {
  const c = { ...o };
  for (const k of keys) delete c[k];
  return c;
}
const uid = () => Math.random().toString(36).slice(2, 10);
const taxon = (slug: string) => TAXONOMY.find((k) => k.slug === slug);
const notify = (title: string, body: string, link: string | null) => st().notifications.unshift({ id: uid(), title, body, link, read: false, created_at: now() });

// ── matching: same formula as lib/engines/matching.ts (weighted % of required skills that are Verified) ──
type Role = { slug: string; name: string; skills: { slug: string; weight: number; required: boolean }[] };
const ROLES = rolesJson as Role[];
const requirement = (roleSlug: string) => {
  const r = ROLES.find((x) => x.slug === roleSlug) ?? ROLES[0];
  return { label: r.name, roleSlug: r.slug, skills: r.skills.map((s) => ({ ...s, name: taxon(s.slug)?.name ?? s.slug })) };
};
const list = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
function match(roleSlug: string): Match {
  const req = requirement(roleSlug);
  const mine = new Map(st().skills.map((k) => [k.slug, k]));
  const matched: Match["matched"] = [];
  const unproven: Match["unproven"] = [];
  const missing: Match["missing"] = [];
  for (const r of req.skills) {
    const k = mine.get(r.slug);
    if (k?.state === "verified") {
      const e = k.explanation?.evidence[0];
      matched.push({ ...r, confidence: k.confidence ?? 0, topEvidence: e ? { title: e.title, url: e.url, type: e.type } : null });
    } else if (k) unproven.push({ ...r, state: k.state as "claimed" | "expired" });
    else missing.push(r);
  }
  const total = req.skills.reduce((a, s) => a + s.weight, 0);
  const got = matched.reduce((a, s) => a + s.weight, 0);
  const byWeight = (xs: { name: string; weight: number }[]) => [...xs].sort((a, b) => b.weight - a.weight).map((s) => s.name);
  const parts = [`Matches ${matched.length} of ${req.skills.length} required skills with proof`];
  if (unproven.length) parts.push(`${list(byWeight(unproven).slice(0, 3))}${unproven.length > 3 ? ` and ${unproven.length - 3} more` : ""} ${unproven.length === 1 ? "is" : "are"} unproven`);
  if (missing.length) parts.push(`${list(byWeight(missing).slice(0, 3))}${missing.length > 3 ? ` and ${missing.length - 3} more` : ""} ${missing.length === 1 ? "is" : "are"} missing`);
  return { score: total ? Math.round((got / total) * 1000) / 10 : 0, matched, unproven, missing, explanation: parts.join("; ") + "." };
}
const roleOf = (q: URLSearchParams) => q.get("role") || st().student.target_role || "sde";

function priority(roleSlug: string) {
  const req = requirement(roleSlug);
  const mine = new Map(st().skills.map((k) => [k.slug, k]));
  const upcoming = st().drives.map((d) => requirement(D.DRIVE_ROLE[d.id]));
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const items = req.skills
    .filter((r) => mine.get(r.slug)?.state !== "verified")
    .map((r) => {
      const share = upcoming.filter((u) => u.skills.some((s) => s.slug === r.slug && s.required)).length / upcoming.length;
      const reasons = [`weight ${r.weight} for ${req.label}${r.required ? " (must-have)" : ""}`];
      if (share) reasons.push(`required by ${pct(share)} of upcoming drives`);
      return {
        slug: r.slug, name: r.name, state: (mine.get(r.slug)?.state ?? "missing") as "claimed" | "expired" | "missing",
        priority: Math.round(r.weight * (1 + share) * 100) / 100, reason: `${r.name}: ${reasons.join("; ")}.`,
        factors: { roleWeight: r.weight, upcomingShare: Math.round(share * 100) / 100, marketBoost: 0, pastHireShare: 0 },
      };
    })
    .sort((a, b) => b.priority - a.priority);
  return { role: req.roleSlug, label: req.label, items };
}

// ── skills ──
function setSkill(slug: string, state: SkillView["state"], reason: string, evidence?: NonNullable<SkillView["explanation"]>["evidence"][number]) {
  const s = st();
  let k = s.skills.find((x) => x.slug === slug);
  const t = taxon(slug);
  if (!k) {
    k = { slug, name: t?.name ?? slug, category: t?.category ?? "core_cs", state: "claimed", confidence: 0.2, origin: "self", verified_at: null, expires_at: null,
      expiring_soon: false, explanation: { state: "claimed", confidence: 0.2, summary: "", reasons: [], evidence: [], verified_at: null, expires_at: null, integrityNotes: [] } };
    s.skills.push(k);
  }
  const exp = k.explanation!;
  if (state === "verified") {
    k.state = "verified";
    k.confidence = Math.max(k.confidence ?? 0, 0.75);
    k.verified_at = now();
    k.expires_at = new Date(Date.now() + 365 * 86_400_000).toISOString();
    k.expiring_soon = false;
    exp.summary = `Verified: ${reason}.`;
  } else {
    k.state = state;
    exp.summary = reason;
  }
  exp.state = k.state;
  exp.confidence = k.confidence ?? 0;
  exp.verified_at = k.verified_at;
  exp.expires_at = k.expires_at;
  exp.reasons = [reason, ...exp.reasons].slice(0, 4);
  if (evidence) exp.evidence = [evidence, ...exp.evidence];
}
const claimed = (slugs: string[], origin: string, summary: string) => {
  const s = st();
  const added: string[] = [];
  for (const slug of slugs) {
    if (s.skills.some((k) => k.slug === slug) || !taxon(slug)) continue;
    setSkill(slug, "claimed", summary);
    s.skills.find((k) => k.slug === slug)!.origin = origin;
    added.push(slug);
  }
  return added;
};
const history = (k: SkillView) =>
  k.state === "verified"
    ? [{ from_state: "claimed", to_state: "verified", reason: k.explanation?.reasons[0] ?? null, evidence_id: k.explanation?.evidence[0]?.id ?? null, created_at: k.verified_at ?? now() },
       { from_state: null, to_state: "claimed", reason: "first seen", evidence_id: null, created_at: new Date(Date.parse(k.verified_at ?? now()) - 86_400_000).toISOString() }]
    : [{ from_state: null, to_state: k.state, reason: k.explanation?.reasons[0] ?? null, evidence_id: null, created_at: k.verified_at ?? new Date(Date.now() - 20 * 86_400_000).toISOString() }];

// ── mock drive ──
const mockQuestions = () => ({
  aptitude: D.APTITUDE.map((q) => ({ ...omit(q, "answer"), ref: q.id })),
  coding: D.CODING.map((q) => ({ ...q, ref: q.id })),
  interview: D.INTERVIEW.map((q) => ({ ...omit(q, "points"), ref: q.id, role: "backend" })),
  limits: { aptitudeMinutes: 30, codingMinutes: 60 },
});
const getMock = (id: string) => st().mocks.find((m) => m.id === id) ?? fail(404, "Mock attempt not found");
const openMock = (id: string) => {
  const m = getMock(id);
  if (m.status !== "in_progress") fail(409, "This mock attempt has ended. Start a new one.");
  return m;
};
const late = (startedAt: string, minutes: number) => Date.now() > Date.parse(startedAt) + minutes * 60_000;

function completeMock(m: Mock) {
  const s = m.state ?? {};
  const apt = s.aptitude?.result ?? { score: 0, max: D.APTITUDE.length, byTopic: { quant: 0, logical: 0, verbal: 0 }, late: false };
  const probs = D.CODING.map((p) => s.coding?.problems[p.id]).filter((x) => !!x);
  const answers = D.INTERVIEW.map((q) => s.interview?.answers[q.id]).filter((x) => !!x);
  const codingMax = D.CODING.length * 10;
  const interviewMax = D.INTERVIEW.length * 4;
  const codingScore = probs.reduce((a, p) => a + p.marks, 0);
  const interviewScore = Math.round(answers.reduce((a, q) => a + q.marks, 0) * 100) / 100;
  const skillScores: Record<string, number> = {
    ...Object.fromEntries(Object.entries(apt.byTopic).map(([t, v]) => [`aptitude-${t}`, v])),
    "problem-solving": Math.round((100 * codingScore) / codingMax),
    ...Object.fromEntries(answers.map((q) => [q.topic, Math.round((100 * q.score) / 3)])),
  };
  for (const q of D.INTERVIEW) if (!s.interview?.answers[q.id]) skillScores[q.topic] = 0;
  const marksLost: string[] = [];
  if (!s.aptitude?.result) marksLost.push(`Aptitude round not attempted (${D.APTITUDE.length} marks)`);
  else if (apt.score < apt.max) marksLost.push(`Lost ${apt.max - apt.score} mark${apt.max - apt.score > 1 ? "s" : ""} on aptitude questions`);
  D.CODING.forEach((p, i) => {
    const r = s.coding?.problems[p.id];
    if (!r) marksLost.push(`Problem ${i + 1} not submitted (10 marks)`);
    else if (r.passed < r.total) marksLost.push(`Failed ${r.total - r.passed} hidden tests on Problem ${i + 1} (${p.title})`);
  });
  D.INTERVIEW.forEach((q) => {
    const r = s.interview?.answers[q.id];
    if (!r) marksLost.push(`Interview question on ${taxon(q.topic)?.name ?? q.topic} not answered (4 marks)`);
    else if (r.marks < 4) marksLost.push(`Lost ${Math.round((4 - r.marks) * 100) / 100} marks on the ${taxon(q.topic)?.name ?? q.topic} interview question (missed: ${r.missed.slice(0, 2).join("; ")})`);
  });
  const weak = Object.entries(skillScores).filter(([, v]) => v < 60).sort((a, b) => a[1] - b[1]).map(([k]) => k);
  const total = apt.score + codingScore + interviewScore;
  const max = apt.max + codingMax + interviewMax;
  Object.assign(m, {
    status: "completed", completed_at: now(), weak_topics: weak,
    aptitude_score: apt.score, aptitude_max: apt.max, coding_score: Math.round(codingScore), coding_max: codingMax,
    interview_score: Math.round(interviewScore), interview_max: interviewMax,
    report: {
      rounds: {
        aptitude: { score: apt.score, max: apt.max, byTopic: apt.byTopic, late: apt.late },
        coding: { score: codingScore, max: codingMax, perProblem: probs },
        interview: { score: interviewScore, max: interviewMax, perQuestion: answers },
      },
      weakTopics: weak, marksLost, skillScores,
      summary: weak.length ? `You scored ${total}/${max}; focus next on ${weak.slice(0, 3).map((w) => taxon(w)?.name ?? w).join(", ")}.` : `You scored ${total}/${max} with no weak areas below 60%.`,
    },
  });
  delete m.state;
  const evId = uid();
  st().evidence.unshift({ id: evId, source: "mock", type: "mock", title: `Mock Drive (${m.role}): ${total}/${max}`, url: null, observed_at: now(), status: "accepted", created_at: now(), meta: {} });
  let changed = 0;
  for (const [slug, pct] of Object.entries(skillScores)) {
    const k = st().skills.find((x) => x.slug === slug);
    if (pct >= 70 && k?.state === "claimed") {
      setSkill(slug, "claimed", `Mock drive score ${pct}%. Pass the quiz to verify it.`, { id: evId, type: "mock", title: `Mock Drive (${m.role}): ${total}/${max}`, url: null, observed_at: now(), contribution: `${slug} ${pct}%` });
      changed++;
    }
  }
  return { evidenceId: evId, skillsChanged: changed };
}

// ── drives ──
const driveById = (id: string) => st().drives.find((d) => d.id === id) ?? fail(404, "Drive not found");

/** Preview stand-ins for what an officer does in the real product (officer screens aren't built yet). */
export function officerAction(kind: "approve-appeal" | "reject-appeal" | "allow-edit" | "advance" | "reset") {
  if (kind === "reset") return resetPreview();
  const s = st();
  if (kind === "allow-edit") {
    if (s.editAccess?.status !== "pending") return "No pending edit request. Send one from the Profile page first.";
    s.editAccess.status = "allowed";
    notify("You can edit your on-file details once", "Your T&P officer allowed it. Check everything before you save: your details lock again after one save.", "/student/profile");
    save();
    return "Officer allowed one-time access to edit on-file details.";
  }
  if (kind === "approve-appeal" || kind === "reject-appeal") {
    const d = s.drives.find((x) => x.decision?.appeal?.status === "pending");
    if (!d?.decision?.appeal) return "No pending appeal. File one on the Drives page first.";
    if (kind === "reject-appeal") {
      Object.assign(d.decision.appeal, { status: "rejected", comment: "Marksheet not yet verified by the exam cell.", resolved_at: now() });
      notify("Appeal turned down", `Your appeal for ${d.company?.name} was turned down.`, "/student/drives");
    } else {
      const appeal = { ...d.decision.appeal, status: "approved", comment: "Revised semester 6 marksheet verified.", resolved_at: now() };
      d.decision = { ...d.decision, id: `dec-${d.id}-override`, eligible: true, reasons: [], viaOverride: true, overrideComment: appeal.comment, decidedAt: now(), appeal };
      notify("Appeal approved", `You're now eligible for ${d.company?.name}.`, "/student/drives");
    }
    save();
    return `Officer ${kind === "approve-appeal" ? "approved" : "turned down"} the appeal for ${d.company?.name}.`;
  }
  const order = ["applied", "shortlisted", "test", "interview", "offer"];
  const d = s.drives.find((x) => x.application && order.indexOf(x.application.stage) >= 0 && x.application.stage !== "offer");
  if (!d?.application) return "No application to move forward. Apply to a drive first.";
  const next = order[order.indexOf(d.application.stage) + 1];
  d.application.stage = next;
  d.application.stage_history = [...(d.application.stage_history ?? []), { stage: next, at: now() }];
  if (next === "offer") d.application.offer = { id: `offer-${d.id}`, application_id: d.application.id, ctc_lpa: d.jd?.ctc_lpa ?? 0, accepted: null, created_at: now() };
  notify(next === "offer" ? "You have an offer" : "Application updated", `${d.company?.name}: ${next}.`, "/student/drives");
  save();
  return `Officer moved your ${d.company?.name} application to "${next}".`;
}

// ── router ──
export async function previewApi(method: string, rawPath: string, body: unknown): Promise<unknown> {
  await new Promise((r) => setTimeout(r, 180)); // feel like a network call
  const url = new URL(rawPath, "http://preview");
  const p = url.pathname.replace(/^\/api/, "");
  const q = url.searchParams;
  const s = st();
  const b = (body ?? {}) as Record<string, unknown>;
  const m = (re: RegExp) => p.match(re);
  let r: RegExpMatchArray | null;
  const done = <T>(x: T) => {
    save();
    return x;
  };

  if (method === "GET" && p === "/me") {
    return {
      profile: { ...D.PROFILE, full_name: s.student.full_name, dept: s.student.branch }, role: "student", college: D.COLLEGE, university: null,
      student: s.student, sources: s.sources,
      counts: {
        unreadNotifications: s.notifications.filter((n) => !n.read).length,
        skills: { claimed: s.skills.filter((k) => k.state === "claimed").length, verified: s.skills.filter((k) => k.state === "verified").length, expired: s.skills.filter((k) => k.state === "expired").length },
        applications: s.drives.filter((d) => d.application).length,
      },
    } satisfies Me;
  }
  if (method === "GET" && p === "/me/notifications") return s.notifications;
  if (method === "PATCH" && (r = m(/^\/me\/notifications\/([^/]+)$/))) {
    const n = s.notifications.find((x) => x.id === r![1]) ?? fail(404, "Notification not found");
    n.read = b.read !== false;
    return done({ id: n.id, title: n.title, read: n.read });
  }

  // skills
  if (method === "GET" && p === "/students/me/skills") {
    const RANK = { verified: 0, expired: 1, claimed: 2 } as Record<string, number>;
    const sorted = [...s.skills].sort((a, x) => RANK[a.state] - RANK[x.state] || (x.confidence ?? 0) - (a.confidence ?? 0) || a.name.localeCompare(x.name));
    const cats = ["frontend", "backend", "dsa", "cloud_devops", "data_ml", "core_cs", "soft"];
    const c = (state: string) => s.skills.filter((k) => k.state === state).length;
    return {
      counts: { verified: c("verified"), expired: c("expired"), claimed: c("claimed"), expiringSoon: s.skills.filter((k) => k.expiring_soon).length },
      groups: cats.map((category) => ({ category, skills: sorted.filter((k) => k.category === category) })).filter((g) => g.skills.length),
    };
  }
  if ((r = m(/^\/students\/me\/skills\/([^/]+)$/)) && r[1] !== "claim") {
    const k = s.skills.find((x) => x.slug === r![1]);
    if (method === "GET") return k ? { ...k, history: history(k) } : fail(404, `No ${r[1]} skill on your profile`);
    if (method === "DELETE") {
      if (!k) fail(404, `No ${r[1]} skill on your profile`);
      s.skills = s.skills.filter((x) => x.slug !== r![1]);
      return done({ removed: r[1] });
    }
  }
  if (method === "POST" && p === "/students/me/skills/claim") {
    const slugs = (b.slugs as string[]) ?? [];
    const bad = slugs.filter((x) => !taxon(x));
    if (bad.length) fail(400, `Unknown skill slugs: ${bad.join(", ")}`);
    const added = claimed(slugs, "self", "You added this skill yourself. Nothing you've linked shows it yet.");
    return done({ added, alreadyPresent: slugs.filter((x) => !added.includes(x)), skills: null });
  }

  // gap / targets / priority
  if (method === "GET" && p === "/students/me/gap") {
    const role = roleOf(q);
    return { role, label: requirement(role).label, ...match(role) };
  }
  if (method === "GET" && p === "/students/me/priority-skills") return priority(roleOf(q));
  if (method === "GET" && p === "/students/me/targets") {
    const role = roleOf(q);
    const targets = s.drives.map((d) => {
      const dRole = D.DRIVE_ROLE[d.id];
      const label = requirement(dRole).label;
      return {
        tier: dRole === role ? 0 : 1, company: d.company!, drive: { id: d.id, title: d.title, date: d.driveDate, status: d.status }, role: label,
        why: dRole === role ? `Upcoming ${label} drive` : `Upcoming drive (${label})`, match: match(dRole),
      };
    });
    targets.sort((a, x) => a.tier - x.tier || x.match.score - a.match.score);
    return { role, targets };
  }

  // drives
  if (method === "GET" && p === "/students/me/drives") return s.drives;
  if (method === "POST" && (r = m(/^\/students\/me\/drives\/([^/]+)\/(apply|withdraw)$/))) {
    const d = driveById(r[1]);
    if (r[2] === "apply") {
      if (!d.decision?.eligible) fail(403, "You are not eligible for this drive", { reasons: d.decision?.reasons });
      if (d.application && d.application.stage !== "withdrawn") fail(409, "You have already applied", { stage: d.application.stage });
      d.application = d.application
        ? { ...d.application, stage: "applied", stage_history: [...(d.application.stage_history ?? []), { stage: "applied", at: now() }] }
        : { id: `app-${d.id}`, drive_id: d.id, stage: "applied", stage_history: [{ stage: "applied", at: now() }], created_at: now(), offer: null };
      return done({ id: d.application.id, stage: "applied", created_at: d.application.created_at });
    }
    if (!d.application) fail(404, "You haven't applied to this drive");
    if (d.application!.stage !== "applied") fail(409, `Can't withdraw at stage '${d.application!.stage}'; contact the placement office`);
    d.application!.stage = "withdrawn";
    d.application!.stage_history = [...(d.application!.stage_history ?? []), { stage: "withdrawn", at: now() }];
    return done({ id: d.application!.id, stage: "withdrawn" });
  }
  if (method === "POST" && p === "/students/me/appeals") {
    const d = s.drives.find((x) => x.decision?.id === b.decision_id) ?? fail(404, "Decision not found");
    if (d.decision!.eligible) fail(409, "You are already eligible under this decision");
    if (d.decision!.appeal?.status === "pending") fail(409, "An appeal for this decision is already open");
    if (String(b.reason ?? "").trim().length < 10) fail(400, "Invalid request: reason: Too small: expected string to have >=10 characters");
    d.decision!.appeal = { id: uid(), decision_id: d.decision!.id, status: "pending", comment: null, created_at: now(), resolved_at: null };
    return done({ id: d.decision!.appeal.id, decision_id: d.decision!.id, status: "pending", reason: b.reason, created_at: now() });
  }
  if (method === "POST" && (r = m(/^\/students\/me\/offers\/([^/]+)\/respond$/))) {
    const d = s.drives.find((x) => x.application?.offer?.id === r![1]) ?? fail(404, "Offer not found");
    const offer = d.application!.offer!;
    if (offer.accepted !== null) fail(409, `Offer already ${offer.accepted ? "accepted" : "declined"}`);
    offer.accepted = b.accept === true;
    if (offer.accepted) Object.assign(s.student, { outcome: "placed", ctc_lpa: offer.ctc_lpa });
    return done({ id: offer.id, accepted: offer.accepted, outcome: offer.accepted ? "placed" : null });
  }

  // quiz
  if (method === "POST" && p === "/students/me/quiz/start") {
    const slug = String(b.skill);
    if (!taxon(slug)) fail(400, `Unknown skill "${slug}"`);
    const bank = D.QUIZZES[slug] ?? fail(409, `Preview mode has quiz questions for SQL and Docker only. The real backend draws or generates questions for ${taxon(slug)!.name}.`);
    const id = uid();
    s.quizzes[id] = { skill: slug, ids: bank.map((x) => x.id), done: false, switches: 0 };
    return done({ attempt: { id, skill_slug: slug, started_at: now() }, minutes: QUIZ_MINUTES, seconds_left: QUIZ_MINUTES * 60, switches: 0, generated: 0, questions: bank.map((x) => ({ ...omit(x, "answer"), ref: x.id })) });
  }
  if (method === "POST" && (r = m(/^\/students\/me\/quiz\/([^/]+)\/switch$/))) {
    const qa = s.quizzes[r[1]] ?? fail(404, "Quiz not found");
    if (++qa.switches >= MAX_SWITCHES) qa.done = true;
    return done({ switches: qa.switches, blockedUntil: qa.done ? new Date(Date.now() + QUIZ_RETRY_HOURS * 3_600_000).toISOString() : null });
  }
  if (method === "POST" && (r = m(/^\/students\/me\/quiz\/([^/]+)\/submit$/))) {
    const qa = s.quizzes[r[1]] ?? fail(404, "Quiz not found");
    if (qa.done) fail(409, "Quiz already submitted");
    const bank = D.QUIZZES[qa.skill];
    const answers = (b.answers ?? {}) as Record<string, number>;
    const perQuestion = bank.map((x) => ({ id: x.id, correct: answers[x.id] === x.answer }));
    const score = perQuestion.filter((x) => x.correct).length;
    const pct = Math.round((100 * score) / bank.length);
    qa.done = true;
    let evidenceId: string | null = null;
    let changed = 0;
    if (pct >= 70) {
      evidenceId = uid();
      const title = `Skill quiz: ${qa.skill} (${pct}%)`;
      s.evidence.unshift({ id: evidenceId, source: "quiz", type: "quiz", title, url: null, observed_at: now(), status: "accepted", created_at: now(), meta: {} });
      if (s.skills.find((k) => k.slug === qa.skill)?.state !== "verified") changed = 1;
      setSkill(qa.skill, "verified", `quiz passed with ${pct}%`, { id: evidenceId, type: "quiz", title, url: null, observed_at: now(), contribution: `${pct}% on the ${qa.skill} quiz` });
    }
    return done({ skill: qa.skill, score, max: bank.length, pct, passed: pct >= 70, evidenceId, skillsChanged: changed, perQuestion });
  }

  // mock drive
  if (method === "GET" && p === "/students/me/mock") {
    return s.mocks.filter((x) => x.status === "completed" || (x.status === "locked" ? blockedUntil(x.completed_at) : attemptEnds(x.started_at!) > Date.now()))
      .map((x) => omit(x, "report", "state", "switches"));
  }
  if (method === "POST" && p === "/students/me/mock/start") {
    if (s.mocks.some((x) => x.status === "locked" && blockedUntil(x.completed_at))) fail(403, "You left the exam too many times, so mock drives are blocked for 24 hours");
    const role = String(b.role ?? s.student.target_role ?? "sde");
    const attempt: Mock = {
      id: uid(), role, status: "in_progress", aptitude_score: null, aptitude_max: null, coding_score: null, coding_max: null, interview_score: null,
      interview_max: null, weak_topics: [], started_at: now(), completed_at: null, report: null, state: {},
    };
    s.mocks.unshift(attempt);
    return done({ attempt: { id: attempt.id, role, status: "in_progress", started_at: attempt.started_at }, ...mockQuestions() });
  }
  if ((r = m(/^\/students\/me\/mock\/([^/]+)$/)) && method === "GET") {
    const x = getMock(r[1]);
    const base = { ...x, college_id: "preview-sie", student_id: s.student.id, created_at: x.started_at };
    return x.status === "in_progress" ? { ...base, report: { state: x.state ?? {} }, questions: mockQuestions(), switches: x.switches ?? 0 } : base;
  }
  if (method === "POST" && (r = m(/^\/students\/me\/mock\/([^/]+)\/switch$/))) {
    const x = openMock(r[1]);
    x.switches = (x.switches ?? 0) + 1;
    if (x.switches >= MAX_SWITCHES) Object.assign(x, { status: "locked", completed_at: now() });
    const until = x.status === "locked" ? blockedUntil(x.completed_at) : null;
    return done({ switches: x.switches, blockedUntil: until ? new Date(until).toISOString() : null });
  }
  if (method === "POST" && (r = m(/^\/students\/me\/mock\/([^/]+)\/round\/([^/]+)\/start$/))) {
    const x = openMock(r[1]);
    x.state ??= {};
    if (r[2] === "aptitude") x.state.aptitude ??= { startedAt: now() };
    else if (r[2] === "coding") x.state.coding ??= { startedAt: now(), problems: {} };
    else fail(400, "Only the aptitude and coding rounds are timed");
    const startedAt = (r[2] === "aptitude" ? x.state.aptitude! : x.state.coding!).startedAt;
    return done({ round: r[2], startedAt, deadline: new Date(Date.parse(startedAt) + (r[2] === "aptitude" ? 30 : 60) * 60_000).toISOString() });
  }
  if (method === "POST" && (r = m(/^\/students\/me\/mock\/([^/]+)\/aptitude\/submit$/))) {
    const x = openMock(r[1]);
    const a = x.state?.aptitude ?? fail(409, "Start the aptitude round first");
    if (a.result) fail(409, "Aptitude round already submitted");
    const answers = (b.answers ?? {}) as Record<string, number>;
    const byTopicRaw: Record<string, [number, number]> = {};
    let score = 0;
    for (const qn of D.APTITUDE) {
      const t = (byTopicRaw[qn.topic] ??= [0, 0]);
      t[1]++;
      if (answers[qn.id] === qn.answer) {
        t[0]++;
        score++;
      }
    }
    const byTopic = Object.fromEntries(Object.entries(byTopicRaw).map(([k, [c, n]]) => [k, Math.round((100 * c) / n)]));
    a.result = { score, max: D.APTITUDE.length, byTopic, late: late(a.startedAt, 30), submittedAt: now() };
    return done({ score, max: D.APTITUDE.length, byTopic, bySubtopic: {}, late: a.result.late });
  }
  if (method === "POST" && (r = m(/^\/students\/me\/mock\/([^/]+)\/coding\/([^/]+)\/(run|submit)$/))) {
    const x = openMock(r[1]);
    const c = x.state?.coding ?? fail(409, "Start the coding round first");
    const prob = D.CODING.find((pp) => pp.id === r![2]) ?? fail(404, "Problem is not part of this attempt");
    // Preview can't execute code; the real route runs it on Judge0 (or the local dev runner).
    if (r[3] === "run") {
      return { runner: "preview", tests: prob.sampleTests.map((t) => ({ passed: false, stdout: "", stderr: "", time: null, status: "Not run in preview", stdin: t.stdin, expected: t.stdout })) };
    }
    const total = 10;
    const passed = 7;
    const res = { id: prob.id, title: prob.title, tags: prob.tags, passed, total, marks: 7, late: late(c.startedAt, 60), tests: Array.from({ length: total }, (_, i) => i < passed) };
    c.problems[prob.id] = res;
    return done({ runner: "preview", ...res, labels: res.tests.map((ok, i) => ({ test: i + 1, passed: ok, status: ok ? "Accepted" : "Wrong Answer" })), best: res.marks });
  }
  if (method === "POST" && (r = m(/^\/students\/me\/mock\/([^/]+)\/interview\/([^/]+)\/answer$/))) {
    const x = openMock(r[1]);
    const qn = D.INTERVIEW.find((i) => i.id === r![2]) ?? fail(404, "Question is not part of this attempt");
    x.state ??= {};
    const st2 = (x.state.interview ??= { answers: {} });
    if (st2.answers[qn.id]) fail(409, "Already answered");
    const text = String(b.answer ?? "").toLowerCase();
    // Preview grading: counts ideal points whose key words appear. The real route grades with Gemini against a rubric.
    const covered = qn.points.filter((pt) => pt.toLowerCase().split(/\W+/).filter((w) => w.length > 4).some((w) => text.includes(w)));
    const missed = qn.points.filter((pt) => !covered.includes(pt));
    const score = Math.min(3, Math.round((covered.length / qn.points.length) * 3));
    const res = {
      id: qn.id, topic: qn.topic, question: qn.question, score, marks: Math.round(((score * 4) / 3) * 100) / 100, covered, missed,
      feedback: missed.length ? `You covered ${covered.length} of ${qn.points.length} key points. Next time, also address: ${missed.slice(0, 2).join("; ").toLowerCase()}.` : "You covered every key point. Keep answers this structured.",
    };
    st2.answers[qn.id] = res;
    return done(res);
  }
  if (method === "POST" && (r = m(/^\/students\/me\/mock\/([^/]+)\/complete$/))) {
    const x = openMock(r[1]);
    const extra = completeMock(x);
    return done({ id: x.id, role: x.role, status: x.status, completed_at: x.completed_at, weak_topics: x.weak_topics, report: x.report, ...extra });
  }

  // sources + evidence
  if (method === "GET" && p === "/students/me/evidence") return s.evidence.map((e) => omit(e, "source"));
  const src = (type: string) => s.sources.find((x) => x.type === type);
  const ensure = (type: string, handle: string | null) => {
    let x = src(type);
    if (!x) {
      x = { id: uid(), type, handle, consent_on: true, owner_verified: false, last_synced: null, consent_granted_at: now(), revoked_at: null };
      s.sources.push(x);
    } else if (handle) x.handle = handle;
    return x;
  };
  if (method === "POST" && p === "/students/me/identities/sync") {
    const gh = ensure("github", "rahul-demo");
    gh.owner_verified = true;
    return done({ linked: [{ provider: "github", handle: gh.handle }] });
  }
  if (method === "POST" && (r = m(/^\/students\/me\/sources\/(leetcode|codeforces|credly)\/claim$/))) {
    const handle = String(b.handle ?? "").trim();
    if (!/^[A-Za-z0-9_.-]+$/.test(handle)) fail(400, "Invalid request: handle: letters, digits, _ . - only");
    const x = ensure(r[1], handle);
    if (r[1] === "credly") return done({ type: "credly", handle, code: null, instructions: "Badges count as yours when the badge recipient name matches your name on file." });
    x.owner_verified = false;
    const code = `QSR-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    s.codes[r[1]] = code;
    const instructions = r[1] === "leetcode"
      ? `Add ${code} to your LeetCode profile 'Summary/About me' (leetcode.com/profile → Edit Profile), save, then press Verify.`
      : `Add ${code} to your Codeforces 'Organization' or first name field (Settings → Social), save, then press Verify.`;
    return done({ type: r[1], handle, code, instructions });
  }
  if (method === "POST" && (r = m(/^\/students\/me\/sources\/(leetcode|codeforces)\/verify$/))) {
    const x = src(r[1]);
    if (!x?.handle) fail(422, `No ${r[1]} handle claimed yet`);
    if (!s.codes[r[1]] && !x!.owner_verified) fail(422, "No ownership code issued; claim the handle first");
    x!.owner_verified = true;
    return done({ verified: true, handle: x!.handle, skills: null });
  }
  if (method === "POST" && (r = m(/^\/students\/me\/sources\/([^/]+)\/sync$/))) {
    const x = src(r[1]) ?? fail(404, `No ${r[1]} source connected`);
    if (!x.consent_on) fail(409, `Consent for ${r[1]} is off; sync refused`);
    x.last_synced = now();
    let evidence = s.evidence.filter((e) => e.source === r![1]).length;
    if (r[1] === "leetcode" && evidence === 0) {
      s.evidence.unshift({ id: uid(), source: "leetcode", type: "leetcode", title: `LeetCode: ${x.handle}`, url: `https://leetcode.com/u/${x.handle}`, observed_at: now(), status: "accepted", created_at: now(),
        meta: { totalSolved: 186, owner_verified: x.owner_verified } });
      evidence = 1;
    }
    return done({ source: r[1], evidence, removed: 0, warnings: [], skillsChanged: 0 });
  }
  if (method === "POST" && p === "/students/me/sync") {
    return done(s.sources.filter((x) => x.consent_on && ["github", "leetcode", "codeforces", "credly", "coursera"].includes(x.type)).map((x) => {
      x.last_synced = now();
      return { source: x.type, evidence: s.evidence.filter((e) => e.source === x.type).length, removed: 0, warnings: [], skillsChanged: 0 };
    }));
  }
  if ((r = m(/^\/students\/me\/sources\/([^/]+)$/)) && (method === "PATCH" || method === "DELETE")) {
    const x = src(r[1]) ?? fail(404, `No ${r[1]} source connected`);
    if (method === "PATCH" && b.consent_on === true) {
      Object.assign(x, { consent_on: true, consent_granted_at: now(), revoked_at: null });
      return done({ source: x.type, consentOn: true });
    }
    const removed = s.evidence.filter((e) => e.source === r![1]).length;
    s.evidence = s.evidence.filter((e) => e.source !== r![1]);
    if (method === "DELETE") s.sources = s.sources.filter((y) => y.type !== r![1]);
    else Object.assign(x, { consent_on: false, revoked_at: now() });
    return done({ source: x.type, evidenceDeleted: removed, skillsChanged: 0, ...(method === "DELETE" ? { sourceDeleted: true } : {}) });
  }
  if (method === "POST" && (r = m(/^\/students\/me\/sources\/(credly|coursera)\/certificates$/))) {
    ensure(r[1], null);
    const urls = (b.urls as string[]) ?? [];
    const items = urls.map((u, i) => ({ title: `${r![1] === "credly" ? "Badge" : "Certificate"} ${i + 1}`, url: u, name_match: 0.94, owner_verified: true }));
    items.forEach((it) => s.evidence.unshift({ id: uid(), source: r![1], type: r![1] === "credly" ? "badge" : "cert", title: it.title, url: it.url, observed_at: now(), status: "accepted", created_at: now(),
      meta: { name_match: it.name_match, owner_verified: true } }));
    return done({ source: r[1], evidence: items.length, removed: 0, warnings: [], skillsChanged: 0, items, errors: [] });
  }
  if (method === "POST" && (r = m(/^\/students\/me\/import\/(resume|linkedin)$/))) {
    ensure(r[1], null).owner_verified = true;
    const skills = ["python", "sql", "redis", "postgresql"];
    const added = claimed(skills, r[1], `Listed on your ${r[1]} import. A ${r[1]} alone never verifies a skill.`);
    s.evidence.unshift({ id: uid(), source: r[1], type: r[1], title: `${r[1] === "resume" ? "Resume" : "LinkedIn"} import`, url: null, observed_at: now(), status: "accepted", created_at: now(),
      meta: { skills, claimedOnly: true } });
    return done({ source: r[1], evidence: 1, removed: 0, warnings: [], skillsChanged: 0, evidenceId: uid(), claimedSkillsAdded: added, skills, unmappedSkills: [] });
  }
  if (method === "POST" && p === "/students/me/evidence/upload") {
    const fd = body as FormData;
    ensure("manual", null).owner_verified = true;
    const claimedSkills = fd.getAll("claimed_skills").map(String);
    const id = uid();
    s.evidence.unshift({ id, source: "manual", type: "upload", title: String(fd.get("title")), url: null, observed_at: now(), status: "pending_attestation", created_at: now(),
      meta: { kind: fd.get("kind"), claimed_skills: claimedSkills } });
    const added = claimed(claimedSkills, "self", "You uploaded proof; it counts once a mentor signs it off.");
    return done({ evidenceId: id, status: "pending_attestation", claimedSkillsAdded: added });
  }

  // profile + privacy
  if (p === "/students/me/profile/edit-request") {
    if (method === "POST") {
      if (s.editAccess && s.editAccess.status !== "used") fail(409, "You already have a request open");
      s.editAccess = { status: "pending", reason: String(b.reason), requested_at: now() };
    }
    return done(s.editAccess ?? { status: "none", reason: null, requested_at: null });
  }
  if (method === "PUT" && p === "/students/me/profile") {
    const ACADEMIC = ["roll_no", "branch", "batch", "pct_10", "pct_12", "cgpa", "active_backlogs", "past_backlogs"] as const;
    const cur = s.student as unknown as Record<string, unknown>;
    const locked = ACADEMIC.filter((k) => cur[k] !== null && String(cur[k]) !== String(b[k]));
    const useAccess = locked.length > 0 && s.editAccess?.status === "allowed";
    if (locked.length && !useAccess) fail(409, "Academic records are already on file; ask your T&P officer to correct them", { locked });
    if (useAccess) {
      Object.assign(s.student, Object.fromEntries(ACADEMIC.map((k) => [k, b[k]])));
      s.editAccess!.status = "used";
    }
    const fair = b.fairness as { gender?: string | null; category?: string | null; fairness_consent: boolean } | undefined;
    Object.assign(s.student, { full_name: b.full_name, dob: b.dob, target_role: b.target_role },
      fair ? (fair.fairness_consent ? { gender: fair.gender ?? null, category: fair.category ?? null, fairness_consent: true } : { gender: null, category: null, fairness_consent: false }) : {});
    return done({ student: s.student, parent_consent_required: false, edit_access_used: useAccess });
  }
  if (method === "GET" && p === "/students/me/privacy") {
    return {
      sources: s.sources.map((x) => omit(x, "id")),
      shareConsents: s.shares,
      profileViews: s.shares.some((x) => x.granted && x.company === "Frappe") ? [{ company: "Frappe", viewedAt: now() }] : [],
      whatWeStore: D.WHAT_WE_STORE,
    };
  }
  if (method === "PUT" && (r = m(/^\/students\/me\/share-consents\/([^/]+)$/))) {
    const d = s.drives.find((x) => x.company?.id === r![1]) ?? fail(404, "Company not found");
    const row = { companyId: r[1], company: d.company!.name, granted: b.granted === true, updatedAt: now() };
    s.shares = [...s.shares.filter((x) => x.companyId !== r![1]), row];
    return done({ company_id: r[1], granted: row.granted, updated_at: row.updatedAt, company: row.company });
  }

  return fail(501, `Preview mode doesn't cover ${method} ${p} yet.`);
}
