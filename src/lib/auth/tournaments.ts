import "server-only";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { requireActiveSession } from "@/lib/auth/authorization";
import { getDemoStore } from "@/lib/demo/store";

export type TournamentRecord = {
  id: string;
  name: string;
  slug: string;
  location: string | null;
  start_date: string | null;
  end_date: string | null;
  status: string;
  created_at: string;
};

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isTournamentId(value: string) { return uuidPattern.test(value); }

export async function requireTournamentAccess(id: string) {
  if (!isTournamentId(id)) notFound();
  const { profile, isDemo } = await requireActiveSession();
  if (!["super_admin", "operator", "tournament_operator"].includes(profile.role)) {
    redirect("/unauthorized");
  }

  if (isDemo) {
    const store = getDemoStore();
    if (profile.role === "operator" || profile.role === "tournament_operator") {
      const hasMembership = store.tournamentUsers.some(
        (m) => m.tournament_id === id && m.user_id === profile.id && m.role === profile.role,
      );
      if (!hasMembership) redirect("/unauthorized");
    }
    const found = store.tournaments.find((t) => t.id === id);
    if (!found) notFound();
    return { profile, supabase: null, tournament: found as TournamentRecord, isDemo: true as const };
  }

  const supabase = await createClient();
  if (profile.role === "operator" || profile.role === "tournament_operator") {
    const { data: membership, error: membershipError } = await supabase
      .from("tournament_users")
      .select("tournament_id")
      .eq("tournament_id", id)
      .eq("user_id", profile.id)
      .eq("role", profile.role)
      .maybeSingle();

    if (membershipError) {
      console.error("Tournament membership check failed:", membershipError.code, membershipError.message);
      redirect("/unauthorized");
    }
    if (!membership) redirect("/unauthorized");
  }

  const { data, error } = await supabase
    .from("tournaments")
    .select("id, name, slug, location, start_date, end_date, status, created_at")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    console.error("Tournament detail lookup failed:", error.code, error.message);
    redirect("/unauthorized");
  }
  if (!data) notFound();

  return { profile, supabase, tournament: data as TournamentRecord, isDemo: false as const };
}

// Reuse authorization and the tournament lookup between a shared layout and its page.
export const getTournamentAccess = cache(requireTournamentAccess);
