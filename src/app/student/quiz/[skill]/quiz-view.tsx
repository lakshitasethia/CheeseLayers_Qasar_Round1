"use client";
// Skill quiz: the same exam mode as the mock drive (full screen, exits counted, name over the questions), 15 questions in 10 minutes.
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@/components/api-client";
import { skillName } from "@/components/student/labels";
import { useMe } from "@/components/student/shell";
import type { QuizResult, QuizStart } from "@/components/student/types";
import { Notice, PageHeader, ui } from "@/components/student/ui";
import { QUIZ_MINUTES, QUIZ_PASS_PCT, QUIZ_QUESTIONS, QUIZ_RETRY_HOURS } from "@/lib/engines/mock-rules";
import ExamLock from "../../mock-drive/[id]/exam-lock";
import { Timer, useDraft } from "../../mock-drive/[id]/rounds";
import s from "../../mock-drive/mock.module.css";

/** endsAt: from the server's seconds left, so a wrong clock on the student's computer doesn't matter. */
type Running = QuizStart & { endsAt: number };
type Outcome = { result: QuizResult; revise: string[] };

export default function QuizView() {
  const { skill } = useParams<{ skill: string }>();
  const { reloadMe } = useMe();
  const [quiz, setQuiz] = useState<Running | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const name = skillName(skill);

  return (
    <>
      <PageHeader
        title={`${name} quiz`}
        lede={`${QUIZ_QUESTIONS} questions in ${QUIZ_MINUTES} minutes. Score ${QUIZ_PASS_PCT}% or more to verify this skill for 12 months; below that, you can try again after ${QUIZ_RETRY_HOURS} hours.`}
        actions={
          <Link href="/student/skills" className={`${ui.btn} ${ui.ghost}`}>
            Back to skills
          </Link>
        }
      />
      {outcome ? (
        <Result {...outcome} name={name} />
      ) : refused ? (
        <>
          <Notice kind="alert">{refused}</Notice>
          <button type="button" className={`${ui.btn} ${ui.ghost} ${s.gap}`} onClick={() => setRefused(null)}>
            Try again
          </button>
        </>
      ) : (
        <ExamLock kind="quiz" leavePath={quiz && `/api/students/me/quiz/${quiz.attempt.id}/switch`}>
          {quiz ? (
            <Questions
              quiz={quiz}
              name={name}
              onDone={(o) => {
                setOutcome(o);
                if (o.result.skillsChanged) reloadMe();
              }}
            />
          ) : (
            <Prepare skill={skill} onReady={setQuiz} onRefused={setRefused} />
          )}
        </ExamLock>
      )}
    </>
  );
}

/** Starts the quiz once the student is in full screen, so the questions never show outside it. */
function Prepare({ skill, onReady, onRefused }: { skill: string; onReady: (q: Running) => void; onRefused: (why: string) => void }) {
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    api<QuizStart>("/api/students/me/quiz/start", { method: "POST", body: { skill } }).then(
      (q) => onReady({ ...q, endsAt: Date.now() + q.seconds_left * 1000 }),
      (e) => onRefused(errorText(e)),
    );
  }, [skill, onReady, onRefused]);
  return (
    <div className={ui.panel} role="status">
      <h2 className={ui.panelTitle}>Preparing your questions…</h2>
      <p className={`${s.lead} ${s.gap}`}>This can take up to a minute the first time anyone takes this quiz. The clock starts when the questions appear.</p>
    </div>
  );
}

function Questions({ quiz, name, onDone }: { quiz: Running; name: string; onDone: (o: Outcome) => void }) {
  const key = `quiz:${quiz.attempt.id}`;
  const [answers, setAnswers] = useDraft<Record<string, number>>(key, {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api<QuizResult>(`/api/students/me/quiz/${quiz.attempt.id}/submit`, { method: "POST", body: { answers } });
      sessionStorage.removeItem(key);
      const missed = new Set(result.perQuestion.filter((p) => !p.correct).map((p) => p.id));
      const topics = quiz.questions.filter((q) => missed.has(q.id)).map((q) => (q.subtopic ?? q.topic).replace(/-/g, " "));
      onDone({ result, revise: [...new Set(topics)] });
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  // Time's up: hand in whatever is answered.
  const onTime = useRef(submit);
  useEffect(() => {
    onTime.current = submit;
  });
  useEffect(() => {
    const t = setTimeout(() => void onTime.current(), Math.max(0, quiz.endsAt - Date.now()));
    return () => clearTimeout(t);
  }, [quiz.endsAt]);

  return (
    <>
      <div className={s.roundHead}>
        <h2 className={ui.panelTitle}>{name} quiz</h2>
        <Timer startedAt={new Date(quiz.endsAt - quiz.minutes * 60_000).toISOString()} minutes={quiz.minutes} lateText="Time's up" />
      </div>
      <ol className={s.mcqs}>
        {quiz.questions.map((qn, i) => (
          <li key={qn.id} className={s.mcq}>
            <fieldset disabled={busy}>
              <legend>
                <span className={s.qNo}>{i + 1}</span>
                {qn.question}
              </legend>
              <div className={s.options}>
                {qn.options.map((opt, oi) => (
                  <label key={oi} className={s.option}>
                    <input type="radio" name={qn.id} checked={answers[qn.id] === oi} onChange={() => setAnswers((a) => ({ ...a, [qn.id]: oi }))} />
                    <span>{opt}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </li>
        ))}
      </ol>
      {error && (
        <div className={s.gap}>
          <Notice kind="alert">{error}</Notice>
        </div>
      )}
      <div className={s.submitBar}>
        <span className={ui.hint}>
          {Object.keys(answers).length} of {quiz.questions.length} answered
        </span>
        <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={submit} disabled={busy}>
          {busy ? "Grading…" : "Submit answers"}
        </button>
      </div>
    </>
  );
}

/** The questions aren't shown again: other students get them too. */
function Result({ result, revise, name }: Outcome & { name: string }) {
  return (
    <div className={`${result.passed ? ui.success : ui.info} ${s.result}`} role="status">
      <p className={s.resultScore}>
        {result.score}/{result.max} · {result.pct}%
      </p>
      <p>
        {result.passed
          ? `Passed. ${name} is now verified on your skill profile.`
          : `Below ${QUIZ_PASS_PCT}%, so ${name} isn't verified yet. You can try again in ${QUIZ_RETRY_HOURS} hours.`}
      </p>
      {revise.length > 0 && <p>Topics to revise: {revise.join(", ")}.</p>}
      <div className={ui.row}>
        <Link href="/student/skills" className={`${ui.btn} ${ui.primary}`}>
          See my skill profile
        </Link>
      </div>
    </div>
  );
}
