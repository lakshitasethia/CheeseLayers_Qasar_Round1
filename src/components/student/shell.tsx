"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, Suspense, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { api, errorText, useApi } from "@/components/api-client";
import { supabaseBrowser } from "@/components/auth/supabase-browser";
import { Logo } from "@/components/brand";
import { Bell, Briefcase, Clipboard, Close, Compass, FileText, Home, Layers, LogOut, PanelLeft, Route, ShieldCheck, User } from "@/components/icons";
import { PREVIEW } from "@/components/preview/flag";
import PreviewBar from "@/components/preview/preview-bar";
import { initials } from "./labels";
import type { Me, Notification } from "./types";
import { fmtDate, ui, useDialog } from "./ui";
import { STAFF_ROLES } from "@/types/roles";
import s from "./shell.module.css";

// `ready: false` = not built yet; shown greyed out so the student sees the whole journey.
const NAV = [
  { href: "/student", label: "Overview", icon: Home, ready: true },
  { href: "/student/skills", label: "Skill profile", icon: Layers, ready: true },
  { href: "/student/sources", label: "Evidence", icon: FileText, ready: true },
  { href: "/student/targets", label: "Target companies", icon: Compass, ready: true },
  { href: "/student/mock-drive", label: "Mock drive", icon: Clipboard, ready: true },
  { href: "/student/drives", label: "Drives", icon: Briefcase, ready: true },
  { href: "/student/learning-path", label: "Learning path", icon: Route, ready: true },
  { href: "/student/profile", label: "Profile", icon: User, ready: true },
  { href: "/student/privacy", label: "Privacy and consent", icon: ShieldCheck, ready: true },
];

type Ctx = { me: Me | null; failed: boolean; reloadMe: () => void };
const MeContext = createContext<Ctx>({ me: null, failed: false, reloadMe: () => {} });

/** The signed-in student (GET /api/me). Only call it below <MeGate>, which waits for it. */
export function useMe() {
  const { me, reloadMe } = useContext(MeContext);
  if (!me) throw new Error("useMe() used outside <MeGate>");
  return { me, reloadMe };
}

/** Wraps every student page: renders it once /api/me has answered for a student. */
export function MeGate({ children }: { children: ReactNode }) {
  const { me, failed } = useContext(MeContext);
  if (me?.role === "student") return <>{children}</>;
  if (failed || me) return null; // the shell shows why
  return (
    <p className={s.loading} role="status">
      Loading your workspace…
    </p>
  );
}

