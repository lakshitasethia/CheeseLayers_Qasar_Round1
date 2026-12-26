"use client";
import { useState } from "react";
import { ui } from "@/components/student/ui";
import s from "./preview.module.css";

/** Banner shown on every student page in preview mode, with stand-ins for the officer's side of the flow. */
export default function PreviewBar({ onChange }: { onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function act(kind: "approve-appeal" | "reject-appeal" | "allow-edit" | "advance" | "reset") {
    const { officerAction } = await import("./handlers");
    const r = officerAction(kind);
    setMsg(kind === "reset" ? "Preview data reset to the starting state." : (r ?? null));
    onChange();
    window.dispatchEvent(new Event("preview:changed"));
  }

  return (
    <div className={s.bar} role="note">
      <div className={s.row}>
        <p>
          <strong>Preview mode.</strong> Sample data in your browser, nothing reaches the backend. Names, drives and eligibility follow the seeded demo.
        </p>
        <button type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          {open ? "Hide officer actions" : "Officer actions"}
        </button>
      </div>
      {open && (
        <div className={s.panel}>
          <p className={s.hint}>The officer workspace isn&apos;t built yet. These buttons do what an officer would, so you can see the student side react.</p>
          <div className={ui.row}>
            <button type="button" className={`${ui.btn} ${ui.primary} ${ui.small}`} onClick={() => act("approve-appeal")}>
              Approve the pending appeal
            </button>
            <button type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} onClick={() => act("reject-appeal")}>
              Turn down the appeal
            </button>
            <button type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} onClick={() => act("allow-edit")}>
              Allow the edit request
            </button>
            <button type="button" className={`${ui.btn} ${ui.primary} ${ui.small}`} onClick={() => act("advance")}>
              Move an application to the next stage
            </button>
            <button type="button" className={`${ui.btn} ${ui.ghost} ${ui.small}`} onClick={() => act("reset")}>
              Reset preview data
            </button>
          </div>
          {msg && <p className={s.msg}>{msg}</p>}
        </div>
      )}
    </div>
  );
}
