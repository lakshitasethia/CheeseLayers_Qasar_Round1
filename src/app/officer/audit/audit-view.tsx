"use client";
// Audit log: every decision and change, newest first, each entry chained to the one before by a hash.
// "Check the chain" recomputes every hash; any edit or deletion in the past breaks it at that entry.
import Link from "next/link";
import { useState } from "react";
import { api, errorText, useApi } from "@/components/api-client";
import { Check } from "@/components/icons";
import { kit, SidePanel, Tabs } from "@/components/officer/kit";
import { useStaff } from "@/components/officer/shell";
import type { AuditEntry } from "@/components/officer/types";
import { Loader, Notice, PageHeader, ui } from "@/components/student/ui";

type Who = "decisions" | "user" | "agent" | "all";
const ROLE_LABEL: Record<string, string> = { student: "student", officer: "T&P officer", tpo_staff: "T&P staff", college_admin: "college admin", dept_coord: "department coordinator", recruiter: "recruiter" };
const TIME = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

const ENTITY_LABEL: Record<string, string> = {
  approvals: "AI proposal",
  appeals: "Appeal",
  drives: "Drive",
  applications: "Application",
  students: "Student",
  evidence: "Evidence",
  eligibility_rules: "Eligibility rule",
  eligibility_decisions: "Eligibility decision",
  student_skills: "Student skill",
  risk_scores: "Risk score",
  market_trends: "Market data",
  workshops: "Workshop",
  jds: "Job description",
  companies: "Company",
  recruiters: "Recruiter",
  path_tasks: "Learning path task",
  mock_attempts: "Mock drive",
  sources: "Connected account",
};

const ACTION_LABEL: Record<string, string> = {
  approval_approved: "Approved an AI proposal",
  approval_rejected: "Rejected an AI proposal",
  approval_overridden: "Approved an AI proposal with changes",
  appeal_approved: "Approved an appeal",
  appeal_rejected: "Rejected an appeal",
  shortlist_proposed: "Proposed a shortlist",
  shortlist_applied: "Shortlisted students",
  applications_staged: "Moved applicants to a new round",
  offer_made: "Recorded an offer",
  drive_created: "Created a drive",
  drive_updated: "Edited a drive",
  drive_published: "Opened a drive to students",
  drive_completed: "Closed a drive",
  eligibility_rule_created: "Saved a new eligibility rule version",
  eligibility_evaluated: "Checked students against a rule",
  profile_edit_requested: "Asked to edit on-file details",
  profile_edit_allowed: "Allowed one-time access to edit on-file details",
  profile_edit_declined: "Declined a request to edit on-file details",
  company_added: "Added a company",
  attestation_accepted: "Accepted uploaded evidence",
  attestation_rejected: "Rejected uploaded evidence",
  academics_verified: "Marked academics as checked",
  academics_unverified: "Marked academics as not checked",
  student_skills_viewed: "Viewed a student's skills",
  mock_reports_viewed: "Viewed a student's mock drives",
  mentor_assigned: "Changed a student's mentor",
  risk_run: "Scored a batch for placement risk",
  market_scan: "Compared skill demand with a batch",
  market_refreshed: "Refreshed live job market data",
  workshop_created: "Planned a workshop",
  jd_extracted: "Read a job description",
  recruiter_invited: "Invited a recruiter",
  fairness_acknowledged: "Acknowledged a fairness check",
  INSERT: "Record added",
  UPDATE: "Record changed",
  DELETE: "Record removed",
};

const actionText = (a: string) => ACTION_LABEL[a] ?? a.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

function recordLink(e: AuditEntry): string | null {
  if (!e.entity_id) return null;
  if (e.entity === "drives") return `/officer/drives/${e.entity_id}`;
  if (e.entity === "approvals") return `/officer/approvals?open=${e.entity_id}`;
  if (e.entity === "appeals") return `/officer/appeals?open=${e.entity_id}`;
  if (e.entity === "evidence") return `/officer/evidence?open=${e.entity_id}`;
  return null;
}

