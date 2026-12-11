import Link from "next/link";
import { Suspense } from "react";
import { io } from "next/cache";
import { requirePageSession } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";
import { getDemoStore } from "@/lib/demo/store";
import { createInitialScoreState, formatPointDisplay, formatSetsSummary, type MatchScoreState } from "@/lib/padel/scoring";
import { PageHeading } from "@/components/app-shell";
import { DashboardLiveSync } from "@/components/dashboard-live-sync";

export const instant = false;

export default function DashboardPage() {
  return (
    <Suspense fallback={<div className="workspace-loading" role="status">Memuat dashboard…</div>}>
      <DashboardContent />
    </Suspense>
  );
}

async function DashboardContent() {
  await io();
  const { profile, isDemo } = await requirePageSession("dashboard");

  let tournamentCount = 0;
  let activeCourtCount = 0;
  let unassignedCourtCount = 0;
  let liveTournamentId: string | null = null;
  let myMatches: {
    id: string;
    tournamentId: string;
    tournamentName: string;
    courtLabel: string;
    roundName: string;
    status: string;
    teamA: string;
    teamB: string;
    setsText: string;
    pointsText: string;
  }[] = [];

  if (isDemo) {
    const store = getDemoStore();
    const tMap = new Map(store.tournaments.map((t) => [t.id, t.name]));
    const cMap = new Map(store.courts.map((c) => [c.id, c.court_name ?? `Court ${c.court_number}`]));
    liveTournamentId = store.tournaments.find((t) => t.status === "live")?.id ?? store.tournaments[0]?.id ?? null;

    if (profile.role === "referee") {
      const myCourtIds = new Set(
        store.courts.filter((c) => c.assigned_referee === profile.id).map((c) => c.id),
      );
      activeCourtCount = myCourtIds.size;
      tournamentCount = new Set(
        store.courts.filter((c) => c.assigned_referee === profile.id).map((c) => c.tournament_id),
      ).size;

      myMatches = store.matches
        .filter((m) => m.court_id && myCourtIds.has(m.court_id))
        .map((m) => {
          const pts = formatPointDisplay(m.score);
          return {
            id: m.id,
            tournamentId: m.tournament_id,
            tournamentName: tMap.get(m.tournament_id) ?? "Tournament",
            courtLabel: (m.court_id && cMap.get(m.court_id)) || "Court",
            roundName: `${m.round_name ?? "Match"} #${m.match_number ?? "-"}`,
            status: m.status,
            teamA: m.team_a_name,
            teamB: m.team_b_name,
            setsText: formatSetsSummary(m.score),
            pointsText: `${pts.a} - ${pts.b}`,
          };
        });
    } else {
      const accessibleTournaments =
        profile.role === "operator" || profile.role === "tournament_operator"
          ? store.tournaments.filter((t) =>
              store.tournamentUsers.some(
                (m) => m.tournament_id === t.id && m.user_id === profile.id && m.role === profile.role,
              ),
            )
          : store.tournaments;
      const accessibleIds = new Set(accessibleTournaments.map((t) => t.id));
      const relevantCourts = store.courts.filter((c) => accessibleIds.has(c.tournament_id));

      tournamentCount = accessibleTournaments.length;
      activeCourtCount = relevantCourts.filter((c) => c.is_active).length;
      unassignedCourtCount = relevantCourts.filter((c) => c.is_active && !c.assigned_referee).length;

      myMatches = store.matches
        .filter((m) => accessibleIds.has(m.tournament_id) && m.status === "live")
        .map((m) => {
          const pts = formatPointDisplay(m.score);
          return {
            id: m.id,
            tournamentId: m.tournament_id,
            tournamentName: tMap.get(m.tournament_id) ?? "Tournament",
            courtLabel: (m.court_id && cMap.get(m.court_id)) || "Court",
            roundName: `${m.round_name ?? "Match"} #${m.match_number ?? "-"}`,
            status: m.status,
            teamA: m.team_a_name,
            teamB: m.team_b_name,
            setsText: formatSetsSummary(m.score),
            pointsText: `${pts.a} - ${pts.b}`,
          };
        });
    }
  } else {
    const supabase = await createClient();
    const tList: { id: string; name: string; status: string }[] = [];
    const cList: {
      id: string;
      tournament_id: string;
      court_number: number;
      court_name: string | null;
      assigned_referee: string | null;
      is_active: boolean;
    }[] = [];
    const mList: {
      id: string;
      tournament_id: string;
      round_name: string | null;
      match_number: number | null;
      status: string;
      court_id: string | null;
      score_state: MatchScoreState | null;
      team_a: { team_name: string }[] | null;
      team_b: { team_name: string }[] | null;
    }[] = [];

    if (profile.role === "referee") {
      const { data: assignedCourts } = await supabase
        .from("courts")
        .select("id, tournament_id, court_number, court_name, assigned_referee, is_active")
        .eq("assigned_referee", profile.id);
      cList.push(...((assignedCourts ?? []) as typeof cList));
      const courtIds = cList.map((court) => court.id);
      const tournamentIds = [...new Set(cList.map((court) => court.tournament_id))];
      if (courtIds.length) {
        const [tRes, mRes] = await Promise.all([
          supabase.from("tournaments").select("id, name, status").in("id", tournamentIds),
          supabase.from("matches").select("id, tournament_id, round_name, match_number, status, court_id, score_state, team_a:teams!matches_team_a_fkey(team_name), team_b:teams!matches_team_b_fkey(team_name)")
            .in("court_id", courtIds).in("status", ["scheduled", "live", "paused"]),
        ]);
        tList.push(...((tRes.data ?? []) as typeof tList));
        mList.push(...((mRes.data ?? []) as typeof mList));
      }
    } else {
      const [tRes, cRes, mRes] = await Promise.all([
        supabase.from("tournaments").select("id, name, status"),
        supabase.from("courts").select("id, tournament_id, court_number, court_name, assigned_referee, is_active"),
        supabase.from("matches").select("id, tournament_id, round_name, match_number, status, court_id, score_state, team_a:teams!matches_team_a_fkey(team_name), team_b:teams!matches_team_b_fkey(team_name)").eq("status", "live"),
      ]);
      tList.push(...((tRes.data ?? []) as typeof tList));
      cList.push(...((cRes.data ?? []) as typeof cList));
      mList.push(...((mRes.data ?? []) as typeof mList));
    }

    liveTournamentId = tList.find((t) => t.status === "live")?.id ?? tList[0]?.id ?? null;
    const tMap = new Map(tList.map((t) => [t.id, t.name]));
    const cMap = new Map(cList.map((c) => [c.id, c.court_name ?? `Court ${c.court_number}`]));

    if (profile.role === "referee") {
      const myCourtIds = new Set(cList.filter((c) => c.assigned_referee === profile.id).map((c) => c.id));
      activeCourtCount = myCourtIds.size;
      tournamentCount = new Set(cList.filter((c) => c.assigned_referee === profile.id).map((c) => c.tournament_id)).size;
      myMatches = mList
        .filter((m) => m.court_id && myCourtIds.has(m.court_id))
        .map((m) => ({
          id: m.id,
          tournamentId: m.tournament_id,
          tournamentName: tMap.get(m.tournament_id) ?? "Tournament",
          courtLabel: (m.court_id && cMap.get(m.court_id)) || "Court",
          roundName: `${m.round_name ?? "Match"} #${m.match_number ?? "-"}`,
          status: m.status,
          teamA: m.team_a?.[0]?.team_name ?? "Team A",
          teamB: m.team_b?.[0]?.team_name ?? "Team B",
          setsText: formatSetsSummary(m.score_state ?? createInitialScoreState()),
          pointsText: (() => { const p = formatPointDisplay(m.score_state ?? createInitialScoreState()); return `${p.a} - ${p.b}`; })(),
        }));
    } else {
      tournamentCount = tList.length;
      activeCourtCount = cList.filter((c) => c.is_active).length;
      unassignedCourtCount = cList.filter((c) => c.is_active && !c.assigned_referee).length;
      myMatches = mList
        .filter((m) => m.status === "live")
        .map((m) => ({
          id: m.id,
          tournamentId: m.tournament_id,
          tournamentName: tMap.get(m.tournament_id) ?? "Tournament",
          courtLabel: (m.court_id && cMap.get(m.court_id)) || "Court",
          roundName: `${m.round_name ?? "Match"} #${m.match_number ?? "-"}`,
          status: m.status,
          teamA: m.team_a?.[0]?.team_name ?? "Team A",
          teamB: m.team_b?.[0]?.team_name ?? "Team B",
          setsText: formatSetsSummary(m.score_state ?? createInitialScoreState()),
          pointsText: (() => { const p = formatPointDisplay(m.score_state ?? createInitialScoreState()); return `${p.a} - ${p.b}`; })(),
        }));
    }
  }

  if (profile.role === "organizer") {
    return (
      <>
        <PageHeading
          eyebrow="ORGANIZER · VIDEOTRON CONTROL"
          title="Live Display Hub"
          description="Tampilkan papan skor langsung seluruh lapangan ke layar LED Videotron venue secara realtime."
          action={
            <Link
              href={liveTournamentId ? `/live-display?tournament=${liveTournamentId}` : "/live-display"}
              className="primary-button button-link"
            >
              ◉ Buka LED Videotron
            </Link>
          }
        />
        <section className="welcome-panel">
          <div>
            <span className="welcome-kicker">ORGANIZER MODE · DISPLAY ONLY</span>
            <h2>{myMatches.length} pertandingan LIVE siap ditayangkan</h2>
            <p>
              {tournamentCount} turnamen tersedia · {activeCourtCount} lapangan aktif. Seluruh skor dan stopwatch wasit tersinkron otomatis ke Live Display.
            </p>
          </div>
          <span className="court-art" aria-hidden="true"><i /><i /><i /><i /></span>
        </section>

        <div className="setup-grid">
          <Link
            href={liveTournamentId ? `/live-display?tournament=${liveTournamentId}` : "/live-display"}
            className="setup-card"
          >
            <span className="setup-icon amber">◉</span>
            <span>
              <b>Live Display Videotron</b>
              <small>Buka layar penuh multi-court untuk penonton & LED venue</small>
            </span>
            <i>↗</i>
          </Link>
        </div>

        {myMatches.length > 0 && (
          <div className="dashboard-live-section" style={{ marginTop: 22 }}>
            <div className="section-title">
              <div>
                <span className="section-overline">TAYANG SAAT INI</span>
                <h2>Pertandingan yang sedang berlangsung</h2>
              </div>
            </div>
            <div className="setup-grid">
              {myMatches.map((m) => (
                <Link key={m.id} href={`/live-display?tournament=${m.tournamentId}`} className="setup-card live-match-card">
                  <span className="setup-icon lime">◉</span>
                  <span>
                    <b>{m.teamA} vs {m.teamB}</b>
                    <small>{m.courtLabel} · {m.roundName} · Sets: {m.setsText} · Pts: {m.pointsText}</small>
                  </span>
                  <i>↗</i>
                </Link>
              ))}
            </div>
          </div>
        )}
      </>
    );
  }

  if (profile.role === "referee") {
    return (
      <>
        <PageHeading
          eyebrow="REFEREE WORKSPACE"
          title={`Selamat bertugas${profile.displayName ? `, ${profile.displayName}` : ""}`}
          description="Anda hanya melihat pertandingan yang ditugaskan oleh Operator."
          action={
            <Link href="/scoring" className="primary-button button-link">
              ◎ Buka Panel Umpire
            </Link>
          }
        />
        <section className="welcome-panel">
          <div>
            <span className="welcome-kicker">ASSIGNED OFFICIAL</span>
            <h2>{activeCourtCount} lapangan · {myMatches.length} pertandingan ditugaskan</h2>
            <p>Catat poin dan pantau stopwatch durasi pertandingan langsung dari Panel Umpire.</p>
          </div>
          <span className="court-art" aria-hidden="true"><i /><i /><i /><i /></span>
        </section>

        <div className="section-title">
          <div>
            <span className="section-overline">YOUR ASSIGNED MATCHES</span>
            <h2>Pertandingan yang Anda pimpin</h2>
          </div>
        </div>
        {myMatches.length === 0 ? (
          <div className="notice">
            <span>i</span>
            <p>Belum ada pertandingan yang ditugaskan Operator ke lapangan Anda.</p>
          </div>
        ) : (
          <div className="setup-grid">
            {myMatches.map((m) => (
              <Link key={m.id} href="/scoring" className="setup-card live-match-card">
                <span className="setup-icon lime">◎</span>
                <span>
                  <b>{m.teamA} vs {m.teamB}</b>
                  <small>{m.courtLabel} · {m.roundName} · {m.status.toUpperCase()} · Sets: {m.setsText}</small>
                </span>
                <i>↗</i>
              </Link>
            ))}
          </div>
        )}
      </>
    );
  }

  const isOperator = profile.role === "operator" || profile.role === "tournament_operator";

  return (
    <>
      <DashboardLiveSync tournamentId={liveTournamentId} />
      <PageHeading
        eyebrow={isOperator ? "OPERATOR · TOURNAMENT SETTINGS" : "SUPER ADMIN · FULL CONTROL"}
        title="Dashboard"
        description={
          isOperator
            ? "Kelola settingan turnamen, court, pemain, tim, jadwal, dan penugasan wasit per lapangan."
            : "Kendali penuh seluruh turnamen, akun wasit, settingan operasional, dan Branding Studio."
        }
      />
      <section className="welcome-panel">
        <div>
          <span className="welcome-kicker">
            {isDemo ? `DEMO SANDBOX · ${profile.role.replaceAll("_", " ").toUpperCase()}` : "READY WHEN YOU ARE"}
          </span>
          <h2>{isOperator ? "Pusat Settingan Turnamen" : "SEPADEL Command Center"}</h2>
          <p>
            {tournamentCount} turnamen · {activeCourtCount} court aktif · {myMatches.length} pertandingan LIVE
            {unassignedCourtCount > 0 ? ` · ${unassignedCourtCount} court belum ada wasit` : " · semua court memiliki wasit"}.
          </p>
        </div>
        <span className="court-art" aria-hidden="true"><i /><i /><i /><i /></span>
      </section>

      {myMatches.length > 0 && (
        <div className="dashboard-live-section">
          <div className="section-title">
            <div>
              <span className="section-overline">LIVE ON COURT</span>
              <h2>Active matches</h2>
            </div>
          </div>
          <div className="setup-grid">
            {myMatches.map((m) => (
              <Link key={m.id} href={`/tournaments/${m.tournamentId}/matches`} className="setup-card live-match-card">
                <span className="setup-icon lime">◉</span>
                <span>
                  <b>{m.teamA} vs {m.teamB}</b>
                  <small>{m.courtLabel} · {m.roundName} · Sets: {m.setsText} · Pts: {m.pointsText}</small>
                </span>
                <i>↗</i>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="section-title">
        <div>
          <span className="section-overline">WORKSPACE OPERATIONS</span>
          <h2>{isOperator ? "Settingan & Penugasan" : "Start with the essentials"}</h2>
        </div>
      </div>
      <div className="setup-grid">
        <Link href="/tournaments" className="setup-card">
          <span className="setup-icon lime">▦</span>
          <span><b>Tournaments</b><small>Settingan turnamen, pemain, tim, dan jadwal ({tournamentCount})</small></span>
          <i>↗</i>
        </Link>
        <Link href="/courts" className="setup-card">
          <span className="setup-icon blue">▤</span>
          <span><b>Courts & Penugasan Wasit</b><small>Tentukan wasit untuk setiap court ({activeCourtCount} aktif)</small></span>
          <i>↗</i>
        </Link>
        <Link href="/referees" className="setup-card">
          <span className="setup-icon violet">♙</span>
          <span><b>Referees</b><small>{isOperator ? "Lihat daftar wasit & penugasan" : "Buat akun wasit & kelola roster"}</small></span>
          <i>↗</i>
        </Link>
        <Link href="/live-display" className="setup-card">
          <span className="setup-icon amber">◉</span>
          <span><b>Live Display</b><small>Buka layar videotron venue</small></span>
          <i>↗</i>
        </Link>
      </div>
    </>
  );
}
