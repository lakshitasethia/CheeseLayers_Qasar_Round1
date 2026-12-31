"use client";
// Student self-signup: the form (POST /api/auth/signup) emails a one-time code, and entering it (POST /api/auth/signup/verify)
// creates the account. The college comes from the email's domain, or from an invite code the placement office hands out
// (needed for a personal address such as Gmail).
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, ApiError, errorText } from "@/components/api-client";
import { Check, Eye, EyeOff, Lock } from "@/components/icons";
import { PASSWORD_RULES, passwordProblems } from "@/lib/password";
import s from "./auth.module.css";

type Fields = "full_name" | "email" | "invite_code" | "roll_no" | "branch" | "batch" | "password";
type Errors = Partial<Record<Fields, string>>;
type Done = { email: string; college: string };
type Sent = { email: string; code_length: number; expires_in_minutes: number; resend_after_seconds: number };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BRANCHES = ["CSE", "IT", "DS", "EXTC", "MECH"];
const firstBatch = new Date().getUTCMonth() >= 6 ? new Date().getUTCFullYear() + 1 : new Date().getUTCFullYear();
const BATCHES = [0, 1, 2, 3].map((i) => String(firstBatch + i));

function validate(f: Record<Fields, string>): Errors {
  const e: Errors = {};
  if (f.full_name.trim().length < 2) e.full_name = "Enter your full name";
  if (!EMAIL.test(f.email.trim())) e.email = "Enter a valid email address";
  if (f.invite_code.trim() && f.invite_code.trim().length < 3) e.invite_code = "Check the code with your placement office";
  if (!f.roll_no.trim()) e.roll_no = "Enter your roll number";
  if (!f.branch) e.branch = "Choose your branch";
  if (!f.batch) e.batch = "Choose the year you graduate";
  if (passwordProblems(f.password).length) e.password = "Meet every rule below";
  return e;
}

