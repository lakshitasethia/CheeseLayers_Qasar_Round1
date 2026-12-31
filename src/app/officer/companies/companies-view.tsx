"use client";
// Companies and their history. From a company: read a job description (the JD agent extracts skills and criteria),
// see who in the college fits it, turn it into a drive with a suggested rule, and invite the company's recruiter.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { api, errorText, useApi } from "@/components/api-client";
import BatchFit from "@/components/officer/batch-fit";
import { clauseText, DRIVE_STATUS, kit, SidePanel } from "@/components/officer/kit";
import { useStaff } from "@/components/officer/shell";
import type { CompanyRow, DriveRow, JdCreated, Rule } from "@/components/officer/types";
import { skillName } from "@/components/student/labels";
import { fmtDate, Loader, Notice, PageHeader, ui } from "@/components/student/ui";

const thisBatch = () => (new Date().getUTCMonth() >= 6 ? new Date().getUTCFullYear() + 1 : new Date().getUTCFullYear());
type Panel = "about" | "jd" | "invite";
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export default function CompaniesView() {
  const q = useApi<CompanyRow[]>("/api/officer/companies");
  const drives = useApi<DriveRow[]>("/api/officer/drives");
  const [search, setSearch] = useState("");
  const [openId, setOpenId] = useState<string | null>(useSearchParams().get("open"));
  const [panel, setPanel] = useState<Panel>("about");
  const open = q.data?.find((c) => c.id === openId) ?? null;
  const term = search.trim().toLowerCase();

  return (
    <>
      <PageHeader
        title="Companies and JDs"
        lede="Every company your college works with and how past drives went. Open a company to add a job description, see who fits it, turn it into a drive, or invite their recruiter."
      />
      <div className={kit.toolbar}>
        <input
          type="search"
          className={kit.search}
          placeholder="Search companies"
          aria-label="Search companies"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      <Loader q={q} label="Loading companies…">
        {(rows) => {
          const shown = rows
            .filter((c) => !term || `${c.name} ${c.sector ?? ""}`.toLowerCase().includes(term))
            .sort((a, b) => b.summary.upcoming - a.summary.upcoming || b.summary.completed - a.summary.completed || a.name.localeCompare(b.name));
          return shown.length === 0 ? (
            <div className={ui.empty}>
              <strong>No companies match</strong>
              Try another name.
            </div>
          ) : (
            <div className={kit.tableWrap}>
              <table className={kit.table}>
                <thead>
                  <tr>
                    <th>Company</th>
                    <th className={kit.num}>Upcoming</th>
                    <th className={kit.num}>Past drives</th>
                    <th>Latest drive</th>
                    <th className={kit.num}>Hires</th>
                    <th className={kit.num}>Average package</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((c) => (
                    <tr
                      key={c.id}
                      data-click
                      aria-selected={c.id === openId}
                      onClick={() => {
                        setOpenId(c.id);
                        setPanel("about");
                      }}
                    >
                      <td>
                        <button type="button" className={kit.rowLink}>
                          {c.name}
                        </button>
                        {c.sector && <span className={kit.sub}>{cap(c.sector)}</span>}
                      </td>
                      <td className={kit.num}>{c.summary.upcoming || <span className={kit.muted}>0</span>}</td>
                      <td className={kit.num}>{c.summary.completed}</td>
                      <td className={kit.nowrap}>{fmtDate(c.summary.last_drive_date)}</td>
                      <td className={kit.num}>{c.summary.hires}</td>
                      <td className={kit.num}>{c.summary.avg_ctc_lpa ? `₹${c.summary.avg_ctc_lpa} LPA` : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }}
      </Loader>

      <SidePanel open={!!open} onClose={() => setOpenId(null)} kicker={open?.sector ? cap(open.sector) : "Company"} title={open?.name ?? ""} wide>
        {open && (
          <CompanyDetail key={open.id} c={open} drives={(drives.data ?? []).filter((d) => d.companies?.id === open.id)} panel={panel} setPanel={setPanel} />
        )}
      </SidePanel>
    </>
  );
}

function CompanyDetail({ c, drives, panel, setPanel }: { c: CompanyRow; drives: DriveRow[]; panel: Panel; setPanel: (p: Panel) => void }) {
  const { canDecide, canPrepare } = useStaff();
  return (
    <>
      <div className={kit.decideRow} style={{ marginTop: 16 }}>
        {(["about", "jd", "invite"] as Panel[])
          .filter((p) => (p === "invite" ? canDecide : p === "jd" ? canPrepare : true))
          .map((p) => (
            <button key={p} type="button" className={`${ui.btn} ${p === panel ? ui.primary : ui.ghost} ${ui.small}`} onClick={() => setPanel(p)}>
              {p === "about" ? "Drives" : p === "jd" ? "Add a job description" : "Invite their recruiter"}
            </button>
          ))}
      </div>
      {panel === "about" && <About c={c} drives={drives} />}
      {panel === "jd" && <JdFlow c={c} />}
      {panel === "invite" && <Invite c={c} drives={drives} />}
    </>
  );
}

function About({ c, drives }: { c: CompanyRow; drives: DriveRow[] }) {
  return (
    <>
      <dl className={kit.facts}>
        <dt>Contact</dt>
        <dd>{[c.contact_name, c.contact_email].filter(Boolean).join(", ") || "–"}</dd>
        <dt>Hires so far</dt>
        <dd>{c.summary.hires}</dd>
        <dt>Packages</dt>
        <dd>{c.summary.avg_ctc_lpa ? `₹${c.summary.avg_ctc_lpa} LPA on average, up to ₹${c.summary.max_ctc_lpa} LPA` : "No offers yet"}</dd>
      </dl>
      <h3 className={kit.panelSub}>Drives</h3>
      {drives.length === 0 ? (
        <p className={kit.muted}>No drives on Placify yet. Add a job description to start one.</p>
      ) : (
        <ul className={kit.reasons}>
          {drives.map((d) => (
            <li key={d.id}>
              <Link href={`/officer/drives/${d.id}`} className={kit.rowLink}>
                {d.jds?.role ?? d.title}
              </Link>
              <span className={kit.sub}>
                {fmtDate(d.drive_date)}, {DRIVE_STATUS[d.status ?? ""] ?? d.status}, {d.counts.applied} applied, {d.counts.offers} offers
              </span>
            </li>
          ))}
        </ul>
      )}
      <h3 className={kit.panelSub}>Job descriptions</h3>
      {c.jds.length === 0 ? (
        <p className={kit.muted}>None on file.</p>
      ) : (
        <ul className={kit.reasons}>
          {c.jds.map((j) => (
            <li key={j.id}>
              <details>
                <summary style={{ cursor: "pointer" }}>
                  {j.role}
                  <span className={kit.sub}>
                    {fmtDate(j.created_at)}
                    {j.ctc_lpa ? `, ₹${j.ctc_lpa} LPA` : ""}
                  </span>
                </summary>
                <p style={{ marginTop: 10, whiteSpace: "pre-line" }}>{j.text ?? "No text saved."}</p>
              </details>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

const ROUND_TYPES: [RegExp, string][] = [
  [/coding|programming|hackerrank|dsa/i, "coding"],
  [/group|\bgd\b/i, "gd"],
  [/\bhr\b|human resource|managerial/i, "hr"],
  [/interview|technical/i, "interview"],
  [/aptitude|online|assessment|test|written/i, "aptitude"],
];
function toRounds(names: string[]) {
  const out = names
    .map((n) => ({ name: n.trim().slice(0, 80), type: ROUND_TYPES.find(([re]) => re.test(n))?.[1] }))
    .filter((r): r is { name: string; type: string } => !!r.type && r.name.length >= 2);
  return out.length
    ? out.slice(0, 10)
    : [
        { name: "Aptitude test", type: "aptitude" },
        { name: "Technical interview", type: "interview" },
        { name: "HR interview", type: "hr" },
      ];
}

function JdFlow({ c }: { c: CompanyRow }) {
  const router = useRouter();
  const [role, setRole] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<JdCreated | null>(null);
  const [date, setDate] = useState("");
  const [fit, setFit] = useState(false);

  async function extract(e: React.FormEvent) {
    e.preventDefault();
    setBusy("extract");
    setError(null);
    try {
      let body: unknown;
      if (file) {
        const fd = new FormData();
        fd.set("company_id", c.id);
        fd.set("role", role.trim());
        fd.set("file", file);
        body = fd;
      } else body = { company_id: c.id, role: role.trim(), text: text.trim() };
      setMade(await api<JdCreated>("/api/officer/jds", { method: "POST", body }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  // The JD's own criteria, plus the current final-year batch so the drive isn't open to every year.
  const rule: Rule | null = made
    ? {
        all: [
          ...(made.suggestedRule.all ?? []),
          ...((made.suggestedRule.all ?? []).some((x) => "field" in x && x.field === "batch") ? [] : [{ field: "batch", op: "==", value: thisBatch() }]),
        ],
      }
    : null;

  async function createDrive() {
    if (!made || !rule) return;
    setBusy("drive");
    setError(null);
    try {
      const d = await api<{ id: string }>("/api/officer/drives", {
        method: "POST",
        body: {
          company_id: c.id,
          jd_id: made.jd.id,
          title: `${c.name} – ${made.jd.role}`,
          drive_date: new Date(date).toISOString(),
          rounds: toRounds(made.jd.extracted.rounds ?? []),
        },
      });
      await api(`/api/officer/drives/${d.id}/rules`, { method: "POST", body: { rule } });
      router.push(`/officer/drives/${d.id}?tab=rule`);
    } catch (err) {
      setError(errorText(err));
      setBusy(null);
    }
  }

  if (made) {
    const x = made.jd.extracted;
    const required = x.skills.filter((s) => s.required);
    const nice = x.skills.filter((s) => !s.required);
    return (
      <>
        <div style={{ marginTop: 18 }}>
          <Notice kind="success">The JD agent read the description for {made.jd.role}. Check what it found before using it.</Notice>
        </div>
        <h3 className={kit.panelSub}>Skills it asks for</h3>
        <p style={{ fontSize: 14.5, lineHeight: 1.6 }}>
          <strong>Must have:</strong> {required.map((s) => skillName(s.slug)).join(", ") || "none named"}
          <br />
          <strong>Good to have:</strong> {nice.map((s) => skillName(s.slug)).join(", ") || "none named"}
        </p>
        {x.unmapped.length > 0 && <p className={kit.note}>Also mentioned, not in our skill list: {x.unmapped.map((u) => u.name).join(", ")}.</p>}
        <dl className={kit.facts}>
          <dt>Package</dt>
          <dd>{x.ctc_lpa ? `₹${x.ctc_lpa} LPA` : "Not stated"}</dd>
          <dt>Location</dt>
          <dd>{x.location ?? "Not stated"}</dd>
          <dt>Rounds</dt>
          <dd>{x.rounds.length ? x.rounds.join(", ") : "Not stated"}</dd>
        </dl>
        <h3 className={kit.panelSub}>Suggested eligibility rule</h3>
        <ul className={kit.reasons}>
          {rule?.all?.map((cl, i) => (
            <li key={i}>{clauseText(cl)}</li>
          ))}
        </ul>
        <p className={kit.note}>
          Taken from the criteria the JD states, plus the {thisBatch()} batch. You can edit it on the drive before opening it to students.
        </p>

        <div className={kit.decide}>
          <label className={ui.label} htmlFor="jd-date">
            Drive date
          </label>
          <div className={ui.row}>
            <input id="jd-date" type="datetime-local" className={kit.inlineInput} value={date} onChange={(e) => setDate(e.target.value)} />
            <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={createDrive} disabled={!!busy || !date}>
              {busy === "drive" ? "Creating…" : "Create a draft drive with this rule"}
            </button>
          </div>
          {error && <Notice kind="alert">{error}</Notice>}
        </div>

        <h3 className={kit.panelSub}>Who in the college fits it</h3>
        {fit ? (
          <BatchFit jdId={made.jd.id} />
        ) : (
          <button type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} onClick={() => setFit(true)}>
            Match every current student against it
          </button>
        )}
      </>
    );
  }

  return (
    <form className={`${kit.decide} ${kit.formStack}`} onSubmit={extract} style={{ borderTop: "none", paddingTop: 0 }}>
      <p className={kit.lead}>
        Paste the job description or upload the PDF. The JD agent pulls out the skills, criteria, package and rounds; nothing is applied until you say so.
      </p>
      <label className={ui.label} htmlFor="jd-role">
        Role
      </label>
      <input
        id="jd-role"
        className={ui.input}
        value={role}
        onChange={(e) => setRole(e.target.value)}
        placeholder="e.g. Backend Developer"
        required
        minLength={2}
        maxLength={120}
      />
      <label className={ui.label} htmlFor="jd-text">
        Job description
      </label>
      <textarea
        id="jd-text"
        className={kit.textarea}
        style={{ minHeight: 180 }}
        value={text}
        onChange={(e) => setText(e.target.value)}
        disabled={!!file}
        placeholder="Paste the full text here (at least a few lines)"
      />
      <label className={ui.hint} htmlFor="jd-file">
        Or upload a PDF instead: <input id="jd-file" type="file" accept="application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </label>
      {error && <Notice kind="alert">{error}</Notice>}
      <div className={kit.decideRow}>
        <button type="submit" className={`${ui.btn} ${ui.primary}`} disabled={!!busy || role.trim().length < 2 || (!file && text.trim().length < 50)}>
          {busy ? "Reading the JD…" : "Read the job description"}
        </button>
      </div>
    </form>
  );
}

function Invite({ c, drives }: { c: CompanyRow; drives: DriveRow[] }) {
  const open = drives.filter((d) => d.status !== "completed");
  const [email, setEmail] = useState(c.contact_email ?? "");
  const [name, setName] = useState(c.contact_name ?? "");
  const [picked, setPicked] = useState<Set<string>>(new Set(open.map((d) => d.id)));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: "success" | "alert"; text: string } | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const r = await api<{ created: boolean; drives: string[] }>("/api/officer/recruiters/invite", {
        method: "POST",
        body: { email: email.trim(), company_id: c.id, drive_ids: [...picked], full_name: name.trim() || undefined },
      });
      setResult({
        kind: "success",
        text: r.created
          ? `Invite sent to ${email.trim()}. They can see ${r.drives.length} drive${r.drives.length === 1 ? "" : "s"} once they set a password.`
          : `${email.trim()} already has an account; they can now see ${r.drives.length} more drive${r.drives.length === 1 ? "" : "s"}.`,
      });
    } catch (err) {
      setResult({ kind: "alert", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={`${kit.decide} ${kit.formStack}`} onSubmit={send} style={{ borderTop: "none", paddingTop: 0 }}>
      <p className={kit.lead}>
        The recruiter gets an email to set a password. They only see the drives you tick, and only students&apos; verified skills and match reasons.
      </p>
      <label className={ui.label} htmlFor="inv-email">
        Recruiter&apos;s email
      </label>
      <input id="inv-email" className={ui.input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <label className={ui.label} htmlFor="inv-name">
        Name <span className={kit.muted}>(optional)</span>
      </label>
      <input id="inv-name" className={ui.input} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
      <p className={ui.label}>Drives they can see</p>
      {drives.length === 0 ? (
        <p className={kit.muted}>This company has no drives yet. You can still invite them and add drives later.</p>
      ) : (
        <ul className={kit.pick}>
          {drives.map((d) => (
            <li key={d.id}>
              <label>
                <input
                  type="checkbox"
                  className={kit.check}
                  checked={picked.has(d.id)}
                  onChange={() =>
                    setPicked((p) => {
                      const n = new Set(p);
                      if (n.has(d.id)) n.delete(d.id);
                      else n.add(d.id);
                      return n;
                    })
                  }
                />
                <span className={kit.pickName}>{d.jds?.role ?? d.title}</span>
                <span className={kit.muted} style={{ fontSize: 13 }}>
                  {fmtDate(d.drive_date)}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {result && <Notice kind={result.kind}>{result.text}</Notice>}
      <div className={kit.decideRow}>
        <button type="submit" className={`${ui.btn} ${ui.primary}`} disabled={busy || !email.trim()}>
          {busy ? "Sending…" : "Send the invite"}
        </button>
      </div>
    </form>
  );
}
