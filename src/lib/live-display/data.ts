import "server-only";
import { cookies } from "next/headers";
import { DEMO_ROLE_COOKIE, hasSupabaseConfig, isDemoModeEnabled, isValidAppRole } from "@/lib/demo/config";
import { getDemoStore, type MatchTiming } from "@/lib/demo/store";
import { buildBracketNodeMatches, type BracketNodeMatch } from "@/lib/padel/bracket";
import { readLiveDisplayMatchIds, readLiveDisplayView } from "@/lib/live-display/display-selection";
import { createInitialScoreState, formatPointDisplay, formatSetsSummary, normalizeScoreState, type MatchScoreState } from "@/lib/padel/scoring";
import { getCategoryScoringRules, getMatchRuleConfig, matchStageFromRound } from "@/lib/padel/categories";
import { createClient } from "@/lib/supabase/server";

export type LiveCourtCardData = {
  courtId: string;
  courtNumber: number;
  courtName: string;
  isActive: boolean;
  matchStatus: string;
  scheduledAt: string | null;
  roundName: string | null;
  category: string | null;
  teamA: string;
  teamB: string;
  sets: { a: number; b: number }[];
  setsToWin: 1 | 2;
  currentGames: { a: number; b: number } | null;
  pointsA: string;
  pointsB: string;
  serving: "A" | "B" | null;
  winnerName: string | null;
  ruleLabel: string;
  scoringRuleLabel: string;
  isTieBreak: boolean;
  isMatchTieBreak: boolean;
  timing: MatchTiming | null;
};

export type LiveDisplayPayload = {
  tournaments: { id: string; name: string; status: string }[];
  selectedTournamentId: string;
  selectedTournamentName: string;
  selectedTournamentLocation: string | null;
  selectedTournamentDate: string | null;
  courts: LiveCourtCardData[];
  bracketMatches: BracketNodeMatch[];
  displayMatchIds: string[];
  liveDisplayView: "broadcast" | "bracket";
  liveDisplayCategory: string | null;
  tickerItems: string[];
  brandingConfig: Record<string, unknown> | null;
  brandingUpdatedAt: string | null;
  updatedAt: string;
};

