"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, errorText } from "@/components/api-client";
import { useMe } from "@/components/student/shell";
import { Notice, ui } from "@/components/student/ui";
import { LOCK_HOURS, MAX_SWITCHES, QUIZ_RETRY_HOURS } from "@/lib/engines/mock-rules";
import s from "../mock.module.css";

/** Browser shortcuts that would open or switch tabs. Refresh is left out on purpose: it is an allowed way out. */
const LOCKED_KEYS = ["KeyT", "KeyN", "KeyW", "KeyP", "Tab", ...Array.from({ length: 9 }, (_, i) => `Digit${i + 1}`)];
/** With Cmd/Win + Shift these take a screenshot. */
const SHOT_KEYS = ["Digit3", "Digit4", "Digit5", "Digit6", "KeyS"];
const BLOCKED_EVENTS = ["copy", "cut", "paste", "contextmenu", "dragstart", "drop"];

const watermark = (text: string) => {
  const safe = text.replace(/[<>&]/g, "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="220"><text x="20" y="150" transform="rotate(-20 210 110)" font-family="sans-serif" font-size="16" fill="#0b1f3f" fill-opacity="0.08">${safe}</text></svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
};

/** What differs between the two exams that use the lock. */
const KINDS = {
  mock: { finish: "finish the mock drive", blocked: `you can't take a mock drive for ${LOCK_HOURS} hours`, back: "/student/mock-drive", backLabel: "Back to mock drives" },
  quiz: { finish: "submit the quiz", blocked: `you can't take this skill's quiz for ${QUIZ_RETRY_HOURS} hours`, back: "/student/skills", backLabel: "Back to my skills" },
} as const;

/**
 * Runs an attempt in full screen with copy, paste and tab shortcuts off, and counts every time the student leaves.
 * "Entered" lives in memory only, so a refresh always lands back on the enter page.
 * ponytail: a web page can't forbid leaving (Esc, Cmd+Tab), screenshots or screen recording. So it covers the questions
 * when the student leaves or presses screenshot keys, and prints their name over them. A real block needs a lockdown browser.
 */
export default function ExamLock({ kind, leavePath, startSwitches = 0, children }: {
  kind: keyof typeof KINDS;
  /** POSTed to each time the student leaves; null while there is no attempt to count against yet. */
  leavePath: string | null;
  startSwitches?: number;
  children: React.ReactNode;
}) {
  const k = KINDS[kind];
  const { me } = useMe();
  const box = useRef<HTMLDivElement>(null);
  const isAway = useRef(false); // one exit fires several events; count it once
  const [entered, setEntered] = useState(false);
  const [away, setAway] = useState(false);
  const [shot, setShot] = useState(false);
  const [switches, setSwitches] = useState(startSwitches);
  const [saving, setSaving] = useState<"busy" | "failed" | null>(null);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function enter() {
    setError(null);
    try {
      // iPhones have no full screen for pages: the exam still covers the whole page there.
      if (document.fullscreenEnabled && !document.fullscreenElement) await box.current!.requestFullscreen({ navigationUI: "hide" });
    } catch {
      setError("Your browser blocked full screen. Allow it for this site, then try again.");
      return;
    }
    // Chrome and Edge only: Esc must be held down to leave, and tab shortcuts reach the page instead of the browser.
    const keyboard = (navigator as Navigator & { keyboard?: { lock?: (keys: string[]) => Promise<void> } }).keyboard;
    keyboard?.lock?.(["Escape", ...LOCKED_KEYS]).catch(() => {});
    isAway.current = false;
    setEntered(true);
    setAway(false);
    setShot(false);
  }

  /** The server keeps the count, so a refresh doesn't reset it. The student can't return until it is saved. */
  async function saveSwitch() {
    if (!leavePath) return;
    setSaving("busy");
    setError(null);
    try {
      const r = await api<{ switches: number; blockedUntil: string | null }>(leavePath, { method: "POST", keepalive: true });
      setSwitches(r.switches);
      setSaving(null);
      if (r.blockedUntil) {
        setEnded(true);
        if (document.fullscreenElement) void document.exitFullscreen();
      }
    } catch (e) {
      setError(errorText(e));
      setSaving("failed");
    }
  }
  const onLeave = useRef(saveSwitch);
  useEffect(() => {
    onLeave.current = saveSwitch;
  });

  useEffect(() => {
    if (!entered || ended) return;
    let timer: ReturnType<typeof setTimeout>;
    let refreshing = false; // a refresh also hides the page, but it is allowed and isn't counted
    let combo = false; // Cmd/Win + Shift is down and no other key has followed yet
    const check = () => {
      if (refreshing || isAway.current) return;
      if (!document.hidden && document.hasFocus() && (!document.fullscreenEnabled || document.fullscreenElement)) return;
      isAway.current = true;
      setAway(true);
      void onLeave.current();
    };
    // Focus flickers while full screen opens, so give it a moment to settle.
    const onBlur = () => {
      clearTimeout(timer);
      timer = setTimeout(check, 300);
    };
    const onUnload = () => {
      refreshing = true;
    };
    const block = (e: Event) => e.preventDefault();
    const onKey = (e: KeyboardEvent) => {
      // Cover the questions as soon as Cmd/Win + Shift goes down: the system takes the screenshot on the next key and
      // doesn't tell the page. A normal shortcut (select a line, redo) reaches the page, so uncover again.
      if (e.key === "PrintScreen" || (e.metaKey && e.shiftKey && SHOT_KEYS.includes(e.code))) {
        combo = false;
        setShot(true);
      } else if (e.metaKey && e.shiftKey) {
        const only = e.key === "Meta" || e.key === "Shift";
        if (only || combo) setShot(only);
        combo = only;
      }
      // AltGr arrives as Ctrl+Alt and types characters like { and [, so leave it alone.
      if (!(e.metaKey || e.ctrlKey) || e.altKey || !LOCKED_KEYS.includes(e.code)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    // Windows reports Print Screen on key up only, after the image is on the clipboard: replace it.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== "PrintScreen") return;
      setShot(true);
      navigator.clipboard?.writeText("").catch(() => {});
    };
    // Back would leave the exam: keep a spare history entry on this page.
    const holdPage = () => window.history.pushState(null, "", window.location.href);
    holdPage();

    window.addEventListener("popstate", holdPage);
    window.addEventListener("blur", onBlur);
    window.addEventListener("beforeunload", onUnload);
    window.addEventListener("pagehide", onUnload);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    document.addEventListener("visibilitychange", check);
    document.addEventListener("fullscreenchange", check);
    BLOCKED_EVENTS.forEach((n) => window.addEventListener(n, block, true));
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", holdPage);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("beforeunload", onUnload);
      window.removeEventListener("pagehide", onUnload);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
      document.removeEventListener("visibilitychange", check);
      document.removeEventListener("fullscreenchange", check);
      BLOCKED_EVENTS.forEach((n) => window.removeEventListener(n, block, true));
    };
  }, [entered, ended]);

  if (ended) {
    return (
      <section className={ui.panel} role="alert">
        <h2 className={ui.panelTitle}>Your exam has ended</h2>
        <p className={`${s.lead} ${s.gap}`}>
          You left the exam {MAX_SWITCHES} times. This attempt won&apos;t be graded, and {k.blocked}.
        </p>
        <Link href={k.back} className={`${ui.btn} ${ui.primary} ${s.gap}`}>
          {k.backLabel}
        </Link>
      </section>
    );
  }

  const last = switches >= MAX_SWITCHES - 1;
  return (
    <div ref={box} className={entered ? s.exam : undefined}>
      {!entered && (
        <section className={ui.panel} aria-labelledby="enter-title">
          <h2 id="enter-title" className={ui.panelTitle}>
            Enter the exam
          </h2>
          <ul className={s.rules}>
            <li>The exam opens in full screen and stays there until you {k.finish}.</li>
            <li>
              Switching tabs, opening another app or leaving full screen is counted. After {MAX_SWITCHES} times the exam ends and {k.blocked}.{switches > 0 && ` Used so far: ${switches} of ${MAX_SWITCHES}.`}
            </li>
            <li>Copy, paste and right-click are turned off. Screenshots and screen recording aren&apos;t allowed, and your name is printed over the questions.</li>
            <li>Refreshing the page brings you back here. Your answers so far are kept, and the clock keeps running.</li>
          </ul>
          {error && <Notice kind="alert">{error}</Notice>}
          <button type="button" className={`${ui.btn} ${ui.primary} ${s.gap}`} onClick={enter}>
            Enter exam
          </button>
        </section>
      )}
      {entered && (
        <>
          <div className={s.examBody} style={away ? { visibility: "hidden" } : undefined}>
            {children}
          </div>
          <div className={s.watermark} aria-hidden="true" style={{ backgroundImage: watermark(`${me?.student?.full_name ?? ""} · ${me?.profile.email ?? ""}`) }} />
        </>
      )}
      {entered && away && (
        <div className={s.cover} role="alertdialog" aria-modal="true" aria-labelledby="away-title" aria-describedby="away-text">
          <div className={ui.panel}>
            <h2 id="away-title" className={ui.panelTitle}>
              You left the exam{saving || !leavePath ? "" : `: ${switches} of ${MAX_SWITCHES}`}
            </h2>
            <p id="away-text" className={`${s.lead} ${s.gap}`}>
              {!saving && last
                ? `This is your last chance. Leave once more and the exam ends, and ${k.blocked}.`
                : `Every switch is counted. After ${MAX_SWITCHES} the exam ends and ${k.blocked}.`}{" "}
              The clock is still running.
            </p>
            {error && <Notice kind="alert">{error}</Notice>}
            <button type="button" className={`${ui.btn} ${ui.primary} ${s.gap}`} onClick={saving === "failed" ? saveSwitch : enter} disabled={saving === "busy"}>
              {saving === "busy" ? "Saving…" : saving === "failed" ? "Try again" : "Return to the exam"}
            </button>
          </div>
        </div>
      )}
      {entered && shot && !away && (
        <div className={s.cover} role="alertdialog" aria-labelledby="shot-title">
          <div className={ui.panel}>
            <h2 id="shot-title" className={ui.panelTitle}>
              Screenshots aren&apos;t allowed
            </h2>
            <p className={`${s.lead} ${s.gap}`}>The questions are hidden because you pressed the screenshot keys.</p>
            <button type="button" className={`${ui.btn} ${ui.primary} ${s.gap}`} onClick={() => setShot(false)}>
              Continue the exam
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
