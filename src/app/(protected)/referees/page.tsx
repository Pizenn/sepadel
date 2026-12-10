import Link from "next/link";
import { requirePageSession } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";
import { getDemoStore } from "@/lib/demo/store";
import { deleteRefereeAccountAction, deleteTournamentRefereeAction } from "@/app/actions/tournaments";
import { CreateRefereeAccountForm } from "@/components/tournament-section-forms";
import { EmptyState, PageHeading } from "@/components/app-shell";

export const instant = false;

type RefereeAssignmentView = {
  user_id: string;
  tournament_id: string;
  tournament_name: string;
  display_name: string;
  court_names: string[];
};

export default async function RefereesPage() {
  const { profile, isDemo } = await requirePageSession("referees");
  const isSuperAdmin = profile.role === "super_admin";

  let tournamentsList: { id: string; name: string }[] = [];
  let assignments: RefereeAssignmentView[] = [];
  let demoAccounts: {
    id: string;
    full_name: string;
    email: string;
    password: string;
    court_names: string[];
  }[] = [];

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
    tournamentsList = accessibleTournaments.map((t) => ({ id: t.id, name: t.name }));
    const tMap = new Map(accessibleTournaments.map((t) => [t.id, t.name]));

    demoAccounts = store.refereeAccounts.map((acc) => ({
      id: acc.id,
      full_name: acc.full_name,
      email: acc.email,
      password: acc.password,
      court_names: store.courts
        .filter((c) => c.assigned_referee === acc.id)
        .map((c) => `${tMap.get(c.tournament_id) ?? ""} (${c.court_name ?? `Court ${c.court_number}`})`),
    }));

    assignments = store.tournamentUsers
      .filter((u) => u.role === "referee" && tMap.has(u.tournament_id))
      .map((u) => {
        const assignedCourts = store.courts
          .filter((c) => c.tournament_id === u.tournament_id && c.assigned_referee === u.user_id)
          .map((c) => c.court_name ?? `Court ${c.court_number}`);
        return {
          user_id: u.user_id,
          tournament_id: u.tournament_id,
          tournament_name: tMap.get(u.tournament_id) ?? "Tournament",
          display_name: u.display_name,
          court_names: assignedCourts,
        };
      });
  } else {
    const supabase = await createClient();
    const { data: tournamentsData } = await supabase.from("tournaments").select("id, name");
    tournamentsList = ((tournamentsData ?? []) as { id: string; name: string }[]);
    const tMap = new Map(tournamentsList.map((t) => [t.id, t.name]));

    const [{ data: refsData }, { data: courtsData }] = await Promise.all([
      supabase.from("tournament_users").select("user_id, tournament_id, role").eq("role", "referee"),
      supabase.from("courts").select("tournament_id, court_number, court_name, assigned_referee"),
    ]);

    assignments = (refsData ?? [])
      .filter((r) => tMap.has(String(r.tournament_id)))
      .map((r) => {
        const assignedCourts = (courtsData ?? [])
          .filter(
            (c) =>
              c.tournament_id === r.tournament_id &&
              c.assigned_referee &&
              c.assigned_referee === r.user_id,
          )
          .map((c) => (c.court_name ? String(c.court_name) : `Court ${c.court_number}`));
        return {
          user_id: String(r.user_id),
          tournament_id: String(r.tournament_id),
          tournament_name: tMap.get(String(r.tournament_id)) ?? "Tournament",
          display_name: `Referee ${String(r.user_id).slice(0, 8)}…`,
          court_names: assignedCourts,
        };
      });
  }

  const firstTournamentId = tournamentsList[0]?.id ?? null;

  return (
    <>
      <PageHeading
        eyebrow="OFFICIALS & STAFF"
        title="Referees"
        description="Buat akun wasit (nama & password), kelola daftar wasit, dan tinjau penugasan lapangan."
        action={
          firstTournamentId ? (
            <Link className="primary-button button-link" href={`/tournaments/${firstTournamentId}/referees`}>
              ＋ Tugaskan ke Turnamen
            </Link>
          ) : null
        }
      />

      {isSuperAdmin && <CreateRefereeAccountForm tournaments={tournamentsList} defaultTournamentId={firstTournamentId ?? undefined} />}

      {isDemo && (
        <section className="referee-accounts-section">
          <div className="section-title">
            <div>
              <span className="section-overline">AKUN LOGIN WASIT ({demoAccounts.length})</span>
              <h2>Daftar Akun & Kredensial Wasit</h2>
            </div>
          </div>
          {demoAccounts.length === 0 ? (
            <EmptyState
              icon="♙"
              title="Belum ada akun wasit"
              description="Gunakan form di atas untuk membuat akun login wasit baru."
            />
          ) : (
            <div className="workspace-record-list">
              {demoAccounts.map((acc) => (
                <article className="workspace-record" key={acc.id}>
                  <div>
                    <b>{acc.full_name}</b>
                    <small className="record-sub">
                      Login: <code>{acc.email}</code> · Password: <code>{acc.password}</code>
                      {acc.court_names.length > 0 ? ` · Bertugas di ${acc.court_names.join(", ")}` : ""}
                    </small>
                  </div>
                  {isSuperAdmin && (
                    <div className="record-actions">
                      <form action={deleteRefereeAccountAction}>
                        <input type="hidden" name="user_id" value={acc.id} />
                        <button type="submit" className="mini-danger-btn">
                          Hapus Akun
                        </button>
                      </form>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="section-title" style={{ marginTop: 22 }}>
        <div>
          <span className="section-overline">TOURNAMENT ASSIGNMENTS</span>
          <h2>Penugasan Wasit per Turnamen</h2>
        </div>
      </div>

      {assignments.length === 0 ? (
        <EmptyState
          icon="♙"
          title="No referees assigned"
          description="Tugaskan wasit di halaman Referees turnamen, lalu tetapkan lapangan untuk masing-masing wasit."
        />
      ) : (
        <div className="workspace-record-list">
          {assignments.map((ref, idx) => (
            <article className="workspace-record" key={`${ref.tournament_id}-${ref.user_id}-${idx}`}>
              <div>
                <b>{ref.display_name}</b>
                <small className="record-sub">
                  {ref.tournament_name} ·{" "}
                  {ref.court_names.length > 0 ? `Court: ${ref.court_names.join(", ")}` : "Belum ditugaskan ke court"}
                </small>
              </div>
              <div className="record-actions">
                <Link className="mini-btn" href={`/tournaments/${ref.tournament_id}/referees`}>
                  Kelola
                </Link>
                {isSuperAdmin && (
                  <form action={deleteTournamentRefereeAction}>
                    <input type="hidden" name="tournament_id" value={ref.tournament_id} />
                    <input type="hidden" name="user_id" value={ref.user_id} />
                    <button type="submit" className="mini-danger-btn">
                      Hapus
                    </button>
                  </form>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
