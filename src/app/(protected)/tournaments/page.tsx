import { requirePageSession } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";
import { getDemoStore } from "@/lib/demo/store";
import { PageHeading } from "@/components/app-shell";
import { TournamentManager } from "@/components/tournament-manager";

export const instant = false;

type Tournament = {
  id: string;
  name: string;
  slug: string;
  location: string | null;
  start_date: string | null;
  end_date: string | null;
  status: string;
  created_at: string;
};

export default async function TournamentsPage() {
  const { profile, isDemo } = await requirePageSession("tournaments");
  let tournaments: Tournament[] = [];
  let errorMessage: string | null = null;

  if (isDemo) {
    const store = getDemoStore();
    if (profile.role === "super_admin") {
      tournaments = store.tournaments;
    } else {
      const assignedIds = new Set(
        store.tournamentUsers
          .filter((m) => m.user_id === profile.id && m.role === profile.role)
          .map((m) => m.tournament_id),
      );
      tournaments = store.tournaments.filter((t) => assignedIds.has(t.id));
    }
  } else {
    const supabase = await createClient();
    if (profile.role === "super_admin") {
      const { data, error } = await supabase
        .from("tournaments")
        .select("id, name, slug, location, start_date, end_date, status, created_at")
        .order("created_at", { ascending: false });
      if (error) errorMessage = error.message;
      tournaments = (data ?? []) as Tournament[];
    } else {
      const { data: memberships, error: membershipError } = await supabase
        .from("tournament_users")
        .select("tournament_id")
        .eq("user_id", profile.id)
        .eq("role", profile.role);
      if (membershipError) errorMessage = membershipError.message;

      const ids = [...new Set((memberships ?? []).map((membership) => membership.tournament_id as string))];
      if (!errorMessage && ids.length > 0) {
        const { data, error } = await supabase
          .from("tournaments")
          .select("id, name, slug, location, start_date, end_date, status, created_at")
          .in("id", ids)
          .order("created_at", { ascending: false });
        if (error) errorMessage = error.message;
        tournaments = (data ?? []) as Tournament[];
      }
    }
  }

  if (errorMessage) console.error("Tournament list lookup failed:", errorMessage);

  return (
    <>
      <PageHeading
        eyebrow="EVENT MANAGEMENT"
        title="Tournaments"
        description="Create and manage tournament events, formats, and registrations."
      />
      {errorMessage ? (
        <div className="notice tournament-load-error" role="alert">
          <span>!</span>
          <p>
            Daftar turnamen tidak dapat dimuat karena akses database atau kebijakan RLS. Periksa izin SELECT untuk profil ini.
          </p>
        </div>
      ) : (
        <TournamentManager tournaments={tournaments} canCreate={profile.role === "super_admin"} />
      )}
    </>
  );
}
