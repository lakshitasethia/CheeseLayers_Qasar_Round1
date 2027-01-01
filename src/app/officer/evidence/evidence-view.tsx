"use client";
// Uploaded certificates waiting for a mentor's check. Achievements are decided by the department's HOD only; officers can look at them. Accepting attests the ticked skills, which backs them; the student's quiz verifies them.
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { api, errorText, useApi } from "@/components/api-client";
import { External } from "@/components/icons";
import { kit, SidePanel, Tabs } from "@/components/officer/kit";
import { useStaff } from "@/components/officer/shell";
import type { Attestation } from "@/components/officer/types";
import { skillName } from "@/components/student/labels";
import skillsJson from "../../../../data/skills.json";
import { fmtDate, Loader, Notice, PageHeader, ui } from "@/components/student/ui";

type Status = "pending" | "accepted" | "rejected";

// Skills with their aliases, to suggest what a document shows from its title ("CCNA - Introduction to Networks" → Computer Networks).
const TAXONOMY = (skillsJson as { slug: string; name: string; aliases?: string[] }[]).map((s) => ({
  slug: s.slug,
  name: s.name,
  terms: [s.name, ...(s.aliases ?? [])].map((a) => a.toLowerCase()),
}));
const stem = (w: string) => w.replace(/(ing|ings|ed|es|s)$/, "");
const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/)
    .filter((w) => w.length >= 2);

/** Skills whose name or an alias appears in the title (whole words, light stemming), best matches first. */
function suggestFromTitle(title: string) {
  const tw = words(title);
  const stems = new Set(tw.filter((w) => w.length >= 4).map(stem));
  const hay = ` ${tw.join(" ")} `;
  return TAXONOMY.filter((s) =>
    s.terms.some((term) => {
      const t = words(term);
      if (!t.length) return false;
      if (t.length === 1 && t[0].length < 4) return hay.includes(` ${t[0]} `); // short aliases (sql, aws) must match exactly
      return hay.includes(` ${t.join(" ")} `) || (t.length === 1 && stems.has(stem(t[0])));
    }),
  )
    .slice(0, 6)
    .map((s) => s.slug);
}
const STATUS_LABEL: Record<Status, string> = { pending: "Waiting", accepted: "Accepted", rejected: "Rejected" };