export async function getLiveDisplayPayload(requestedTournamentId?: string): Promise<LiveDisplayPayload> {
  const cookieStore = await cookies();
  const demoRole = cookieStore.get(DEMO_ROLE_COOKIE)?.value;
  const shouldUseDemo =
    isDemoModeEnabled() && (isValidAppRole(demoRole) || !hasSupabaseConfig());

  let tournaments: { id: string; name: string; status: string }[] = [];
  let selectedTournamentId = requestedTournamentId ?? "";
  let selectedTournamentLocation: string | null = null;
  let selectedTournamentDate: string | null = null;
  let courtCards: LiveCourtCardData[] = [];
  let bracketMatches: BracketNodeMatch[] = [];
  let displayMatchIds: string[] = [];
  let liveDisplayView: "broadcast" | "bracket" = "broadcast";
  let liveDisplayCategory: string | null = null;
  let tickerItems: string[] = [];
  let brandingConfig: Record<string, unknown> | null = null;
  let brandingUpdatedAt: string | null = null;

  if (shouldUseDemo) {
    const store = getDemoStore();
    tournaments = store.tournaments.map((t) => ({ id: t.id, name: t.name, status: t.status }));
    if (!selectedTournamentId || !tournaments.some((t) => t.id === selectedTournamentId)) {
      selectedTournamentId =
        tournaments.find((t) => t.status === "live")?.id ?? tournaments[0]?.id ?? "";
    }

    const activeTournament = store.tournaments.find((t) => t.id === selectedTournamentId);
    selectedTournamentLocation = activeTournament?.location ?? null;
    selectedTournamentDate = activeTournament?.start_date ?? null;

    const savedBranding = store.brandingConfigs[selectedTournamentId];
    if (savedBranding) {
      try {
        const parsed = JSON.parse(savedBranding) as unknown;
        displayMatchIds = readLiveDisplayMatchIds(parsed);
        ({ view: liveDisplayView, bracketCategory: liveDisplayCategory } = readLiveDisplayView(parsed));
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const savedConfig = parsed as Record<string, unknown>;
          if (Number.isFinite(savedConfig.width) && Number.isFinite(savedConfig.height) && Array.isArray(savedConfig.layoutElements)) {
            brandingConfig = savedConfig;
          }
        }
      } catch {
        // Ignore malformed session branding data and keep display defaults.
      }
    }

    const courts = store.courts
      .filter((c) => c.tournament_id === selectedTournamentId)
      .sort((a, b) => a.court_number - b.court_number);
    const matches = store.matches.filter((m) => m.tournament_id === selectedTournamentId);
    const courtMap = new Map(courts.map((c) => [c.id, c.court_name ?? `Court ${c.court_number}`]));
    const refereeByCourt = new Map(courts.flatMap((court) => {
      const referee = store.refereeAccounts.find((item) => item.id === court.assigned_referee);
      return referee ? [[court.id, referee.full_name] as [string, string]] : [];
    }));

    const normalizedMatches = matches.map((match) => ({
      ...match,
      score: normalizeScoreState(match.score, getCategoryScoringRules(match.category, matchStageFromRound(match.round_name))),
    }));
    bracketMatches = buildBracketNodeMatches(normalizedMatches, courtMap, refereeByCourt);

    courtCards = courts.map((court) => {
      const courtMatches = matches.filter((m) => m.court_id === court.id && m.status !== "cancelled");
      const selectedMatch = courtMatches
        .filter((match) => match.status === "scheduled" && displayMatchIds.includes(match.id))
        .sort((a, b) => Number(a.status !== "scheduled") - Number(b.status !== "scheduled") || Date.parse(a.scheduled_at ?? "9999-12-31") - Date.parse(b.scheduled_at ?? "9999-12-31"))[0];
      const liveMatch = courtMatches.find((m) => m.status === "live" || m.status === "paused")
        ?? selectedMatch
        ?? courtMatches.filter((m) => m.status === "completed").sort((a, b) => (b.timing.endedAtMs ?? 0) - (a.timing.endedAtMs ?? 0))[0]
        ?? courtMatches.find((m) => m.status === "scheduled" && (!m.team_a_name || !m.team_b_name || m.team_a_name === "BYE" || m.team_b_name === "BYE" || m.team_a_name.startsWith("Winner Match #") || m.team_b_name.startsWith("Winner Match #")));

      if (!liveMatch) {
        return {
          courtId: court.id,
          courtNumber: court.court_number,
          courtName: court.court_name ?? `Court ${court.court_number}`,
          isActive: court.is_active,
          matchStatus: "idle",
          scheduledAt: null,
          roundName: null,
          category: null,
          teamA: "Menunggu Pertandingan",
          teamB: "—",
          sets: [],
          setsToWin: 2,
          currentGames: null,
          pointsA: "-",
          pointsB: "-",
          serving: null,
          winnerName: null,
          ruleLabel: court.is_active ? "Court Ready" : "Court Inactive",
          scoringRuleLabel: "",
          isTieBreak: false,
          isMatchTieBreak: false,
          timing: null,
        };
      }

      const rules = getMatchRuleConfig(liveMatch.category, matchStageFromRound(liveMatch.round_name));
      const score = normalizeScoreState(liveMatch.score, rules);
      const pts = formatPointDisplay(score);
      return {
        courtId: court.id,
        courtNumber: court.court_number,
        courtName: court.court_name ?? `Court ${court.court_number}`,
        isActive: court.is_active,
        matchStatus: liveMatch.status === "scheduled" && displayMatchIds.includes(liveMatch.id) ? "upcoming" : liveMatch.status,
        scheduledAt: liveMatch.status === "scheduled" && displayMatchIds.includes(liveMatch.id) ? null : liveMatch.scheduled_at ?? null,
        roundName: `${liveMatch.round_name ?? "Match"} #${liveMatch.match_number ?? "-"}`,
        category: liveMatch.category ?? null,
        teamA: liveMatch.team_a_name,
        teamB: liveMatch.team_b_name,
        sets: score.sets.map((s) => ({ a: s.a, b: s.b })),
        setsToWin: score.setsToWin,
        currentGames: score.winner ? null : score.currentSetGames,
        pointsA: pts.a,
        pointsB: pts.b,
        serving: score.winner ? null : score.serving,
        winnerName: liveMatch.winner_team ?? null,
        ruleLabel: pts.label,
        scoringRuleLabel: rules.ruleLabel,
        isTieBreak: score.isTieBreak,
        isMatchTieBreak: Boolean(score.isMatchTieBreak),
        timing: liveMatch.timing,
      };
    });

    tickerItems = matches
      .filter((m) => m.status === "live" || m.status === "completed")
      .map((m) => {
        const cName = (m.court_id && courtMap.get(m.court_id)) || "Court";
        return `${m.status === "live" ? "● LIVE" : "✓ FINAL"} ${cName}: ${m.team_a_name.split(" (")[0]} vs ${m.team_b_name.split(" (")[0]} (${formatSetsSummary(m.score)})`;
      });
  } else if (hasSupabaseConfig()) {
    const supabase = await createClient();
    const { data: tData } = await supabase
      .from("tournaments")
      .select("id, name, status, location, start_date")
      .order("created_at", { ascending: false });
    const tRows = (tData ?? []) as { id: string; name: string; status: string; location: string | null; start_date: string | null }[];
    tournaments = tRows.map((t) => ({ id: t.id, name: t.name, status: t.status }));
    if (!selectedTournamentId || !tournaments.some((t) => t.id === selectedTournamentId)) {
      selectedTournamentId =
        tournaments.find((t) => t.status === "live")?.id ?? tournaments[0]?.id ?? "";
    }
    const activeT = tRows.find((t) => t.id === selectedTournamentId);
    selectedTournamentLocation = activeT?.location ?? null;
    selectedTournamentDate = activeT?.start_date ?? null;

    if (selectedTournamentId) {
      const [{ data: cData }, { data: mData }, { data: brandingData }] = await Promise.all([
        supabase
          .from("courts")
          .select("id, court_number, court_name, assigned_referee, is_active")
          .eq("tournament_id", selectedTournamentId)
          .order("court_number", { ascending: true }),
        supabase
          .from("matches")
          .select("id, round_name, match_number, status, court_id, assigned_referee_id, court_order, referee_id_at_start, referee_name_at_start, scheduled_at, winner_team, score_state, started_at, finished_at, timer_accumulated_ms, timer_paused_at, bracket_round_index, bracket_slot_index, bracket_category, next_match_id, next_match_side, placeholder_a, placeholder_b, team_a:teams!matches_team_a_fkey(id, team_name, category, player_a_id, player_b_id), team_b:teams!matches_team_b_fkey(id, team_name, category, player_a_id, player_b_id)")
          .eq("tournament_id", selectedTournamentId),
        supabase
          .from("event_branding")
          .select("config, updated_at")
          .eq("tournament_id", selectedTournamentId)
          .maybeSingle(),
      ]);

      if (brandingData?.config && typeof brandingData.config === "object" && !Array.isArray(brandingData.config)) {
        const savedConfig = brandingData.config as Record<string, unknown>;
        displayMatchIds = readLiveDisplayMatchIds(savedConfig);
        ({ view: liveDisplayView, bracketCategory: liveDisplayCategory } = readLiveDisplayView(savedConfig));
        if (Number.isFinite(savedConfig.width) && Number.isFinite(savedConfig.height) && Array.isArray(savedConfig.layoutElements)) {
          brandingConfig = savedConfig;
          brandingUpdatedAt = brandingData.updated_at ?? null;
        }
      }

      type DbTeam = { id: string; team_name: string; category: string | null };
      type DbMatch = {
        id: string;
        round_name: string | null;
        match_number: number | null;
        status: string;
        court_id: string | null;
        assigned_referee_id: string | null;
        court_order: number;
        referee_id_at_start: string | null;
        referee_name_at_start: string | null;
        scheduled_at: string | null;
        winner_team: string | null;
        score_state: MatchScoreState | null;
        started_at: string | null;
        finished_at: string | null;
        timer_accumulated_ms: number | null;
        timer_paused_at: string | null;
        bracket_round_index: number | null;
        bracket_slot_index: number | null;
        bracket_category: string | null;
        next_match_id: string | null;
        next_match_side: "A" | "B" | null;
        placeholder_a: string | null;
        placeholder_b: string | null;
        team_a: DbTeam[] | DbTeam | null;
        team_b: DbTeam[] | DbTeam | null;
      };
      const dbMatches = (mData ?? []) as DbMatch[];
      const relatedTeam = (team: DbTeam[] | DbTeam | null) => Array.isArray(team) ? team[0] ?? null : team;
      const courtRows = (cData ?? []) as { id: string; court_number: number; court_name: string | null; assigned_referee: string | null; is_active: boolean }[];
      const refereeIds = [...new Set([
        ...courtRows.map((court) => court.assigned_referee),
        ...dbMatches.map((match) => match.assigned_referee_id),
      ].filter((id): id is string => Boolean(id)))];
      const refereeResult = refereeIds.length ? await supabase.from("profiles").select("id, full_name").in("id", refereeIds) : { data: [], error: null };
      const refereesById = new Map((refereeResult.data ?? []).map((referee) => [String(referee.id), String(referee.full_name ?? "Wasit")]));
      const bracketInput = dbMatches.map((match) => {
        const teamA = relatedTeam(match.team_a);
        const teamB = relatedTeam(match.team_b);
        return {
          ...match,
          team_a_name: teamA?.team_name ?? match.placeholder_a ?? "BYE",
          team_b_name: teamB?.team_name ?? match.placeholder_b ?? "BYE",
          winner_team: match.winner_team ?? (match.score_state?.winner === "A" ? teamA?.team_name : match.score_state?.winner === "B" ? teamB?.team_name : null) ?? null,
          category: match.bracket_category ?? teamA?.category ?? teamB?.category ?? null,
          scheduled_at: match.scheduled_at,
          referee_label: (match.referee_name_at_start && match.status !== "scheduled" ? match.referee_name_at_start : null)
            ?? (match.assigned_referee_id ? refereesById.get(match.assigned_referee_id) ?? null : null),
          score: normalizeScoreState(match.score_state, getCategoryScoringRules(match.bracket_category ?? teamA?.category ?? teamB?.category, matchStageFromRound(match.round_name))),
        };
      });
      const courtLabels = new Map(courtRows.map((court) => [court.id, court.court_name ?? `Court ${court.court_number}`]));
      const refereesByCourt = new Map(courtRows.flatMap((court) => {
        const referee = court.assigned_referee ? refereesById.get(court.assigned_referee) : null;
        return referee ? [[court.id, referee] as [string, string]] : [];
      }));
      bracketMatches = buildBracketNodeMatches(bracketInput, courtLabels, refereesByCourt);

      courtCards = ((cData ?? []) as { id: string; court_number: number; court_name: string | null; is_active: boolean }[]).map(
        (court) => {
          const courtMatches = dbMatches.filter((match) => match.court_id === court.id && match.status !== "cancelled");
          const selectedMatch = courtMatches
            .filter((item) => item.status === "scheduled" && displayMatchIds.includes(item.id))
            .sort((a, b) => a.court_order - b.court_order || Date.parse(a.scheduled_at ?? "9999-12-31") - Date.parse(b.scheduled_at ?? "9999-12-31"))[0];
          const match = courtMatches.find((item) => item.status === "live" || item.status === "paused")
            ?? selectedMatch
            ?? courtMatches.filter((item) => item.status === "completed").sort((a, b) => Date.parse(b.finished_at ?? "") - Date.parse(a.finished_at ?? ""))[0]
            ?? courtMatches.find((item) => item.status === "scheduled" && (!relatedTeam(item.team_a) || !relatedTeam(item.team_b)));
          const teamA = match ? relatedTeam(match.team_a) : null;
          const teamB = match ? relatedTeam(match.team_b) : null;
          const category = match?.bracket_category ?? teamA?.category ?? teamB?.category ?? null;
          const rules = match ? getMatchRuleConfig(category, matchStageFromRound(match.round_name)) : null;
          const score = match && rules
            ? normalizeScoreState(match.score_state, rules)
            : createInitialScoreState();
          const point = formatPointDisplay(score);
          const isFinished = match?.status === "completed";
          const legacyCompletedElapsed = isFinished && match?.started_at && match.finished_at
            ? Math.max(0, Date.parse(match.finished_at) - Date.parse(match.started_at))
            : 0;
          const storedElapsed = Number(match?.timer_accumulated_ms ?? 0);
          const winnerName = match?.winner_team
            ?? (score.winner === "A" ? teamA?.team_name : score.winner === "B" ? teamB?.team_name : null)
            ?? null;
          return {
            courtId: court.id,
            courtNumber: court.court_number,
            courtName: court.court_name ?? `Court ${court.court_number}`,
            isActive: court.is_active,
            matchStatus: match?.status === "scheduled" && displayMatchIds.includes(match.id) ? "upcoming" : match?.status ?? "idle",
            scheduledAt: match?.status === "scheduled" && displayMatchIds.includes(match.id) ? null : match?.scheduled_at ?? null,
            roundName: match ? `${match.round_name ?? "Match"} #${match.match_number ?? "-"}` : null,
            category: match?.bracket_category ?? teamA?.category ?? teamB?.category ?? null,
            teamA: teamA?.team_name ?? match?.placeholder_a ?? (match ? "Menunggu peserta" : "Menunggu Pertandingan"),
            teamB: teamB?.team_name ?? match?.placeholder_b ?? (match ? "Menunggu peserta" : "—"),
            sets: score.sets.map((set) => ({ a: set.a, b: set.b })),
            setsToWin: score.setsToWin,
            currentGames: isFinished ? null : score.currentSetGames,
            pointsA: isFinished ? "-" : point.a,
            pointsB: isFinished ? "-" : point.b,
            serving: isFinished ? null : score.serving,
            winnerName,
            ruleLabel: match ? match.status.toUpperCase() : court.is_active ? "Court Ready" : "Inactive",
            scoringRuleLabel: rules?.ruleLabel ?? "",
            isTieBreak: score.isTieBreak,
            isMatchTieBreak: Boolean(score.isMatchTieBreak),
            timing: match ? {
              startedAtMs: match.status === "live" && match.started_at ? new Date(match.started_at).getTime() : null,
              accumulatedMs: storedElapsed > 0 ? storedElapsed : legacyCompletedElapsed,
              isRunning: match.status === "live",
              endedAtMs: match.finished_at ? new Date(match.finished_at).getTime() : null,
            } : null,
          };
        },
      );
    }
  }

  const selectedTournamentName =
    tournaments.find((t) => t.id === selectedTournamentId)?.name ?? "SEPADEL VENUE";

  return {
    tournaments,
    selectedTournamentId,
    selectedTournamentName,
    selectedTournamentLocation,
    selectedTournamentDate,
    courts: courtCards,
    bracketMatches,
    displayMatchIds,
    liveDisplayView,
    liveDisplayCategory,
    tickerItems,
    brandingConfig,
    brandingUpdatedAt,
    updatedAt: new Date().toISOString(),
  };
}
