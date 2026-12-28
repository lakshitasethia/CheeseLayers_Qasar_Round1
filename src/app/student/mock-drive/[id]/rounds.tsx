"use client";
import { useEffect, useState } from "react";
import { api, errorText } from "@/components/api-client";
import { Check, Clock, Close } from "@/components/icons";
import { APTITUDE_TOPIC } from "@/components/student/labels";
import { PREVIEW } from "@/components/preview/flag";
import { useMe } from "@/components/student/shell";
import type { CodingItem, InProgressAttempt, InterviewItem, InterviewResult, TestResult } from "@/components/student/types";
import { Notice, ui } from "@/components/student/ui";
import s from "../mock.module.css";

type RoundProps = { a: InProgressAttempt; reload: () => void; next: () => void };

// ── timer ────────────────────────────────────────────────────────────
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** The deadline comes from the server's startedAt; submitting after it is allowed but flagged late. */
export function Timer({ startedAt, minutes, lateText }: { startedAt: string; minutes: number; lateText?: string }) {
  const now = useNow();
  const left = Date.parse(startedAt) + minutes * 60_000 - now;
  const late = left < 0;
  const t = Math.abs(left);
  const mm = String(Math.floor(t / 60_000)).padStart(2, "0");
  const ss = String(Math.floor((t % 60_000) / 1000)).padStart(2, "0");
  return (
    <span className={`${s.timer} ${late ? s.timerLate : ""}`} role="timer" aria-live="off">
      <Clock size={17} />
      {late ? lateText ?? `Time's up · ${mm}:${ss} over, answers count as late` : `${mm}:${ss} left`}
    </span>
  );
}

/** Answers survive a page reload within the tab. */
export function useDraft<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined") return initial;
    try {
      const raw = sessionStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    sessionStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);
  return [value, setValue] as const;
}

function StartRound({ round, minutes, a, reload, children }: { round: "aptitude" | "coding"; minutes: number } & Omit<RoundProps, "next"> & {
  children: React.ReactNode;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className={ui.panel}>
      {children}
      <p className={`${ui.hint} ${s.gap}`}>The {minutes}-minute clock starts on the server when you press Start, and keeps running if you leave the page.</p>
      {error && <Notice kind="alert">{error}</Notice>}
      <button
        type="button"
        className={`${ui.btn} ${ui.primary} ${s.gap}`}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await api(`/api/students/me/mock/${a.id}/round/${round}/start`, { method: "POST" });
            reload();
          } catch (e) {
            setError(errorText(e));
            setBusy(false);
          }
        }}
      >
        {busy ? "Starting…" : "Start the round"}
      </button>
    </div>
  );
}

