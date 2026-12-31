"use client";
// All drives of the college with their funnel, and a form to start a new one as a draft.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, errorText, useApi } from "@/components/api-client";
import { Plus } from "@/components/icons";
import { DriveTable } from "@/components/officer/drive-table";
import { kit, Tabs } from "@/components/officer/kit";
import { useStaff } from "@/components/officer/shell";
import type { Company, DriveRow } from "@/components/officer/types";
import { Loader, Notice, PageHeader, ui, useDialog } from "@/components/student/ui";

type View = "upcoming" | "drafts" | "closed" | "all";

const ROUND_TYPES = [
  { type: "aptitude", name: "Aptitude test" },
  { type: "coding", name: "Coding test" },
  { type: "gd", name: "Group discussion" },
  { type: "interview", name: "Technical interview" },
  { type: "hr", name: "HR interview" },
] as const;

export default function DrivesView() {
  const { canPrepare } = useStaff();
  const q = useApi<DriveRow[]>("/api/officer/drives");
  const [view, setView] = useState<View>("upcoming");
  const [search, setSearch] = useState("");
  const dialog = useDialog();

  const groups = (rows: DriveRow[]) => {
    const now = new Date().toISOString();
    const by: Record<View, DriveRow[]> = {
      upcoming: rows
        .filter((d) => d.status !== "completed" && d.status !== "draft" && (d.drive_date ?? "") >= now)
        .sort((a, b) => (a.drive_date ?? "").localeCompare(b.drive_date ?? "")),
      drafts: rows.filter((d) => d.status === "draft"),
      closed: rows.filter((d) => d.status === "completed"),
      all: rows,
    };
    return by;
  };

  return (
    <>
      <PageHeader
        title="Drives"
        lede="Each drive moves from draft to open to closed. Open a drive to set its eligibility rule, shortlist applicants and record offers. To start from a job description, open the company in Companies and JDs."
        actions={
          canPrepare && (
            <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={() => dialog.current?.showModal()}>
              <Plus size={16} /> New drive
            </button>
          )
        }
      />
      <Loader q={q} label="Loading drives…">
        {(rows) => {
          const g = groups(rows);
          const term = search.trim().toLowerCase();
          const shown = g[view].filter((d) => !term || `${d.title} ${d.companies?.name ?? ""} ${d.jds?.role ?? ""}`.toLowerCase().includes(term));
          return (
            <>
              <div className={kit.toolbar}>
                <Tabs
                  label="Drives"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "upcoming", label: "Coming up", count: g.upcoming.length },
                    { value: "drafts", label: "Drafts", count: g.drafts.length },
                    { value: "closed", label: "Closed", count: g.closed.length },
                    { value: "all", label: "All", count: g.all.length },
                  ]}
                />
                <input
                  type="search"
                  className={kit.search}
                  placeholder="Search company or role"
                  aria-label="Search drives"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {shown.length ? (
                <DriveTable drives={shown} />
              ) : (
                <div className={ui.empty}>
                  <strong>{term ? "No drives match" : view === "drafts" ? "No drafts" : "No drives here yet"}</strong>
                  {term ? "Try another company or role." : "Start one with New drive."}
                </div>
              )}
            </>
          );
        }}
      </Loader>

      <dialog ref={dialog} className={ui.modal} aria-labelledby="new-drive-title">
        <NewDrive onCancel={() => dialog.current?.close()} />
      </dialog>
    </>
  );
}

const OTHER = "other";

function NewDrive({ onCancel }: { onCancel: () => void }) {
  const router = useRouter();
  const companies = useApi<Company[]>("/api/officer/companies");
  const [company, setCompany] = useState("");
  const [newCompany, setNewCompany] = useState(""); // used when company === OTHER
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [rounds, setRounds] = useState<Set<string>>(new Set(["aptitude", "interview", "hr"]));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // A name the college already has comes back as that company, so a retry never makes a duplicate.
      const companyId = company === OTHER ? (await api<Company>("/api/officer/companies", { method: "POST", body: { name: newCompany } })).id : company;
      const d = await api<{ id: string }>("/api/officer/drives", {
        method: "POST",
        body: {
          company_id: companyId,
          title: title.trim(),
          drive_date: new Date(date).toISOString(),
          rounds: ROUND_TYPES.filter((r) => rounds.has(r.type)).map((r) => ({ name: r.name, type: r.type })),
        },
      });
      router.push(`/officer/drives/${d.id}?tab=rule`);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <form className={ui.modalBody} onSubmit={create}>
      <h2 id="new-drive-title" className={ui.modalTitle}>
        New drive
      </h2>
      <p className={ui.hint}>It starts as a draft. Students see it only after you add an eligibility rule and open it.</p>
      <div className={ui.field}>
        <label className={ui.label} htmlFor="nd-company">
          Company
        </label>
        <select
          id="nd-company"
          className={kit.select}
          value={company}
          required
          onChange={(e) => {
            setCompany(e.target.value);
            const name = companies.data?.find((c) => c.id === e.target.value)?.name;
            if (name && !title) setTitle(`${name} – `);
          }}
        >
          <option value="">{companies.data ? "Choose a company" : "Loading…"}</option>
          {companies.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
          <option value={OTHER}>Other (type a new company)</option>
        </select>
      </div>
      {company === OTHER && (
        <div className={ui.field}>
          <label className={ui.label} htmlFor="nd-new-company">
            New company&apos;s name
          </label>
          <input
            id="nd-new-company"
            className={ui.input}
            value={newCompany}
            onChange={(e) => setNewCompany(e.target.value)}
            onBlur={() => newCompany.trim() && !title && setTitle(`${newCompany.trim()} – `)}
            required
            minLength={2}
            maxLength={120}
          />
          <p className={ui.hint}>It&apos;s added to your Companies list too.</p>
        </div>
      )}
      <div className={ui.field}>
        <label className={ui.label} htmlFor="nd-title">
          Title
        </label>
        <input id="nd-title" className={ui.input} value={title} onChange={(e) => setTitle(e.target.value)} required minLength={3} maxLength={200} placeholder="Company – Role" />
      </div>
      <div className={ui.field}>
        <label className={ui.label} htmlFor="nd-date">
          Drive date
        </label>
        <input id="nd-date" type="datetime-local" className={ui.input} value={date} onChange={(e) => setDate(e.target.value)} required />
      </div>
      <fieldset className={ui.field} style={{ border: "none", padding: 0 }}>
        <legend className={ui.label}>Rounds</legend>
        <div className={ui.row} style={{ marginTop: 6 }}>
          {ROUND_TYPES.map((r) => (
            <label key={r.type} className={ui.row} style={{ gap: 6, fontSize: 14 }}>
              <input
                type="checkbox"
                className={kit.check}
                checked={rounds.has(r.type)}
                onChange={() =>
                  setRounds((x) => {
                    const n = new Set(x);
                    if (n.has(r.type)) n.delete(r.type);
                    else n.add(r.type);
                    return n;
                  })
                }
              />
              {r.name}
            </label>
          ))}
        </div>
      </fieldset>
      {error && <Notice kind="alert">{error}</Notice>}
      <div className={ui.modalActions}>
        <button type="button" className={`${ui.btn} ${ui.ghost}`} onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button type="submit" className={`${ui.btn} ${ui.primary}`} disabled={busy || !company || !date || rounds.size === 0}>
          {busy ? "Creating…" : "Create draft"}
        </button>
      </div>
    </form>
  );
}
