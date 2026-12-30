"use client";
// Email many companies from one template: write it once, pick companies, then open each filled-in draft in Gmail and click Send.
// Placify sends nothing here. The template and progress are kept in this browser, so a refresh doesn't lose who was done.
import { useEffect, useRef, useState } from "react";
import { api, errorText, useApi } from "@/components/api-client";
import { kit } from "@/components/officer/kit";
import { useStaff } from "@/components/officer/shell";
import type { CompanyRow } from "@/components/officer/types";
import type { Me } from "@/components/student/types";
import { fmtDate, Loader, Notice, PageHeader, ui } from "@/components/student/ui";
import { gmailCompose, mergeDraft, undeliverable } from "@/lib/engines/mail-text";

const FIELDS = [
  { key: "company", label: "Company name" },
  { key: "contact_name", label: "Contact person" },
  { key: "sector", label: "Sector" },
  { key: "last_drive", label: "Last drive date" },
  { key: "college", label: "College name" },
  { key: "officer_name", label: "Your name" },
];
const LABEL = Object.fromEntries(FIELDS.map((f) => [f.key, f.label.toLowerCase()]));
const MAX_LINK = 8000; // longer compose links risk being refused by Gmail

type Saved = { subject: string; body: string; picked: string[]; opened: Record<string, string>; step: "write" | "drafts" };
const EMPTY: Saved = {
  subject: "Campus placements at {{college}}: invitation to {{company}}",
  body: `Dear {{contact_name}},

Greetings from the Training and Placement Cell, {{college}}.

We would like to invite {{company}} to recruit from our final-year batch this season. Please let us know the roles you are hiring for and the dates that suit you.

Regards,
{{officer_name}}
Training and Placement Cell, {{college}}`,
  picked: [],
  opened: {},
  step: "write",
};

function load(key: string): Saved {
  try {
    return { ...EMPTY, ...(JSON.parse(localStorage.getItem(key) ?? "{}") as Partial<Saved>) };
  } catch {
    return EMPTY;
  }
}

function varsFor(c: CompanyRow, me: Me): Record<string, string | null> {
  const last = c.summary.last_drive_date;
  return {
    company: c.name,
    contact_name: c.contact_name?.trim() || "Hiring Team",
    sector: c.sector,
    last_drive: last && new Date(last) < new Date() ? fmtDate(last) : null,
    college: me.college?.name ?? null,
    officer_name: me.profile.full_name,
  };
}

export default function MailView() {
  const { me, canDecide } = useStaff();
  const q = useApi<CompanyRow[]>("/api/officer/companies");
  const storeKey = `placify:company-mail:${me.profile.id}`;
  const [st, setSt] = useState<Saved>(() => load(storeKey)); // client only: StaffGate renders this after /api/me answers
  const patch = (p: Partial<Saved>) => setSt((s) => ({ ...s, ...p }));

  useEffect(() => {
    try {
      localStorage.setItem(storeKey, JSON.stringify(st));
    } catch {
      // storage blocked or full: the page still works, it just won't survive a refresh
    }
  }, [st, storeKey]);

  if (!canDecide) return <Notice kind="info">Only T&amp;P officers and college admins can email companies.</Notice>;
  return (
    <>
      <PageHeader
        title="Email companies"
        lede="Write one email. Placify fills in each company's details and prepares a draft for every company, ready to send from your Gmail."
      />
      <Loader q={q} label="Loading companies…">
        {(rows) =>
          st.step === "write" ? (
            <Write rows={rows} me={me} st={st} patch={patch} />
          ) : (
            <Drafts rows={rows.filter((c) => st.picked.includes(c.id))} me={me} st={st} patch={patch} reload={q.reload} />
          )
        }
      </Loader>
    </>
  );
}

type StepProps = { rows: CompanyRow[]; me: Me; st: Saved; patch: (p: Partial<Saved>) => void };

