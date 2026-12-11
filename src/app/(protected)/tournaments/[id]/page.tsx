import { Suspense } from "react";
import { io } from "next/cache";
import Link from "next/link";
import { getTournamentAccess } from "@/lib/auth/tournaments";
import { getDemoStore } from "@/lib/demo/store";
import { TournamentStatusForm } from "@/components/tournament-section-forms";
import { TournamentDeleteButton } from "@/components/tournament-delete-button";

export const instant = false;

export default function TournamentDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<div className="workspace-loading" role="status">Memuat data turnamen…</div>}>
      <TournamentDetailContent params={params} />
    </Suspense>
  );
}

async function TournamentDetailContent({ params }: { params: Promise<{ id: string }> }) {
  await io();
  const { id } = await params;
  const { profile, tournament, isDemo, supabase } = await getTournamentAccess(id);
  const isSuperAdmin = profile.role === "super_admin";

  let counts = { players: 0, teams: 0, courts: 0, matches: 0 };
  let recentLogs: { id: string; actor_role: string; action: string; detail: string; created_at: string }[] = [];

  if (isDemo) {
    const store = getDemoStore();
    counts = {
      players: store.players.filter((p) => p.tournament_id === id).length,
      teams: store.teams.filter((t) => t.tournament_id === id).length,
      courts: store.courts.filter((c) => c.tournament_id === id).length,
      matches: store.matches.filter((m) => m.tournament_id === id).length,
    };
    recentLogs = store.auditLogs.filter((l) => l.tournament_id === id).slice(0, 5);
  } else if (supabase) {
    const [p, t, c, m] = await Promise.all([
      supabase.from("players").select("id", { count: "exact", head: true }).eq("tournament_id", id),
      supabase.from("teams").select("id", { count: "exact", head: true }).eq("tournament_id", id),
      supabase.from("courts").select("id", { count: "exact", head: true }).eq("tournament_id", id),
      supabase.from("matches").select("id", { count: "exact", head: true }).eq("tournament_id", id),
    ]);
    counts = {
      players: p.count ?? 0,
      teams: t.count ?? 0,
      courts: c.count ?? 0,
      matches: m.count ?? 0,
    };
  }

  return (
    <>
      <div className="workspace-section-heading">
        <div>
          <span className="section-overline">EVENT INFORMATION</span>
          <h2>Overview</h2>
        </div>
        <div className="record-actions">
          <TournamentStatusForm tournamentId={tournament.id} currentStatus={tournament.status} />
          {isSuperAdmin && (
            <TournamentDeleteButton
              tournamentId={tournament.id}
              tournamentName={tournament.name}
              redirectTo="/tournaments"
              detail
            />
          )}
        </div>
      </div>
      <div className="detail-grid">
        <article className="detail-field"><span>Tournament name</span><b>{tournament.name}</b></article>
        <article className="detail-field">
          <span>Event date</span>
          <b>
            {tournament.start_date
              ? new Date(`${tournament.start_date}T12:00:00Z`).toLocaleDateString("id-ID", {
                  dateStyle: "long",
                  timeZone: "UTC",
                })
              : "Not set"}
          </b>
        </article>
        <article className="detail-field">
          <span>End date</span>
          <b>
            {tournament.end_date
              ? new Date(`${tournament.end_date}T12:00:00Z`).toLocaleDateString("id-ID", {
                  dateStyle: "long",
                  timeZone: "UTC",
                })
              : "Not set"}
          </b>
        </article>
        <article className="detail-field"><span>Venue / location</span><b>{tournament.location || "Not set"}</b></article>
        <article className="detail-field"><span>Status</span><b className="detail-status">{tournament.status}</b></article>
        <article className="detail-field"><span>Slug</span><b className="detail-code">{tournament.slug}</b></article>
      </div>

      <div className="overview-stats-grid">
        <Link href={`/tournaments/${tournament.id}/players`} className="stat-mini-card">
          <span>PLAYERS</span>
          <b>{counts.players}</b>
        </Link>
        <Link href={`/tournaments/${tournament.id}/teams`} className="stat-mini-card">
          <span>TEAMS</span>
          <b>{counts.teams}</b>
        </Link>
        <Link href={`/tournaments/${tournament.id}/courts`} className="stat-mini-card">
          <span>COURTS</span>
          <b>{counts.courts}</b>
        </Link>
        <Link href={`/tournaments/${tournament.id}/matches`} className="stat-mini-card">
          <span>MATCHES</span>
          <b>{counts.matches}</b>
        </Link>
      </div>

      <div className="detail-subsections">
        <Link href={`/tournaments/${tournament.id}/players`}>Manage players <span>→</span></Link>
        <Link href={`/tournaments/${tournament.id}/teams`}>Manage teams <span>→</span></Link>
        <Link href={`/tournaments/${tournament.id}/matches`}>Matches & scoring <span>→</span></Link>
        <Link href={`/tournaments/${tournament.id}/courts`}>Manage courts <span>→</span></Link>
        <Link href={`/tournaments/${tournament.id}/standings-bracket`}>Standings & bracket <span>→</span></Link>
      </div>

      {recentLogs.length > 0 && (
        <div className="audit-panel">
          <span className="section-overline">RECENT ACTIVITY LOG</span>
          <div className="workspace-record-list">
            {recentLogs.map((log) => (
              <article className="workspace-record" key={log.id}>
                <b>{log.detail}</b>
                <span>{log.action} · {log.actor_role.replaceAll("_", " ")}</span>
              </article>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