export default function EvidenceView() {
  const [status, setStatus] = useState<Status>("pending");
  const q = useApi<Attestation[]>(`/api/officer/attestations?status=${status}`);
  const [openId, setOpenId] = useState<string | null>(useSearchParams().get("open"));
  const [done, setDone] = useState<string | null>(null);
  const open = q.data?.find((e) => e.id === openId) ?? null;

  return (
    <>
      <PageHeader
        title="Evidence checks"
        lede="Certificates, documents and achievements students added themselves. Look at the file, then accept a document for the skills it really shows. An achievement is only marked Verified or declined, by the HOD of the student's department."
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
      <Loader q={q} label="Loading uploads…">
        {(rows) =>
          rows.length === 0 ? (
            <div className={ui.empty}>
              <strong>{status === "pending" ? "Nothing to check" : `No ${STATUS_LABEL[status].toLowerCase()} uploads`}</strong>
              Uploads appear here when a student adds a certificate from their Evidence page, or an achievement from their Profile.
            </div>
          ) : (
            <div className={kit.tableWrap}>
              <table className={kit.table}>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Document</th>
                    <th>Skills claimed</th>
                    <th>{status === "pending" ? "Dated" : "Checked"}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((e) => (
                    <tr key={e.id} data-click aria-selected={e.id === openId} onClick={() => setOpenId(e.id)}>
                      <td>
                        <button type="button" className={kit.rowLink} onClick={() => setOpenId(e.id)}>
                          {e.students?.full_name ?? "Student"}
                        </button>
                        <span className={kit.sub}>{[e.students?.roll_no, e.students?.branch].filter(Boolean).join(", ")}</span>
                      </td>
                      <td>{e.title}</td>
                      <td>{e.meta?.kind === "achievement" ? "Achievement" : (e.meta?.claimed_skills ?? []).map(skillName).join(", ") || "–"}</td>
                      <td className={kit.nowrap}>{fmtDate(status === "pending" ? e.observed_at : e.attested_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        }
      </Loader>

      <SidePanel open={!!open} onClose={() => setOpenId(null)} kicker={open?.students?.full_name ?? ""} title={open?.title ?? ""}>
        {open && (
          <EvidenceDetail
            key={open.id}
            e={open}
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

function EvidenceDetail({ e, onDone }: { e: Attestation; onDone: (msg: string) => void }) {
  const claimed = e.meta?.claimed_skills ?? [];
  const achievement = e.meta?.kind === "achievement";
  const { me } = useStaff();
  const hodOnly = achievement && me.role !== "dept_coord";
  const [suggested] = useState(() => suggestFromTitle(e.title).filter((k) => !claimed.includes(k)));
  const [added, setAdded] = useState<string[]>([]);
  const [skills, setSkills] = useState<Set<string>>(new Set(claimed));
  const [search, setSearch] = useState("");
  const listed = [...claimed, ...suggested, ...added.filter((k) => !claimed.includes(k) && !suggested.includes(k))];
  const origin = (k: string) => (claimed.includes(k) ? "Named by the student" : suggested.includes(k) ? "Suggested from the title" : "Added by you");
  const term = search.trim().toLowerCase();
  const matches = term
    ? TAXONOMY.filter((s) => !listed.includes(s.slug) && s.terms.some((t) => t.includes(term)))
        .slice(0, 6)
        .map((s) => s.slug)
    : [];
  const toggle = (k: string) =>
    setSkills((x) => {
      const n = new Set(x);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const add = (k: string) => {
    setAdded((a) => [...a, k]);
    setSkills((x) => new Set(x).add(k));
    setSearch("");
  };
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pending = e.status === "pending_attestation";

  async function decide(decision: "accept" | "reject") {
    setBusy(decision);
    setError(null);
    try {
      const r = await api<{ skillsChanged: number }>(`/api/officer/attestations/${e.id}`, {
        method: "POST",
        body: { decision, skills: decision === "accept" && !achievement ? [...skills] : undefined, note: note.trim() || undefined },
      });
      onDone(decision === "accept" ? achievement ? "Achievement verified. The student has been told." : `Accepted. ${r.skillsChanged} skill${r.skillsChanged === 1 ? "" : "s"} on the profile changed.` : "Rejected. The student has been told.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      {e.fileUrls.length ? (
        <div className={ui.row} style={{ marginTop: 16 }}>
          {e.fileUrls.map((url, i) => (
            <a key={url} href={url} target="_blank" rel="noreferrer" className={`${ui.btn} ${ui.ghost}`}>
              {achievement ? `Image ${i + 1}` : "Open the file"} <External size={14} />
            </a>
          ))}
        </div>
      ) : (
        <p className={kit.muted} style={{ marginTop: 16 }}>
          {achievement ? "The student didn't add any images." : <>The file isn&apos;t available.</>}
        </p>
      )}
      <dl className={kit.facts}>
        <dt>Student</dt>
        <dd>{[e.students?.full_name, e.students?.roll_no].filter(Boolean).join(", ")}</dd>
        <dt>Dated</dt>
        <dd>
          {fmtDate(e.observed_at)}
          {e.meta?.ongoing && ", ongoing"}
        </dd>
        {!!e.meta?.partners?.length && (
          <>
            <dt>Partners</dt>
            <dd>{e.meta.partners.join(", ")}</dd>
          </>
        )}
      </dl>

      {!achievement && <h3 className={kit.panelSub}>Skills it shows</h3>}
      {pending && !achievement && (
        <p className={kit.muted} style={{ fontSize: 13.5, marginBottom: 10 }}>
          {claimed.length ? "Untick any the document doesn't really show." : "The student didn't name any skills."}
          {suggested.length ? " Suggestions come from the document's title: tick the ones it proves." : ""} Add others below.
        </p>
      )}
      {listed.length > 0 && (
        <ul className={kit.pick}>
          {listed.map((k) => (
            <li key={k} className={skills.has(k) ? undefined : kit.pickOff}>
              <label>
                <input type="checkbox" className={kit.check} checked={skills.has(k)} disabled={!pending} onChange={() => toggle(k)} />
                <span className={kit.pickName}>{skillName(k)}</span>
                <span className={kit.muted} style={{ fontSize: 12.5 }}>
                  {origin(k)}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {!pending && !achievement && !listed.length && <p className={kit.muted}>No skills were named.</p>}
      {pending && !achievement && (
        <div style={{ marginTop: 12 }}>
          <label className={ui.label} htmlFor="att-skill">
            Add a skill
          </label>
          <input
            id="att-skill"
            type="search"
            className={kit.search}
            style={{ width: "100%", marginTop: 6 }}
            placeholder="Search skills, e.g. networking, SQL"
            value={search}
            onChange={(ev) => setSearch(ev.target.value)}
            autoComplete="off"
          />
          {term && (
            <div className={ui.row} style={{ marginTop: 8, gap: 6 }}>
              {matches.length ? (
                matches.map((k) => (
                  <button key={k} type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} onClick={() => add(k)}>
                    + {skillName(k)}
                  </button>
                ))
              ) : (
                <span className={kit.muted} style={{ fontSize: 13.5 }}>
                  No skill matches &ldquo;{search.trim()}&rdquo;.
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {pending && hodOnly && (
        <p className={kit.muted} style={{ marginTop: 16 }}>
          Waiting for the {e.students?.branch ?? "department"} HOD, who checks achievements.
        </p>
      )}
      {pending && !hodOnly && (
        <div className={kit.decide}>
          <label className={ui.label} htmlFor="att-note">
            Note to the student <span className={kit.muted}>(optional)</span>
          </label>
          <textarea id="att-note" className={kit.textarea} value={note} onChange={(ev) => setNote(ev.target.value)} maxLength={1000} />
          {error && <Notice kind="alert">{error}</Notice>}
          <div className={kit.decideRow}>
            <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={() => decide("accept")} disabled={!!busy || (!achievement && skills.size === 0)}>
              {busy === "accept" ? "Saving…" : achievement ? "Mark as verified" : `Accept for ${skills.size} skill${skills.size === 1 ? "" : "s"}`}
            </button>
            <button type="button" className={`${ui.btn} ${ui.ghost} ${kit.danger}`} onClick={() => decide("reject")} disabled={!!busy}>
              {busy === "reject" ? "Saving…" : "Reject"}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
