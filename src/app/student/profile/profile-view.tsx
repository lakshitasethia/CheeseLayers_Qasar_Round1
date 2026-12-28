"use client";
import { useState } from "react";
import { api, ApiError, errorText, useApi } from "@/components/api-client";
import { FileText } from "@/components/icons";
import { PREVIEW } from "@/components/preview/flag";
import { roleName, ROLES } from "@/components/student/labels";
import { useMe } from "@/components/student/shell";
import type { Student } from "@/components/student/types";
import { Notice, PageHeader, ui } from "@/components/student/ui";
import { BRANCHES } from "@/types/roles";
import Achievements from "./achievements";
import s from "./profile.module.css";

// Same rule as PUT /api/students/me/profile: once on file, these are locked, except for one save after the T&P officer allows it.
const ACADEMIC = ["roll_no", "branch", "batch", "pct_10", "pct_12", "cgpa", "active_backlogs", "past_backlogs"] as const;
type EditAccess = { status: "none" | "pending" | "allowed" | "used" | "rejected"; reason: string | null };
type Form = {
  full_name: string; dob: string; roll_no: string; branch: string; batch: string; pct_10: string; pct_12: string; cgpa: string;
  active_backlogs: string; past_backlogs: string; target_role: string; gender: string; category: string; fairness_consent: boolean;
};

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const fromStudent = (st: Student | null | undefined, name: string): Form => ({
  full_name: st?.full_name ?? name, dob: str(st?.dob), roll_no: str(st?.roll_no), branch: str(st?.branch), batch: str(st?.batch),
  pct_10: str(st?.pct_10), pct_12: str(st?.pct_12), cgpa: str(st?.cgpa), active_backlogs: str(st?.active_backlogs ?? 0),
  past_backlogs: str(st?.past_backlogs ?? 0), target_role: st?.target_role ?? "", gender: st?.gender ?? "", category: st?.category ?? "",
  fairness_consent: st?.fairness_consent ?? false,
});