export default function SignupForm() {
  const [form, setForm] = useState<Record<Fields, string>>({ full_name: "", email: "", invite_code: "", roll_no: "", branch: "", batch: "", password: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [sent, setSent] = useState<Sent | null>(null);
  const [code, setCode] = useState("");
  const [wait, setWait] = useState(0); // seconds until another code can be sent
  const [resent, setResent] = useState(false);

  useEffect(() => {
    if (!wait) return;
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  const set = (k: Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const details = () => ({
    full_name: form.full_name.trim(),
    email: form.email.trim(),
    ...(form.invite_code.trim() ? { invite_code: form.invite_code.trim() } : {}),
    roll_no: form.roll_no.trim(),
    branch: form.branch,
    batch: Number(form.batch),
    password: form.password,
  });

  async function run(work: () => Promise<void>) {
    setFailure(null);
    setResent(false);
    setBusy(true);
    try {
      await work();
    } catch (err) {
      setFailure(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function sendCode() {
    const r = await api<Sent>("/api/auth/signup", { method: "POST", body: details() });
    setSent(r);
    setCode("");
    setWait(r.resend_after_seconds);
  }

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length) return;
    void run(sendCode);
  }

  const onResend = () =>
    run(async () => {
      try {
        await sendCode();
        setResent(true);
      } catch (err) {
        const retry = err instanceof ApiError && err.status === 429 ? (err.details as { retryAfter?: number } | undefined)?.retryAfter : undefined;
        if (retry) setWait(retry);
        throw err;
      }
    });

  function onVerify(e: React.FormEvent) {
    e.preventDefault();
    void run(async () => {
      const r = await api<{ college: { name: string } }>("/api/auth/signup/verify", { method: "POST", body: { ...details(), code } });
      setDone({ email: form.email.trim(), college: r.college.name });
    });
  }

  if (done)
    return (
      <>
        <h1 className={s.title}>Your account is ready</h1>
        <p className={s.lede}>
          You&apos;re set up at {done.college}. Log in with <strong>{done.email}</strong> and the password you just chose.
        </p>
        <Link href="/login" className={s.submit} style={{ display: "block", textAlign: "center", textDecoration: "none" }}>
          Log in
        </Link>
      </>
    );

  if (sent)
    return (
      <>
        <h1 className={s.title}>Check your email</h1>
        <p className={s.lede}>
          We sent a code ({sent.code_length} digits) to <strong>{sent.email}</strong>. It works for {sent.expires_in_minutes} minutes. If you can&apos;t see it,
          check your spam folder.
        </p>
        <form className={s.form} onSubmit={onVerify} noValidate>
          {failure && (
            <p className={s.error} role="alert">
              {failure}
            </p>
          )}
          {resent && (
            <p className={s.hint} role="status">
              New code sent. Older codes no longer work.
            </p>
          )}
          <Field id="code" label="Code">
            <input
              id="code"
              className={s.input}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              required
              maxLength={sent.code_length}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <button className={s.submit} type="submit" disabled={busy || code.length !== sent.code_length}>
            {busy ? "One moment…" : "Verify and create account"}
          </button>
        </form>
        <p className={s.switch}>
          <button type="button" className={s.textBtn} onClick={onResend} disabled={busy || wait > 0}>
            {wait > 0 ? `Resend code in ${wait}s` : "Resend code"}
          </button>
          {" · "}
          <button
            type="button"
            className={s.textBtn}
            disabled={busy}
            onClick={() => {
              setSent(null);
              setFailure(null);
              setResent(false);
            }}
          >
            Change my details
          </button>
        </p>
      </>
    );

  return (
    <>
      <h1 className={s.title}>Create your student account</h1>
      <p className={s.lede}>Your profile fills itself from the work you link. No PDF resume needed.</p>

      <form className={s.form} onSubmit={onSubmit} noValidate>
        {Object.keys(errors).length > 0 && (
          <p className={s.error} role="alert">
            Check the highlighted fields.
          </p>
        )}
        {failure && (
          <p className={s.error} role="alert">
            {failure}
          </p>
        )}

        <Field id="full_name" label="Full name" error={errors.full_name}>
          <input id="full_name" className={s.input} autoComplete="name" required value={form.full_name} onChange={set("full_name")} aria-invalid={!!errors.full_name} />
        </Field>

        <Field id="email" label="Email" hint="Your college email. A personal address works too, with your college's invite code." error={errors.email}>
          <input id="email" className={s.input} type="email" autoComplete="email" required value={form.email} onChange={set("email")} aria-invalid={!!errors.email} />
        </Field>

        <Field id="invite_code" label="College invite code" hint="From your placement office. Not needed with a college email." error={errors.invite_code}>
          <input id="invite_code" className={s.input} autoComplete="off" value={form.invite_code} onChange={set("invite_code")} aria-invalid={!!errors.invite_code} />
        </Field>

        <Field id="roll_no" label="Roll number" error={errors.roll_no}>
          <input id="roll_no" className={s.input} autoComplete="off" required value={form.roll_no} onChange={set("roll_no")} aria-invalid={!!errors.roll_no} />
        </Field>

        <div className={s.pair}>
          <Field id="branch" label="Branch" error={errors.branch}>
            <select id="branch" className={s.input} required value={form.branch} onChange={set("branch")} aria-invalid={!!errors.branch}>
              <option value="">Choose</option>
              {BRANCHES.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </Field>
          <Field id="batch" label="Graduating in" error={errors.batch}>
            <select id="batch" className={s.input} required value={form.batch} onChange={set("batch")} aria-invalid={!!errors.batch}>
              <option value="">Choose</option>
              {BATCHES.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field id="password" label="Password" error={errors.password}>
          <div className={s.pwWrap}>
            <Lock size={18} className={s.pwLock} />
            <input
              id="password"
              className={`${s.input} ${s.pwInput}`}
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Create a secure password"
              required
              value={form.password}
              onChange={set("password")}
              aria-invalid={!!errors.password}
              aria-describedby="password-rules"
            />
            <button
              type="button"
              className={s.pwToggle}
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
            </button>
          </div>
          <ul id="password-rules" className={s.rules} aria-label="Password rules">
            {PASSWORD_RULES.map((r) => {
              const met = r.test(form.password);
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
        </Field>

        <button className={s.submit} type="submit" disabled={busy}>
          {busy ? "Sending your code…" : "Continue"}
        </button>
        <p className={s.fine}>
          We only read sources you choose to connect, and you can withdraw consent at any time. Officers and recruiters get their accounts from the placement
          cell.
        </p>
      </form>

      <p className={s.switch}>
        Already have an account? <Link href="/login">Log in</Link>
      </p>
    </>
  );
}

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className={s.field}>
      <label className={s.label} htmlFor={id}>
        {label}
      </label>
      {children}
      {error ? <span className={s.fieldError}>{error}</span> : hint ? <span className={s.hint}>{hint}</span> : null}
    </div>
  );
}
