"use client";
// Logins for people who work under the T&P officer. They prepare work; decisions about students stay with the officer.
import { useState } from "react";
import { api, errorText, useApi } from "@/components/api-client";
import { kit } from "@/components/officer/kit";
import { ROLE_LABEL, useStaff } from "@/components/officer/shell";
import { Loader, Notice, PageHeader, ui } from "@/components/student/ui";

type StaffRow = { id: string; full_name: string | null; email: string | null; role: string; dept: string | null; joined: boolean };

export default function StaffView() {
  const { canDecide } = useStaff();
  const q = useApi<StaffRow[]>(canDecide ? "/api/officer/staff" : null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "success" | "alert"; text: string } | null>(null);

  async function invite(full_name: string, to: string) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<{ mail: { status: string } }>("/api/admin/users/invite", { method: "POST", body: { full_name, email: to, role: "tpo_staff" } });
      setMsg(
        r.mail.status === "sent"
          ? { kind: "success", text: `Invite sent to ${to}. They choose a password from the link in it.` }
          : { kind: "alert", text: `The login for ${to} was created, but the invite email wasn't delivered. Check the address and email setup, then send it again below.` },
      );
      setName("");
      setEmail("");
      q.reload();
    } catch (e) {
      setMsg({ kind: "alert", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  if (!canDecide) return <Notice kind="info">Only T&amp;P officers and college admins can manage staff logins.</Notice>;
  return (
    <>
      <PageHeader
        title="Staff logins"
        lede="Give people in your placement office their own login. Staff can see your college's students and prepare draft drives, rules, job descriptions and company emails. Opening drives, shortlists, offers and approvals stay with you."
      />
      <form
        className={`${kit.card} ${kit.inlineForm}`}
        onSubmit={(e) => {
          e.preventDefault();
          void invite(name.trim(), email.trim());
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
        <button type="submit" className={`${ui.btn} ${ui.primary}`} disabled={busy}>
          {busy ? "Sending…" : "Invite as T&P staff"}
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
                        {!r.joined && r.role === "tpo_staff" && r.email && (
                          <>
                            {" "}
                            <button type="button" className={ui.textLink} disabled={busy} onClick={() => invite(r.full_name ?? r.email!, r.email!)}>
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
