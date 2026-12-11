"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { canAccessPage, type AppRole, type ProtectedPage } from "@/lib/auth/roles";
import { resetDemoDataAction, signOutAction, switchDemoRoleAction } from "@/app/actions/auth";

const navigation: { href: string; icon: string; label: string; page: ProtectedPage | null }[] = [
  { href: "/dashboard", icon: "◫", label: "Dashboard", page: "dashboard" },
  { href: "/tournaments", icon: "▦", label: "Tournaments", page: "tournaments" },
  { href: "/scoring", icon: "◎", label: "Scoring", page: "scoring" },
  { href: "/live-display?screen=1", icon: "◉", label: "Live Display", page: null },
  { href: "/branding-studio", icon: "✳", label: "Branding Studio", page: "branding-studio" },
];

function NavigationPendingHint() {
  const { pending } = useLinkStatus();
  return <span className={`nav-pending${pending ? " is-pending" : ""}`} aria-hidden="true" />;
}

export function AppShell({
  children,
  role,
  userId,
  displayName,
  isDemo = false,
  demoReferees = [],
}: {
  children: ReactNode;
  role: AppRole;
  userId?: string;
  displayName?: string;
  isDemo?: boolean;
  demoReferees?: { id: string; full_name: string }[];
}) {
  const pathname = usePathname();
  const visibleNavigation = navigation.filter((item) => item.page === null || canAccessPage(role, item.page));
  const currentSwitchValue = role === "referee" && userId ? `referee:${userId}` : role;

  return (
    <div className="shell">
      <aside className="sidebar">
        <Link className="brand" href={role === "referee" ? "/scoring" : "/dashboard"}>
          <span className="brand-mark"><i /><i /><i /><i /></span>
          <span>SEPADEL<small>TOURNAMENT OS</small></span>
        </Link>
        <div className="workspace-label">WORKSPACE</div>
        <div className="workspace">
          <span className="workspace-avatar">{isDemo ? "DM" : "SP"}</span>
          <span>
            SEPADEL
            <small>{isDemo ? "Demo sandbox workspace" : "Tournament workspace"}</small>
          </span>
          <b>⌄</b>
        </div>
        <div className="workspace-label nav-label">MENU</div>
        <nav aria-label="Main navigation">
          {visibleNavigation.map((item) => {
            const itemPath = item.href.split("?")[0];
            const active = pathname === itemPath || pathname.startsWith(`${itemPath}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                target={item.label === "Live Display" ? "_blank" : undefined}
                rel={item.label === "Live Display" ? "noopener noreferrer" : undefined}
                className={`nav-item${active ? " active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <span className="nav-icon" aria-hidden="true">{item.icon}</span>
                <span className="nav-text">{item.label}</span>
                <NavigationPendingHint />
                {(item.href === "/live-display" || item.href === "/scoring") && (
                  <span className="live-dot" aria-hidden="true" />
                )}
              </Link>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <div className="help-symbol">✦</div>
            <b>{isDemo ? "Mode Demo Aktif" : "Getting started"}</b>
            <p>
              {isDemo
                ? "Semua perubahan disimpan di memori sesi demo. Anda bisa reset kapan saja."
                : "Set up your event workspace to prepare for tournament day."}
            </p>
            {isDemo ? (
              <form action={resetDemoDataAction}>
                <button type="submit" className="demo-reset-link">
                  ↻ Reset data demo
                </button>
              </form>
            ) : (
              <Link href="/tournaments">
                Explore tournaments <span>→</span>
              </Link>
            )}
          </div>
          <form action={signOutAction} className="logout-form">
            <button type="submit" className="logout-button">
              <span aria-hidden="true">↪</span> {isDemo ? "Exit demo mode" : "Sign out"}
            </button>
          </form>
          <div className="sidebar-foot">SEPADEL TOURNAMENT CONTROL</div>
        </div>
      </aside>
      <div className="content">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <i>/</i>
            <b>{navigation.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))?.label ?? "SEPADEL"}</b>
          </div>
          <div className="top-actions">
            {isDemo && (
              <div className="demo-topbar-controls">
                <span className="demo-pill">DEMO MODE</span>
                <form action={switchDemoRoleAction} className="demo-role-switcher">
                  <select
                    name="role"
                    value={currentSwitchValue}
                    aria-label="Ganti role demo"
                    onChange={(event) => event.currentTarget.form?.requestSubmit()}
                  >
                    <option value="super_admin">Role: super admin</option>
                    <option value="operator">Role: operator</option>
                    <option value="tournament_operator">Role: tournament operator</option>
                    <option value="organizer">Role: organizer</option>
                    {demoReferees.map((ref) => (
                      <option key={ref.id} value={`referee:${ref.id}`}>
                        Wasit: {ref.full_name}
                      </option>
                    ))}
                  </select>
                </form>
              </div>
            )}
            <span className="system-status">
              <i /> {displayName ? `${displayName} (${role.replaceAll("_", " ")})` : `${isDemo ? "Demo" : "Active"} · ${role.replaceAll("_", " ")}`}
            </span>
            <span className="top-avatar" aria-label="Workspace profile">{isDemo ? "D" : "S"}</span>
          </div>
        </header>
        <main className="main-content">{children}</main>
      </div>
    </div>
  );
}

export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">
          <span className="status-pulse" />
          {eyebrow}
        </div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <section className="empty-state">
      <div className="empty-icon" aria-hidden="true">{icon}</div>
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </section>
  );
}