function Write({ rows, me, st, patch }: StepProps) {
  const [search, setSearch] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const term = search.trim().toLowerCase();
  const shown = rows.filter((c) => !term || `${c.name} ${c.sector ?? ""}`.toLowerCase().includes(term));
  const picked = new Set(st.picked);
  const chosen = rows.filter((c) => picked.has(c.id));
  const sample = chosen[0] ?? rows[0];
  const draft = sample ? mergeDraft(st, varsFor(sample, me)) : null;
  const unknown = draft?.used.filter((k) => !(k in LABEL)) ?? [];
  const allShown = shown.length > 0 && shown.every((c) => picked.has(c.id));

  function toggle(ids: string[], on: boolean) {
    const n = new Set(picked);
    for (const id of ids) if (on) n.add(id); else n.delete(id);
    patch({ picked: [...n] });
  }

  function insert(key: string) {
    const el = bodyRef.current;
    const at = el?.selectionStart ?? st.body.length;
    const tag = `{{${key}}}`;
    patch({ body: st.body.slice(0, at) + tag + st.body.slice(el?.selectionEnd ?? at) });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + tag.length, at + tag.length);
    });
  }

  return (
    <>
      <section className={`${kit.card} ${kit.formStack}`}>
        <label className={ui.label} htmlFor="mail-subject">
          Subject
        </label>
        <input id="mail-subject" className={ui.input} value={st.subject} onChange={(e) => patch({ subject: e.target.value })} maxLength={200} />
        <label className={ui.label} htmlFor="mail-body">
          Email
        </label>
        <textarea
          id="mail-body"
          ref={bodyRef}
          className={kit.textarea}
          style={{ minHeight: 260 }}
          value={st.body}
          onChange={(e) => patch({ body: e.target.value })}
          maxLength={5000}
        />
        <p className={ui.hint} style={{ margin: "12px 0 8px" }}>
          Add a detail that changes for each company:
        </p>
        <div className={kit.decideRow}>
          {FIELDS.map((f) => (
            <button key={f.key} type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} onClick={() => insert(f.key)}>
              {f.label}
            </button>
          ))}
        </div>
        {unknown.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <Notice kind="alert">
              Placify doesn&apos;t know {unknown.map((k) => `{{${k}}}`).join(", ")}. Use the buttons above, or remove it.
            </Notice>
          </div>
        )}
      </section>

      {draft && (
        <section className={kit.section}>
          <h2 className={kit.panelSub}>How it will read for {sample.name}</h2>
          <DraftText subject={draft.subject} body={draft.body} />
        </section>
      )}

      <section className={kit.section}>
        <h2 className={kit.panelSub}>Who to email</h2>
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
        {shown.length === 0 ? (
          <div className={ui.empty}>
            <strong>{rows.length ? "No companies match" : "No companies yet"}</strong>
            {rows.length ? "Try another name." : "Companies appear here once you add them while creating a drive."}
          </div>
        ) : (
          <div className={kit.tableWrap}>
            <table className={kit.table}>
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      className={kit.check}
                      aria-label="Select all companies shown"
                      checked={allShown}
                      onChange={() => toggle(shown.map((c) => c.id), !allShown)}
                    />
                  </th>
                  <th>Company</th>
                  <th>Contact</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <input
                        id={`pick-${c.id}`}
                        type="checkbox"
                        className={kit.check}
                        checked={picked.has(c.id)}
                        onChange={(e) => toggle([c.id], e.target.checked)}
                      />
                    </td>
                    <td>
                      <label htmlFor={`pick-${c.id}`}>{c.name}</label>
                    </td>
                    <td>
                      {c.contact_email ?? <span className={kit.muted}>No email yet, you can add it in the next step</span>}
                      {c.contact_name && <span className={kit.sub}>{c.contact_name}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <div className={kit.bulk}>
        <strong>
          {chosen.length} {chosen.length === 1 ? "company" : "companies"} selected
        </strong>
        <button
          type="button"
          className={`${ui.btn} ${ui.gold} ${ui.small}`}
          disabled={!chosen.length || !st.subject.trim() || !st.body.trim() || unknown.length > 0}
          onClick={() => {
            patch({ step: "drafts" });
            window.scrollTo(0, 0);
          }}
        >
          Prepare drafts
        </button>
      </div>
    </>
  );
}

function DraftText({ subject, body }: { subject: string; body: string }) {
  return (
    <div className={kit.card}>
      <p>
        <strong>{subject}</strong>
      </p>
      <p style={{ marginTop: 12, whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 14.5, lineHeight: 1.6 }}>{body}</p>
    </div>
  );
}

function Drafts({ rows, me, st, patch, reload }: StepProps & { reload: () => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const done = rows.filter((c) => st.opened[c.id]).length;
  return (
    <>
      <Notice kind="success">
        {rows.length === 1 ? "1 draft is ready." : `${rows.length} drafts are ready.`} Open each one in Gmail, check it and click Send.
      </Notice>
      <p className={kit.note} style={{ margin: "12px 0" }}>
        {done} of {rows.length} opened. Drafts open in the Gmail account this browser is signed in to. Placify can&apos;t see whether you clicked Send.
      </p>
      <div className={kit.decideRow} style={{ marginBottom: 16 }}>
        <button type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} onClick={() => patch({ step: "write" })}>
          Edit the email or companies
        </button>
        <button type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} onClick={() => patch({ step: "write", picked: [], opened: {} })}>
          Finish and start a new round
        </button>
      </div>
      <div className={kit.tableWrap}>
        <table className={kit.table}>
          <thead>
            <tr>
              <th>Company</th>
              <th>Draft</th>
              <th>Send</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const d = mergeDraft(st, varsFor(c, me));
              const to = c.contact_email;
              const link = to ? gmailCompose(to, d.subject, d.body) : "";
              const opened = st.opened[c.id];
              return (
                <tr key={c.id}>
                  <td>
                    <span className={kit.primaryCell}>{c.name}</span>
                    {editing === c.id ? (
                      <Contact
                        c={c}
                        onClose={() => setEditing(null)}
                        onSaved={() => {
                          setEditing(null);
                          reload();
                        }}
                      />
                    ) : (
                      <>
                        <span className={kit.sub}>{to ?? "No email address"}</span>
                        <button type="button" className={ui.textLink} onClick={() => setEditing(c.id)} aria-label={`Change the contact for ${c.name}`}>
                          {to ? "Change contact" : "Add contact"}
                        </button>
                      </>
                    )}
                    {to && undeliverable(to) && <span className={kit.sub}>This is a demo address, so the email will bounce.</span>}
                  </td>
                  <td>
                    <details>
                      <summary style={{ cursor: "pointer" }}>{d.subject}</summary>
                      <div style={{ marginTop: 10 }}>
                        <DraftText subject={d.subject} body={d.body} />
                      </div>
                    </details>
                    {d.missing.length > 0 && (
                      <span className={kit.sub}>Left blank, check before sending: {d.missing.map((k) => LABEL[k] ?? k).join(", ")}.</span>
                    )}
                  </td>
                  <td className={kit.nowrap}>
                    {!to ? (
                      <span className={kit.muted}>Add an email first</span>
                    ) : link.length > MAX_LINK ? (
                      <span className={kit.muted}>Too long for Gmail, shorten it</span>
                    ) : (
                      <a
                        href={link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`${ui.btn} ${opened ? ui.ghost : ui.primary} ${ui.small}`}
                        aria-label={`Open the draft for ${c.name} in Gmail`}
                        onClick={() => patch({ opened: { ...st.opened, [c.id]: new Date().toISOString() } })}
                      >
                        {opened ? "Open again" : "Open in Gmail"}
                      </a>
                    )}
                    {opened && <span className={kit.sub}>Opened {fmtDate(opened)}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Contact({ c, onClose, onSaved }: { c: CompanyRow; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(c.contact_name ?? "");
  const [email, setEmail] = useState(c.contact_email ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/api/officer/companies/${c.id}`, { method: "PATCH", body: { contact_name: name.trim() || null, contact_email: email.trim() } });
      onSaved();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} style={{ display: "grid", gap: 8, margin: "8px 0" }}>
      <input className={kit.inlineInput} aria-label="Contact person" placeholder="Contact person (optional)" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
      <input className={kit.inlineInput} type="email" required aria-label="Contact email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
      {error && <Notice kind="alert">{error}</Notice>}
      <div className={kit.decideRow}>
        <button type="submit" className={`${ui.btn} ${ui.primary} ${ui.small}`} disabled={busy}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
