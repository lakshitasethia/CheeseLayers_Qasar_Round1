"use client";
// Officer home: what's waiting for a decision, the drives coming up with their funnel, and a few college facts.
import Link from "next/link";
import { useApi } from "@/components/api-client";
import { BadgeCheck, Check, Scale, UserCheck } from "@/components/icons";
import { approvalTitle } from "@/components/officer/approval-text";
import { DriveTable } from "@/components/officer/drive-table";
import { useStaff } from "@/components/officer/shell";
import type { Approval, AppealRow, Attestation, DriveRow, FairnessSummary, Overview, RiskOverview, Workshop } from "@/components/officer/types";
import { Loader, PageHeader, ui } from "@/components/student/ui";
import s from "./officer.module.css";

const n = (x: number | null | undefined) => (x ?? 0).toLocaleString("en-IN");
const plural = (x: number, one: string, many: string) => `${x.toLocaleString("en-IN")} ${x === 1 ? one : many}`;

export default function OverviewView() {
  const { me, canDecide } = useStaff();
  const q = useApi<Overview>("/api/officer/overview");
  const drives = useApi<DriveRow[]>("/api/officer/drives");
  const approvals = useApi<Approval[]>(canDecide ? "/api/approvals?status=pending" : null);
  const appeals = useApi<AppealRow[]>("/api/officer/appeals?status=pending");
  const evidence = useApi<Attestation[]>("/api/officer/attestations?status=pending");
  const toCheck = evidence.data?.filter((e) => me.role === "dept_coord" || e.meta?.kind !== "achievement"); // only HODs check achievements
  const risk = useApi<RiskOverview>(q.data ? `/api/officer/risk?batch=${q.data.finalBatch}` : null);
  const fairness = useApi<FairnessSummary>(canDecide ? "/api/officer/fairness/summary" : null);
  const workshops = useApi<Workshop[]>("/api/officer/workshops");
  const first = (me.profile.full_name ?? "").split(" ")[0];

  return (
    <>
      <PageHeader
        title={first ? `Hello, ${first}` : "Overview"}
        lede={
          q.data?.college
            ? `${q.data.college.name}${q.data.scope.dept ? `, ${q.data.scope.dept} department` : ""}. Placement season for the ${q.data.finalBatch} batch.`
            : undefined
        }
      />
      <Loader q={q} label="Loading your college…">
        {(o) => {
          const now = new Date().toISOString();
          const upcoming = (drives.data ?? [])
            .filter((d) => d.status !== "completed" && (d.drive_date ?? "") >= now)
            .sort((a, b) => (a.drive_date ?? "").localeCompare(b.drive_date ?? ""));
          const closed = (drives.data ?? []).filter((d) => d.status === "completed");
          const offers = closed.reduce((t, d) => t + d.counts.offers, 0);
          return (
            <div className={s.home}>
              <section className={s.queue} aria-labelledby="queue-title">
                <h2 id="queue-title" className={s.h2}>
                  Waiting for you
                </h2>
                <ul className={s.queueList}>
                  {canDecide && (
                    <QueueRow
                      icon={<BadgeCheck size={20} />}
                      count={o.counts.pendingApprovals ?? 0}
                      what={(x) => plural(x, "AI proposal to approve or reject", "AI proposals to approve or reject")}
                      detail={approvals.data?.slice(0, 3).map((a) => approvalTitle(a, { drives: new Map((drives.data ?? []).map((d) => [d.id, d.title])), companies: new Map() })).join("; ")}
                      href="/officer/approvals"
                      none="No AI proposals waiting."
                    />
                  )}
                  <QueueRow
                    icon={<Scale size={20} />}
                    count={o.counts.pendingAppeals ?? 0}
                    what={(x) => plural(x, "student appeal against an eligibility decision", "student appeals against eligibility decisions")}
                    detail={appeals.data
                      ?.slice(0, 3)
                      .map((a) => `${a.students?.full_name ?? "A student"}, ${a.decision.drive ?? "a drive"}`)
                      .join("; ")}
                    href="/officer/appeals"
                    none="No appeals waiting."
                  />
                  <QueueRow
                    icon={<UserCheck size={20} />}
                    count={toCheck?.length ?? 0}
                    what={(x) => plural(x, "student upload to check", "student uploads to check")}
                    detail={toCheck
                      ?.slice(0, 3)
                      .map((e) => `${e.students?.full_name ?? "A student"}: ${e.title}`)
                      .join("; ")}
                    href="/officer/evidence"
                    none="No uploads waiting to be checked."
                  />
                </ul>
              </section>

              <section className={s.upcoming} aria-labelledby="drives-title">
                <div className={s.sectionHead}>
                  <h2 id="drives-title" className={s.h2}>
                    Coming up
                  </h2>
                  <Link href="/officer/drives" className={ui.textLink}>
                    All drives
                  </Link>
                </div>
                {drives.data && upcoming.length === 0 ? (
                  <div className={ui.empty}>
                    <strong>No drives scheduled</strong>
                    Create a drive from the Drives page, add its eligibility rule, then open it to students.
                  </div>
                ) : (
                  <DriveTable drives={upcoming.slice(0, 6)} loading={!drives.data} />
                )}
              </section>

              <aside className={s.facts} aria-labelledby="facts-title">
                <h2 id="facts-title" className={s.h2}>
                  {o.scope.dept ? `${o.scope.dept} department` : "Your college"}
                </h2>
                <dl>
                  <div>
                    <dt>Students on record</dt>
                    <dd>{n(o.counts.students)}</dd>
                  </div>
                  <div>
                    <dt>In the {o.finalBatch} batch or later</dt>
                    <dd>{n(o.counts.currentStudents)}</dd>
                  </div>
                  <div>
                    <dt>Skills verified by quiz</dt>
                    <dd>{n(o.counts.verifiedSkills)}</dd>
                  </div>
                  <div>
                    <dt>Drives closed</dt>
                    <dd>{drives.data ? n(closed.length) : "…"}</dd>
                  </div>
                  <div>
                    <dt>Offers from closed drives</dt>
                    <dd>{drives.data ? n(offers) : "…"}</dd>
                  </div>
                </dl>
                <Link href="/officer/students" className={ui.textLink}>
                  Browse students
                </Link>
                <h2 className={s.h2} style={{ marginTop: 28 }}>
                  Worth a look
                </h2>
                <ul className={s.watch}>
                  <li>
                    <Link href="/officer/risk">
                      <span>High-risk students, {o.finalBatch} batch</span>
                      <strong>{risk.data ? (risk.data.students.length ? risk.data.bands.High : "Not scored") : "…"}</strong>
                    </Link>
                  </li>
                  {canDecide && (
                    <li>
                      <Link href="/officer/fairness">
                        <span>Drives with a fairness flag</span>
                        <strong>{fairness.data ? fairness.data.flaggedDrives : "…"}</strong>
                      </Link>
                    </li>
                  )}
                  <li>
                    <Link href="/officer/market">
                      <span>Workshops planned</span>
                      <strong>{workshops.data ? workshops.data.length : "…"}</strong>
                    </Link>
                  </li>
                </ul>
              </aside>
            </div>
          );
        }}
      </Loader>
    </>
  );
}

function QueueRow({ icon, count, what, detail, href, none }: {
  icon: React.ReactNode; count: number; what: (n: number) => string; detail?: string; href: string; none: string;
}) {
  if (!count)
    return (
      <li className={s.queueDone}>
        <span className={s.queueIcon}>
          <Check size={16} />
        </span>
        <p>{none}</p>
      </li>
    );
  return (
    <li>
      <Link href={href} className={s.queueItem}>
        <span className={s.queueIcon}>{icon}</span>
        <span className={s.queueText}>
          <strong>{what(count)}</strong>
          {detail && <span>{detail}</span>}
        </span>
        <span className={`${ui.btn} ${ui.primary} ${ui.small}`}>Review</span>
      </Link>
    </li>
  );
}
