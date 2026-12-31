"use client";
// Eligibility rule: the active version in plain English, a builder that saves a new version, re-checking students,
// and the version history. Versions are immutable; old decisions keep pointing at the version they used.
import { useState } from "react";
import { api, errorText } from "@/components/api-client";
import { Plus } from "@/components/icons";
import { clauseText, FIELD_LABEL, isRule, kit, OP_LABEL, ruleLines } from "@/components/officer/kit";
import { useStaff } from "@/components/officer/shell";
import type { Clause, DriveDetail, Evaluation, Rule } from "@/components/officer/types";
import { SKILLS } from "@/components/student/labels";
import { fmtDate, Notice, ui } from "@/components/student/ui";
import s from "./drive.module.css";

const NUMERIC = ["cgpa", "active_backlogs", "past_backlogs", "pct_10", "pct_12", "batch"];
const OPS_FOR: Record<string, string[]> = {
  cgpa: [">=", ">", "<=", "<", "=="],
  active_backlogs: ["<=", "==", "<"],
  past_backlogs: ["<=", "==", "<"],
  pct_10: [">=", ">"],
  pct_12: [">=", ">"],
  branch: ["in", "not_in", "==", "!="],
  batch: ["==", "in", ">=", "<="],
};
const DEFAULTS: Record<string, { op: string; value: string }> = {
  cgpa: { op: ">=", value: "7" },
  active_backlogs: { op: "==", value: "0" },
  past_backlogs: { op: "<=", value: "2" },
  pct_10: { op: ">=", value: "60" },
  pct_12: { op: ">=", value: "60" },
  branch: { op: "in", value: "CSE, IT" },
  batch: { op: "==", value: String(new Date().getUTCMonth() >= 6 ? new Date().getUTCFullYear() + 1 : new Date().getUTCFullYear()) },
};

type Row =
  | { key: number; kind: "field"; field: string; op: string; value: string }
  | { key: number; kind: "skill"; skill: string }
  | { key: number; kind: "locked"; clause: Clause | Rule };

let nextKey = 1;
function toRows(rule: Rule | undefined): Row[] {
  if (!rule?.all) return rule ? [{ key: nextKey++, kind: "locked", clause: rule }] : [];
  return rule.all.map((c): Row => {
    if (!isRule(c) && "field" in c) return { key: nextKey++, kind: "field", field: c.field, op: c.op, value: Array.isArray(c.value) ? c.value.join(", ") : String(c.value) };
    if (!isRule(c) && "skill" in c && !c.minConfidence) return { key: nextKey++, kind: "skill", skill: c.skill };
    return { key: nextKey++, kind: "locked", clause: c };
  });
}
function toRule(rows: Row[]): Rule {
  return {
    all: rows.map((r) => {
      if (r.kind === "locked") return r.clause;
      if (r.kind === "skill") return { skill: r.skill, state: "verified" as const };
      const list = r.op === "in" || r.op === "not_in";
      const parse = (v: string) => (NUMERIC.includes(r.field) ? Number(v) : r.field === "branch" ? v.toUpperCase() : v);
      const value = list ? r.value.split(",").map((v) => v.trim()).filter(Boolean).map(parse) : parse(r.value.trim());
      return { field: r.field, op: r.op, value };
    }),
  };
}

