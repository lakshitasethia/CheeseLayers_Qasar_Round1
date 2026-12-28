// DB side of the Mock Drive and skill quizzes. Students read their attempts via RLS; every write and all
// grading go through the service role (answer keys live in question_secrets). Grading is always server-side.
import { createHash } from "node:crypto";
import { z } from "zod";
import { AppError, type AuthContext } from "@/lib/api";
import { limitBucket } from "@/lib/accounts";
import { auditUser } from "@/lib/audit";
import { buildReport, codingMarks, drawAptitude, gradeAptitude, interviewMarks, isLate, pickFresh, ROUND_MINUTES,
  type AptitudeKey, type AptitudeResult, type CodingProblemResult, type InterviewResult, type MockReport } from "@/lib/engines/mock";
import { ATTEMPT_HOURS, attemptEnds, blockedUntil, LOCK_HOURS, MAX_SWITCHES, QUIZ_MINUTES, QUIZ_PASS_PCT, QUIZ_QUESTIONS, QUIZ_RETRY_HOURS, quizEnds } from "@/lib/engines/mock-rules";
import { getQuestionSecrets, getQuestionsForStudent, type StudentQuestion } from "@/lib/engines/questions";
import { runCode, type Language, type TestCase } from "@/lib/judge0";
import { generateJSON } from "@/lib/llm";
import { onEvidenceChanged, restoreSkills } from "@/lib/skills";
import { getStaticData } from "@/lib/static-data";
import { createAdminClient } from "@/lib/supabase/admin";

type Ctx = AuthContext & { collegeId: string };
type Draw = { aptitude: string[]; coding: string[]; interview: string[] };
type State = {
  aptitude?: { startedAt: string; result?: AptitudeResult & { late: boolean; submittedAt: string } };
  coding?: { startedAt: string; problems: Record<string, CodingProblemResult> };
  interview?: { answers: Record<string, InterviewResult> };
};
type InProgress = { draw: Draw; state: State };
type Attempt = { id: string; student_id: string; college_id: string; role: string; status: string; started_at: string; report: InProgress & Partial<MockReport> };

const admin = () => createAdminClient();
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

// ── start ─────────────────────────────────────────────────────────────
/** Draw 30 aptitude (10/topic, mixed difficulty), 2 coding (role tags), 5 approved interview questions; avoid the previous attempt's questions. */
export async function startMock(ctx: Ctx, role: string) {
  const roleDef = getStaticData().roles.find((r) => r.slug === role);
  if (!roleDef) throw new AppError(400, `Unknown role "${role}"`);
  await assertNotBlocked(ctx);
  const db = admin();
  const { data: prev } = await db.from("mock_attempts").select("report").eq("student_id", ctx.userId).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const prevDraw = (prev?.report as { draw?: Partial<Draw> } | null)?.draw ?? {};
  const seen = new Set([...(prevDraw.aptitude ?? []), ...(prevDraw.coding ?? []), ...(prevDraw.interview ?? [])]);

  const scope = `college_id.is.null,college_id.eq.${ctx.collegeId}`;
  const [{ data: apt }, { data: coding }, { data: interview }] = await Promise.all([
    db.from("questions").select("id, topic, difficulty").eq("type", "aptitude").eq("approved", true).is("college_id", null).in("topic", ["quant", "logical", "verbal"]),
    db.from("questions").select("id, content").eq("type", "coding").eq("approved", true).or(scope),
    db.from("questions").select("id, topic").eq("type", "interview").eq("approved", true).eq("role", role).or(scope),
  ]);
  const aptitude = drawAptitude(apt ?? [], seen);
  const problems = (coding ?? []).map((q) => ({ ...(q.content as { roles: string[]; tags: string[] }), id: q.id as string })); // UUID wins over the bank id
  const forRole = problems.filter((p) => p.roles?.includes(role));
  const byTags = problems.filter((p) => !forRole.includes(p) && p.tags?.some((t) => roleDef.codingProblemTags.includes(t)));
  const codingIds = [...pickFresh(forRole, 2, seen), ...pickFresh(byTags, 2, seen)].slice(0, 2).map((p) => p.id);
  // Interview: varied topics first, then fill.
  const pool = pickFresh((interview ?? []).map((q) => ({ id: q.id as string, topic: q.topic as string })), 100, seen);
  const varied = pool.filter((q, i) => pool.findIndex((x) => x.topic === q.topic) === i);
  const interviewIds = [...varied, ...pool.filter((q) => !varied.includes(q))].slice(0, 5).map((q) => q.id);
  if (aptitude.length < 30 || codingIds.length < 2 || interviewIds.length < 5) {
    throw new AppError(409, "Question bank too small for this role", { aptitude: aptitude.length, coding: codingIds.length, interview: interviewIds.length });
  }

  const draw: Draw = { aptitude, coding: codingIds, interview: interviewIds };
  const { data: attempt, error } = await db.from("mock_attempts").insert({ college_id: ctx.collegeId, student_id: ctx.userId, role, status: "in_progress",
    started_at: new Date().toISOString(), report: { draw, state: {} } }).select("id, role, status, started_at").single();
  if (error) throw new AppError(500, "Could not start mock", error.message);
  await auditUser(ctx, "mock_started", "mock_attempts", attempt.id, { role });
  return { attempt, ...(await safeContent(draw)) };
}

