"use client";
// Appeals inbox: a student says an eligibility decision is wrong. Approving adds an officer override (the original
// decision is kept); rejecting leaves it. The student is notified either way.
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { api, errorText, useApi } from "@/components/api-client";
import { kit, SidePanel, Tabs } from "@/components/officer/kit";
import type { AppealRow } from "@/components/officer/types";
import { fmtDate, Loader, Notice, PageHeader, ui } from "@/components/student/ui";

type Status = "pending" | "approved" | "rejected";
const STATUS_LABEL: Record<Status, string> = { pending: "Waiting", approved: "Approved", rejected: "Rejected" };

export default function AppealsView() {
  const [status, setStatus] = useState<Status>("pending");
  const q = useApi<AppealRow[]>(`/api/officer/appeals?status=${status}`);
  const [openId, setOpenId] = useState<string | null>(useSearchParams().get("open"));
  const [done, setDone] = useState<string | null>(null);
  const open = q.data?.find((a) => a.id === openId) ?? null;

  return (
    <>
      <PageHeader
        title="Appeals"
        lede="Students who think an eligibility decision is wrong. Approving makes them eligible for that drive as an officer override; the original decision stays on record."
      />
      <div className={kit.toolbar}>
        <Tabs
          label="Status"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setDone(null);
          }}
          options={(Object.keys(STATUS_LABEL) as Status[]).map((v) => ({ value: v, label: STATUS_LABEL[v], count: v === status ? q.data?.length : undefined }))}
        />
      </div>
      {done && (
        <div style={{ marginBottom: 14 }}>
          <Notice kind="success">{done}</Notice>
        </div>
      )}
      <Loader q={q} label="Loading appeals…">
        {(rows) =>
          rows.length === 0 ? (
            <div className={ui.empty}>
              <strong>{status === "pending" ? "No appeals waiting" : `No ${STATUS_LABEL[status].toLowerCase()} appeals`}</strong>
              Students can appeal from their Drives page when a rule marks them not eligible.
            </div>
          ) : (
            <div className={kit.tableWrap}>
              <table className={kit.table}>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Drive</th>
                    <th>Why the rule said no</th>
                    <th>{status === "pending" ? "Raised" : "Resolved"}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((a) => (
                    <tr key={a.id} data-click aria-selected={a.id === openId} onClick={() => setOpenId(a.id)}>
                      <td>
                        <button type="button" className={kit.rowLink} onClick={() => setOpenId(a.id)}>
                          {a.students?.full_name ?? "Student"}
                        </button>
                        <span className={kit.sub}>{[a.students?.roll_no, a.students?.branch].filter(Boolean).join(", ")}</span>
                      </td>
                      <td>{a.decision.drive ?? "–"}</td>
                      <td>
                        <span className={kit.clamp}>{a.decision.reasons.join("; ") || "–"}</span>
                      </td>
                      <td className={kit.nowrap}>{fmtDate(status === "pending" ? a.created_at : a.resolved_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loader>

      <SidePanel open={!!open} onClose={() => setOpenId(null)} kicker="Appeal" title={open?.students?.full_name ?? "Student"}>
        {open && (
          <AppealDetail
            key={open.id}
            a={open}
            onDone={(msg) => {
              setOpenId(null);
              setDone(msg);
              q.reload();
            }}
          />
        )}
      </SidePanel>
    </>
  );
}

function AppealDetail({ a, onDone }: { a: AppealRow; onDone: (msg: string) => void }) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const st = a.students;

  async function resolve(decision: "approved" | "rejected") {
    setBusy(decision);
    setError(null);
    try {
      await api(`/api/officer/appeals/${a.id}/resolve`, { method: "POST", body: { decision, comment: comment.trim() || undefined } });
      onDone(
        decision === "approved"
          ? `${st?.full_name ?? "The student"} is now eligible for ${a.decision.drive ?? "the drive"} and has been told.`
          : `Appeal rejected. ${st?.full_name ?? "The student"} has been told.`,
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <dl className={kit.facts}>
        <dt>Drive</dt>
        <dd>{a.decision.drive ?? "–"}</dd>
        <dt>Roll number</dt>
        <dd>{st?.roll_no ?? "–"}</dd>
        <dt>Branch and batch</dt>
        <dd>{[st?.branch, st?.batch].filter(Boolean).join(", ") || "–"}</dd>
        <dt>CGPA</dt>
        <dd>{st?.cgpa ?? "–"}</dd>
        <dt>Raised</dt>
        <dd>{fmtDate(a.created_at)}</dd>
      </dl>

      <h3 className={kit.panelSub}>Why the rule (version {a.decision.ruleVersion}) said no</h3>
      <ul className={kit.reasons}>
        {a.decision.reasons.length ? (
          a.decision.reasons.map((r) => (
            <li key={r} className={kit.bad}>
              {r}
            </li>
          ))
        ) : (
          <li>No reasons recorded.</li>
        )}
      </ul>

      <h3 className={kit.panelSub}>What the student says</h3>
      <p className={kit.quote}>{a.reason || "No reason given."}</p>

      {a.status === "pending" ? (
        <div className={kit.decide}>
          <label className={ui.label} htmlFor="appeal-comment">
            Note to the student <span className={kit.muted}>(optional, they will see it)</span>
          </label>
          <textarea id="appeal-comment" className={kit.textarea} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} />
          {error && <Notice kind="alert">{error}</Notice>}
          <div className={kit.decideRow}>
            <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={() => resolve("approved")} disabled={!!busy}>
              {busy === "approved" ? "Saving…" : "Approve and make eligible"}
            </button>
            <button type="button" className={`${ui.btn} ${ui.ghost} ${kit.danger}`} onClick={() => resolve("rejected")} disabled={!!busy}>
              {busy === "rejected" ? "Saving…" : "Reject"}
            </button>
          </div>
        </div>
      ) : (
        <div className={kit.decide}>
          <p>
            <strong>{a.status === "approved" ? "Approved" : "Rejected"}</strong> on {fmtDate(a.resolved_at)}.
          </p>
          {a.comment && <p className={kit.quote}>{a.comment}</p>}
        </div>
      )}
    </>
  );
}
