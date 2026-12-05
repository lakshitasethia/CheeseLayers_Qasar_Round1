"use client";
// The log-in and sign-up pages share one stage: a diagonal photo panel and the form beside it. Moving between the two
// (the "Create an account" / "Log in" links, or the browser's back button) sweeps the panel across the screen and
// settles it on the other side while the new form's fields rise in. Both URLs still work on their own.
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Logo } from "@/components/brand";
import { PHOTOS, sized } from "@/components/photos";
import LoginForm from "./login-form";
import SignupForm from "./signup-form";
import s from "./auth-stage.module.css";

type Mode = "login" | "signup";

const SCENES = {
  login: { photo: PHOTOS.friends, caption: "Every skill backed by proof. Every decision backed by a reason.", title: "Log in · Placify", path: "/login" },
  signup: { photo: PHOTOS.coding, caption: "Link what you've built. Get ready before the drive.", title: "Sign up · Placify", path: "/signup" },
} as const;

/** How long the panel takes to cover the screen; the form and photo swap at that moment. Keep in step with auth-stage.module.css. */
const SWEEP_MS = 460;

const modeOf = (pathname: string): Mode => (pathname.startsWith("/signup") ? "signup" : "login");

export default function AuthStage({ initial }: { initial: Mode }) {
  const [shown, setShown] = useState<Mode>(initial);
  const [covering, setCovering] = useState(false);
  const current = useRef<Mode>(initial);
  const busy = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const main = useRef<HTMLElement>(null);

  const go = useCallback(function go(target: Mode, push: boolean) {
    if (target === current.current || busy.current) return;
    if (push) window.history.pushState(null, "", SCENES[target].path);
    document.title = SCENES[target].title;

    const finish = () => {
      current.current = target;
      busy.current = false;
      setShown(target);
      setCovering(false);
      main.current?.focus({ preventScroll: true });
      // The back button was pressed mid-sweep: catch up with where the address bar ended up.
      const want = modeOf(window.location.pathname);
      if (want !== target) go(want, false);
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      finish();
      return;
    }
    busy.current = true;
    setCovering(true);
    timer.current = window.setTimeout(finish, SWEEP_MS);
  }, []);

  useEffect(() => {
    const onPop = () => go(modeOf(window.location.pathname), false);
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.clearTimeout(timer.current);
    };
  }, [go]);

  // The forms keep their own "Create an account" / "Log in" links. Catch those clicks before the router does and animate instead.
  function onClickCapture(e: React.MouseEvent) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const href = (e.target as HTMLElement).closest("a")?.getAttribute("href");
    if (href !== "/login" && href !== "/signup") return;
    e.preventDefault();
    e.stopPropagation();
    go(modeOf(href), true);
  }

  const scene = SCENES[shown];
  return (
    <div className={s.stage} data-scene={shown} data-covering={covering || undefined} onClickCapture={onClickCapture}>
      <div className={s.glow}>
        <div className={s.panel}>
          {(["login", "signup"] as const).map((m) => (
            <Image
              key={m}
              src={sized(SCENES[m].photo.src, 1400)}
              alt={shown === m ? SCENES[m].photo.alt : ""}
              fill
              unoptimized
              loading="eager"
              fetchPriority={m === initial ? "high" : "auto"}
              className={`${s.photo} ${shown === m ? s.photoOn : ""}`}
            />
          ))}
          <div className={s.shade} aria-hidden="true" />
        </div>
      </div>

      <div className={s.copy} data-hidden={covering || undefined}>
        <div className={s.copyInner}>
          <Logo tone="light" />
          <p className={s.caption}>{scene.caption}</p>
        </div>
      </div>

      <main ref={main} tabIndex={-1} className={s.main}>
        <div className={s.mobileLogo}>
          <Logo />
        </div>
        <div className={s.formWrap} key={shown}>
          {shown === "login" ? (
            <Suspense>
              <LoginForm />
            </Suspense>
          ) : (
            <SignupForm />
          )}
        </div>
      </main>
    </div>
  );
}