export default function ProfileView() {
  const { me, reloadMe } = useMe();
  const st = me.student;
  const [f, setF] = useState<Form>(() => fromStudent(st, me.profile.full_name ?? ""));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "alert" | "success" | "info"; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<string[]>([]);
  const access = useApi<EditAccess>(st ? "/api/students/me/profile/edit-request" : null);
  const unlocked = access.data?.status === "allowed";
  const locked = new Set<string>(st && !unlocked ? ACADEMIC.filter((k) => st[k] !== null && st[k] !== undefined) : []);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF((x) => ({ ...x, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    setFieldErrors([]);
    try {
      const body = {
        full_name: f.full_name.trim(), dob: f.dob, roll_no: f.roll_no.trim(), branch: f.branch, batch: Number(f.batch),
        pct_10: Number(f.pct_10), pct_12: Number(f.pct_12), cgpa: Number(f.cgpa),
        active_backlogs: Number(f.active_backlogs), past_backlogs: Number(f.past_backlogs), target_role: f.target_role,
        fairness: f.fairness_consent
          ? { gender: f.gender || null, category: f.category || null, fairness_consent: true }
          : { fairness_consent: false },
      };
      const r = await api<{ parent_consent_required: boolean; edit_access_used?: boolean }>("/api/students/me/profile", { method: "PUT", body });
      setMsg({
        kind: "success",
        text: r.parent_consent_required ? "Saved. You're under 18, so a parent or guardian also needs to consent." : r.edit_access_used
            ? "Saved. Your one-time access is used up and your on-file details are locked again. Your T&P officer will check the changes."
            : st?.target_role && st.target_role !== f.target_role
              ? `Saved. Your learning path now follows ${roleName(f.target_role)}. Your ${roleName(st.target_role)} progress is kept and comes back if you switch back.`
              : "Profile saved.",
      });
      reloadMe();
      access.reload();
    } catch (err) {
      setMsg({ kind: "alert", text: errorText(err) });
      // 409 names the academic fields already on file (zod issues are already in the message).
      const locked = err instanceof ApiError ? (err.details as { locked?: string[] } | undefined)?.locked : undefined;
      if (locked?.length) setFieldErrors([`Already on file: ${locked.join(", ")}`]);
    } finally {
      setBusy(false);
    }
  }

  const field = (k: keyof Form, label: string, input: React.ReactNode, hint?: string) => (
    <div className={ui.field}>
      <label className={ui.label} htmlFor={k}>
        {label}
      </label>
      {input}
      {locked.has(k) ? <p className={ui.hint}>On file. To change it, request access below.</p> : hint && <p className={ui.hint}>{hint}</p>}
    </div>
  );
  const text = (k: keyof Form, type = "text", extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input id={k} className={ui.input} type={type} value={f[k] as string} onChange={set(k)} readOnly={locked.has(k)} required {...extra} />
  );

  return (
    <>
      <PageHeader
        title="Profile"
        lede="Drives check your eligibility against these details. Your college confirms your academic record, so once it's on file you need your T&P officer's permission to change it."
        actions={st && !PREVIEW && <ResumeButton name={st.full_name} />}
      />
      <form className={s.form} onSubmit={submit}>
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
        {fieldErrors.length > 0 && (
          <ul className={s.errors}>
            {fieldErrors.map((x) => (
              <li key={x}>{x}</li>
            ))}
          </ul>
        )}

        <fieldset className={ui.panel}>
          <legend className={ui.panelTitle}>About you</legend>
          <div className={s.grid}>
            {field("full_name", "Full name", text("full_name", "text", { minLength: 2, autoComplete: "name" }))}
            {field("dob", "Date of birth", text("dob", "date"))}
            {field(
              "target_role",
              "Target role",
              <select id="target_role" className={ui.input} value={f.target_role} onChange={set("target_role")} required>
                <option value="">Choose a role</option>
                {ROLES.map((r) => (
                  <option key={r.slug} value={r.slug}>
                    {r.name}
                  </option>
                ))}
              </select>,
              "Skills, gaps and mock drives are ranked for this role.",
            )}
          </div>
        </fieldset>

        <fieldset className={ui.panel}>
          <legend className={ui.panelTitle}>Academic record</legend>
          <div className={s.grid}>
            {field("roll_no", "Roll number", text("roll_no"))}
            {field(
              "branch",
              "Branch",
              <select id="branch" className={ui.input} value={f.branch} onChange={set("branch")} disabled={locked.has("branch")} required>
                <option value="">Choose</option>
                {BRANCHES.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>,
            )}
            {field("batch", "Batch (graduation year)", text("batch", "number", { min: 2024, max: 2030 }))}
            {field("cgpa", "CGPA", text("cgpa", "number", { min: 0, max: 10, step: "0.01" }))}
            {field("pct_10", "Class 10 %", text("pct_10", "number", { min: 0, max: 100, step: "0.01" }))}
            {field("pct_12", "Class 12 %", text("pct_12", "number", { min: 0, max: 100, step: "0.01" }))}
            {field("active_backlogs", "Active backlogs", text("active_backlogs", "number", { min: 0, step: 1 }))}
            {field("past_backlogs", "Total backlogs (including cleared)", text("past_backlogs", "number", { min: 0, step: 1 }))}
          </div>
          {access.data && <EditRequest key={access.data.status} access={access.data} onSent={access.reload} />}
          {access.error && <Notice kind="alert">{access.error.message}</Notice>}
        </fieldset>

        <fieldset className={ui.panel}>
          <legend className={ui.panelTitle}>Fairness data (optional)</legend>
          <p className={s.note}>
            Used only to check that shortlists treat groups fairly. Never used to rank you and never shown to recruiters. Untick to delete it.
          </p>
          <label className={s.check}>
            <input type="checkbox" checked={f.fairness_consent} onChange={set("fairness_consent")} />I consent to sharing my gender and category for
            fairness checks
          </label>
          {f.fairness_consent && (
            <div className={s.grid}>
              {field(
                "gender",
                "Gender",
                <select id="gender" className={ui.input} value={f.gender} onChange={set("gender")}>
                  <option value="">Prefer not to say</option>
                  <option value="F">Female</option>
                  <option value="M">Male</option>
                  <option value="O">Other</option>
                </select>,
              )}
              {field(
                "category",
                "Category",
                <select id="category" className={ui.input} value={f.category} onChange={set("category")}>
                  <option value="">Prefer not to say</option>
                  {["GEN", "OBC", "SC", "ST", "EWS"].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>,
              )}
            </div>
          )}
        </fieldset>

        <div>
          <button type="submit" className={`${ui.btn} ${ui.primary}`} disabled={busy}>
            {busy ? "Saving…" : "Save profile"}
          </button>
        </div>
      </form>
      {st && !PREVIEW && <Achievements />}
    </>
  );
}

/** One click: the server builds the PDF from the saved profile and the resume the student uploaded. */
function ResumeButton({ name }: { name: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/students/me/resume.pdf?include_contact=true");
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? "Couldn't make your resume. Try again.");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `${name} resume.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className={ui.row}>
        <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={download} disabled={busy}>
          <FileText size={16} /> {busy ? "Making your resume…" : "Download resume"}
        </button>
        {/* A plain link on purpose: the route answers with a page that hands the LaTeX to Overleaf. */}
        <a href="/api/students/me/resume/overleaf?include_contact=true" target="_blank" rel="noopener" className={`${ui.btn} ${ui.ghost}`}>
          Edit on Overleaf
        </a>
      </div>
      {error && <Notice kind="alert">{error}</Notice>}
    </div>
  );
}

/** Ask the T&P officer to unlock the on-file details. Access is good for one save, and the student is told so at every step. */
function EditRequest({ access, onSent }: { access: EditAccess; onSent: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await api("/api/students/me/profile/edit-request", { method: "POST", body: { reason: reason.trim() } });
      onSent();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  if (access.status === "allowed")
    return (
      <div className={s.request}>
        <Notice kind="info">
          <strong>You can edit these details one time only.</strong> Check everything before you save: once you save a change here, they lock again.
        </Notice>
      </div>
    );
  if (access.status === "pending")
    return (
      <div className={s.request}>
        <Notice kind="info">Your request is with your T&amp;P officer. If they allow it, you can edit these details one time only.</Notice>
      </div>
    );
  return (
    <div className={s.request}>
      {access.status === "rejected" && <Notice kind="alert">Your last request was declined. Talk to your T&amp;P officer, or send a new one.</Notice>}
      {access.status === "used" && <p className={ui.hint}>You have used your one-time access. To change something else, send a new request.</p>}
      {open ? (
        <>
          <label className={ui.label} htmlFor="edit-reason">
            What is wrong, and what should it be?
          </label>
          <textarea
            id="edit-reason"
            className={ui.input}
            rows={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. My CGPA should be 8.1 after the semester 6 results"
          />
          <p className={ui.hint}>If your officer allows it, you get one-time access: you can save changes once, then these details lock again.</p>
          {error && <Notice kind="alert">{error}</Notice>}
          <div className={ui.row}>
            <button type="button" className={`${ui.btn} ${ui.primary} ${ui.small}`} onClick={send} disabled={busy || reason.trim().length < 5}>
              {busy ? "Sending…" : "Send request"}
            </button>
            <button type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <div>
          <button type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} onClick={() => setOpen(true)}>
            Request to edit on-file details
          </button>
          <p className={ui.hint}>Your T&amp;P officer has to allow it, and it works one time only.</p>
        </div>
      )}
    </div>
  );
}
