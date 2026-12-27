"use client";
import { useEffect, useRef, useState } from "react";
import { Notice, ui } from "@/components/student/ui";
import s from "../mock.module.css";

/** Browser shortcuts that would open or switch tabs. Refresh is left out on purpose: it is an allowed way out. */
const LOCKED_KEYS = ["KeyT", "KeyN", "KeyW", "KeyP", "Tab", ...Array.from({ length: 9 }, (_, i) => `Digit${i + 1}`)];
const BLOCKED_EVENTS = ["copy", "cut", "paste", "contextmenu", "dragstart", "drop"];

/**
 * Runs an attempt in full screen with copy, paste and tab shortcuts off.
 * "Entered" lives in memory only, so a refresh always lands back on the enter page.
 * ponytail: browsers don't let a page forbid leaving (Esc, Cmd+Tab), so the questions are covered until the student
 * returns. Exits aren't recorded; add a server-side log if officers need to see them.
 */
export default function ExamLock({ children }: { children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [entered, setEntered] = useState(false);
  const [away, setAway] = useState(false);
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
    setEntered(true);
    setAway(false);
  }

  useEffect(() => {
    if (!entered) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      if (document.hidden || !document.hasFocus() || (document.fullscreenEnabled && !document.fullscreenElement)) setAway(true);
    };
    // Focus flickers while full screen opens, so give it a moment to settle.
    const onBlur = () => {
      clearTimeout(timer);
      timer = setTimeout(check, 300);
    };
    const block = (e: Event) => e.preventDefault();
    const onKey = (e: KeyboardEvent) => {
      // AltGr arrives as Ctrl+Alt and types characters like { and [, so leave it alone.
      if (!(e.metaKey || e.ctrlKey) || e.altKey || !LOCKED_KEYS.includes(e.code)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    // Back would leave the exam: keep a spare history entry on this page.
    const holdPage = () => window.history.pushState(null, "", window.location.href);
    holdPage();

    window.addEventListener("popstate", holdPage);
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("visibilitychange", check);
    document.addEventListener("fullscreenchange", check);
    BLOCKED_EVENTS.forEach((n) => window.addEventListener(n, block, true));
    return () => {
      clearTimeout(timer);
      window.removeEventListener("popstate", holdPage);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("visibilitychange", check);
      document.removeEventListener("fullscreenchange", check);
      BLOCKED_EVENTS.forEach((n) => window.removeEventListener(n, block, true));
    };
  }, [entered]);

  return (
    <div ref={box} className={entered ? s.exam : undefined}>
      {!entered && (
        <section className={ui.panel} aria-labelledby="enter-title">
          <h2 id="enter-title" className={ui.panelTitle}>
            Enter the exam
          </h2>
          <ul className={s.rules}>
            <li>The exam opens in full screen and stays there until you finish the mock drive.</li>
            <li>Copy, paste and right-click are turned off.</li>
            <li>If you switch tabs, open another app or leave full screen, the questions are hidden until you come back. The clock keeps running.</li>
            <li>Refreshing the page brings you back here. Your answers so far are kept.</li>
          </ul>
          {error && <Notice kind="alert">{error}</Notice>}
          <button type="button" className={`${ui.btn} ${ui.primary} ${s.gap}`} onClick={enter}>
            Enter exam
          </button>
        </section>
      )}
      {entered && (
        <div className={s.examBody} style={away ? { visibility: "hidden" } : undefined}>
          {children}
        </div>
      )}
      {entered && away && (
        <div className={s.cover} role="alertdialog" aria-modal="true" aria-labelledby="away-title" aria-describedby="away-text">
          <div className={ui.panel}>
            <h2 id="away-title" className={ui.panelTitle}>
              You left the exam
            </h2>
            <p id="away-text" className={`${s.lead} ${s.gap}`}>
              The questions are hidden while you&apos;re away, and the clock is still running. Go back to full screen to continue.
            </p>
            {error && <Notice kind="alert">{error}</Notice>}
            <button type="button" className={`${ui.btn} ${ui.primary} ${s.gap}`} onClick={enter} autoFocus>
              Return to the exam
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
