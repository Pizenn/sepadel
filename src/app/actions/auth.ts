"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getActiveProfile, appRoles } from "@/lib/auth/authorization";
import {
  DEMO_ROLE_COOKIE,
  DEMO_USER_COOKIE,
  DEMO_USER_IDS,
  hasSupabaseConfig,
  isDemoModeEnabled,
  isValidAppRole,
} from "@/lib/demo/config";
import { getDemoStore, resetDemoStore } from "@/lib/demo/store";

export type LoginState = { error?: string };

export async function signInAction(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Masukkan email dan password." };

  if (isDemoModeEnabled()) {
    const store = getDemoStore();
    const matchedRef = store.refereeAccounts.find(
      (r) => r.email.toLowerCase() === email && r.password === password && r.is_active,
    );
    if (matchedRef) {
      const cookieStore = await cookies();
      cookieStore.set(DEMO_ROLE_COOKIE, "referee", {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });
      cookieStore.set(DEMO_USER_COOKIE, matchedRef.id, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 7,
      });
      redirect("/scoring");
    }
  }

  if (!hasSupabaseConfig()) {
    return {
      error: isDemoModeEnabled()
        ? "Email/password akun simulasi tidak cocok, atau gunakan tombol Mode Demo di bawah."
        : "Konfigurasi Supabase belum diatur.",
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: "Email atau password tidak valid." };

  const profileResult = await getActiveProfile();
  if (profileResult.status !== "active" || !appRoles.includes(profileResult.profile.role as (typeof appRoles)[number])) {
    await supabase.auth.signOut();
    return { error: "Akun ini belum memiliki profil aktif dengan role yang diizinkan. Hubungi administrator." };
  }

  if (profileResult.profile.role === "referee") {
    redirect("/scoring");
  }
  redirect("/dashboard");
}

export async function signInDemoAction(formData: FormData) {
  if (!isDemoModeEnabled()) {
    redirect("/login");
  }
  const role = String(formData.get("role") ?? "super_admin");
  const userId = String(formData.get("user_id") ?? "").trim();
  const targetRole = isValidAppRole(role) ? role : "super_admin";

  const cookieStore = await cookies();
  cookieStore.set(DEMO_ROLE_COOKIE, targetRole, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });

  if (userId) {
    cookieStore.set(DEMO_USER_COOKIE, userId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
  } else {
    cookieStore.set(DEMO_USER_COOKIE, DEMO_USER_IDS[targetRole], {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });
  }

  if (targetRole === "referee") redirect("/scoring");
  redirect("/dashboard");
}

export async function switchDemoRoleAction(formData: FormData) {
  if (!isDemoModeEnabled()) {
    redirect("/unauthorized");
  }
  const rawValue = String(formData.get("role") ?? "");
  const [rolePart, userIdPart] = rawValue.split(":");

  if (!isValidAppRole(rolePart)) {
    return;
  }

  const cookieStore = await cookies();
  cookieStore.set(DEMO_ROLE_COOKIE, rolePart, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  cookieStore.set(DEMO_USER_COOKIE, userIdPart || DEMO_USER_IDS[rolePart], {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
  revalidatePath("/", "layout");
  if (rolePart === "referee") redirect("/scoring");
  redirect("/dashboard");
}

export async function resetDemoDataAction() {
  if (!isDemoModeEnabled()) return;
  resetDemoStore();
  revalidatePath("/", "layout");
}

export async function signOutAction() {
  const cookieStore = await cookies();
  const hasDemoCookie = Boolean(cookieStore.get(DEMO_ROLE_COOKIE)?.value);
  if (hasDemoCookie) {
    cookieStore.delete(DEMO_ROLE_COOKIE);
    cookieStore.delete(DEMO_USER_COOKIE);
    redirect("/login");
  }

  if (!hasSupabaseConfig()) {
    redirect("/login");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signOut();
  if (error) {
    console.error("Supabase sign-out failed:", error.message);
    redirect("/unauthorized?logout=failed");
  }
  redirect("/login");
}