// ── aptitude ─────────────────────────────────────────────────────────
export function AptitudeRound({ a, reload, next }: RoundProps) {
  const st = a.report.state.aptitude;
  const qs = a.questions.aptitude;
  const [answers, setAnswers] = useDraft<Record<string, number>>(`mock:${a.id}:aptitude`, {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!st) {
    return (
      <StartRound round="aptitude" minutes={a.questions.limits.aptitudeMinutes} a={a} reload={reload}>
        <h2 className={ui.panelTitle}>Aptitude round</h2>
        <p className={s.lead}>
          {qs.length} multiple-choice questions across quantitative, logical and verbal reasoning. One mark each; unanswered questions score zero.
        </p>
      </StartRound>
    );
  }

  if (st.result) {
    const r = st.result;
    return (
      <div className={`${ui.panel} ${s.result}`}>
        <h2 className={ui.panelTitle}>Aptitude round submitted</h2>
        <p className={s.resultScore}>
          {r.score}/{r.max}
        </p>
        <ul className={s.bars}>
          {Object.entries(r.byTopic).map(([t, pct]) => (
            <li key={t}>
              <span>{APTITUDE_TOPIC[t] ?? t}</span>
              <span className={`${s.bar} ${pct < 60 ? s.barLow : ""}`} aria-hidden="true">
                <span style={{ width: `${pct}%` }} />
              </span>
              <span className={s.num}>{pct}%</span>
            </li>
          ))}
        </ul>
        {r.late && <Notice kind="info">Submitted after the time limit, so this round is flagged late in your report.</Notice>}
        <div>
          <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={next}>
            Go to the machine test
          </button>
        </div>
      </div>
    );
  }

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/students/me/mock/${a.id}/aptitude/submit`, { method: "POST", body: { answers } });
      sessionStorage.removeItem(`mock:${a.id}:aptitude`);
      reload();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <>
      <div className={s.roundHead}>
        <h2 className={ui.panelTitle}>Aptitude round</h2>
        <Timer startedAt={st.startedAt} minutes={a.questions.limits.aptitudeMinutes} />
      </div>
      <ol className={s.mcqs}>
        {qs.map((qn, i) => (
          <li key={qn.id} className={s.mcq}>
            <fieldset>
              <legend>
                <span className={s.qNo}>{i + 1}</span>
                <span>{qn.question}</span>
                <span className={s.qTopic}>{APTITUDE_TOPIC[qn.topic] ?? qn.topic}</span>
              </legend>
              <div className={s.options}>
                {qn.options.map((opt, oi) => (
                  <label key={oi} className={s.option}>
                    <input type="radio" name={qn.id} checked={answers[qn.id] === oi} onChange={() => setAnswers((x) => ({ ...x, [qn.id]: oi }))} />
                    <span>{opt}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </li>
        ))}
      </ol>
      {error && <div className={s.gap}><Notice kind="alert">{error}</Notice></div>}
      <div className={s.submitBar}>
        <span className={ui.hint}>
          {Object.keys(answers).length} of {qs.length} answered
        </span>
        <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={submit} disabled={busy}>
          {busy ? "Grading…" : "Submit aptitude round"}
        </button>
      </div>
    </>
  );
}

// ── coding ───────────────────────────────────────────────────────────
const LANGUAGES = [
  { key: "python3", label: "Python 3" },
  { key: "javascript", label: "JavaScript (Node)" },
  { key: "c", label: "C" },
  { key: "cpp", label: "C++" },
  { key: "java", label: "Java" },
] as const;

export function CodingRound({ a, reload, next }: RoundProps) {
  const st = a.report.state.coding;
  if (!st) {
    return (
      <StartRound round="coding" minutes={a.questions.limits.codingMinutes} a={a} reload={reload}>
        <h2 className={ui.panelTitle}>Machine test</h2>
        <p className={s.lead}>
          {a.questions.coding.length} problems. Run your code on the sample tests as often as you like; submitting runs the hidden tests. Each problem is worth 10
          marks and your best submission counts.
        </p>
      </StartRound>
    );
  }
  return (
    <>
      <div className={s.roundHead}>
        <h2 className={ui.panelTitle}>Machine test</h2>
        <Timer startedAt={st.startedAt} minutes={a.questions.limits.codingMinutes} />
      </div>
      {a.questions.coding.map((p, i) => (
        <Problem key={p.id} a={a} p={p} index={i} best={st.problems[p.id]} reload={reload} />
      ))}
      <div className={s.submitBar}>
        <span className={ui.hint}>
          {Object.keys(st.problems).length} of {a.questions.coding.length} problems submitted
        </span>
        <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={next}>
          Go to the interview
        </button>
      </div>
    </>
  );
}

type SubmitResult = { runner: string; passed: number; total: number; marks: number; late: boolean; best: number; labels: { test: number; passed: boolean; status: string }[] };

function Problem({ a, p, index, best, reload }: { a: InProgressAttempt; p: CodingItem; index: number; best?: { passed: number; total: number; marks: number }; reload: () => void }) {
  const [draft, setDraft] = useDraft(`mock:${a.id}:code:${p.id}`, { language: "python3", source: "" });
  const [run, setRun] = useState<{ runner: string; tests: (TestResult & { stdin: string; expected: string })[] } | null>(null);
  const [sub, setSub] = useState<SubmitResult | null>(null);
  const [busy, setBusy] = useState<"run" | "submit" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function go(kind: "run" | "submit") {
    if (!draft.source.trim()) {
      setError("Write some code first.");
      return;
    }
    setBusy(kind);
    setError(null);
    try {
      const body = { language: draft.language, source: draft.source };
      if (kind === "run") setRun(await api(`/api/students/me/mock/${a.id}/coding/${p.id}/run`, { method: "POST", body }));
      else {
        setSub(await api<SubmitResult>(`/api/students/me/mock/${a.id}/coding/${p.id}/submit`, { method: "POST", body }));
        reload();
      }
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className={s.problem} aria-labelledby={`p-${p.id}`}>
      <h3 id={`p-${p.id}`} className={s.problemTitle}>
        Problem {index + 1}: {p.title}
      </h3>
      {best && (
        <p className={ui.hint}>
          Best so far: {best.marks}/10 ({best.passed} of {best.total} hidden tests)
        </p>
      )}
      <p className={s.statement}>{p.statement}</p>
      <dl className={s.spec}>
        {p.inputFormat && (
          <div>
            <dt>Input</dt>
            <dd>{p.inputFormat}</dd>
          </div>
        )}
        {p.outputFormat && (
          <div>
            <dt>Output</dt>
            <dd>{p.outputFormat}</dd>
          </div>
        )}
        {p.constraints && (
          <div>
            <dt>Constraints</dt>
            <dd>{p.constraints}</dd>
          </div>
        )}
      </dl>
      <div className={s.samples}>
        {p.sampleTests.map((t, i) => (
          <div key={i} className={s.sample}>
            Sample {i + 1} input
            <pre className={s.pre}>{t.stdin}</pre>
            Expected output
            <pre className={s.pre}>{t.stdout}</pre>
          </div>
        ))}
      </div>

      <div className={s.editorBar}>
        <label className={ui.label} htmlFor={`lang-${p.id}`}>
          Language
        </label>
        <select
          id={`lang-${p.id}`}
          className={ui.input}
          value={draft.language}
          onChange={(e) => setDraft((d) => ({ ...d, language: e.target.value }))}
        >
          {LANGUAGES.map((l) => (
            <option key={l.key} value={l.key}>
              {l.label}
            </option>
          ))}
        </select>
      </div>
      <textarea
        className={s.editor}
        spellCheck={false}
        aria-label={`Code for problem ${index + 1}`}
        value={draft.source}
        onChange={(e) => setDraft((d) => ({ ...d, source: e.target.value }))}
        onKeyDown={(e) => {
          if (e.key !== "Tab") return;
          e.preventDefault();
          const el = e.currentTarget;
          const { selectionStart: a0, selectionEnd: b0 } = el;
          const v = `${el.value.slice(0, a0)}    ${el.value.slice(b0)}`;
          setDraft((d) => ({ ...d, source: v }));
          requestAnimationFrame(() => el.setSelectionRange(a0 + 4, a0 + 4));
        }}
        placeholder="Read from standard input, print to standard output."
      />
      {error && <div className={s.gap}><Notice kind="alert">{error}</Notice></div>}
      <div className={`${ui.row} ${s.gap}`}>
        <button type="button" className={`${ui.btn} ${ui.ghost}`} disabled={!!busy} onClick={() => go("run")}>
          {busy === "run" ? "Running…" : "Run sample tests"}
        </button>
        <button type="button" className={`${ui.btn} ${ui.primary}`} disabled={!!busy} onClick={() => go("submit")}>
          {busy === "submit" ? "Running hidden tests…" : "Submit"}
        </button>
      </div>

      {(run?.runner === "preview" || sub?.runner === "preview") && (
        <p className={`${ui.hint} ${s.gap}`}>Preview mode doesn&apos;t run code, and Submit returns a fixed sample score of 7/10. The real backend runs it on Judge0 (or the local dev runner) and grades the hidden tests.</p>
      )}
      {run && (
        <ul className={s.tests}>
          {run.tests.map((t, i) => (
            <li key={i} className={`${s.test} ${t.passed ? s.pass : s.fail}`}>
              <strong>
                Sample {i + 1}: {t.passed ? "passed" : t.status}
              </strong>
              {!t.passed && (
                <div className={s.samples}>
                  <div className={s.sample}>
                    Your output
                    <pre className={s.pre}>{t.stdout || "(nothing)"}</pre>
                  </div>
                  <div className={s.sample}>
                    Expected
                    <pre className={s.pre}>{t.expected}</pre>
                  </div>
                  {t.stderr && (
                    <div className={s.sample}>
                      Errors
                      <pre className={s.pre}>{t.stderr}</pre>
                    </div>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {sub && (
        <div className={s.gap}>
          <Notice kind={sub.passed === sub.total ? "success" : "info"}>
            {sub.passed} of {sub.total} hidden tests passed: {sub.marks}/10 marks. Best so far: {sub.best}/10.{sub.late ? " Submitted after the limit, flagged late." : ""}
          </Notice>
          <div className={s.labels}>
            {sub.labels.map((l) => (
              <span key={l.test} className={`${s.label} ${l.passed ? s.labelPass : s.labelFail}`}>
                Test {l.test}: {l.passed ? "passed" : l.status}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

// ── interview ────────────────────────────────────────────────────────
export function InterviewRound({ a, reload, next }: RoundProps) {
  const answers = a.report.state.interview?.answers ?? {};
  return (
    <>
      <div className={s.roundHead}>
        <h2 className={ui.panelTitle}>Interview</h2>
        <span className={ui.hint}>Each answer is scored 0–3 against a rubric (4 marks each). You can answer each question once.</span>
      </div>
      {PREVIEW && (
        <p className={`${ui.hint} ${s.gap}`}>
          Preview mode scores answers by matching key words. The real backend grades each answer with Gemini against the question&apos;s rubric.
        </p>
      )}
      <ol className={s.mcqs}>
        {a.questions.interview.map((qn, i) => (
          <li key={qn.id} className={s.mcq}>
            <InterviewQuestion a={a} qn={qn} index={i} result={answers[qn.id]} reload={reload} />
          </li>
        ))}
      </ol>
      <div className={s.submitBar}>
        <span className={ui.hint}>
          {Object.keys(answers).length} of {a.questions.interview.length} answered
        </span>
        <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={next}>
          Finish the mock drive
        </button>
      </div>
    </>
  );
}

function InterviewQuestion({ a, qn, index, result, reload }: { a: InProgressAttempt; qn: InterviewItem; index: number; result?: InterviewResult; reload: () => void }) {
  const [text, setText] = useDraft(`mock:${a.id}:int:${qn.id}`, "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (text.trim().length < 5) {
      setError("Write at least a sentence.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api(`/api/students/me/mock/${a.id}/interview/${qn.id}/answer`, { method: "POST", body: { answer: text.trim() } });
      sessionStorage.removeItem(`mock:${a.id}:int:${qn.id}`);
      reload();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <fieldset disabled={!!result || busy}>
      <legend>
        <span className={s.qNo}>{index + 1}</span>
        <span>{qn.question}</span>
        <span className={s.qTopic}>{qn.topic.replace(/-/g, " ")}</span>
      </legend>
      {result ? (
        <div className={s.feedback}>
          <p>
            <strong>
              {result.score}/3 · {result.marks} marks
            </strong>
          </p>
          <p>{result.feedback}</p>
          <div className={s.points}>
            {result.covered.length > 0 && (
              <div>
                <h4>
                  <Check size={13} /> Covered
                </h4>
                <ul>
                  {result.covered.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            )}
            {result.missed.length > 0 && (
              <div>
                <h4>
                  <Close size={13} /> Missed
                </h4>
                <ul>
                  {result.missed.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className={s.answer}>
          <textarea
            className={ui.input}
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            aria-label={`Your answer to question ${index + 1}`}
            placeholder="Answer as you would out loud: structure, specifics, outcome."
          />
          {error && <Notice kind="alert">{error}</Notice>}
          <div>
            <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={submit}>
              {busy ? "Grading…" : "Submit answer"}
            </button>
          </div>
        </div>
      )}
    </fieldset>
  );
}

// ── finish ───────────────────────────────────────────────────────────
export function Finish({ a, done, reload }: { a: InProgressAttempt; done: Record<"aptitude" | "coding" | "interview", boolean>; reload: () => void }) {
  const { reloadMe } = useMe();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const missing = (Object.keys(done) as (keyof typeof done)[]).filter((k) => !done[k]);
  const NAME = { aptitude: "aptitude round", coding: "machine test", interview: "interview" };

  return (
    <div className={ui.panel}>
      <h2 className={ui.panelTitle}>Finish and get your report</h2>
      <p className={`${s.lead} ${s.gap}`}>
        The report shows your score per round, your weak topics and exactly where you lost marks. Your scores also count as evidence for the skills they
        test, so your skill profile updates.
      </p>
      {missing.length > 0 && (
        <div className={s.gap}>
          <Notice kind="info">
            You haven&apos;t finished the {missing.map((m) => NAME[m]).join(" or the ")}. Anything left unanswered scores zero once you finish.
          </Notice>
        </div>
      )}
      {error && <div className={s.gap}><Notice kind="alert">{error}</Notice></div>}
      <button
        type="button"
        className={`${ui.btn} ${ui.primary} ${s.gap}`}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            await api(`/api/students/me/mock/${a.id}/complete`, { method: "POST" });
            reloadMe();
            reload();
          } catch (e) {
            setError(errorText(e));
            setBusy(false);
          }
        }}
      >
        {busy ? "Building your report…" : "Finish mock drive"}
      </button>
    </div>
  );
}