/** Safe content as served: `id` is the question UUID to answer with; `ref` is the bank's own id. */
const asItem = (q: StudentQuestion) => ({ ...q.content, ref: q.content.id, id: q.id, topic: q.topic });

/** Student-safe question content for a draw (no answers, hidden tests, ideal points or rubrics). */
async function safeContent(draw: Draw) {
  const qs = await getQuestionsForStudent(admin(), [...draw.aptitude, ...draw.coding, ...draw.interview]); // content is safe by DB constraint + re-pick
  const byId = new Map(qs.map((q) => [q.id, q]));
  const list = (ids: string[]) => ids.map((id) => byId.get(id)).filter((q): q is StudentQuestion => !!q).map(asItem);
  return { aptitude: list(draw.aptitude), coding: list(draw.coding), interview: list(draw.interview), limits: { aptitudeMinutes: ROUND_MINUTES.aptitude, codingMinutes: ROUND_MINUTES.coding } };
}

// ── attempt access ───────────────────────────────────────────────────
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

/** Completed attempts stay; unfinished ones and ones ended for leaving the exam drop off after 24 hours. */
export async function listAttempts(ctx: Ctx) {
  const { data, error } = await ctx.db.from("mock_attempts")
    .select("id, role, status, aptitude_score, aptitude_max, coding_score, coding_max, interview_score, interview_max, weak_topics, started_at, completed_at")
    .eq("student_id", ctx.userId)
    .or(`status.eq.completed,and(status.eq.in_progress,started_at.gt.${hoursAgo(ATTEMPT_HOURS)}),and(status.eq.locked,completed_at.gt.${hoursAgo(LOCK_HOURS)})`)
    .order("created_at", { ascending: false });
  if (error) throw new AppError(500, "Could not load mock attempts", error.message);
  return data;
}