// Collapsible sidebar (desktop only), remembered per browser and shared by the student and officer workspaces.
const SIDEBAR_KEY = "placify.sidebar";
const sidebarListeners = new Set<() => void>();
function subscribeSidebar(cb: () => void) {
  sidebarListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    sidebarListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
export function useSidebar() {
  const collapsed = useSyncExternalStore(
    subscribeSidebar,
    () => localStorage.getItem(SIDEBAR_KEY) === "collapsed",
    () => false,
  );
  const toggle = () => {
    localStorage.setItem(SIDEBAR_KEY, collapsed ? "open" : "collapsed");
    sidebarListeners.forEach((l) => l());
  };
  return { collapsed, toggle, shellClass: `${s.shell} ${collapsed ? s.collapsed : ""}` };
}

export function SidebarToggle({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const label = collapsed ? "Expand the sidebar" : "Collapse the sidebar";
  return (
    <button type="button" className={`${s.iconBtn} ${s.sideToggle}`} onClick={onToggle} aria-label={label} aria-expanded={!collapsed} title={label}>
      <PanelLeft size={19} />
    </button>
  );
}

export default function StudentShell({ children }: { children: ReactNode }) {
  const { data: me, error, reload } = useApi<Me>("/api/me");
  const failed = !!error && error.status !== 401;
  const name = me?.student?.full_name ?? me?.profile.full_name ?? "";
  const sub = me?.student ? [me.student.branch, me.student.batch].filter(Boolean).join(" ") : me?.college?.name ?? "";
  const side = useSidebar();

  return (
    <div className={side.shellClass}>
      <aside className={s.side}>
        <div className={s.brand}>
          <Logo tone="light" />
          <SidebarToggle collapsed={side.collapsed} onToggle={side.toggle} />
          <div className={s.mobileActions}>
            {me && <Notifications unread={me.counts.unreadNotifications} onChange={reload} />}
            <LogoutButton className={s.iconBtn} />
          </div>
        </div>
        <nav aria-label="Student workspace" className={s.nav}>
          <Suspense fallback={<NavList path={null} />}>
            <ActiveNav />
          </Suspense>
        </nav>
        <div className={s.me}>
          <span className={s.avatar} aria-hidden="true">
            {me ? initials(name) : ""}
          </span>
          <div className={s.meText}>
            <p className={s.meName}>{name || "\u00a0"}</p>
            <p className={s.meSub}>{sub || "\u00a0"}</p>
          </div>
          {me && <Notifications unread={me.counts.unreadNotifications} onChange={reload} />}
          <LogoutButton className={s.iconBtn} />
        </div>
      </aside>
      <main className={s.content}>
        {PREVIEW && <PreviewBar onChange={reload} />}
        {failed && (
          <div className={s.gate}>
            <h1>We couldn&apos;t open your workspace</h1>
            <p>{error.message}</p>
            <div className={s.gateActions}>
              <button type="button" className={`${ui.btn} ${ui.primary}`} onClick={reload}>
                Try again
              </button>
              <LogoutButton className={`${ui.btn} ${ui.ghost}`} label="Log out" />
            </div>
          </div>
        )}
        {me && me.role !== "student" && (
          <div className={s.gate}>
            <h1>This workspace is for students</h1>
            <p>
              You&apos;re signed in as {me.profile.full_name ?? me.profile.email} ({me.role.replace("_", " ")}). This workspace is only for
              students.
            </p>
            <div className={s.gateActions}>
              {STAFF_ROLES.includes(me.role) && (
                <Link href="/officer" className={`${ui.btn} ${ui.primary}`}>
                  Open the placement office
                </Link>
              )}
              <LogoutButton className={`${ui.btn} ${ui.ghost}`} label="Log out" />
            </div>
          </div>
        )}
        <MeContext.Provider value={{ me, failed, reloadMe: reload }}>{children}</MeContext.Provider>
      </main>
    </div>
  );
}

function ActiveNav() {
  return <NavList path={usePathname()} />;
}

/** Phones: the menu is a sideways-scrolling bar, so bring the current page's link into view. */
export function showInMenu(el: HTMLAnchorElement | null) {
  const bar = el?.closest("ul");
  if (el && bar && bar.scrollWidth > bar.clientWidth) bar.scrollLeft += el.getBoundingClientRect().left - bar.getBoundingClientRect().left - 40;
}

function NavList({ path }: { path: string | null }) {
  return (
    <ul>
      {NAV.map(({ href, label, icon: Icon, ready }) => {
        const active = path !== null && (href === "/student" ? path === href : path.startsWith(href));
        return (
          <li key={href}>
            {ready ? (
              <Link ref={active ? showInMenu : undefined} href={href} className={`${s.link} ${active ? s.active : ""}`} aria-current={active ? "page" : undefined} title={label}>
                <Icon size={20} />
                <span>{label}</span>
              </Link>
            ) : (
              <span className={`${s.link} ${s.soon}`} aria-disabled="true" title="Coming in a later phase">
                <Icon size={20} />
                <span>{label}</span>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function LogoutButton({ className, label }: { className: string; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      aria-label={label ? undefined : "Log out"}
      title="Log out"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        if (!PREVIEW) await supabaseBrowser().auth.signOut();
        router.replace("/login");
      }}
    >
      {label ?? <LogOut size={19} />}
    </button>
  );
}

/**
 * Backend notification links predate the workspace routes (e.g. "/approvals/:id", "/profile/evidence").
 * Map them onto real pages for the reader's workspace; null when there's nowhere sensible to go.
 */
export function resolveLink(link: string | null, staff: boolean): string | null {
  if (!link) return null;
  const [path, id] = [link.replace(/\/[^/]+$/, ""), link.split("/").at(-1)];
  if (staff) {
    if (link.startsWith("/officer")) return link;
    if (path === "/approvals") return `/officer/approvals?open=${id}`;
    if (path === "/appeals") return `/officer/appeals?open=${id}`;
    if (path === "/attestations") return `/officer/evidence?open=${id}`;
    return "/officer";
  }
  if (link.startsWith("/student")) return link;
  if (link.startsWith("/drives") || link.startsWith("/offers")) return "/student/drives";
  if (link === "/profile/evidence") return "/student/sources";
  if (link === "/profile/skills") return "/student/skills";
  return null;
}

export function Notifications({ unread, onChange, staff = false }: { unread: number; onChange: () => void; staff?: boolean }) {
  const router = useRouter();
  const dialog = useDialog();
  const [items, setItems] = useState<Notification[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function open() {
    dialog.current?.showModal();
    try {
      setItems(await api<Notification[]>("/api/me/notifications"));
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function markRead(n: Notification) {
    if (n.read) return;
    try {
      await api(`/api/me/notifications/${n.id}`, { method: "PATCH", body: { read: true } });
      setItems((xs) => xs?.map((x) => (x.id === n.id ? { ...x, read: true } : x)) ?? null);
      onChange();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <>
      <button type="button" className={s.iconBtn} onClick={open} aria-label={`Notifications, ${unread} unread`} title="Notifications">
        <Bell size={19} />
        {unread > 0 && <span className={s.badge}>{unread > 9 ? "9+" : unread}</span>}
      </button>
      <dialog ref={dialog} className={s.notes} aria-labelledby="notes-title">
        <div className={s.notesHead}>
          <h2 id="notes-title">Notifications</h2>
          <button type="button" className={s.notesClose} onClick={() => dialog.current?.close()} aria-label="Close">
            <Close size={20} />
          </button>
        </div>
        {error && <p className={s.notesError}>{error}</p>}
        {!items && !error && <p className={s.notesEmpty}>Loading…</p>}
        {items?.length === 0 && <p className={s.notesEmpty}>Nothing new. Updates about your drives, skills and appeals show up here.</p>}
        {items && items.length > 0 && (
          <ul className={s.notesList}>
            {items.map((n) => (
              <li key={n.id} className={n.read ? s.read : undefined}>
                {resolveLink(n.link, staff) ? (
                  <button
                    type="button"
                    className={`${s.noteTitle} ${s.noteLink}`}
                    onClick={() => {
                      void markRead(n);
                      dialog.current?.close();
                      router.push(resolveLink(n.link, staff)!);
                    }}
                  >
                    {n.title}
                  </button>
                ) : (
                  <p className={s.noteTitle}>{n.title}</p>
                )}
                {n.body && <p className={s.noteBody}>{n.body}</p>}
                <p className={s.noteMeta}>
                  {fmtDate(n.created_at)}
                  {!n.read && (
                    <button type="button" className={ui.textLink} onClick={() => markRead(n)}>
                      Mark as read
                    </button>
                  )}
                </p>
              </li>
            ))}
          </ul>
        )}
      </dialog>
    </>
  );
}
