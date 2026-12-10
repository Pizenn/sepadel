import Link from "next/link";
import { requirePageSession } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";
import { getDemoStore } from "@/lib/demo/store";
import { AssignCourtRefereeForm } from "@/components/tournament-section-forms";
import {
  deleteCourtAction,
  toggleCourtActiveAction,
} from "@/app/actions/tournaments";
import { EmptyState, PageHeading } from "@/components/app-shell";

export const instant = false;

type CourtView = {
  id: string;
  tournament_id: string;
  tournament_name: string;
  court_number: number;
  court_name: string | null;
  assigned_referee: string | null;
  referee_name: string | null;
  is_active: boolean;
  refereeOptions: { user_id: string; label: string }[];
};

export default async function CourtsPage() {
  const { profile, isDemo } = await requirePageSession("courts");
  let courts: CourtView[] = [];
  let firstTournamentId: string | null = null;

  if (isDemo) {
    const store = getDemoStore();
    const accessibleTournaments =
      profile.role === "super_admin"
        ? store.tournaments
        : store.tournaments.filter((t) =>
            store.tournamentUsers.some(
              (m) => m.tournament_id === t.id && m.user_id === profile.id && m.role === profile.role,
            ),
          );
    const tMap = new Map(accessibleTournaments.map((t) => [t.id, t.name]));
    const refMap = new Map(store.refereeAccounts.map((r) => [r.id, r.full_name]));
    firstTournamentId = accessibleTournaments[0]?.id ?? null;

    courts = store.courts
      .filter((c) => tMap.has(c.tournament_id))
      .sort((a, b) => a.court_number - b.court_number)
      .map((c) => {
        const tRefs = store.tournamentUsers
          .filter((u) => u.tournament_id === c.tournament_id && u.role === "referee")
          .map((u) => ({ user_id: u.user_id, label: u.display_name }));
        return {
          ...c,
          tournament_name: tMap.get(c.tournament_id) ?? "Tournament",
          referee_name: c.assigned_referee ? (refMap.get(c.assigned_referee) ?? "Assigned") : null,
          refereeOptions: tRefs,
        };
      });
  } else {
    const supabase = await createClient();
    const { data: tournamentsData } = await supabase.from("tournaments").select("id, name");
    const tMap = new Map((tournamentsData ?? []).map((t) => [t.id as string, t.name as string]));
    firstTournamentId = (tournamentsData?.[0]?.id as string) ?? null;

    const [{ data: courtsData }, { data: refsData }] = await Promise.all([
      supabase
        .from("courts")
        .select("id, tournament_id, court_number, court_name, assigned_referee, is_active")
        .order("court_number", { ascending: true }),
      supabase.from("tournament_users").select("tournament_id, user_id, role").eq("role", "referee"),
    ]);

    courts = (courtsData ?? [])
      .filter((c) => tMap.has(c.tournament_id as string))
      .map((c) => {
        const tRefs = (refsData ?? [])
          .filter((r) => r.tournament_id === c.tournament_id)
          .map((r) => ({ user_id: String(r.user_id), label: `Referee ${String(r.user_id).slice(0, 8)}…` }));
        return {
          id: String(c.id),
          tournament_id: String(c.tournament_id),
          tournament_name: tMap.get(String(c.tournament_id)) ?? "Tournament",
          court_number: Number(c.court_number),
          court_name: c.court_name ? String(c.court_name) : null,
          assigned_referee: c.assigned_referee ? String(c.assigned_referee) : null,
          referee_name: c.assigned_referee ? "Assigned" : null,
          is_active: Boolean(c.is_active),
          refereeOptions: tRefs,
        };
      });
  }

  return (
    <>
      <PageHeading
        eyebrow="OPERATOR · VENUE & COURT ASSIGNMENT"
        title="Courts & Penugasan Wasit"
        description="Operator dapat mengatur lapangan aktif serta menentukan wasit untuk setiap court."
        action={
          firstTournamentId ? (
            <Link className="primary-button button-link" href={`/tournaments/${firstTournamentId}/courts`}>
              ＋ Tambah / Kelola Court
            </Link>
          ) : null
        }
      />
      <div className="capacity-card">
        <span className="capacity-icon">▤</span>
        <div>
          <b>Penentuan wasit per lapangan</b>
          <p>
            Pilih wasit pada dropdown setiap court di bawah ini agar wasit tersebut dapat memimpin dan mencatat skor pertandingan di lapangan terkait.
          </p>
        </div>
      </div>

      {courts.length === 0 ? (
        <EmptyState
          icon="▤"
          title="No courts configured"
          description="Pilih turnamen lalu tambahkan court untuk melihat ketersediaan dan penugasan wasit."
          action={
            <Link className="primary-button button-link" href="/tournaments">
              Buka Tournaments
            </Link>
          }
        />
      ) : (
        <div className="workspace-record-list">
          {courts.map((c) => (
            <article className="workspace-record" key={c.id}>
              <div>
                <b>{c.court_name ?? `Court ${c.court_number}`}</b>
                <small className="record-sub">
                  {c.tournament_name} · Court #{c.court_number} · Wasit saat ini:{" "}
                  {c.referee_name ?? "Belum ditentukan"}
                </small>
                <Link className="record-sub court-tournament-link" href={`/tournaments/${c.tournament_id}/courts`}>
                  Buka Courts turnamen ini →
                </Link>
              </div>
              <div className="record-actions">
                <AssignCourtRefereeForm
                  tournamentId={c.tournament_id}
                  courtId={c.id}
                  courtLabel={c.court_name ?? `Court ${c.court_number}`}
                  assignedRefereeId={c.assigned_referee}
                  referees={c.refereeOptions}
                />
                <form action={toggleCourtActiveAction}>
                  <input type="hidden" name="tournament_id" value={c.tournament_id} />
                  <input type="hidden" name="court_id" value={c.id} />
                  <input type="hidden" name="is_active" value={String(!c.is_active)} />
                  <button type="submit" className={`mini-btn ${c.is_active ? "active" : ""}`}>
                    {c.is_active ? "Active ✓" : "Inactive"}
                  </button>
                </form>
                <form action={deleteCourtAction}>
                  <input type="hidden" name="tournament_id" value={c.tournament_id} />
                  <input type="hidden" name="court_id" value={c.id} />
                  <button type="submit" className="mini-danger-btn">
                    Hapus
                  </button>
                </form>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
