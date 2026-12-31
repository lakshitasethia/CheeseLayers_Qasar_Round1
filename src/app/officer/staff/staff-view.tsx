"use client";
// Logins for Department HODs. The department chosen here decides which students they see and decide about.
import { useState } from "react";
import { api, errorText, useApi } from "@/components/api-client";
import { kit } from "@/components/officer/kit";
import { ROLE_LABEL, useStaff } from "@/components/officer/shell";
import { BRANCHES } from "@/types/roles";
import { Loader, Notice, PageHeader, ui } from "@/components/student/ui";

type StaffRow = { id: string; full_name: string | null; email: string | null; role: string; dept: string | null; joined: boolean };

export default function StaffView() {
  const { canDecide } = useStaff();
  const q = useApi<StaffRow[]>(canDecide ? "/api/officer/staff" : null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [dept, setDept] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "success" | "alert"; text: string } | null>(null);

  async function invite(full_name: string, to: string, department: string) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ mail: { status: string } }>("/api/admin/users/invite", { method: "POST", body: { full_name, email: to, role: "dept_coord", dept: department } });
      setMsg(
        r.mail.status === "sent"
          ? { kind: "success", text: `Invite sent to ${to} as HOD of ${department}. They choose a password from the link in it.` }
          : { kind: "alert", text: `The login for ${to} was created, but the invite email wasn't delivered. Check the address and email setup, then send it again below.` },
      );
      setName("");
      setEmail("");
      setDept("");
      q.reload();
    } catch (e) {
      setMsg({ kind: "alert", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  if (!canDecide) return <Notice kind="info">Only T&amp;P officers and college admins can manage HOD logins.</Notice>;
  return (
    <>
      <PageHeader
        title="HOD logins"
        lede="Give each Head of Department their own login. They see only their department's students, and decide only for them: evidence, academics, appeals and edit requests. Drives, shortlists and offers stay with you."
      />
      <form
        className={`${kit.card} ${kit.inlineForm}`}
        onSubmit={(e) => {
          e.preventDefault();
          void invite(name.trim(), email.trim(), dept);
        }}
      >
        <label className={kit.field}>
          Name
          <input className={kit.inlineInput} value={name} onChange={(e) => setName(e.target.value)} required minLength={2} maxLength={100} />
        </label>
        <label className={kit.field}>
          Work email
          <input className={kit.inlineInput} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={200} />
        </label>
        <label className={kit.field}>
          Department
          <select className={kit.inlineInput} value={dept} onChange={(e) => setDept(e.target.value)} required>
            <option value="">Choose a department</option>
            {BRANCHES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={`${ui.btn} ${ui.primary}`} disabled={busy}>
          {busy ? "Sending…" : "Send HOD invite"}
        </button>
      </form>
      {msg && (
        <div style={{ marginTop: 14 }}>
          <Notice kind={msg.kind}>{msg.text}</Notice>
        </div>
      )}
      <section className={kit.section}>
        <Loader q={q} label="Loading logins…">
          {(rows) => (
            <div className={kit.tableWrap}>
              <table className={kit.table}>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Role</th>
                    <th>Login</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <span className={kit.primaryCell}>{r.full_name ?? "–"}</span>
                        <span className={kit.sub}>{r.email}</span>
                      </td>
                      <td>{[ROLE_LABEL[r.role] ?? r.role, r.dept].filter(Boolean).join(", ")}</td>
                      <td>
                        {r.joined ? "Active" : "Not used yet"}
                        {!r.joined && r.role === "dept_coord" && r.email && r.dept && (
                          <>
                            {" "}
                            <button type="button" className={ui.textLink} disabled={busy} onClick={() => invite(r.full_name ?? r.email!, r.email!, r.dept!)}>
                              Send the invite again
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Loader>
      </section>
    </>
  );
}
