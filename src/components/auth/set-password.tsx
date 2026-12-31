"use client";
// Where invite emails land (/set-password#<one-time token>): choose a password, which also signs the person in.
import Link from "next/link";
import { useRef, useState } from "react";
import { api, errorText } from "@/components/api-client";
import { Logo } from "@/components/brand";
import { Check } from "@/components/icons";
import type { Me } from "@/components/student/types";
import { PASSWORD_RULES, passwordProblems } from "@/lib/password";
import { STAFF_ROLES } from "@/types/roles";
import s from "./auth.module.css";
import { supabaseBrowser } from "./supabase-browser";

export default function SetPassword() {
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const verified = useRef(false); // the token works once: a rejected password must not spend it again

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const token_hash = window.location.hash.slice(1);
    if (!verified.current && !token_hash) return setError("Open this page from the link in your invite email.");
    if (passwordProblems(password).length) return setError("Meet every password rule below.");
    setBusy(true);
    try {
      const auth = supabaseBrowser().auth;
      if (!verified.current) {
        const { error: e1 } = await auth.verifyOtp({ type: "invite", token_hash });
        if (e1) return setError("This invite link has expired or was already used. Ask whoever invited you to send it again.");
        verified.current = true;
      }
      const { error: e2 } = await auth.updateUser({ password });
      if (e2) return setError(e2.message);
      const me = await api<Me>("/api/me");
      if (STAFF_ROLES.includes(me.role)) return window.location.replace("/officer");
      await auth.signOut();
      setDone(true);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main style={{ maxWidth: 440, margin: "0 auto", padding: "64px 20px" }}>
      <Logo />
      <h1 className={s.title} style={{ marginTop: 32 }}>
        {done ? "Password saved" : "Choose a password"}
      </h1>
      {done ? (
        <p className={s.lede}>
          Your account is ready. <Link href="/login">Log in</Link>
        </p>
      ) : (
        <>
          <p className={s.lede}>You&apos;ll use it with your email address to log in to Placify.</p>
          <form className={s.form} onSubmit={submit} noValidate>
            {error && (
              <p className={s.error} role="alert">
                {error}
              </p>
            )}
            <div className={s.field}>
              <label className={s.label} htmlFor="new-password">
                Password
              </label>
              <input
                id="new-password"
                className={s.input}
                type={show ? "text" : "password"}
                autoComplete="new-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-describedby="password-rules"
              />
              <label className={s.hint}>
                <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show password
              </label>
              <ul id="password-rules" className={s.rules} aria-label="Password rules">
                {PASSWORD_RULES.map((r) => {
                  const met = r.test(password);
                  return (
                    <li key={r.id} className={met ? s.ruleMet : undefined}>
                      <span className={s.ruleMark} aria-hidden="true">
                        {met && <Check size={10} />}
                      </span>
                      {r.label}
                      <span className={s.srOnly}>{met ? ", done" : ", not yet"}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
            <button className={s.submit} type="submit" disabled={busy}>
              {busy ? "Saving…" : "Save password and continue"}
            </button>
          </form>
        </>
      )}
    </main>
  );
}
