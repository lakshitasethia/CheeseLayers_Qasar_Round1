"use client";
import Link from "next/link";
import { useApi } from "@/components/api-client";
import FromOffice from "@/components/student/from-office";
import { Alert } from "@/components/icons";
import { roleName, skillName, SOURCE_LABEL, STAGE_LABEL } from "@/components/student/labels";
import { useMe } from "@/components/student/shell";
import type { Drive, MockSummary, Priority, PriorityItem, SkillGroups, Source } from "@/components/student/types";
import { fmtDate, fmtDayMonth, fmtWeekday, Loader, StatePill, ui } from "@/components/student/ui";
import s from "./overview.module.css";

// Sources that need an ownership check before their evidence counts (Phase 5).
const OWNERSHIP = new Set(["github", "leetcode", "codeforces"]);

function sourceStatus(src: Source): { dot: string; text: string } {
  if (!src.consent_on) return { dot: "", text: "Consent off" };
  if (OWNERSHIP.has(src.type) && !src.owner_verified) return { dot: "needs_verify", text: `${src.handle ?? ""} · confirm it's yours` };
  return { dot: "connected", text: [src.handle, src.last_synced ? `synced ${fmtDayMonth(src.last_synced)}` : "not synced yet"].filter(Boolean).join(" · ") };
}

// "Why this skill" as short facts instead of one long sentence.
function priorityFacts(it: PriorityItem): string[] {
  const f = it.factors;
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const facts: string[] = [];
  if (it.reason.includes("(must-have)")) facts.push("Must-have for the role");
  if (f.upcomingShare) facts.push(`In ${pct(f.upcomingShare)} of upcoming drives`);
  if (f.marketBoost) facts.push(`Demand up ${pct(f.marketBoost)} in 6 months`);
  if (f.pastHireShare) facts.push(`${pct(f.pastHireShare)} of past hires had it`);
  return facts;
}

