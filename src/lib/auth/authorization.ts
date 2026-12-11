import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { pageAccess, type AppRole, type ProtectedPage } from "@/lib/auth/roles";
import {
  DEMO_ROLE_COOKIE,
  DEMO_USER_COOKIE,
  DEMO_USER_IDS,
  hasSupabaseConfig,
  isDemoModeEnabled,
  isValidAppRole,
} from "@/lib/demo/config";
import { getDemoStore } from "@/lib/demo/store";
export { appRoles, type AppRole, type ProtectedPage } from "@/lib/auth/roles";

export type ActiveProfile = {
  id: string;
  role: AppRole;
  is_active: true;
  displayName?: string;
};

export type ProfileResult =
  | { status: "unauthenticated" }
  | { status: "unavailable" }
  | { status: "active"; profile: ActiveProfile; isDemo: boolean };

export const getActiveProfile = cache(async function getActiveProfile(): Promise<ProfileResult> {
  if (isDemoModeEnabled()) {
    const cookieStore = await cookies();
    const demoRole = cookieStore.get(DEMO_ROLE_COOKIE)?.value;
    const demoUserId = cookieStore.get(DEMO_USER_COOKIE)?.value;
    if (isValidAppRole(demoRole)) {
      let id = DEMO_USER_IDS[demoRole];
      let displayName: string | undefined;

      if (demoRole === "referee") {
        const store = getDemoStore();
        const foundRef =
          store.refereeAccounts.find((r) => r.id === demoUserId && r.is_active) ??
          store.refereeAccounts.find((r) => r.is_active);
        if (foundRef) {
          id = foundRef.id;
          displayName = foundRef.full_name;
        }
      }

      return {
        status: "active",
        profile: { id, role: demoRole, is_active: true, displayName },
        isDemo: true,
      };
    }
  }

  if (!hasSupabaseConfig()) {
    return { status: "unauthenticated" };
  }

  const supabase = await createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) return { status: "unauthenticated" };

  const { data, error } = await supabase
    .from("profiles")
    .select("id, full_name, role, is_active, approval_status")
    .eq("id", userData.user.id)
    .maybeSingle();

  if (error) {
    console.error("Profile authorization lookup failed:", error.message);
    return { status: "unavailable" };
  }
  if (
    !data ||
    data.id !== userData.user.id ||
    data.is_active !== true ||
    data.approval_status !== "approved"
  ) {
    return { status: "unavailable" };
  }
  const normalizedRole: AppRole | null = data.role === "referee" ? "referee" : ["super_admin", "operator", "tournament_operator", "organizer"].includes(data.role) ? "super_admin" : null;
  if (!normalizedRole) return { status: "unavailable" };

  return {
    status: "active",
    profile: {
      id: data.id,
      role: normalizedRole,
      is_active: true,
      displayName: data.full_name || undefined,
    },
    isDemo: false,
  };
});

export async function requireActiveSession() {
  const result = await getActiveProfile();
  if (result.status === "unauthenticated") redirect("/login");
  if (result.status !== "active") redirect("/unauthorized");
  return { profile: result.profile, isDemo: result.isDemo };
}

export async function requireActiveProfile() {
  const { profile } = await requireActiveSession();
  return profile;
}

export async function requirePageAccess(page: ProtectedPage) {
  const { profile } = await requireActiveSession();
  if (!pageAccess[page].includes(profile.role)) redirect("/unauthorized");
  return profile;
}

export async function requirePageSession(page: ProtectedPage) {
  const session = await requireActiveSession();
  if (!pageAccess[page].includes(session.profile.role)) redirect("/unauthorized");
  return session;
}
