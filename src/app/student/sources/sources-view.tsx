"use client";
import { useState } from "react";
import { api, errorText, useApi } from "@/components/api-client";
import { supabaseBrowser } from "@/components/auth/supabase-browser";
import { PREVIEW } from "@/components/preview/flag";
import { External, Refresh, Upload } from "@/components/icons";
import { EVIDENCE_LABEL, skillName, SOURCE_LABEL } from "@/components/student/labels";
import { useMe } from "@/components/student/shell";
import SkillPicker from "@/components/student/skill-picker";
import type { Evidence, Source, SyncSummary } from "@/components/student/types";
import { fmtDate, Loader, Notice, PageHeader, ui, useDialog } from "@/components/student/ui";
import s from "./sources.module.css";

type Msg = { kind: "alert" | "success" | "info"; text: string } | null;
const SYNCABLE = new Set(["github", "leetcode", "codeforces", "credly", "coursera"]);

export default function SourcesView() {
  const { me, reloadMe } = useMe();
  const evidence = useApi<Evidence[]>("/api/students/me/evidence");
  // /auth/callback sends ?error= back here when GitHub linking fails. (This view only renders client-side, after /api/me.)
  const [pageMsg, setPageMsg] = useState<Msg>(() => {
    const err = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("error");
    return err ? { kind: "alert", text: `GitHub linking failed: ${err}` } : null;
  });
  const [syncing, setSyncing] = useState(false);
  const sources = me.sources ?? [];
  const byType = (t: string) => sources.find((x) => x.type === t);

  const refresh = () => {
    reloadMe();
    evidence.reload();
  };

  async function syncAll() {
    setSyncing(true);
    setPageMsg(null);
    try {
      const r = await api<(SyncSummary | { source: string; error: string; status: number })[]>("/api/students/me/sync", { method: "POST" });
      if (!r.length) setPageMsg({ kind: "info", text: "Nothing to sync yet. Connect a source below first." });
      else
        setPageMsg({
          kind: r.some((x) => "error" in x) ? "info" : "success",
          text: r
            .map((x) =>
              "error" in x
                ? `${SOURCE_LABEL[x.source] ?? x.source}: ${x.error}`
                : `${SOURCE_LABEL[x.source] ?? x.source}: ${x.evidence} item${x.evidence === 1 ? "" : "s"}${x.skillsChanged ? `, ${x.skillsChanged} skill${x.skillsChanged === 1 ? "" : "s"} updated` : ""}`,
            )
            .join(" · "),
        });
      refresh();
    } catch (e) {
      setPageMsg({ kind: "alert", text: errorText(e) });
    } finally {
      setSyncing(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Evidence"
        lede="Connect the places your work already lives. We only read public data, and turning consent off deletes what we collected from that source."
        actions={
          <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={syncAll} disabled={syncing}>
            <Refresh size={16} /> {syncing ? "Syncing…" : "Sync everything"}
          </button>
        }
      />
      {pageMsg && (
        <div className={s.pageMsg}>
          <Notice kind={pageMsg.kind}>{pageMsg.text}</Notice>
        </div>
      )}

      <h2 className={s.sectionTitle}>Accounts</h2>
      <div className={s.cards}>
        <GithubCard source={byType("github")} onChange={refresh} />
        <BioCodeCard type="leetcode" source={byType("leetcode")} onChange={refresh} />
        <BioCodeCard type="codeforces" source={byType("codeforces")} onChange={refresh} />
        <CertCard type="credly" source={byType("credly")} onChange={refresh} />
        <CertCard type="coursera" source={byType("coursera")} onChange={refresh} />
      </div>

      <h2 className={s.sectionTitle}>Documents and uploads</h2>
      <div className={s.cards}>
        <ImportCard type="resume" source={byType("resume")} onChange={refresh} />
        <ImportCard type="linkedin" source={byType("linkedin")} onChange={refresh} />
        <UploadCard source={byType("manual")} onChange={refresh} />
      </div>

      <h2 className={s.sectionTitle}>Everything we hold as evidence</h2>
      <Loader q={evidence} label="Loading evidence…">
        {(list) =>
          list.length === 0 ? (
            <div className={ui.empty}>
              <strong>No evidence yet</strong>
              Connect an account or upload proof above. Each item shows which skills it backs on your skill profile.
            </div>
          ) : (
            <ul className={s.evList}>
              {list.map((e) => (
                <li key={e.id} className={s.ev}>
                  <div className={s.evMain}>
                    <p className={s.evType}>
                      {EVIDENCE_LABEL[e.type] ?? e.type} · {fmtDate(e.observed_at ?? e.created_at)}
                    </p>
                    <p className={s.evTitle}>
                      {e.url ? (
                        <a href={e.url} target="_blank" rel="noreferrer">
                          {e.title ?? e.url} <External size={13} />
                        </a>
                      ) : (
                        e.title ?? "Untitled"
                      )}
                    </p>
                    <p className={s.evMeta}>{metaLine(e)}</p>
                  </div>
                  <span className={`${s.status} ${s[`st_${e.status}`] ?? ""}`}>{STATUS[e.status] ?? e.status}</span>
                </li>
              ))}
            </ul>
          )
        }
      </Loader>
    </>
  );
}

const STATUS: Record<string, string> = { accepted: "Counted", pending_attestation: "Waiting for mentor", rejected: "Rejected by mentor" };

/** Only the meta fields GET /api/students/me/evidence returns per type. */
function metaLine(e: Evidence): string {
  const m = e.meta as Record<string, unknown>;
  const parts: string[] = [];
  const own = m.owner_verified === true ? "ownership confirmed" : m.owner_verified === false ? "ownership not confirmed yet" : null;
  switch (e.type) {
    case "repo": {
      const langs = (m.languages as string[] | undefined) ?? [];
      if (langs.length) parts.push(langs.join(", "));
      if (typeof m.commits === "number") parts.push(`${m.commits} commits on ${m.distinctDays ?? "?"} days`);
      if (m.singleDumpRisk) parts.push("mostly one upload");
      break;
    }
    case "leetcode":
      if (typeof m.totalSolved === "number") parts.push(`${m.totalSolved} problems solved`);
      break;
    case "codeforces":
      if (typeof m.rating === "number") parts.push(`rating ${m.rating} (max ${m.maxRating ?? "–"})`);
      break;
    case "badge":
    case "cert":
      if (typeof m.issuer === "string") parts.push(m.issuer);
      if (typeof m.name_match === "number") parts.push(`name match ${Math.round(m.name_match * 100)}%`);
      break;
    case "upload":
    case "mentor": {
      const sk = ((m.claimed_skills ?? m.skills) as string[] | undefined) ?? [];
      if (typeof m.kind === "string") parts.push(m.kind);
      if (sk.length) parts.push(sk.map(skillName).join(", "));
      break;
    }
    case "linkedin":
    case "resume": {
      const sk = (m.skills as string[] | undefined) ?? [];
      if (sk.length) parts.push(`${sk.length} skills, claimed only`);
      break;
    }
  }
  if (own) parts.push(own);
  return parts.join(" · ");
}

// ── shared source controls ───────────────────────────────────────────
function status(src?: Source) {
  if (!src) return { tone: "off", text: "Not connected" };
  if (!src.consent_on) return { tone: "off", text: "Consent off: nothing is read or kept" };
  if (["github", "leetcode", "codeforces"].includes(src.type) && !src.owner_verified) return { tone: "warn", text: "Waiting for you to confirm it's yours" };
  return { tone: "on", text: src.last_synced ? `Synced ${fmtDate(src.last_synced)}` : "Connected, not synced yet" };
}

function SourceControls({ src, onChange, setMsg }: { src: Source; onChange: () => void; setMsg: (m: Msg) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const confirmDlg = useDialog();
  const label = SOURCE_LABEL[src.type] ?? src.type;

  async function run(key: string, fn: () => Promise<string>) {
    setBusy(key);
    setMsg(null);
    try {
      setMsg({ kind: "success", text: await fn() });
      onChange();
    } catch (e) {
      setMsg({ kind: "alert", text: errorText(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={s.controls}>
      {SYNCABLE.has(src.type) && src.consent_on && (
        <button
          type="button"
          className={`${ui.btn} ${ui.ghost} ${ui.small}`}
          disabled={!!busy}
          onClick={() =>
            run("sync", async () => {
              const r = await api<SyncSummary>(`/api/students/me/sources/${src.type}/sync`, { method: "POST" });
              return `Synced: ${r.evidence} item${r.evidence === 1 ? "" : "s"}${r.skillsChanged ? `, ${r.skillsChanged} skill${r.skillsChanged === 1 ? "" : "s"} updated` : ""}.${r.warnings.length ? ` ${r.warnings.join(" ")}` : ""}`;
            })
          }
        >
          {busy === "sync" ? "Syncing…" : "Sync now"}
        </button>
      )}
      <label className={s.toggle}>
        <input
          type="checkbox"
          checked={src.consent_on}
          disabled={!!busy}
          onChange={(e) => {
            const on = e.target.checked;
            run("consent", async () => {
              const r = await api<{ evidenceDeleted?: number }>(`/api/students/me/sources/${src.type}`, { method: "PATCH", body: { consent_on: on } });
              return on ? `Consent on for ${label}. Sync to collect evidence.` : `Consent off. ${r.evidenceDeleted ?? 0} evidence item(s) from ${label} deleted.`;
            });
          }}
        />
        Consent
      </label>
      <button type="button" className={s.disconnect} disabled={!!busy} onClick={() => confirmDlg.current?.showModal()}>
        Disconnect
      </button>
      <dialog ref={confirmDlg} className={ui.modal} aria-labelledby={`dc-${src.type}`}>
        <div className={ui.modalBody}>
          <h2 id={`dc-${src.type}`} className={ui.modalTitle}>
            Disconnect {label}?
          </h2>
          <p className={ui.hint}>
            This deletes every piece of evidence collected from {label}
            {src.type === "github" ? " and unlinks your GitHub login" : ""}. Skills that only this evidence proved go back to Claimed.
          </p>
          <div className={ui.modalActions}>
            <button type="button" className={`${ui.btn} ${ui.ghost}`} onClick={() => confirmDlg.current?.close()}>
              Keep it
            </button>
            <button
              type="button"
              className={`${ui.btn} ${ui.primary}`}
              onClick={() => {
                confirmDlg.current?.close();
                run("delete", async () => {
                  const r = await api<{ evidenceDeleted: number; skillsChanged: number }>(`/api/students/me/sources/${src.type}`, { method: "DELETE" });
                  return `${label} disconnected. ${r.evidenceDeleted} evidence item(s) deleted, ${r.skillsChanged} skill(s) updated.`;
                });
              }}
            >
              Disconnect and delete
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}

function Card({ title, src, children, footer }: { title: string; src?: Source; children?: React.ReactNode; footer?: React.ReactNode }) {
  const st = status(src);
  return (
    <section className={s.card} aria-label={title}>
      <div className={s.cardHead}>
        <h3 className={s.cardTitle}>{title}</h3>
        <span className={`${s.dot} ${s[`dot_${st.tone}`]}`} aria-hidden="true" />
      </div>
      <p className={s.cardStatus}>
        {src?.handle && <strong>{src.handle} · </strong>}
        {st.text}
      </p>
      {children}
      {footer}
    </section>
  );
}

// ── GitHub (OAuth link) ──────────────────────────────────────────────
function GithubCard({ source, onChange }: { source?: Source; onChange: () => void }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const linked = source?.owner_verified;

  async function link() {
    setBusy(true);
    setMsg(null);
    if (PREVIEW) {
      await api("/api/students/me/identities/sync", { method: "POST" });
      setMsg({ kind: "success", text: "GitHub linked (preview: no real GitHub sign-in)." });
      setBusy(false);
      onChange();
      return;
    }
    // read:user only: public repos are read server-side with GITHUB_TOKEN (same scopes as /dev).
    const { error } = await supabaseBrowser().auth.linkIdentity({
      provider: "github",
      options: { redirectTo: `${window.location.origin}/auth/callback?next=/student/sources`, scopes: "read:user" },
    });
    if (error) {
      setMsg({ kind: "alert", text: error.message });
      setBusy(false);
    }
  }

  return (
    <Card title="GitHub" src={source} footer={source && linked ? <SourceControls src={source} onChange={onChange} setMsg={setMsg} /> : null}>
      <p className={s.cardText}>Your own public repositories: languages, dependencies and commit history. Linking your GitHub login proves the account is yours.</p>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {!linked && (
        <div className={ui.row}>
          <button type="button" className={`${ui.btn} ${ui.primary} ${ui.small}`} onClick={link} disabled={busy}>
            {busy ? "Opening GitHub…" : "Link GitHub"}
          </button>
          <button
            type="button"
            className={`${ui.btn} ${ui.ghost} ${ui.small}`}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api("/api/students/me/identities/sync", { method: "POST" });
                setMsg({ kind: "success", text: "Checked your linked logins." });
                onChange();
              } catch (e) {
                setMsg({ kind: "alert", text: errorText(e) });
              } finally {
                setBusy(false);
              }
            }}
          >
            Already linked? Refresh
          </button>
        </div>
      )}
    </Card>
  );
}

// ── LeetCode / Codeforces (ownership code) ───────────────────────────
function BioCodeCard({ type, source, onChange }: { type: "leetcode" | "codeforces"; source?: Source; onChange: () => void }) {
  const [handle, setHandle] = useState(source?.handle ?? "");
  const [claim, setClaim] = useState<{ code: string | null; instructions: string } | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const label = SOURCE_LABEL[type];
  const verified = source?.owner_verified;

  async function doClaim(e: React.FormEvent) {
    e.preventDefault();
    if (!handle.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ code: string | null; instructions: string; alreadyVerified?: boolean }>(`/api/students/me/sources/${type}/claim`, {
        method: "POST",
        body: { handle: handle.trim() },
      });
      setClaim(r);
      onChange();
    } catch (err) {
      setMsg({ kind: "alert", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    setMsg(null);
    try {
      await api(`/api/students/me/sources/${type}/verify`, { method: "POST" });
      setClaim(null);
      setMsg({ kind: "success", text: `${label} confirmed as yours. Sync it to collect evidence.` });
      onChange();
    } catch (err) {
      setMsg({ kind: "alert", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={label} src={source} footer={source && verified ? <SourceControls src={source} onChange={onChange} setMsg={setMsg} /> : null}>
      <p className={s.cardText}>
        {type === "leetcode" ? "Problems solved by difficulty and topic." : "Contest rating and solved problems."} You prove the handle is yours by adding a
        short code to your profile.
      </p>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {!verified && (
        <>
          <form onSubmit={doClaim} className={s.inline}>
            <label className={ui.label} htmlFor={`${type}-handle`}>
              {label} username
            </label>
            <div className={s.inlineRow}>
              <input id={`${type}-handle`} className={ui.input} value={handle} onChange={(e) => setHandle(e.target.value)} autoComplete="off" />
              <button type="submit" className={`${ui.btn} ${ui.ghost} ${ui.small}`} disabled={busy || !handle.trim()}>
                {source?.handle ? "New code" : "Get code"}
              </button>
            </div>
          </form>
          {claim?.code && (
            <div className={s.code}>
              <p className={s.codeValue}>{claim.code}</p>
              <p>{claim.instructions}</p>
            </div>
          )}
          {source?.handle && (
            <button type="button" className={`${ui.btn} ${ui.primary} ${ui.small}`} onClick={verify} disabled={busy}>
              {busy ? "Checking…" : `Verify ${label}`}
            </button>
          )}
        </>
      )}
    </Card>
  );
}

// ── Credly / Coursera (certificate URLs) ─────────────────────────────
function CertCard({ type, source, onChange }: { type: "credly" | "coursera"; source?: Source; onChange: () => void }) {
  const [username, setUsername] = useState(source?.handle ?? "");
  const [urls, setUrls] = useState("");
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const label = SOURCE_LABEL[type];

  async function addCerts(e: React.FormEvent) {
    e.preventDefault();
    const list = urls.split(/\s+/).map((u) => u.trim()).filter(Boolean);
    if (!list.length) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ evidence: number; items: { title: string | null; owner_verified: boolean }[]; errors: unknown[] }>(
        `/api/students/me/sources/${type}/certificates`,
        { method: "POST", body: { urls: list } },
      );
      const mine = r.items.filter((i) => i.owner_verified).length;
      setMsg({
        kind: mine ? "success" : "info",
        text: `Added ${r.items.length} certificate(s); ${mine} match your name on file${r.errors.length ? `. ${r.errors.length} couldn't be read.` : "."}`,
      });
      setUrls("");
      onChange();
    } catch (err) {
      setMsg({ kind: "alert", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={label} src={source} footer={source ? <SourceControls src={source} onChange={onChange} setMsg={setMsg} /> : null}>
      <p className={s.cardText}>
        {type === "credly" ? "Badge share links" : "Certificate links"}. A certificate counts as yours when the name on it matches your name on file.
      </p>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {type === "credly" && (
        <form
          className={s.inline}
          onSubmit={async (e) => {
            e.preventDefault();
            if (!username.trim()) return;
            setBusy(true);
            setMsg(null);
            try {
              const r = await api<{ instructions: string }>("/api/students/me/sources/credly/claim", { method: "POST", body: { handle: username.trim() } });
              setMsg({ kind: "success", text: r.instructions });
              onChange();
            } catch (err) {
              setMsg({ kind: "alert", text: errorText(err) });
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className={ui.label} htmlFor="credly-user">
            Credly username
          </label>
          <div className={s.inlineRow}>
            <input id="credly-user" className={ui.input} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" />
            <button type="submit" className={`${ui.btn} ${ui.ghost} ${ui.small}`} disabled={busy || !username.trim()}>
              Save
            </button>
          </div>
        </form>
      )}
      <form className={s.inline} onSubmit={addCerts}>
        <label className={ui.label} htmlFor={`${type}-urls`}>
          {type === "credly" ? "Badge links" : "Certificate links"} (one per line, https)
        </label>
        <textarea
          id={`${type}-urls`}
          className={ui.input}
          rows={2}
          value={urls}
          onChange={(e) => setUrls(e.target.value)}
          placeholder={type === "credly" ? "https://www.credly.com/badges/…" : "https://www.coursera.org/account/accomplishments/…"}
        />
        <div>
          <button type="submit" className={`${ui.btn} ${ui.ghost} ${ui.small}`} disabled={busy || !urls.trim()}>
            {busy ? "Checking…" : "Add"}
          </button>
        </div>
      </form>
    </Card>
  );
}

// ── Resume / LinkedIn import ─────────────────────────────────────────
function ImportCard({ type, source, onChange }: { type: "resume" | "linkedin"; source?: Source; onChange: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const label = type === "resume" ? "Resume" : "LinkedIn";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    // The host refuses bigger requests before they reach our code.
    if (file.size > 4 * 1024 * 1024) return setMsg({ kind: "alert", text: "This file is over 4 MB. Export a smaller version and try again." });
    const fd = new FormData();
    fd.append("file", file);
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ claimedSkillsAdded: string[]; skills: string[]; unmappedSkills: string[] }>(`/api/students/me/import/${type}`, {
        method: "POST",
        body: fd,
      });
      setMsg({
        kind: "success",
        text: `Found ${r.skills.length} skill(s); ${r.claimedSkillsAdded.length} new on your profile as Claimed${r.claimedSkillsAdded.length ? `: ${r.claimedSkillsAdded.map(skillName).join(", ")}` : ""}. A ${label.toLowerCase()} alone never verifies a skill.`,
      });
      setFile(null);
      onChange();
    } catch (err) {
      setMsg({ kind: "alert", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title={`${label} import`} src={source} footer={source ? <SourceControls src={source} onChange={onChange} setMsg={setMsg} /> : null}>
      <p className={s.cardText}>
        {type === "resume" ? "A PDF resume." : "Your LinkedIn data export (ZIP) or the profile saved as PDF."} Skills it lists are added as Claimed, so you
        know what to prove.
      </p>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <form className={s.inline} onSubmit={submit}>
        <label className={s.file}>
          <Upload size={16} />
          <span>{file ? file.name : `Choose ${type === "resume" ? "a PDF" : "a ZIP or PDF"}`}</span>
          <input type="file" accept={type === "resume" ? ".pdf,application/pdf" : ".zip,.pdf"} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <div>
          <button type="submit" className={`${ui.btn} ${ui.ghost} ${ui.small}`} disabled={!file || busy}>
            {busy ? "Reading…" : "Import"}
          </button>
        </div>
      </form>
    </Card>
  );
}

// ── manual upload → mentor attestation ───────────────────────────────
const KINDS = [
  { key: "lab", label: "Lab work" },
  { key: "project", label: "Project" },
  { key: "competition", label: "Competition" },
  { key: "certificate", label: "Certificate" },
  { key: "other", label: "Other" },
] as const;

function UploadCard({ source, onChange }: { source?: Source; onChange: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<string>("project");
  const [skills, setSkills] = useState<string[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || title.trim().length < 2) {
      setMsg({ kind: "alert", text: "Choose a file and give it a title." });
      return;
    }
    const fd = new FormData();
    fd.append("file", file);
    fd.append("title", title.trim());
    fd.append("kind", kind);
    skills.forEach((k) => fd.append("claimed_skills", k));
    setBusy(true);
    setMsg(null);
    try {
      await api("/api/students/me/evidence/upload", { method: "POST", body: fd });
      setMsg({ kind: "success", text: "Uploaded. Your department coordinator has been asked to sign it off." });
      setFile(null);
      setTitle("");
      setSkills([]);
      onChange();
    } catch (err) {
      setMsg({ kind: "alert", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Proof for a mentor" src={source} footer={source ? <SourceControls src={source} onChange={onChange} setMsg={setMsg} /> : null}>
      <p className={s.cardText}>Lab work, a competition certificate or a project report (PDF, PNG, JPG or ZIP). It counts once a mentor signs it off.</p>
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <form className={s.inline} onSubmit={submit}>
        <label className={s.file}>
          <Upload size={16} />
          <span>{file ? file.name : "Choose a file"}</span>
          <input type="file" accept=".pdf,.png,.jpg,.jpeg,.zip" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <div className={ui.field}>
          <label className={ui.label} htmlFor="up-title">
            Title
          </label>
          <input id="up-title" className={ui.input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="DBMS lab: library schema" />
        </div>
        <div className={ui.field}>
          <label className={ui.label} htmlFor="up-kind">
            Kind
          </label>
          <select id="up-kind" className={ui.input} value={kind} onChange={(e) => setKind(e.target.value)}>
            {KINDS.map((k) => (
              <option key={k.key} value={k.key}>
                {k.label}
              </option>
            ))}
          </select>
        </div>
        <div className={ui.field}>
          <label className={ui.label} htmlFor="up-skills">
            Skills it shows
          </label>
          <SkillPicker id="up-skills" value={skills} onChange={setSkills} />
        </div>
        <div>
          <button type="submit" className={`${ui.btn} ${ui.primary} ${ui.small}`} disabled={busy}>
            {busy ? "Uploading…" : "Upload for sign-off"}
          </button>
        </div>
      </form>
    </Card>
  );
}