export default function AuditView() {
  const { me } = useStaff();
  const [entity, setEntity] = useState("");
  const q = useApi<AuditEntry[]>(`/api/audit?limit=200${entity ? `&entity=${entity}` : ""}`);
  const [who, setWho] = useState<Who>("decisions");
  const [openId, setOpenId] = useState<number | null>(null);
  const [chain, setChain] = useState<{ ok: boolean; total: number; first_broken_id: number | null } | null>(null);
  const [checking, setChecking] = useState(false);
  const [chainError, setChainError] = useState<string | null>(null);

  async function verify() {
    setChecking(true);
    setChainError(null);
    try {
      setChain(await api("/api/audit/verify"));
    } catch (e) {
      setChainError(errorText(e));
    } finally {
      setChecking(false);
    }
  }

  const whoLabel = (e: AuditEntry) => {
    if (e.actor_type === "agent") return "AI agent";
    if (e.actor_type === "system") return "Automatic";
    if (e.actor_id === me.profile.id) return "You";
    if (e.actor?.role === "student") return "Student";
    if (e.actor?.role === "recruiter") return "Recruiter";
    return e.actor?.full_name ?? "Staff member";
  };
  const whoDetail = (e: AuditEntry) =>
    e.actor?.full_name && e.actor_id !== me.profile.id ? `${e.actor.full_name}, ${ROLE_LABEL[e.actor.role] ?? e.actor.role}` : whoLabel(e);
  const isStaff = (e: AuditEntry) => e.actor_type === "user" && e.actor?.role !== "student" && e.actor?.role !== "recruiter";
  const keep = (e: AuditEntry) =>
    who === "all" ? true : who === "decisions" ? isStaff(e) || e.actor_type === "agent" : who === "user" ? isStaff(e) : e.actor_type === who;
  const open = q.data?.find((e) => e.id === openId) ?? null;

  return (
    <>
      <PageHeader
        title="Audit log"
        lede="Every decision by staff and AI agents, every action by students and recruiters, and every automatic change, in order. Each entry is sealed with a hash of the one before it, so past entries can't be quietly edited."
        actions={
          <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={verify} disabled={checking}>
            {checking ? "Checking…" : "Check the chain"}
          </button>
        }
      />
      {chain && (
        <div style={{ marginBottom: 16 }}>
          {chain.ok ? (
            <Notice kind="success">
              <Check size={14} /> All {chain.total.toLocaleString("en-IN")} entries link up. Nothing has been changed or removed since it was written.
            </Notice>
          ) : (
            <Notice kind="alert">The chain breaks at entry {chain.first_broken_id}: something before or at that entry was changed after it was written.</Notice>
          )}
        </div>
      )}
      {chainError && <Notice kind="alert">{chainError}</Notice>}

      <div className={kit.toolbar}>
        <Tabs
          label="Who"
          value={who}
          onChange={setWho}
          options={[
            { value: "decisions", label: "Staff and agents" },
            { value: "user", label: "Staff" },
            { value: "agent", label: "AI agents" },
            { value: "all", label: "Everything" },
          ]}
        />
        <select className={kit.select} aria-label="Record type" value={entity} onChange={(e) => setEntity(e.target.value)}>
          <option value="">All records</option>
          {Object.entries(ENTITY_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      <Loader q={q} label="Loading the log…">
        {(rows) => {
          const shown = rows.filter(keep);
          return shown.length === 0 ? (
            <div className={ui.empty}>
              <strong>Nothing here in the latest {rows.length} entries</strong>
              {who === "decisions" ? "Choose Everything to include automatic changes." : "Try another filter."}
            </div>
          ) : (
            <>
              <div className={kit.tableWrap}>
                <table className={kit.table}>
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Who</th>
                      <th>What</th>
                      <th>Record</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((e) => {
                      const link = recordLink(e);
                      return (
                        <tr key={e.id} data-click aria-selected={e.id === openId} onClick={() => setOpenId(e.id)}>
                          <td className={kit.nowrap}>{TIME.format(new Date(e.created_at))}</td>
                          <td className={kit.nowrap}>{whoLabel(e)}</td>
                          <td>
                            <button type="button" className={kit.rowLink} onClick={() => setOpenId(e.id)}>
                              {actionText(e.action)}
                            </button>
                          </td>
                          <td>
                            {link ? (
                              <Link href={link} className={ui.textLink} onClick={(ev) => ev.stopPropagation()}>
                                {ENTITY_LABEL[e.entity] ?? e.entity}
                              </Link>
                            ) : (
                              <span className={kit.muted}>{ENTITY_LABEL[e.entity] ?? e.entity}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className={kit.note}>
                Showing {shown.length} of the latest {rows.length} entries.
              </p>
            </>
          );
        }}
      </Loader>

      <SidePanel open={!!open} onClose={() => setOpenId(null)} kicker={open ? `Entry ${open.id}` : ""} title={open ? actionText(open.action) : ""}>
        {open && (
          <>
            <dl className={kit.facts}>
              <dt>When</dt>
              <dd>{TIME.format(new Date(open.created_at))}</dd>
              <dt>Who</dt>
              <dd>{whoDetail(open)}</dd>
              <dt>Record</dt>
              <dd>
                {recordLink(open) ? (
                  <Link href={recordLink(open)!} className={ui.textLink}>
                    {ENTITY_LABEL[open.entity] ?? open.entity}
                  </Link>
                ) : (
                  ENTITY_LABEL[open.entity] ?? open.entity
                )}
              </dd>
            </dl>
            {open.payload && Object.keys(open.payload).length > 0 && (
              <>
                <h3 className={kit.panelSub}>Details</h3>
                <dl className={kit.facts} style={{ marginTop: 0 }}>
                  {Object.entries(open.payload).map(([k, v]) => (
                    <div key={k} style={{ display: "contents" }}>
                      <dt>{k.replace(/_/g, " ")}</dt>
                      <dd style={{ overflowWrap: "anywhere" }}>{typeof v === "object" ? JSON.stringify(v) : String(v)}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
            <h3 className={kit.panelSub}>Seal</h3>
            <dl className={kit.facts} style={{ marginTop: 0, fontSize: 13 }}>
              <dt>This entry</dt>
              <dd style={{ overflowWrap: "anywhere" }}>{open.hash}</dd>
              <dt>Previous entry</dt>
              <dd style={{ overflowWrap: "anywhere" }}>{open.prev_hash ?? "none, this is the first"}</dd>
            </dl>
          </>
        )}
      </SidePanel>
    </>
  );
}
