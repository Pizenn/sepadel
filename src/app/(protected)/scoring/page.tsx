import { requirePageSession } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";
import { getDemoStore } from "@/lib/demo/store";
import { PageHeading } from "@/components/app-shell";
import { MatchScoringConsole, type ScoringMatchItem } from "@/components/match-scoring-console";
import { ProRefereeConsole } from "@/components/pro-referee-console";
import { normalizeScoreState, type MatchScoreState } from "@/lib/padel/scoring";
import { getCategoryScoringRules, matchStageFromRound } from "@/lib/padel/categories";
import { readLiveDisplayMatchIds } from "@/lib/live-display/display-selection";

export const instant = false;

export default async function ScoringPage() {
  const { profile, isDemo } = await requirePageSession("scoring");
  let matches: ScoringMatchItem[] = [];
  let courts: { id: string; tournament_id: string; label: string }[] = [];
  let assignedCourts: { id: string; tournament_id: string; court_number: number; court_name: string; tournament_name: string }[] = [];
  let refereeName = profile.displayName ?? "Referee";

  if (isDemo) {
    const store = getDemoStore();
    const displayMatchIds = new Set(store.tournaments.flatMap((tournament) => {
      try { return readLiveDisplayMatchIds(store.brandingConfigs[tournament.id] ? JSON.parse(store.brandingConfigs[tournament.id]) : null); }
      catch { return []; }
    }));
    if (profile.role === "referee") {
      const refAcc = store.refereeAccounts.find((r) => r.id === profile.id);
      if (refAcc) refereeName = refAcc.full_name;
    }

    const accessibleIds =
      profile.role === "super_admin"
        ? new Set(store.tournaments.map((t) => t.id))
        : new Set(
            store.tournamentUsers
              .filter((m) => m.user_id === profile.id && m.role === profile.role)
              .map((m) => m.tournament_id),
          );

    const tMap = new Map(store.tournaments.map((t) => [t.id, t.name]));
    const courtMap = new Map(store.courts.map((c) => [c.id, c.court_name ?? `Court ${c.court_number}`]));

    const accessibleCourts = store.courts
      .filter((c) => accessibleIds.has(c.tournament_id))
      .sort((a, b) => a.court_number - b.court_number);

    courts = accessibleCourts.map((c) => ({
      id: c.id,
      tournament_id: c.tournament_id,
      label: c.court_name ?? `Court ${c.court_number}`,
    }));

    const myCourts = accessibleCourts.filter((c) => c.assigned_referee === profile.id);
    const matchAssignedCourtIds = new Set(store.matches.filter((match) => match.tournament_id && match.assigned_referee_id === profile.id && match.court_id).map((match) => match.court_id!));
    const refereeCourts = accessibleCourts.filter((court) => myCourts.some((item) => item.id === court.id) || matchAssignedCourtIds.has(court.id));
    assignedCourts = refereeCourts.map((c) => ({
      id: c.id,
      tournament_id: c.tournament_id,
      court_number: c.court_number,
      court_name: c.court_name ?? `Court ${c.court_number}`,
      tournament_name: tMap.get(c.tournament_id) ?? "Tournament",
    }));

    const filteredMatches = store.matches.filter((m) => {
      if (m.status === "cancelled" || m.team_a_name.startsWith("Winner Match #") || m.team_b_name.startsWith("Winner Match #") || m.team_a_name === "BYE" || m.team_b_name === "BYE") return false;
      if (!accessibleIds.has(m.tournament_id)) return false;
      if (profile.role === "referee") {
        const effectiveRefereeId = m.assigned_referee_id ?? store.courts.find((court) => court.id === m.court_id)?.assigned_referee;
        return effectiveRefereeId === profile.id;
      }
      return true;
    });

    matches = filteredMatches
      .sort((a, b) => {
        const order: Record<string, number> = { live: 0, scheduled: 1, completed: 2 };
        return (order[a.status] ?? 3) - (order[b.status] ?? 3);
      })
      .map((m) => {
        const rules = getCategoryScoringRules(m.category ?? null, matchStageFromRound(m.round_name));
        return ({
        id: m.id,
        tournament_id: m.tournament_id,
        tournament_name: tMap.get(m.tournament_id),
        round_name: m.round_name,
        match_number: m.match_number,
        stage: m.stage ?? null,
        bracket_round_index: m.bracket_round_index ?? null,
        status: m.status,
        court_id: m.court_id,
        court_label: (m.court_id && courtMap.get(m.court_id)) || "Belum ada court",
        referee_label: (m.referee_name_at_start && m.status !== "scheduled" ? m.referee_name_at_start : null)
          ?? (m.assigned_referee_id ? store.refereeAccounts.find((referee) => referee.id === m.assigned_referee_id)?.full_name ?? null : null)
          ?? (m.court_id ? (() => { const court = accessibleCourts.find((item) => item.id === m.court_id); return court?.assigned_referee ? store.refereeAccounts.find((referee) => referee.id === court.assigned_referee)?.full_name ?? null : null; })() : null),
        assigned_referee_id: m.assigned_referee_id ?? null,
        court_order: m.court_order ?? m.match_number ?? 1,
        display_selected: displayMatchIds.has(m.id),
        category: m.category ?? null,
        group_name: m.group_name ?? null,
        schedule_note: m.schedule_note ?? null,
        participants_ready: [m.team_a_name, m.team_b_name].every((name) => Boolean(name && name !== "BYE" && name !== "Menunggu peserta" && !name.startsWith("Winner Match #"))),
        scheduled_at: m.scheduled_at ?? null,
        team_a_name: m.team_a_name,
        team_b_name: m.team_b_name,
        winner_team: m.winner_team,
        score: normalizeScoreState(m.score, rules),
        timing: m.timing,
        finished_at: m.timing.endedAtMs ? new Date(m.timing.endedAtMs).toISOString() : null,
      });
      });
  } else {
    const supabase = await createClient();
    const [{ data: tData }, { data: cData }, { data: mData }, { data: brandingRows }] = await Promise.all([
      supabase.from("tournaments").select("id, name"),
      supabase
        .from("courts")
        .select("id, tournament_id, court_number, court_name, assigned_referee, is_active")
        .order("court_number", { ascending: true }),
      supabase
        .from("matches")
        .select("id, tournament_id, round_name, match_number, stage, status, court_id, assigned_referee_id, court_order, group_name, referee_id_at_start, referee_name_at_start, winner_team, scheduled_at, score_state, scoring_mode, sets_to_win, started_at, finished_at, timer_accumulated_ms, bracket_round_index, team_a:teams!matches_team_a_fkey(team_name, category, player_a_id, player_b_id), team_b:teams!matches_team_b_fkey(team_name, category, player_a_id, player_b_id)")
        .not("team_a", "is", null)
        .not("team_b", "is", null)
        .neq("status", "cancelled")
        .order("match_number", { ascending: true }),
      supabase.from("event_branding").select("tournament_id, config"),
    ]);
    const displayMatchIds = new Set((brandingRows ?? []).flatMap((row) => readLiveDisplayMatchIds(row.config)));

    const tMap = new Map((tData ?? []).map((t) => [String(t.id), String(t.name)]));
    const cList = (cData ?? []) as {
      id: string;
      tournament_id: string;
      court_number: number;
      court_name: string | null;
      assigned_referee: string | null;
      is_active: boolean;
    }[];
    const cMap = new Map(
      cList.map((c) => [c.id, c.court_name ? String(c.court_name) : `Court ${c.court_number}`]),
    );
    const myCourts = cList.filter((c) => c.assigned_referee === profile.id);
    assignedCourts = myCourts.map((c) => ({
      id: c.id,
      tournament_id: c.tournament_id,
      court_number: c.court_number,
      court_name: c.court_name ? String(c.court_name) : `Court ${c.court_number}`,
      tournament_name: tMap.get(c.tournament_id) ?? "Tournament",
    }));
    const assignedCourtIds = new Set(myCourts.map((c) => c.id));
    const rawMatches = (mData ?? []) as {
      id: string; tournament_id: string; round_name: string | null; match_number: number | null; stage: string | null; status: string; court_id: string | null;
      assigned_referee_id: string | null; court_order: number; referee_id_at_start: string | null; referee_name_at_start: string | null;
      group_name: string | null;
      winner_team: string | null; scheduled_at: string | null; score_state: MatchScoreState | null; scoring_mode: "golden_point" | "advantage";
      sets_to_win: 1 | 2; started_at: string | null; finished_at: string | null; timer_accumulated_ms: number | null; bracket_round_index: number | null;
      team_a: { team_name: string; category: string | null; player_a_id: string | null; player_b_id: string | null }[] | { team_name: string; category: string | null; player_a_id: string | null; player_b_id: string | null } | null;
      team_b: { team_name: string; category: string | null; player_a_id: string | null; player_b_id: string | null }[] | { team_name: string; category: string | null; player_a_id: string | null; player_b_id: string | null } | null;
    }[];
    const refereeCourtIds = new Set([...assignedCourtIds, ...rawMatches.filter((match) => match.assigned_referee_id === profile.id && match.court_id).map((match) => match.court_id!)]);
    assignedCourts = cList.filter((court) => refereeCourtIds.has(court.id)).map((c) => ({
      id: c.id,
      tournament_id: c.tournament_id,
      court_number: c.court_number,
      court_name: c.court_name ? String(c.court_name) : `Court ${c.court_number}`,
      tournament_name: tMap.get(String(c.tournament_id)) ?? "Tournament",
    }));
    const courtRefereeIds = [...new Set([
      ...cList.map((court) => court.assigned_referee),
      ...rawMatches.map((match) => match.assigned_referee_id),
    ].filter((value): value is string => Boolean(value)))];
    const refereeProfiles = courtRefereeIds.length
      ? await supabase.from("profiles").select("id, full_name").in("id", courtRefereeIds)
      : { data: [], error: null };
    const courtRefereeMap = new Map((refereeProfiles.data ?? []).map((referee) => [String(referee.id), String(referee.full_name ?? "Wasit")]));

    courts = cList.map((c) => ({
      id: c.id,
      tournament_id: c.tournament_id,
      label: c.court_name ? String(c.court_name) : `Court ${c.court_number}`,
    }));


    const getJoinedTeam = <T,>(relation: T[] | T | null): T | null =>
      (Array.isArray(relation) ? relation[0] : relation) ?? null;

    matches = rawMatches
      .filter((m) => (profile.role === "referee"
        ? (m.assigned_referee_id ?? (m.court_id ? cList.find((court) => court.id === m.court_id)?.assigned_referee : null)) === profile.id
        : true))
      .map((m) => {
        const teamA = getJoinedTeam(m.team_a);
        const teamB = getJoinedTeam(m.team_b);
        const category = teamA?.category ?? teamB?.category ?? null;
        const rules = getCategoryScoringRules(category, matchStageFromRound(m.round_name));
        return {
        id: String(m.id),
        tournament_id: String(m.tournament_id),
        tournament_name: tMap.get(String(m.tournament_id)),
        round_name: m.round_name ? String(m.round_name) : null,
        match_number: m.match_number ? Number(m.match_number) : null,
        stage: m.stage,
        bracket_round_index: m.bracket_round_index,
        status: String(m.status ?? "scheduled"),
        court_id: m.court_id ? String(m.court_id) : null,
        court_label: (m.court_id && cMap.get(String(m.court_id))) || "Belum ada court",
        referee_label: (m.referee_name_at_start && m.status !== "scheduled" ? m.referee_name_at_start : null)
          ?? (m.assigned_referee_id ? courtRefereeMap.get(m.assigned_referee_id) : null)
          ?? (m.court_id ? courtRefereeMap.get(cList.find((court) => court.id === m.court_id)?.assigned_referee ?? "") ?? null : null),
        assigned_referee_id: m.assigned_referee_id,
        court_order: m.court_order,
        display_selected: displayMatchIds.has(String(m.id)),
        scheduled_at: m.scheduled_at ? String(m.scheduled_at) : null,
        schedule_note: null,
        category,
        group_name: m.group_name,
        participant_format: teamA?.player_a_id && !teamA.player_b_id ? "solo" : "team",
        team_a_name: teamA?.team_name ?? "Team A",
        team_b_name: teamB?.team_name ?? "Team B",
        winner_team: m.winner_team ? String(m.winner_team)
          : m.score_state?.winner === "A" ? teamA?.team_name ?? null
            : m.score_state?.winner === "B" ? teamB?.team_name ?? null
              : null,
        score: normalizeScoreState(m.score_state, { ...rules, scoringMode: m.scoring_mode === "advantage" ? "advantage" : rules.scoringMode }),
        finished_at: m.finished_at ? String(m.finished_at) : null,
        timing: m.status === "completed" || m.started_at || m.timer_accumulated_ms ? {
          startedAtMs: m.status === "live" && m.started_at ? Date.parse(m.started_at) : null,
          accumulatedMs: Number(m.timer_accumulated_ms ?? 0) + (m.status === "completed" && m.started_at && m.finished_at
            ? Math.max(0, Date.parse(m.finished_at) - Date.parse(m.started_at))
            : 0),
          isRunning: m.status === "live" && Boolean(m.started_at) && !m.finished_at,
          endedAtMs: m.finished_at ? Date.parse(m.finished_at) : null,
        } : null,
      };
      });
  }

  if (profile.role === "referee") {
    return (
      <>
        <PageHeading
          eyebrow="COURT UMPIRE CONSOLE"
          title={`Panel Wasit · ${refereeName}`}
          description="Fokus pada pertandingan yang ditugaskan Operator untuk Anda. Catat skor dan pantau durasi pertandingan secara langsung ke LED Videotron."
        />
        <ProRefereeConsole
          refereeName={refereeName}
          assignedCourts={assignedCourts}
          matches={matches}
          isDemo={isDemo}
        />
      </>
    );
  }

  return (
    <>
      <PageHeading
        eyebrow="LIVE SCOREKEEPER"
        title="Scoring Console"
        description="Input poin langsung di lapangan (0 / 15 / 30 / 40 / Golden Point / Deuce) dan perbarui Live Display secara otomatis."
      />
      <MatchScoringConsole
        matches={matches}
        courts={courts}
        isDemo={isDemo}
        canAssignCourt={true}
        canDeleteMatch={true}
      />
    </>
  );
}