export default function RulePanel({ d, onChange }: { d: DriveDetail; onChange: () => void }) {
  const { canDecide, canPrepare } = useStaff();
  const canEdit = canDecide ? d.status !== "completed" : canPrepare && ["draft", "scheduled"].includes(d.status ?? "draft"); // staff: drafts only
  const active = d.rule_versions.find((r) => r.active) ?? null;
  const [editing, setEditing] = useState(!active && canEdit);
  const [rows, setRows] = useState<Row[]>(() => (active ? toRows(active.rule) : [
    { key: nextKey++, kind: "field", field: "cgpa", ...DEFAULTS.cgpa },
    { key: nextKey++, kind: "field", field: "active_backlogs", ...DEFAULTS.active_backlogs },
  ]));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Evaluation | null>(null);

  async function evaluate() {
    setBusy("evaluate");
    setError(null);
    try {
      setResult(await api<Evaluation>(`/api/officer/drives/${d.id}/evaluate`, { method: "POST" }));
      onChange();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    setBusy("save");
    setError(null);
    try {
      await api(`/api/officer/drives/${d.id}/rules`, { method: "POST", body: { rule: toRule(rows) } });
      setEditing(false);
      if (!canDecide) return onChange(); // checking students records decisions, so that stays with the officer
      setBusy("evaluate");
      setResult(await api<Evaluation>(`/api/officer/drives/${d.id}/evaluate`, { method: "POST" }));
      onChange();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(null);
    }
  }

  const update = (key: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? ({ ...r, ...patch } as Row) : r)));

  return (
    <div className={s.ruleGrid}>
      <section className={s.ruleMain}>
        {editing ? (
          <div className={s.builder}>
            <h2 className={s.h2}>{active ? `Edit the rule (saves as version ${(d.rule_versions.at(-1)?.version ?? 0) + 1})` : "Who can apply?"}</h2>
            <p className={kit.lead}>A student is eligible when every condition below is true.</p>
            <ol className={s.clauses}>
              {rows.map((r) => (
                <li key={r.key}>
                  {r.kind === "locked" ? (
                    <span className={s.locked}>{clauseText(r.clause)} <span className={kit.muted}>(kept as is)</span></span>
                  ) : (
                    <>
                      <select
                        className={kit.select}
                        aria-label="Condition"
                        value={r.kind === "skill" ? "skill" : r.field}
                        onChange={(e) => {
                          const f = e.target.value;
                          if (f === "skill") setRows((rs) => rs.map((x) => (x.key === r.key ? { key: r.key, kind: "skill", skill: SKILLS[0].slug } : x)));
                          else setRows((rs) => rs.map((x) => (x.key === r.key ? { key: r.key, kind: "field", field: f, ...DEFAULTS[f] } : x)));
                        }}
                      >
                        {Object.entries(FIELD_LABEL).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                        <option value="skill">Verified skill</option>
                      </select>
                      {r.kind === "field" ? (
                        <>
                          <select className={kit.select} aria-label="Comparison" value={r.op} onChange={(e) => update(r.key, { op: e.target.value })}>
                            {(OPS_FOR[r.field] ?? Object.keys(OP_LABEL)).map((o) => (
                              <option key={o} value={o}>
                                {OP_LABEL[o]}
                              </option>
                            ))}
                          </select>
                          <input
                            className={`${ui.input} ${s.value}`}
                            aria-label="Value"
                            value={r.value}
                            inputMode={NUMERIC.includes(r.field) && !["in", "not_in"].includes(r.op) ? "decimal" : undefined}
                            placeholder={["in", "not_in"].includes(r.op) ? "Separate with commas" : ""}
                            onChange={(e) => update(r.key, { value: e.target.value })}
                          />
                        </>
                      ) : (
                        <select className={kit.select} aria-label="Skill" value={r.skill} onChange={(e) => update(r.key, { skill: e.target.value })}>
                          {SKILLS.map((k) => (
                            <option key={k.slug} value={k.slug}>
                              {k.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </>
                  )}
                  <button type="button" className={s.remove} onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))} aria-label="Remove condition">
                    Remove
                  </button>
                </li>
              ))}
            </ol>
            <button
              type="button"
              className={`${ui.btn} ${ui.ghost} ${ui.small}`}
              onClick={() => setRows((rs) => [...rs, { key: nextKey++, kind: "field", field: "branch", ...DEFAULTS.branch }])}
            >
              <Plus size={14} /> Add a condition
            </button>
            <p className={s.preview}>
              <strong>Reads as:</strong> {rows.length ? toRule(rows).all!.map(clauseText).join("; ") : "no conditions yet"}.
            </p>
            {error && <Notice kind="alert">{error}</Notice>}
            <div className={ui.row} style={{ marginTop: 14 }}>
              <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={save} disabled={!!busy || rows.length === 0}>
                {busy === "save" ? "Saving…" : busy === "evaluate" ? "Checking students…" : canDecide ? "Save and check students" : "Save rule"}
              </button>
              {active && (
                <button type="button" className={`${ui.btn} ${ui.ghost}`} onClick={() => { setRows(toRows(active.rule)); setEditing(false); }} disabled={!!busy}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        ) : active ? (
          <div className={s.ruleCard}>
            <div className={s.ruleHead}>
              <h2 className={s.h2}>Version {active.version}</h2>
              <span className={kit.muted}>saved {fmtDate(active.created_at)}</span>
            </div>
            {(() => {
              const { mode, lines } = ruleLines(active.rule);
              return (
                <>
                  <p className={kit.lead}>A student is eligible when {mode === "all" ? "every one" : "at least one"} of these is true:</p>
                  <ul className={s.ruleLines}>
                    {lines.map((l) => (
                      <li key={l}>{l}</li>
                    ))}
                  </ul>
                </>
              );
            })()}
            {canEdit && (
              <div className={ui.row} style={{ marginTop: 18 }}>
                <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={() => setEditing(true)}>
                  Edit rule
                </button>
                {canDecide && (
                  <button type="button" className={`${ui.btn} ${ui.ghost}`} onClick={evaluate} disabled={!!busy}>
                    {busy === "evaluate" ? "Checking…" : "Re-check all students"}
                  </button>
                )}
              </div>
            )}
            {error && (
              <div style={{ marginTop: 12 }}>
                <Notice kind="alert">{error}</Notice>
              </div>
            )}
          </div>
        ) : (
          <div className={ui.empty}>
            <strong>No rule yet</strong>
            The T&amp;P office adds one before the drive opens.
          </div>
        )}

        {result && (
          <div className={s.result} role="status">
            <p>
              <strong>
                {result.eligible.toLocaleString("en-IN")} of {result.evaluated.toLocaleString("en-IN")}
              </strong>{" "}
              students are eligible under version {result.ruleVersion}
              {result.overridesKept ? `, including ${result.overridesKept} kept by an approved appeal` : ""}.
            </p>
            {result.previousVersion !== null && (
              <p className={kit.muted}>
                Compared with version {result.previousVersion}: {result.gained.length} newly eligible, {result.lost.length} no longer eligible.
              </p>
            )}
            {result.lost.length > 0 && (
              <p className={s.changed}>
                <strong>No longer eligible:</strong> {result.lost.slice(0, 12).map((x) => x.name ?? "a student").join(", ")}
                {result.lost.length > 12 ? ` and ${result.lost.length - 12} more` : ""}
              </p>
            )}
            {result.gained.length > 0 && (
              <p className={s.changed}>
                <strong>Newly eligible:</strong> {result.gained.slice(0, 12).map((x) => x.name ?? "a student").join(", ")}
                {result.gained.length > 12 ? ` and ${result.gained.length - 12} more` : ""}
              </p>
            )}
          </div>
        )}
      </section>

      <aside className={s.versions} aria-labelledby="versions-title">
        <h2 id="versions-title" className={s.h3}>
          Versions
        </h2>
        {d.rule_versions.length === 0 ? (
          <p className={kit.muted}>None saved yet.</p>
        ) : (
          <ol>
            {[...d.rule_versions].reverse().map((v) => (
              <li key={v.id} className={v.active ? s.versionOn : undefined}>
                <p>
                  <strong>Version {v.version}</strong> {v.active && <span className={s.inUse}>in use</span>}
                </p>
                <p className={kit.muted}>{fmtDate(v.created_at)}</p>
                <p className={s.versionText}>{ruleLines(v.rule).lines.join("; ")}</p>
              </li>
            ))}
          </ol>
        )}
        <p className={s.footnote}>Saving makes a new version. Decisions already made keep the version they used, so every result can be explained later.</p>
      </aside>
    </div>
  );
}
