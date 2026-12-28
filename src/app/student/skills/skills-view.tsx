"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { api, errorText, useApi } from "@/components/api-client";
import { Alert, Close, External, Plus } from "@/components/icons";
import { CATEGORY_LABEL, EVIDENCE_LABEL } from "@/components/student/labels";
import { useMe } from "@/components/student/shell";
import SkillPicker from "@/components/student/skill-picker";
import type { SkillDetail, SkillGroups, SkillState, SkillView } from "@/components/student/types";
import { Confidence, fmtDate, Loader, Notice, PageHeader, StatePill, ui, useDialog } from "@/components/student/ui";
import s from "./skills.module.css";

type Filter = "all" | SkillState;
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "verified", label: "Verified" },
  { key: "claimed", label: "Claimed" },
  { key: "expired", label: "Expired" },
];
const STATE_WORD: Record<string, string> = { claimed: "Claimed", verified: "Verified", expired: "Expired" };

export default function SkillsView() {
  const { reloadMe } = useMe();
  const q = useApi<SkillGroups>("/api/students/me/skills");
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<SkillView | null>(null);
  const [detail, setDetail] = useState<SkillDetail | null>(null);
  const [drawerMsg, setDrawerMsg] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const drawer = useDialog();
  const addDialog = useDialog();

  const all = useMemo(() => q.data?.groups.flatMap((g) => g.skills) ?? [], [q.data]);

  async function show(skill: SkillView) {
    setOpen(skill);
    setDetail(null);
    setDrawerMsg(null);
    setConfirming(false);
    drawer.current?.showModal();
    try {
      setDetail(await api<SkillDetail>(`/api/students/me/skills/${skill.slug}`));
    } catch (e) {
      setDrawerMsg(errorText(e));
    }
  }

  async function remove(skill: SkillView) {
    setRemoving(true);
    setDrawerMsg(null);
    try {
      await api(`/api/students/me/skills/${skill.slug}`, { method: "DELETE" });
      drawer.current?.close();
      q.reload();
      reloadMe();
    } catch (e) {
      setDrawerMsg(errorText(e));
    } finally {
      setRemoving(false);
    }
  }

  const count = (f: Filter) => (f === "all" ? all.length : q.data?.counts[f] ?? 0);
  const groups = q.data?.groups
    .map((g) => ({ ...g, skills: g.skills.filter((k) => filter === "all" || k.state === filter) }))
    .filter((g) => g.skills.length);

  return (
    <>
      <PageHeader
        title="Skill profile"
        lede="Every skill starts as Claimed. Pass its quiz to turn it Verified for 12 months; after that it expires until you pass again."
        actions={
          <button type="button" className={`${ui.btn} ${ui.ghost}`} onClick={() => addDialog.current?.showModal()}>
            <Plus size={16} /> Add a skill
          </button>
        }
      />

      <Loader q={q} label="Loading your skills…">
        {(data) =>
          all.length === 0 ? (
            <div className={ui.empty}>
              <strong>No skills yet</strong>
              Connect GitHub or LeetCode, import your resume, or add a skill yourself. Added skills start as Claimed.{" "}
              <Link href="/student/sources" className={ui.textLink}>
                Add evidence
              </Link>
            </div>
          ) : (
            <>
              <div className={s.filters} role="group" aria-label="Filter by state">
                {FILTERS.map((f) => (
                  <button key={f.key} type="button" className={s.filter} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
                    {f.label}
                    <span className={s.filterCount}>{count(f.key)}</span>
                  </button>
                ))}
              </div>
              {data.counts.expiringSoon > 0 && (
                <p className={`${ui.info} ${s.soonNote}`}>
                  {data.counts.expiringSoon === 1 ? "One verified skill expires" : `${data.counts.expiringSoon} verified skills expire`} within 30
                  days. Pass the skill quiz again to keep them.
                </p>
              )}
              {groups?.length === 0 && <p className={s.empty}>No skills in this state.</p>}
              {groups?.map((g) => (
                <section key={g.category} className={s.group} aria-labelledby={`cat-${g.category}`}>
                  <h2 id={`cat-${g.category}`} className={s.groupTitle}>
                    {CATEGORY_LABEL[g.category] ?? g.category}
                  </h2>
                  <ul className={s.rows}>
                    {g.skills.map((k) => (
                      <li key={k.slug}>
                        <button type="button" className={s.row} onClick={() => show(k)}>
                          <span className={s.name}>{k.name}</span>
                          <span className={s.state}>
                            <StatePill state={k.state} />
                          </span>
                          <span className={s.summary}>{k.explanation?.summary ?? "Explanation not computed yet."}</span>
                          <span className={s.confCell}>
                            <Confidence value={k.confidence} state={k.state} />
                          </span>
                          <span className={s.when}>
                            {k.state === "verified" ? (
                              k.expiring_soon ? (
                                <span className={s.soon}>Expires {fmtDate(k.expires_at)}</span>
                              ) : (
                                `Valid to ${fmtDate(k.expires_at)}`
                              )
                            ) : k.state === "expired" ? (
                              `Expired ${fmtDate(k.expires_at)}`
                            ) : (
                              "Take the quiz"
                            )}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </>
          )
        }
      </Loader>

      <dialog ref={drawer} className={s.drawer} onClose={() => setOpen(null)} aria-labelledby="drawer-title">
        {open && (
          <div className={s.drawerBody}>
            <div className={s.drawerHead}>
              <div>
                <p className={s.drawerCat}>{CATEGORY_LABEL[open.category] ?? open.category}</p>
                <h2 id="drawer-title" className={s.drawerTitle}>
                  {open.name}
                </h2>
              </div>
              <button type="button" className={s.close} onClick={() => drawer.current?.close()} aria-label="Close">
                <Close size={20} />
              </button>
            </div>

            <div className={s.drawerState}>
              <StatePill state={open.state} />
              <Confidence value={open.confidence} state={open.state} />
            </div>
            {open.explanation?.summary && <p className={s.drawerSummary}>{open.explanation.summary}</p>}

            {open.explanation && open.explanation.integrityNotes.length > 0 && (
              <div className={s.integrity}>
                <Alert size={18} />
                <div>
                  {open.explanation.integrityNotes.map((n) => (
                    <p key={n}>{n}</p>
                  ))}
                </div>
              </div>
            )}

            {open.explanation && open.explanation.reasons.length > 0 && (
              <>
                <h3 className={s.drawerH3}>Why it has this tag</h3>
                <ul className={s.reasons}>
                  {open.explanation.reasons.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              </>
            )}

            <h3 className={s.drawerH3}>Evidence</h3>
            {open.explanation?.evidence.length ? (
              <ul className={s.evidence}>
                {open.explanation.evidence.map((ev) => (
                  <li key={ev.id + ev.contribution}>
                    <p className={s.evType}>
                      {EVIDENCE_LABEL[ev.type] ?? ev.type} · {fmtDate(ev.observed_at)}
                    </p>
                    <p className={s.evTitle}>
                      {ev.url ? (
                        <a href={ev.url} target="_blank" rel="noreferrer">
                          {ev.title ?? ev.url} <External size={14} />
                        </a>
                      ) : (
                        ev.title
                      )}
                    </p>
                    <p className={s.evContribution}>{ev.contribution}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={s.noEvidence}>No evidence linked yet.</p>
            )}

            <dl className={s.dates}>
              <div>
                <dt>Verified on</dt>
                <dd>{fmtDate(open.verified_at)}</dd>
              </div>
              <div>
                <dt>{open.state === "expired" ? "Expired on" : "Proof valid until"}</dt>
                <dd>{fmtDate(open.expires_at)}</dd>
              </div>
            </dl>

            <div className={s.drawerActions}>
              <Link href={`/student/quiz/${open.slug}`} className={`${ui.btn} ${ui.primary}`}>
                Take the {open.name} quiz
              </Link>
              {!confirming && (
                <button type="button" className={`${ui.btn} ${ui.ghost}`} onClick={() => setConfirming(true)}>
                  Remove skill
                </button>
              )}
            </div>
            {confirming && (
              <div className={s.confirm} role="group" aria-label={`Remove ${open.name}`}>
                <p>
                  Remove {open.name} from your profile? Officers and recruiters won&apos;t see it there, and drives that ask for it may no longer
                  accept you. Your evidence stays, and you can add the skill back at any time.
                </p>
                <div className={s.confirmActions}>
                  <button type="button" className={`${ui.btn} ${ui.primary}`} disabled={removing} onClick={() => remove(open)}>
                    {removing ? "Removing…" : `Remove ${open.name}`}
                  </button>
                  <button type="button" className={`${ui.btn} ${ui.ghost}`} disabled={removing} autoFocus onClick={() => setConfirming(false)}>
                    Keep it
                  </button>
                </div>
              </div>
            )}
            {drawerMsg && <Notice kind="alert">{drawerMsg}</Notice>}
            <p className={s.drawerHint}>Score 70% or more to verify this skill. Repositories, certificates and mentor sign-offs back it up, but only the quiz verifies it.</p>

            {detail && detail.history.length > 0 && (
              <>
                <h3 className={s.drawerH3}>History</h3>
                <ol className={s.history}>
                  {detail.history.map((h, i) => (
                    <li key={h.created_at + i}>
                      <p>
                        {h.from_state ? `${STATE_WORD[h.from_state] ?? h.from_state} → ` : ""}
                        <strong>{STATE_WORD[h.to_state] ?? h.to_state}</strong>
                      </p>
                      <p className={s.historyMeta}>
                        {fmtDate(h.created_at)}
                        {h.reason ? ` · ${h.reason}` : ""}
                      </p>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
        )}
      </dialog>

      <AddSkill
        dialog={addDialog}
        have={new Set(all.map((k) => k.slug))}
        onAdded={() => {
          q.reload();
          reloadMe();
        }}
      />
    </>
  );
}

function AddSkill({ dialog, have, onAdded }: { dialog: React.RefObject<HTMLDialogElement | null>; have: Set<string>; onAdded: () => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "alert" | "success"; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!picked.length) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ added: string[]; alreadyPresent: string[] }>("/api/students/me/skills/claim", { method: "POST", body: { slugs: picked } });
      setMsg({ kind: "success", text: `Added ${r.added.length} skill${r.added.length === 1 ? "" : "s"}. They show as Claimed until evidence proves them.` });
      setPicked([]);
      onAdded();
    } catch (err) {
      setMsg({ kind: "alert", text: errorText(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className={ui.modal} aria-labelledby="add-title" onClose={() => setMsg(null)}>
      <form onSubmit={submit} className={ui.modalBody}>
        <h2 id="add-title" className={ui.modalTitle}>
          Add skills
        </h2>
        <p className={ui.hint}>They start as Claimed. Each one turns Verified when you pass its quiz.</p>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        <div className={ui.field}>
          <label className={ui.label} htmlFor="skill-search">
            Search the skill list
          </label>
          <SkillPicker id="skill-search" value={picked} onChange={setPicked} exclude={have} />
        </div>
        <div className={ui.modalActions}>
          <button type="button" className={`${ui.btn} ${ui.ghost}`} onClick={() => dialog.current?.close()}>
            Close
          </button>
          <button type="submit" className={`${ui.btn} ${ui.primary}`} disabled={!picked.length || busy}>
            {busy ? "Adding…" : picked.length ? `Add ${picked.length} as Claimed` : "Add as Claimed"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
