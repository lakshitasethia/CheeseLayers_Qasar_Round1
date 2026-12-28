"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { api, errorText } from "@/components/api-client";
import { Check, Close } from "@/components/icons";
import { skillName } from "@/components/student/labels";
import { useMe } from "@/components/student/shell";
import type { QuizResult, QuizStart } from "@/components/student/types";
import { Notice, PageHeader, ui } from "@/components/student/ui";
import s from "../../mock-drive/mock.module.css";

export default function QuizView() {
  const { skill } = useParams<{ skill: string }>();
  const { reloadMe } = useMe();
  const [quiz, setQuiz] = useState<QuizStart | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<QuizResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = skillName(skill);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      setQuiz(await api<QuizStart>("/api/students/me/quiz/start", { method: "POST", body: { skill } }));
      setAnswers({});
      setResult(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!quiz) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<QuizResult>(`/api/students/me/quiz/${quiz.attempt.id}/submit`, { method: "POST", body: { answers } });
      setResult(r);
      if (r.skillsChanged) reloadMe();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const correct = new Map(result?.perQuestion.map((p) => [p.id, p.correct]));
  const answered = Object.keys(answers).length;

  return (
    <>
      <PageHeader
        title={`${name} quiz`}
        lede="Ten questions, graded on the server. Score 70% or more to verify this skill for 12 months."
        actions={
          <Link href="/student/skills" className={`${ui.btn} ${ui.ghost}`}>
            Back to skills
          </Link>
        }
      />
      {error && <Notice kind="alert">{error}</Notice>}

      {!quiz && (
        <div className={ui.panel}>
          <p className={s.lead}>Answer at your own pace. If you score below 70%, you can try again after 24 hours, with different questions where the bank allows.</p>
          <button type="button" className={`${ui.btn} ${ui.primary} ${s.gap}`} onClick={start} disabled={busy}>
            {busy ? "Preparing questions…" : "Start the quiz"}
          </button>
        </div>
      )}

      {result && (
        <div className={`${result.passed ? ui.success : ui.info} ${s.result}`} role="status">
          <p className={s.resultScore}>
            {result.score}/{result.max} · {result.pct}%
          </p>
          <p>
            {result.passed
              ? `Passed. ${name} is now verified on your skill profile.`
              : `Below 70%, so ${name} isn't verified yet. Review the questions you missed; you can try again in 24 hours.`}
          </p>
          <div className={ui.row}>
            <Link href="/student/skills" className={`${ui.btn} ${ui.primary}`}>
              See my skill profile
            </Link>
          </div>
        </div>
      )}

      {quiz && (
        <>
          {quiz.generated > 0 && <p className={`${ui.hint} ${s.gap}`}>Some of these questions were generated for this skill and are awaiting officer review.</p>}
          <ol className={s.mcqs}>
            {quiz.questions.map((qn, i) => {
              const verdict = correct.get(qn.id);
              return (
                <li key={qn.id} className={s.mcq}>
                  <fieldset disabled={!!result}>
                    <legend>
                      <span className={s.qNo}>{i + 1}</span>
                      {qn.question}
                      {result && (
                        <span className={verdict ? s.right : s.wrong}>
                          {verdict ? <Check size={14} /> : <Close size={14} />} {verdict ? "Correct" : "Incorrect"}
                        </span>
                      )}
                    </legend>
                    <div className={s.options}>
                      {qn.options.map((opt, oi) => (
                        <label key={oi} className={s.option}>
                          <input
                            type="radio"
                            name={qn.id}
                            checked={answers[qn.id] === oi}
                            onChange={() => setAnswers((a) => ({ ...a, [qn.id]: oi }))}
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </li>
              );
            })}
          </ol>
          {!result && (
            <div className={s.submitBar}>
              <span className={ui.hint}>
                {answered} of {quiz.questions.length} answered
              </span>
              <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={submit} disabled={busy}>
                {busy ? "Grading…" : "Submit answers"}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
