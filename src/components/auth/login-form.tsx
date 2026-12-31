"use client";
// Supabase password sign-in in the browser (same as the /dev harness), then GET /api/me to route by role.
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api, errorText } from "@/components/api-client";
import { STAFF_ROLES } from "@/types/roles";
import type { Me } from "@/components/student/types";
import { PREVIEW } from "@/components/preview/flag";
import s from "./auth.module.css";
import { supabaseBrowser } from "./supabase-browser";

// Seeded demo accounts (docs/demo-logins.md). Clicking one fills the email.
const DEMO = [
  { label: "Student", email: "rahul@sie.demo" },
  { label: "T&P officer", email: "officer@sie.demo" },
  { label: "Recruiter", email: "recruiter@nimbus.demo" },
  { label: "University admin", email: "univ@mtu.demo" },
];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Where a signed-in user belongs: ?next= if it's inside their own workspace (same-origin, like /auth/callback's safeNext), else its home. */
function workspaceFor(role: string): string | null {
  const home = role === "student" ? "/student" : STAFF_ROLES.includes(role) ? "/officer" : null;
  const next = new URLSearchParams(window.location.search).get("next");
  return home && next && /^\/(?![/\\])/.test(next) && next.startsWith(home) ? next : home;
}

export default function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  const confirmed = useSearchParams().has("confirmed");

  // The confirmation link lands here with one-time tokens in the URL fragment: drop them from the address bar.
  useEffect(() => {
    if (window.location.hash.includes("access_token") || window.location.hash.includes("error")) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, []);

  // The installed app opens here: someone already signed in goes straight on. Plain fetch, because api() reloads this page on a 401.
  useEffect(() => {
    if (PREVIEW) return;
    void (async () => {
      const { data } = await supabaseBrowser().auth.getSession();
      if (!data.session) return;
      const res = await fetch("/api/me");
      const home = res.ok ? workspaceFor(((await res.json()) as { data: Me }).data.role) : null;
      if (home) router.replace(home);
    })().catch(() => {}); // offline or signed out: the form stays
  }, [router]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    if (!EMAIL.test(email.trim()) || !password) {
      setError("Enter a valid email and your password.");
      return;
    }
    setError(null);
    setBusy(true);
    if (PREVIEW) {
      router.replace("/student"); // preview: any email and password opens Rahul's sample workspace
      return;
    }
    try {
      const supabase = supabaseBrowser();
      const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (authError) {
        setError(
          authError.message === "Invalid login credentials"
            ? "That email and password don't match an account."
            : /not confirmed/i.test(authError.message)
              ? "Confirm your email first: open the link we sent when you signed up."
              : authError.message,
        );
        return;
      }
      const me = await api<Me>("/api/me");
      const home = workspaceFor(me.role);
      if (home) {
        router.replace(home);
        return;
      }
      await supabase.auth.signOut();
      setNotice(`${me.profile.full_name ?? email} is a ${me.role.replace("_", " ")} account. Only the student and placement office workspaces are built so far.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1 className={s.title}>Log in</h1>
      <p className={s.lede}>Students, T&amp;P officers, HODs and recruiters all sign in here.</p>

      {PREVIEW && (
        <p className={s.info} role="note">
          Preview mode: any email and password opens Rahul&apos;s sample workspace. Nothing is sent to the backend.
        </p>
      )}
      <form className={s.form} onSubmit={onSubmit} noValidate>
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        {confirmed && !error && !notice && (
          <p className={s.info} role="status">
            Your email is confirmed. Log in with the email and password you signed up with.
          </p>
        )}
        {notice && (
          <p className={s.info} role="status">
            {notice}
          </p>
        )}
        <div className={s.field}>
          <label className={s.label} htmlFor="email">
            Email
          </label>
          <input
            id="email"
            className={s.input}
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className={s.field}>
          <label className={s.label} htmlFor="password">
            Password
          </label>
          <input
            id="password"
            className={s.input}
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <button className={s.submit} type="submit" disabled={busy}>
          {busy ? "Logging in…" : "Log in"}
        </button>
      </form>

      <p className={s.switch}>
        New student? <Link href="/signup">Create an account</Link>
      </p>

      <section className={s.demo} aria-labelledby="demo-title">
        <h2 id="demo-title">Demo accounts</h2>
        <p>Pick a role to fill in its email, then enter the demo password from the submission notes.</p>
        <div className={s.demoList}>
          {DEMO.map((d) => (
            <button key={d.email} type="button" className={s.demoBtn} onClick={() => setEmail(d.email)}>
              {d.label}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