async function assertNotBlocked(ctx: Ctx) {
  const { data, error } = await ctx.db.from("mock_attempts").select("completed_at").eq("student_id", ctx.userId).eq("status", "locked")
    .order("completed_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new AppError(500, "Could not check your mock drives", error.message);
  const until = blockedUntil(data?.completed_at);
  if (until) throw new AppError(403, `You left the exam ${MAX_SWITCHES} times, so mock drives are blocked for ${LOCK_HOURS} hours`, { blockedUntil: new Date(until).toISOString() });
}

/** An unfinished attempt can only be opened or answered within 24 hours, and not while the student is blocked. */
async function assertOpen(ctx: Ctx, a: { status: string; started_at: string }) {
  await assertNotBlocked(ctx);
  if (a.status !== "in_progress" || attemptEnds(a.started_at) <= Date.now()) throw new AppError(409, "This mock attempt has ended. Start a new one.");
}

// Switches are counted from the audit log, not the attempt row: saveState rewrites the whole report, so a count kept there could be lost.
async function countSwitches(ctx: Ctx, id: string, action: "mock_left" | "quiz_left" = "mock_left") {
  const { count, error } = await admin().from("audit_log").select("id", { count: "exact", head: true })
    .eq("college_id", ctx.collegeId).eq("action", action).eq("entity_id", id);
  if (error) throw new AppError(500, "Could not count exam exits", error.message);
  return count ?? 0;
}

/** The student left the exam. At MAX_SWITCHES the attempt ends ungraded and mock drives are blocked for LOCK_HOURS. */
export async function recordSwitch(ctx: Ctx, id: string) {
  const a = await loadAttempt(ctx, id, { forWrite: true });
  await auditUser(ctx, "mock_left", "mock_attempts", a.id);
  const switches = await countSwitches(ctx, a.id);
  if (switches < MAX_SWITCHES) return { switches, blockedUntil: null };
  const now = new Date().toISOString();
  const { data, error } = await admin().from("mock_attempts").update({ status: "locked", completed_at: now }).eq("id", a.id).eq("status", "in_progress").select("id");
  if (error) throw new AppError(500, "Could not end the attempt", error.message);
  if (data.length) await auditUser(ctx, "mock_locked", "mock_attempts", a.id, { switches });
  return { switches, blockedUntil: new Date(blockedUntil(now)!).toISOString() };
}

async function loadAttempt(ctx: Ctx, id: string, opts: { forWrite?: boolean } = {}): Promise<Attempt> {
  if (!z.uuid().safeParse(id).success) throw new AppError(404, "Mock attempt not found");
  const { data } = await ctx.db.from("mock_attempts").select("id, student_id, college_id, role, status, started_at, report").eq("id", id)
    .eq("student_id", ctx.userId).maybeSingle<Attempt>();
  if (!data) throw new AppError(404, "Mock attempt not found");
  if (opts.forWrite) {
    if (data.status === "completed") throw new AppError(409, "This mock attempt is already completed");
    await assertOpen(ctx, data);
  }
  if (!data.report?.draw) throw new AppError(409, "This attempt has no question draw (seeded history)");
  return data;
}

// ponytail: read-modify-write of report.state; two simultaneous submissions in one attempt could drop one. Fine for one student's tab.
async function saveState(a: Attempt) {
  const { error } = await admin().from("mock_attempts").update({ report: a.report }).eq("id", a.id).eq("status", "in_progress");
  if (error) throw new AppError(500, "Could not save attempt", error.message);
}

export async function getAttempt(ctx: Ctx, id: string) {
  if (!z.uuid().safeParse(id).success) throw new AppError(404, "Mock attempt not found");
  const { data } = await ctx.db.from("mock_attempts").select("*").eq("id", id).maybeSingle();
  if (!data) throw new AppError(404, "Mock attempt not found");
  if (data.status === "completed") return data; // the report (no answer keys are ever stored in it)
  await assertOpen(ctx, data);
  const report = data.report as InProgress;
  const [questions, switches] = await Promise.all([safeContent(report.draw), countSwitches(ctx, id)]);
  return { ...data, report: { state: report.state }, questions, switches }; // state holds scores/labels only, never keys
}

export async function startRound(ctx: Ctx, id: string, round: string) {
  if (round !== "aptitude" && round !== "coding") throw new AppError(400, "Only the aptitude and coding rounds are timed");
  const a = await loadAttempt(ctx, id, { forWrite: true });
  const st = a.report.state;
  if (round === "aptitude") st.aptitude ??= { startedAt: new Date().toISOString() };
  else st.coding ??= { startedAt: new Date().toISOString(), problems: {} };
  await saveState(a);
  const startedAt = (round === "aptitude" ? st.aptitude! : st.coding!).startedAt;
  return { round, startedAt, deadline: new Date(Date.parse(startedAt) + ROUND_MINUTES[round] * 60_000).toISOString() };
}

// ── aptitude ──────────────────────────────────────────────────────────
export async function submitAptitude(ctx: Ctx, id: string, answers: Record<string, number>) {
  const a = await loadAttempt(ctx, id, { forWrite: true });
  const st = a.report.state.aptitude;
  if (!st) throw new AppError(409, "Start the aptitude round first");
  if (st.result) throw new AppError(409, "Aptitude round already submitted");
  const ids = a.report.draw.aptitude;
  const [secrets, qs] = await Promise.all([getQuestionSecrets(ids), getQuestionsForStudent(admin(), ids)]);
  const keys: AptitudeKey[] = qs.map((q) => ({ id: q.id, topic: q.topic ?? "", subtopic: String(q.content.subtopic ?? q.topic), answerIndex: Number(secrets.get(q.id)?.answerIndex) }));
  const result = gradeAptitude(keys, answers);
  const late = isLate(st.startedAt, "aptitude");
  st.result = { ...result, late, submittedAt: new Date().toISOString() };
  await saveState(a);
  return { score: result.score, max: result.max, byTopic: result.byTopic, bySubtopic: result.bySubtopic, late };
}

// ── coding ────────────────────────────────────────────────────────────
async function codingQuestion(a: Attempt, qid: string) {
  if (!a.report.draw.coding.includes(qid)) throw new AppError(404, "Problem is not part of this attempt");
  if (!a.report.state.coding) throw new AppError(409, "Start the coding round first");
  const [q] = await getQuestionsForStudent(admin(), [qid]);
  return q.content as { title: string; tags: string[]; sampleTests: TestCase[] };
}

/** Sample tests only: outputs shown (samples are public). */
export async function runSample(ctx: Ctx, id: string, qid: string, language: Language, source: string) {
  const a = await loadAttempt(ctx, id, { forWrite: true });
  const q = await codingQuestion(a, qid);
  await limitBucket("code-run", ctx.userId);
  const { runner, results } = await runCode({ language, source, tests: q.sampleTests });
  return { runner, tests: results.map((r, i) => ({ ...r, stdin: q.sampleTests[i].stdin, expected: q.sampleTests[i].stdout })) };
}

/** Hidden tests: marks = 10 × passed/total (nearest 0.5); pass/fail labels only, never hidden inputs/outputs. Best submission counts. */
export async function submitCode(ctx: Ctx, id: string, qid: string, language: Language, source: string) {
  const before = await loadAttempt(ctx, id, { forWrite: true });
  const q = await codingQuestion(before, qid);
  const late = isLate(before.report.state.coding!.startedAt, "coding"); // when they pressed Submit, not when the run ended
  const hidden = ((await getQuestionSecrets([qid])).get(qid)?.hiddenTests ?? []) as TestCase[];
  await limitBucket("code-run", ctx.userId);
  const { runner, results } = await runCode({ language, source, tests: hidden });
  const a = await loadAttempt(ctx, id, { forWrite: true }); // again: another problem may have been graded during this run
  const passed = results.filter((r) => r.passed).length;
  const st = a.report.state.coding!;
  const res: CodingProblemResult = { id: qid, title: q.title, tags: q.tags, passed, total: hidden.length, marks: codingMarks(passed, hidden.length),
    late, tests: results.map((r) => r.passed) };
  const best = st.problems[qid];
  if (!best || res.marks >= best.marks) st.problems[qid] = res;
  await saveState(a);
  return { runner, ...res, labels: results.map((r, i) => ({ test: i + 1, passed: r.passed, status: r.status })), best: st.problems[qid].marks };
}

// ── interview ─────────────────────────────────────────────────────────
const Grade = z.object({ score: z.number().int().min(0).max(3), covered: z.array(z.string()), missed: z.array(z.string()), feedback: z.string() });

export async function answerInterview(ctx: Ctx, id: string, qid: string, answer: string) {
  const a = await loadAttempt(ctx, id, { forWrite: true });
  if (!a.report.draw.interview.includes(qid)) throw new AppError(404, "Question is not part of this attempt");
  const st = (a.report.state.interview ??= { answers: {} });
  if (st.answers[qid]) throw new AppError(409, "Already answered");
  const [[q], secrets] = await Promise.all([getQuestionsForStudent(admin(), [qid]), getQuestionSecrets([qid])]);
  const key = secrets.get(qid) as { idealPoints: string[]; rubric: Record<string, string> };
  const grade = await generateJSON({
    rateLimit: { bucket: "llm:interview-answer", who: ctx.userId },
    system: "You grade a placement mock-interview answer against the ideal points and rubric. Be fair and specific; judge only what the answer says. "
      + "covered/missed must quote ideal points. feedback: 2 short sentences, second person, actionable.",
    prompt: `Question: ${q.content.question}\nIdeal points:\n${key.idealPoints.map((p) => `- ${p}`).join("\n")}\nRubric (score 0-3):\n${Object.entries(key.rubric).map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nCandidate answer:\n"""\n${answer.slice(0, 4000)}\n"""`,
    schema: Grade,
    cacheKey: `interview-grade:${sha(`${qid}\n${answer.trim()}`)}`,
  });
  const res: InterviewResult = { id: qid, topic: q.topic ?? "", question: String(q.content.question), score: grade.score, marks: interviewMarks(grade.score),
    covered: grade.covered, missed: grade.missed, feedback: grade.feedback };
  st.answers[qid] = res;
  await saveState(a);
  return res;
}

// ── complete ──────────────────────────────────────────────────────────
const Summary = z.object({ summary: z.string().min(10).max(400) });

/** Report + one 'mock' evidence row (meta.skillScores; ≥ 70% verifies) → recompute skills. */
export async function completeMock(ctx: Ctx, id: string) {
  const a = await loadAttempt(ctx, id, { forWrite: true });
  const { draw, state } = a.report;
  const interview = draw.interview.map((q) => state.interview?.answers[q]).filter((x): x is InterviewResult => !!x);
  const report = buildReport({ aptitude: state.aptitude?.result ?? null, aptitudeMax: draw.aptitude.length,
    coding: draw.coding.map((q) => state.coding?.problems[q]).filter((x): x is CodingProblemResult => !!x), codingCount: draw.coding.length,
    interview, interviewCount: draw.interview.length });
  const total = report.rounds.aptitude.score + report.rounds.coding.score + report.rounds.interview.score;
  const max = report.rounds.aptitude.max + report.rounds.coding.max + report.rounds.interview.max;
  const fallback = report.weakTopics.length ? `You scored ${total}/${max}; focus next on ${report.weakTopics.slice(0, 3).join(", ")}.` : `You scored ${total}/${max} with no weak areas below 60%.`;
  const summary = await generateJSON({ // one sentence, cached by content; fail-soft to a deterministic line
    rateLimit: { bucket: "llm:mock-summary", who: ctx.userId },
    system: "Write ONE encouraging, specific sentence (max 35 words) summarising a student's mock placement drive result. No markdown.",
    prompt: JSON.stringify({ role: a.role, total, max, rounds: { aptitude: report.rounds.aptitude.score, coding: report.rounds.coding.score, interview: report.rounds.interview.score },
      weakTopics: report.weakTopics, marksLost: report.marksLost.slice(0, 4) }),
    schema: Summary,
  }).then((r) => r.summary, () => fallback);

  const db = admin();
  const now = new Date().toISOString();
  const { data: ev, error: evErr } = await db.from("evidence").insert({ college_id: a.college_id, student_id: a.student_id, source_id: null, type: "mock",
    title: `Mock Drive (${a.role}): ${total}/${max}`, url: null, observed_at: now, meta: { attempt_id: a.id, role: a.role, skillScores: report.skillScores } })
    .select("id").single();
  if (evErr) throw new AppError(500, "Could not record mock evidence", evErr.message);
  const { data: done, error } = await db.from("mock_attempts").update({
    status: "completed", completed_at: now, weak_topics: report.weakTopics,
    aptitude_score: report.rounds.aptitude.score, aptitude_max: report.rounds.aptitude.max,
    coding_score: Math.round(report.rounds.coding.score), coding_max: report.rounds.coding.max,
    interview_score: Math.round(report.rounds.interview.score), interview_max: report.rounds.interview.max,
    report: { draw, ...report, summary, evidenceId: ev.id },
  }).eq("id", a.id).eq("status", "in_progress").select("id, role, status, completed_at, weak_topics, report").maybeSingle();
  if (error) throw new AppError(500, "Could not complete attempt", error.message);
  if (!done) throw new AppError(409, "This mock attempt is already completed");
  const skills = await onEvidenceChanged(a.student_id, "mock drive completed");
  await auditUser(ctx, "mock_completed", "mock_attempts", a.id, { total, max, weakTopics: report.weakTopics, evidence_id: ev.id, skillsChanged: skills.changed });
  return { ...done, evidenceId: ev.id, skillsChanged: skills.changed };
}

// ── skill quizzes ────────────────────────────────────────────────────
const APT_TOPIC: Record<string, string> = { "aptitude-quant": "quant", "aptitude-logical": "logical", "aptitude-verbal": "verbal" };
const GenQuiz = z.object({ questions: z.array(z.object({ question: z.string().min(10), options: z.array(z.string().min(1)).length(4),
  answerIndex: z.number().int().min(0).max(3), explanation: z.string().min(5), difficulty: z.number().int().min(1).max(3), subtopic: z.string().min(2) })).min(QUIZ_QUESTIONS).max(30) });
const BANK_MAX = 60; // per skill; after this, retakes reuse questions
const SUBMIT_GRACE_MS = 60_000; // the automatic submit at 0:00 needs time to arrive

/** Only the quiz verifies a skill, so a failed one can't be retried straight away. Checked on start and on submit (several could be open at once). */
async function refuseEarlyRetry(studentId: string, slug: string) {
  const { data, error } = await admin().from("quiz_attempts").select("score, max, submitted_at").eq("student_id", studentId).eq("skill_slug", slug)
    .eq("status", "submitted").order("submitted_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new AppError(500, "Could not check earlier quizzes", error.message);
  if (!data || Math.round((100 * Number(data.score)) / Number(data.max)) >= QUIZ_PASS_PCT) return;
  const wait = Math.ceil((Date.parse(data.submitted_at as string) + QUIZ_RETRY_HOURS * 3_600_000 - Date.now()) / 1000);
  if (wait > 0) throw new AppError(429, `You can retake this quiz in ${wait > 3600 ? `${Math.ceil(wait / 3600)} hours` : `${Math.ceil(wait / 60)} minutes`}. Use the time to revise.`, { retryAfter: wait });
}

type OpenQuiz = { id: string; skill_slug: string; started_at: string; question_ids: string[] };

/** End a quiz with no marks (time ran out, or the student left too often). The retake wait counts from `at`. */
async function closeQuiz(q: OpenQuiz, at: number) {
  const { data, error } = await admin().from("quiz_attempts").update({ score: 0, max: q.question_ids.length, status: "submitted", submitted_at: new Date(at).toISOString() })
    .eq("id", q.id).eq("status", "in_progress").select("id");
  if (error) throw new AppError(500, "Could not end the quiz", error.message);
  return data.length > 0;
}

async function quizPayload(ctx: Ctx, q: OpenQuiz, generated: number) {
  const [qs, switches] = await Promise.all([getQuestionsForStudent(admin(), q.question_ids), countSwitches(ctx, q.id, "quiz_left")]);
  return { attempt: { id: q.id, skill_slug: q.skill_slug, started_at: q.started_at }, minutes: QUIZ_MINUTES,
    seconds_left: Math.max(0, Math.round((quizEnds(q.started_at) - Date.now()) / 1000)), switches, generated,
    questions: q.question_ids.map((id) => qs.find((x) => x.id === id)).filter((x): x is StudentQuestion => !!x).map(asItem) };
}

/**
 * 15 MCQs for a skill, preferring ones this student hasn't seen. When fewer than 15 are left, ONE LLM call writes 20 more (stored approved,
 * content.generated=true for officer review). A running attempt is returned as is.
 */
export async function startQuiz(ctx: Ctx, slug: string) {
  const skill = getStaticData().skills.find((s) => s.slug === slug);
  if (!skill) throw new AppError(400, `Unknown skill "${slug}"`);
  const db = admin();
  const { data: past, error: pErr } = await db.from("quiz_attempts").select("id, skill_slug, started_at, question_ids, status").eq("student_id", ctx.userId).eq("skill_slug", slug)
    .order("started_at", { ascending: false }).returns<(OpenQuiz & { status: string })[]>();
  if (pErr) throw new AppError(500, "Could not load earlier quizzes", pErr.message);
  const open = past.filter((q) => q.status === "in_progress");
  const running = open.find((q) => quizEnds(q.started_at) > Date.now());
  // Leave any duplicate alone: closing it counts as a fail, which would refuse the running one when it is submitted.
  if (running) return quizPayload(ctx, running, 0);
  for (const q of open) await closeQuiz(q, quizEnds(q.started_at));
  await refuseEarlyRetry(ctx.userId, slug);

  const topic = APT_TOPIC[slug] ?? slug;
  const load = async () => {
    const { data, error } = await db.from("questions").select("id, content").eq("type", "aptitude").eq("approved", true).eq("topic", topic)
      .or(`college_id.is.null,college_id.eq.${ctx.collegeId}`);
    if (error) throw new AppError(500, "Could not load questions", error.message);
    return data as { id: string; content: { question: string } }[];
  };
  const seen = new Set(past.flatMap((q) => q.question_ids));
  let bank = await load();
  let generated = 0;
  if (!APT_TOPIC[slug] && bank.length < BANK_MAX && bank.filter((q) => !seen.has(q.id)).length < QUIZ_QUESTIONS) {
    try {
      generated = await writeQuestions(ctx, skill, bank.map((q) => q.content.question));
      bank = await load();
    } catch (e) {
      if (bank.length < QUIZ_QUESTIONS) throw e; // nothing to fall back on
      console.error("[quiz] could not write new questions; reusing seen ones", e);
    }
  }
  const ids = pickFresh(bank, QUIZ_QUESTIONS, seen).map((q) => q.id);
  if (ids.length < QUIZ_QUESTIONS) throw new AppError(409, `Not enough questions for ${skill.name} yet. Try again in a minute.`);
  const { data: attempt, error } = await db.from("quiz_attempts").insert({ college_id: ctx.collegeId, student_id: ctx.userId, skill_slug: slug, question_ids: ids })
    .select("id, skill_slug, started_at, question_ids").single<OpenQuiz>();
  if (error) throw new AppError(500, "Could not start quiz", error.message);
  await auditUser(ctx, "quiz_started", "quiz_attempts", attempt.id, { skill: slug, generated });
  return quizPayload(ctx, attempt, generated);
}

/** One LLM call → new approved questions for a skill. Returns how many. */
async function writeQuestions(ctx: Ctx, skill: { slug: string; name: string }, existing: string[]) {
  const db = admin();
  const { slug } = skill;
  const out = await generateJSON({
    rateLimit: { bucket: "llm:quiz-generate", who: ctx.userId },
    system: "You write multiple-choice questions that test practical, job-relevant knowledge of one technical skill for Indian engineering students. "
      + "Exactly one correct option; plausible distractors; no trick questions; no 'all of the above'.",
    // The existing questions also make the prompt (and so the LLM cache key) different for each batch.
    prompt: `Skill: ${skill.name} (${slug}). Write 20 questions, difficulty mix 6×1, 10×2, 4×3. subtopic = a short kebab-case area of the skill.`
      + (existing.length ? `\nDon't repeat or reword any of these:\n${existing.map((q) => `- ${q}`).join("\n")}` : ""),
    schema: GenQuiz,
    temperature: 0.4,
  });
  const rows = out.questions.map((q, i) => ({ id: crypto.randomUUID(), q, i }));
  const { error } = await db.from("questions").insert(rows.map(({ id, q, i }) => ({ id, college_id: null, approved: true, type: "aptitude", topic: slug,
    difficulty: q.difficulty, content: { id: `gen-${slug}-${Date.now().toString(36)}-${i + 1}`, topic: slug, subtopic: q.subtopic, difficulty: q.difficulty,
      question: q.question, options: q.options, generated: true } })));
  if (error) throw new AppError(500, "Could not store generated questions", error.message);
  const { error: sErr } = await db.from("question_secrets").insert(rows.map(({ id, q }) => ({ question_id: id, college_id: null,
    answer: { answerIndex: q.answerIndex, explanation: q.explanation } })));
  if (sErr) throw new AppError(500, "Could not store answer keys", sErr.message);
  return rows.length;
}

/** The student left the quiz. At MAX_SWITCHES it ends with no marks, so this skill's quiz is closed for QUIZ_RETRY_HOURS. */
export async function recordQuizSwitch(ctx: Ctx, id: string) {
  if (!z.uuid().safeParse(id).success) throw new AppError(404, "Quiz not found");
  const { data: q } = await ctx.db.from("quiz_attempts").select("id, skill_slug, started_at, question_ids, status").eq("id", id).eq("student_id", ctx.userId)
    .maybeSingle<OpenQuiz & { status: string }>();
  if (!q) throw new AppError(404, "Quiz not found");
  if (q.status !== "in_progress") throw new AppError(409, "This quiz has ended");
  await auditUser(ctx, "quiz_left", "quiz_attempts", id, { skill: q.skill_slug });
  const switches = await countSwitches(ctx, id, "quiz_left");
  if (switches < MAX_SWITCHES) return { switches, blockedUntil: null };
  const now = Date.now();
  if (await closeQuiz(q, now)) await auditUser(ctx, "quiz_locked", "quiz_attempts", id, { skill: q.skill_slug, switches });
  return { switches, blockedUntil: new Date(now + QUIZ_RETRY_HOURS * 3_600_000).toISOString() };
}

/** Grade; ≥ 70% → 'quiz' evidence (meta.skillScores) → recompute. Returns correctness per question, never the key. */
export async function submitQuiz(ctx: Ctx, id: string, answers: Record<string, number>) {
  if (!z.uuid().safeParse(id).success) throw new AppError(404, "Quiz not found");
  const { data: qa } = await ctx.db.from("quiz_attempts").select("id, college_id, student_id, skill_slug, question_ids, status, started_at").eq("id", id).eq("student_id", ctx.userId).maybeSingle();
  if (!qa) throw new AppError(404, "Quiz not found");
  if (qa.status !== "in_progress") throw new AppError(409, "Quiz already submitted");
  await refuseEarlyRetry(ctx.userId, qa.skill_slug);
  if (Date.now() > quizEnds(qa.started_at) + SUBMIT_GRACE_MS) {
    await closeQuiz(qa, quizEnds(qa.started_at));
    throw new AppError(409, `Time ran out before your answers arrived, so this quiz wasn't graded. You can retake it ${QUIZ_RETRY_HOURS} hours after it ended.`);
  }
  const secrets = await getQuestionSecrets(qa.question_ids);
  const correct = (qa.question_ids as string[]).map((q) => answers[q] === Number(secrets.get(q)?.answerIndex));
  const score = correct.filter(Boolean).length;
  const pct = Math.round((100 * score) / qa.question_ids.length);
  const db = admin();
  let evidenceId: string | null = null;
  if (pct >= QUIZ_PASS_PCT) {
    const { data: ev, error } = await db.from("evidence").insert({ college_id: qa.college_id, student_id: qa.student_id, source_id: null, type: "quiz",
      title: `Skill quiz: ${qa.skill_slug} (${pct}%)`, url: null, observed_at: new Date().toISOString(),
      meta: { attempt_id: qa.id, skill: qa.skill_slug, score: pct, skillScores: { [qa.skill_slug]: pct } } }).select("id").single();
    if (error) throw new AppError(500, "Could not record quiz evidence", error.message);
    evidenceId = ev.id;
  }
  const { data: upd, error } = await db.from("quiz_attempts").update({ answers, score, max: qa.question_ids.length, status: "submitted",
    submitted_at: new Date().toISOString(), evidence_id: evidenceId }).eq("id", id).eq("status", "in_progress").select("id").maybeSingle();
  if (error) throw new AppError(500, "Could not save quiz", error.message);
  if (!upd) throw new AppError(409, "Quiz already submitted");
  if (evidenceId) await restoreSkills(qa.student_id, [qa.skill_slug]);
  const skills = evidenceId ? await onEvidenceChanged(qa.student_id, `quiz passed (${qa.skill_slug} ${pct}%)`) : null;
  await auditUser(ctx, "quiz_submitted", "quiz_attempts", id, { skill: qa.skill_slug, pct, evidence_id: evidenceId });
  return { skill: qa.skill_slug, score, max: qa.question_ids.length, pct, passed: pct >= QUIZ_PASS_PCT, evidenceId, skillsChanged: skills?.changed ?? 0,
    perQuestion: (qa.question_ids as string[]).map((q, i) => ({ id: q, correct: correct[i] })) };
}
