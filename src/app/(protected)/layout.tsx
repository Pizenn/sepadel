import { connection } from "next/server";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { requireActiveSession } from "@/lib/auth/authorization";
import { getDemoStore } from "@/lib/demo/store";

export const instant = false;

export default async function ProtectedLayout({ children }: { children: ReactNode }) {
  await connection();
  const { profile, isDemo } = await requireActiveSession();
  const demoReferees = isDemo
    ? getDemoStore().refereeAccounts
        .filter((r) => r.is_active)
        .map((r) => ({ id: r.id, full_name: r.full_name }))
    : [];

  return (
    <AppShell
      role={profile.role}
      userId={profile.id}
      displayName={profile.displayName}
      isDemo={isDemo}
      demoReferees={demoReferees}
    >
      {children}
    </AppShell>
  );
}
