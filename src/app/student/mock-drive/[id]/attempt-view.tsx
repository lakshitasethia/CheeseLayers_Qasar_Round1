"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useApi } from "@/components/api-client";
import { roleName } from "@/components/student/labels";
import type { Attempt, CompletedAttempt, InProgressAttempt } from "@/components/student/types";
import { Loader, PageHeader, ui } from "@/components/student/ui";
import ExamLock from "./exam-lock";
import Report from "./report";
import { AptitudeRound, CodingRound, Finish, InterviewRound } from "./rounds";
import s from "../mock.module.css";

type Step = "aptitude" | "coding" | "interview" | "finish";

export default function AttemptView() {
  const { id } = useParams<{ id: string }>();
  const q = useApi<Attempt>(`/api/students/me/mock/${id}`);

  return (
    <>
      <PageHeader
        title={q.data ? `Mock drive: ${roleName(q.data.role)}` : "Mock drive"}
        actions={
          <Link href="/student/mock-drive" className={`${ui.btn} ${ui.ghost}`}>
            All attempts
          </Link>
        }
      />
      <Loader q={q} label="Loading this attempt…">
        {(a) =>
          a.status === "in_progress" ? (
            <ExamLock kind="mock" leavePath={`/api/students/me/mock/${a.id}/switch`} startSwitches={(a as InProgressAttempt).switches}>
              <Runner a={a as InProgressAttempt} reload={q.reload} />
            </ExamLock>
          ) : (
            <Report a={a as CompletedAttempt} />
          )
        }
      </Loader>
    </>
  );
}

function Runner({ a, reload }: { a: InProgressAttempt; reload: () => void }) {
  const st = a.report.state;
  const done = {
    aptitude: !!st.aptitude?.result,
    coding: a.questions.coding.every((c) => st.coding?.problems[c.id]),
    interview: a.questions.interview.every((qn) => st.interview?.answers[qn.id]),
  };
  const firstOpen: Step = !done.aptitude ? "aptitude" : !done.coding ? "coding" : !done.interview ? "interview" : "finish";
  const [step, setStep] = useState<Step>(firstOpen);
  const top = useRef<HTMLOListElement>(null);
  useEffect(() => {
    top.current?.scrollIntoView(); // the exam scrolls inside its own full-screen box, not the window
  }, [step]);

  const STEPS: { key: Step; label: string; sub: string }[] = [
    { key: "aptitude", label: "Aptitude", sub: done.aptitude ? `${st.aptitude!.result!.score}/${st.aptitude!.result!.max}` : st.aptitude ? "In progress" : "30 min" },
    {
      key: "coding",
      label: "Machine test",
      sub: st.coding ? `${Object.keys(st.coding.problems).length}/${a.questions.coding.length} submitted` : "60 min",
    },
    { key: "interview", label: "Interview", sub: `${Object.keys(st.interview?.answers ?? {}).length}/${a.questions.interview.length} answered` },
    { key: "finish", label: "Finish", sub: "Get your report" },
  ];

  return (
    <>
      <ol ref={top} className={s.steps}>
        {STEPS.map((x) => (
          <li key={x.key}>
            <button
              type="button"
              className={`${s.step} ${x.key !== "finish" && done[x.key] ? s.stepDone : ""}`}
              aria-current={step === x.key ? "step" : undefined}
              onClick={() => setStep(x.key)}
            >
              {x.label}
              <span>{x.sub}</span>
            </button>
          </li>
        ))}
      </ol>
      {step === "aptitude" && <AptitudeRound a={a} reload={reload} next={() => setStep("coding")} />}
      {step === "coding" && <CodingRound a={a} reload={reload} next={() => setStep("interview")} />}
      {step === "interview" && <InterviewRound a={a} reload={reload} next={() => setStep("finish")} />}
      {step === "finish" && <Finish a={a} done={done} reload={reload} />}
    </>
  );
}
