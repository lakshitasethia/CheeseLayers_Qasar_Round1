"use client";
// What an officer sees about one student wherever they open them (Students, At-risk): verified skills,
// mock drive results, and the mentor switch. Opening it is audited by the backend.
import { useState } from "react";
import { api, errorText, useApi } from "@/components/api-client";
import { CATEGORY_LABEL, roleName, skillName } from "@/components/student/labels";
import type { SkillGroups } from "@/components/student/types";
import { fmtDate, Loader, Notice, StatePill, ui } from "@/components/student/ui";
import { kit } from "./kit";
import { useStaff } from "./shell";
import type { MockAttempt } from "./types";

const pctOf = (s: number | null, m: number | null) => (s !== null && m ? Math.round((100 * s) / m) : null);

export default function StudentInsight({ studentId, mentorId, onChange }: { studentId: string; mentorId?: string | null; onChange?: () => void }) {
  const { me } = useStaff();
  const skills = useApi<SkillGroups>(`/api/officer/students/${studentId}/skills`);
  const mocks = useApi<{ attempts: MockAttempt[] }>(`/api/officer/mock/reports/${studentId}`);
  const [mentor, setMentor] = useState(mentorId ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = mentor === me.profile.id;

  async function toggleMentor() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/officer/students/${studentId}/mentor`, { method: "POST", body: { mentor_id: mine ? null : me.profile.id } });
      setMentor(mine ? null : me.profile.id);
      onChange?.();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const done = mocks.data?.attempts.filter((a) => a.status === "completed") ?? [];

  return (
    <>
      <div className={kit.decide} style={{ marginTop: 20 }}>
        <p className={kit.muted} style={{ fontSize: 14 }}>
          {mine ? "You are this student's mentor." : mentor ? "Another staff member mentors this student." : "No mentor assigned yet."}
        </p>
        <div className={kit.decideRow}>
          <button type="button" className={`${ui.btn} ${mine ? ui.ghost : ui.primary} ${ui.small}`} onClick={toggleMentor} disabled={busy}>
            {busy ? "Saving…" : mine ? "Stop mentoring" : mentor ? "Take over as mentor" : "Become their mentor"}
          </button>
        </div>
        {error && <Notice kind="alert">{error}</Notice>}
      </div>

      <h3 className={kit.panelSub}>Mock drives</h3>
      <Loader q={mocks} label="Loading mock drives…">
        {() =>
          done.length === 0 ? (
            <p className={kit.muted}>No completed mock drive yet.</p>
          ) : (
            <div className={kit.tableWrap}>
              <table className={kit.table}>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Role</th>
                    <th className={kit.num}>Aptitude</th>
                    <th className={kit.num}>Coding</th>
                    <th className={kit.num}>Interview</th>
                  </tr>
                </thead>
                <tbody>
                  {done.slice(0, 5).map((a) => (
                    <tr key={a.id}>
                      <td className={kit.nowrap}>{fmtDate(a.completed_at)}</td>
                      <td>
                        {roleName(a.role)}
                        {a.weak_topics?.length ? <span className={`${kit.sub} ${kit.clamp}`}>Weak: {a.weak_topics.slice(0, 2).map(skillName).join(", ")}</span> : null}
                      </td>
                      <td className={kit.num}>{pctOf(a.aptitude_score, a.aptitude_max) ?? "–"}%</td>
                      <td className={kit.num}>{pctOf(a.coding_score, a.coding_max) ?? "–"}%</td>
                      <td className={kit.num}>{pctOf(a.interview_score, a.interview_max) ?? "–"}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loader>

      <h3 className={kit.panelSub}>Skills</h3>
      <Loader q={skills} label="Loading skills…">
        {(g) =>
          g.groups.length === 0 ? (
            <p className={kit.muted}>No skills on the profile yet.</p>
          ) : (
            <>
              <p className={kit.muted} style={{ fontSize: 14 }}>
                {g.counts.verified} verified, {g.counts.claimed} claimed without proof, {g.counts.expired} with proof that is too old.
              </p>
              {g.groups.map((grp) => (
                <div key={grp.category} style={{ marginTop: 14 }}>
                  <p className={kit.groupLabel}>{CATEGORY_LABEL[grp.category] ?? grp.category}</p>
                  <div className={ui.row} style={{ gap: 6 }}>
                    {grp.skills.map((k) => (
                      <StatePill key={k.slug} state={k.state} label={k.name} />
                    ))}
                  </div>
                </div>
              ))}
            </>
          )
        }
      </Loader>
    </>
  );
}