export default function Overview() {
  const { me } = useMe();
  const skills = useApi<SkillGroups>("/api/students/me/skills");
  const drives = useApi<Drive[]>("/api/students/me/drives");
  const priority = useApi<Priority>("/api/students/me/priority-skills");
  const mocks = useApi<MockSummary[]>("/api/students/me/mock");

  const st = me.student;
  const first = (st?.full_name ?? me.profile.full_name ?? "").split(" ")[0];
  const counts = me.counts.skills ?? { verified: 0, claimed: 0, expired: 0 };
  const expiring = skills.data?.groups.flatMap((g) => g.skills).filter((k) => k.expiring_soon) ?? [];
  const lastMock = mocks.data?.find((m) => m.status === "completed");
  const sources = me.sources ?? [];
  const total = counts.verified + counts.claimed + counts.expired;
  const verifiedSkills = (skills.data?.groups.flatMap((g) => g.skills) ?? [])
    .filter((k) => k.state === "verified")
    .sort((a, b) => (b.verified_at ?? "").localeCompare(a.verified_at ?? ""));

  return (
    <>
      <header className={s.hello}>
        <p className={s.meta}>
          {[me.college?.name, st && [st.branch, st.batch].filter(Boolean).join(" "), st?.target_role && `Target role: ${roleName(st.target_role)}`]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <h1 className={s.title}>Good to see you{first ? `, ${first}` : ""}.</h1>
      </header>

      {(!st || !st.target_role) && (
        <p className={`${ui.info} ${s.onboard}`}>
          Finish your profile so drives can check your eligibility and we know which role to rank skills for.{" "}
          <Link href="/student/profile" className={ui.textLink}>
            Complete profile
          </Link>
        </p>
      )}

      <FromOffice />

      <div className={s.grid}>
        <section className={`${s.panel} ${s.skills}`} aria-labelledby="skills-title">
          <div className={s.panelHead}>
            <h2 id="skills-title">Your skill profile</h2>
            <Link href="/student/skills" className={ui.textLink}>
              Open profile
            </Link>
          </div>
          {total > 0 && (
            <div className={s.split} aria-hidden="true">
              <span className={s.splitVerified} style={{ flexGrow: counts.verified }} />
              <span className={s.splitClaimed} style={{ flexGrow: counts.claimed }} />
              <span className={s.splitExpired} style={{ flexGrow: counts.expired }} />
            </div>
          )}
          <ul className={s.legend}>
            <li>
              <span className={`${s.key} ${s.splitVerified}`} />
              Verified <span className={s.legendHint}>quiz passed</span>
              <strong>{counts.verified}</strong>
            </li>
            <li>
              <span className={`${s.key} ${s.splitClaimed}`} />
              Claimed <span className={s.legendHint}>quiz not passed yet</span>
              <strong>{counts.claimed}</strong>
            </li>
            <li>
              <span className={`${s.key} ${s.splitExpired}`} />
              Expired <span className={s.legendHint}>take the quiz again</span>
              <strong>{counts.expired}</strong>
            </li>
          </ul>
          {verifiedSkills.length > 0 && (
            <div className={s.recent}>
              <p className={s.recentTitle}>Recently verified</p>
              <ul className={s.chips}>
                {verifiedSkills.slice(0, 8).map((k) => (
                  <li key={k.slug}>{k.name}</li>
                ))}
                {verifiedSkills.length > 8 && (
                  <li className={s.more}>
                    <Link href="/student/skills">+{verifiedSkills.length - 8} more</Link>
                  </li>
                )}
              </ul>
            </div>
          )}
          {expiring.slice(0, 3).map((k) => (
            <p key={k.slug} className={s.warn}>
              <Alert size={18} />
              <span>
                Your {k.name} proof expires on {fmtDate(k.expires_at)}. Pass the quiz again to keep it verified.
              </span>
            </p>
          ))}
        </section>

        <section className={`${s.panel} ${s.drives}`} aria-labelledby="drives-title">
          <div className={s.panelHead}>
            <h2 id="drives-title">Upcoming drives</h2>
            <Link href="/student/drives" className={ui.textLink}>
              All drives
            </Link>
          </div>
          <Loader q={drives}>
            {(list) =>
              list.length === 0 ? (
                <p className={s.muted}>No drives are open at your college right now.</p>
              ) : (
                <ul className={s.driveList}>
                  {list.slice(0, 4).map((d) => (
                    <li key={d.id}>
                      <div className={s.date} aria-label={fmtWeekday(d.driveDate)}>
                        <span>{d.driveDate ? fmtDayMonth(d.driveDate).split(" ")[0] : "–"}</span>
                        <span>{d.driveDate ? fmtDayMonth(d.driveDate).split(" ")[1] : "TBA"}</span>
                      </div>
                      <div className={s.driveText}>
                        <p className={s.driveName}>{d.company?.name ?? d.title}</p>
                        <p className={s.driveRole}>
                          {d.jd?.role ?? d.title}
                          {d.application ? ` · ${STAGE_LABEL[d.application.stage] ?? d.application.stage}` : ""}
                        </p>
                      </div>
                      {d.decision ? (
                        <StatePill state={d.decision.eligible ? "eligible" : d.decision.appeal?.status === "pending" ? "pending" : "ineligible"} />
                      ) : (
                        <StatePill state="missing" label="Not checked yet" />
                      )}
                    </li>
                  ))}
                </ul>
              )
            }
          </Loader>
        </section>

        <section className={`${s.panel} ${s.next}`} aria-labelledby="next-title">
          <div className={s.panelHead}>
            <h2 id="next-title">What to work on next</h2>
            <Link href="/student/targets" className={ui.textLink}>
              Skill gap
            </Link>
          </div>
          <Loader q={priority}>
            {(p) => (
              <>
                <p className={s.panelLede}>Ranked for {p.label}, using upcoming drives, market trends and past hires here.</p>
                {p.items.length === 0 ? (
                  <p className={s.muted}>You&apos;ve proven every skill {p.label} needs.</p>
                ) : (
                  <ol className={s.priority}>
                    {p.items.slice(0, 3).map((it) => (
                      <li key={it.slug}>
                        <div className={s.priorityTop}>
                          <span className={s.priorityName}>{it.name}</span>
                          <StatePill state={it.state} />
                        </div>
                        <ul className={s.facts} aria-label={`Why ${it.name}`}>
                          {priorityFacts(it).map((f) => (
                            <li key={f}>{f}</li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ol>
                )}
              </>
            )}
          </Loader>
        </section>

        <section className={`${s.panel} ${s.mock}`} aria-labelledby="mock-title">
          <div className={s.panelHead}>
            <h2 id="mock-title">Latest mock drive</h2>
            {lastMock && <span className={s.muted}>{fmtDate(lastMock.completed_at)}</span>}
          </div>
          <Loader q={mocks}>
            {() =>
              lastMock ? (
                <>
                  <p className={s.mockTotal}>
                    <span>{roleName(lastMock.role)}</span>
                    <span>
                      Total{" "}
                      <strong>
                        {(lastMock.aptitude_score ?? 0) + (lastMock.coding_score ?? 0) + (lastMock.interview_score ?? 0)} of{" "}
                        {(lastMock.aptitude_max ?? 0) + (lastMock.coding_max ?? 0) + (lastMock.interview_max ?? 0)}
                      </strong>
                    </span>
                  </p>
                  <ul className={s.rounds}>
                    {(
                      [
                        ["Aptitude", lastMock.aptitude_score, lastMock.aptitude_max],
                        ["Machine test", lastMock.coding_score, lastMock.coding_max],
                        ["Interview", lastMock.interview_score, lastMock.interview_max],
                      ] as const
                    ).map(([name, score, max]) => (
                      <li key={name}>
                        <span className={s.roundName}>{name}</span>
                        <span className={s.roundBar} aria-hidden="true">
                          <span style={{ width: `${max ? ((score ?? 0) / max) * 100 : 0}%` }} />
                        </span>
                        <span className={s.roundScore}>
                          {score ?? 0}/{max ?? 0}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {lastMock.weak_topics.length > 0 && (
                    <p className={s.weak}>
                      Weak topics: <strong>{lastMock.weak_topics.map(skillName).join(", ")}</strong>
                    </p>
                  )}
                  <Link href={`/student/mock-drive/${lastMock.id}`} className={`${ui.textLink} ${s.mockLink}`}>
                    Open the report
                  </Link>
                </>
              ) : (
                <>
                  <p className={s.muted}>You haven&apos;t finished a mock drive yet. It runs the same rounds as a real drive.</p>
                  <Link href="/student/mock-drive" className={`${ui.btn} ${ui.primary} ${s.mockLink}`}>
                    Start a mock drive
                  </Link>
                </>
              )
            }
          </Loader>
        </section>

        <section className={`${s.panel} ${s.sources}`} aria-labelledby="sources-title">
          <div className={s.panelHead}>
            <h2 id="sources-title">Connected sources</h2>
            <Link href="/student/sources" className={ui.textLink}>
              Manage evidence
            </Link>
          </div>
          {sources.length === 0 ? (
            <p className={s.muted}>Nothing connected yet. Link GitHub, LeetCode or Codeforces so your work can back your skills.</p>
          ) : (
            <ul className={s.sourceList}>
              {sources.map((src) => {
                const status = sourceStatus(src);
                return (
                  <li key={src.id}>
                    <span className={`${s.dot} ${status.dot ? s[`dot_${status.dot}`] : ""}`} aria-hidden="true" />
                    <div>
                      <p className={s.sourceName}>{SOURCE_LABEL[src.type] ?? src.type}</p>
                      <p className={s.sourceMeta}>{status.text}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
