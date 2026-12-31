"use client";
// The T&P officer workspace: same frame as the student one (navy sidebar, content on paper), its own navigation.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, Suspense, useContext, type ReactNode } from "react";
import { useApi } from "@/components/api-client";
import { Logo } from "@/components/brand";
import { Alert, BadgeCheck, Briefcase, Building, FileText, Home, Layers, Lock, Mail, Scale, ShieldCheck, Target, User, UserCheck } from "@/components/icons";
import { LogoutButton, Notifications, SidebarToggle, useSidebar } from "@/components/student/shell";
import { initials } from "@/components/student/labels";
import { STAFF_ROLES } from "@/types/roles";
import type { Me } from "@/components/student/types";
import { ui } from "@/components/student/ui";
import s from "@/components/student/shell.module.css";

export const ROLE_LABEL: Record<string, string> = { officer: "T&P officer", tpo_staff: "T&P staff", college_admin: "College admin", dept_coord: "Department coordinator" };

// `ready: false` = not built yet; shown greyed out. `deciders` = only officers and admins can open it; `prepare` = T&P staff too.
const NAV = [
  { href: "/officer", label: "Overview", icon: Home, ready: true },
  { href: "/officer/approvals", label: "Approvals", icon: BadgeCheck, ready: true, deciders: true },
  { href: "/officer/appeals", label: "Appeals", icon: Scale, ready: true },
  { href: "/officer/evidence", label: "Evidence checks", icon: UserCheck, ready: true },
  { href: "/officer/drives", label: "Drives", icon: Briefcase, ready: true },
  { href: "/officer/companies", label: "Companies and JDs", icon: Building, ready: true },
  { href: "/officer/mail", label: "Email companies", icon: Mail, ready: true, prepare: true },
  { href: "/officer/students", label: "Students", icon: User, ready: true },
  { href: "/officer/market", label: "Skill gaps", icon: Target, ready: true },
  { href: "/officer/risk", label: "At-risk students", icon: Alert, ready: true },
  { href: "/officer/fairness", label: "Fairness", icon: Layers, ready: true, deciders: true },
  { href: "/officer/audit", label: "Audit log", icon: ShieldCheck, ready: true, deciders: true },
  { href: "/officer/reports", label: "Reports", icon: FileText, ready: true },
  { href: "/officer/staff", label: "Staff logins", icon: Lock, ready: true, deciders: true },
];

const isDecider = (role: string) => role === "officer" || role === "college_admin";

type Ctx = { me: Me | null; failed: boolean; reloadMe: () => void };
const MeContext = createContext<Ctx>({ me: null, failed: false, reloadMe: () => {} });

/** The signed-in staff member. Only call it below <StaffGate>. */
export function useStaff() {
  const { me, reloadMe } = useContext(MeContext);
  if (!me) throw new Error("useStaff() used outside <StaffGate>");
  // canDecide: anything that affects a student's candidacy. canPrepare: drafts, rules, JDs, companies. canCheck: evidence and academics.
  return { me, reloadMe, canDecide: isDecider(me.role), canPrepare: me.role !== "dept_coord", canCheck: me.role !== "tpo_staff" };
}

/** Wraps every officer page: renders it once /api/me has answered for a staff member. */
export function StaffGate({ children }: { children: ReactNode }) {
  const { me, failed } = useContext(MeContext);
  if (me && STAFF_ROLES.includes(me.role)) return <>{children}</>;
  if (failed || me) return null;
  return (
    <p className={s.loading} role="status">
      Loading your workspace…
    </p>
  );
}

export default function OfficerShell({ children }: { children: ReactNode }) {
  const { data: me, error, reload } = useApi<Me>("/api/me");
  const failed = !!error && error.status !== 401;
  const name = me?.profile.full_name ?? me?.profile.email ?? "";
  const sub = me ? [ROLE_LABEL[me.role] ?? me.role, me.profile.dept].filter(Boolean).join(", ") : "";
  const role = me?.role ?? null;
  const side = useSidebar();

  return (
    <div className={side.shellClass}>
      <aside className={s.side}>
        <div className={s.brand}>
          <Logo tone="light" />
          <SidebarToggle collapsed={side.collapsed} onToggle={side.toggle} />
          <div className={s.mobileActions}>
            {me && <Notifications unread={me.counts.unreadNotifications} onChange={reload} staff />}
            <LogoutButton className={s.iconBtn} />
          </div>
        </div>
        <nav aria-label="Placement office" className={s.nav}>
          <Suspense fallback={<NavList path={null} role={role} />}>
            <ActiveNav role={role} />
          </Suspense>
        </nav>
        <div className={s.me}>
          <span className={s.avatar} aria-hidden="true">
            {me ? initials(name) : ""}
          </span>
          <div className={s.meText}>
            <p className={s.meName}>{name || " "}</p>
            <p className={s.meSub}>{sub || " "}</p>
          </div>
          {me && <Notifications unread={me.counts.unreadNotifications} onChange={reload} staff />}
          <LogoutButton className={s.iconBtn} />
        </div>
      </aside>
      <main className={s.content}>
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
        {me && !STAFF_ROLES.includes(me.role) && (
          <div className={s.gate}>
            <h1>This workspace is for the placement office</h1>
            <p>
              You&apos;re signed in as {me.profile.full_name ?? me.profile.email} ({me.role.replace("_", " ")}).
            </p>
            <div className={s.gateActions}>
              {me.role === "student" && (
                <Link href="/student" className={`${ui.btn} ${ui.primary}`}>
                  Open the student workspace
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

function ActiveNav({ role }: { role: string | null }) {
  return <NavList path={usePathname()} role={role} />;
}

function NavList({ path, role }: { path: string | null; role: string | null }) {
  return (
    <ul>
      {NAV.filter((n) => !role || (n.deciders ? isDecider(role) : n.prepare ? role !== "dept_coord" : true)).map(({ href, label, icon: Icon, ready }) => {
        const active = path !== null && (href === "/officer" ? path === href : path.startsWith(href));
        return (
          <li key={href}>
            {ready ? (
              <Link href={href} className={`${s.link} ${active ? s.active : ""}`} aria-current={active ? "page" : undefined} title={label}>
                <Icon size={20} />
                <span>{label}</span>
              </Link>
            ) : (
              <span className={`${s.link} ${s.soon}`} aria-disabled="true" title="Coming in the next pass">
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
