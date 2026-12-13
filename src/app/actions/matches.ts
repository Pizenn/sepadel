"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession } from "@/lib/auth/authorization";
import { getTournamentAccess, isTournamentId } from "@/lib/auth/tournaments";
import { createClient } from "@/lib/supabase/server";
import { addDemoAuditLog, getDemoStore } from "@/lib/demo/store";
import { readLiveDisplayMatchIds, withLiveDisplayMatchIds, withLiveDisplayView } from "@/lib/live-display/display-selection";
import {
  awardPoint,
  createInitialScoreState,
  determinePointsLeader,
  formatSetsSummary,
  normalizeScoreState,
  setWalkoverOrRetirement,
  undoLastPoint,
  type MatchScoreState,
} from "@/lib/padel/scoring";
import type { ActionFeedback } from "@/app/actions/tournaments";
import { applyScoringRuleOverrides, getCategoryScoringRules, isScoringRulesTableUnavailable, matchStageFromRound, normalizeMatchScoreState, type MatchStage, type ScoringRuleSettings } from "@/lib/padel/categories";
import { TOURNAMENT_CATEGORIES, groupNames } from "@/lib/padel/categories";
import { calculateStandings } from "@/lib/padel/scoring";

function canScoreRole(role: string) {
  return ["super_admin", "operator", "tournament_operator", "referee"].includes(role);
}

function canScheduleRole(role: string) {
  return ["super_admin", "operator", "tournament_operator"].includes(role);
}

function isUnplayedScore(score: ReturnType<typeof normalizeScoreState>) {
  return score.winner === null && score.sets.length === 0
    && score.currentSetGames.a === 0 && score.currentSetGames.b === 0
    && score.currentGamePoints.a === 0 && score.currentGamePoints.b === 0
    && score.pointHistory.length === 0;
}

function scoringRuleKey(category: string | null | undefined, stage: MatchStage) {
  return `${category ?? "__uncategorized__"}::${stage}`;
}

async function readTournamentScoringRule(supabase: Awaited<ReturnType<typeof createClient>>, tournamentId: string, category: string | null | undefined, stage: MatchStage) {
  if (!category) return null;
  const { data, error } = await supabase.from("tournament_scoring_rules").select("config")
    .eq("tournament_id", tournamentId).eq("category", category).eq("stage", stage).maybeSingle();
  if (error) {
    console.error("Read tournament scoring rule failed:", error.code, error.message);
    return null;
  }
  return data?.config ?? null;
}

function tournamentRuleConfig(rules: ScoringRuleSettings) {
  return {
    scoringMode: rules.scoringMode,
    setsToWin: rules.setsToWin,
    targetGames: rules.targetGames,
    tieBreakAt: rules.tieBreakAt,
    tieBreakPoints: rules.tieBreakPoints,
    decidingMatchTieBreak: rules.decidingMatchTieBreak,
    decidingMatchTieBreakPoints: rules.decidingMatchTieBreakPoints,
    gamePointTarget: rules.gamePointTarget,
    gamePointWinByTwo: rules.gamePointWinByTwo,
  };
}

export async function saveTournamentScoringRuleAction(_previousState: ActionFeedback, formData: FormData): Promise<ActionFeedback> {
  const { profile, isDemo } = await requireActiveSession();
  if (!canScheduleRole(profile.role)) return { error: "Hanya operator turnamen yang dapat mengubah aturan skor." };
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const category = String(formData.get("category") ?? "");
  const stage = String(formData.get("stage") ?? "") as MatchStage;
  const validStage: MatchStage[] = ["group", "round_of_16", "quarterfinal", "semifinal", "final", "third_place"];
  if (!isTournamentId(tournamentId) || !TOURNAMENT_CATEGORIES.some((item) => item.id === category) || !validStage.includes(stage)) {
    return { error: "Pilih turnamen, kategori, dan babak yang valid." };
  }
  const tieBreakEnabled = formData.get("tie_break_enabled") === "on";
  const superTieBreakEnabled = formData.get("super_tie_break_enabled") === "on";
  const rawConfig = {
    scoringMode: String(formData.get("scoring_mode") ?? "golden_point"),
    setsToWin: Number(formData.get("sets_to_win")),
    targetGames: Number(formData.get("target_games")),
    tieBreakAt: tieBreakEnabled ? Number(formData.get("tie_break_at")) : null,
    tieBreakPoints: Number(formData.get("tie_break_points")),
    decidingMatchTieBreak: superTieBreakEnabled,
    decidingMatchTieBreakPoints: Number(formData.get("super_tie_break_points")),
    gamePointTarget: Number(formData.get("game_point_target")),
    gamePointWinByTwo: formData.get("game_point_win_by_two") === "on",
  };
  if (rawConfig.scoringMode !== "golden_point" && rawConfig.scoringMode !== "advantage" && rawConfig.scoringMode !== "first_to_points") return { error: "Pilih mode poin yang valid." };
  if (![1, 2].includes(rawConfig.setsToWin) || !Number.isInteger(rawConfig.targetGames) || rawConfig.targetGames < 1 || rawConfig.targetGames > 20
    || (tieBreakEnabled && (typeof rawConfig.tieBreakAt !== "number" || !Number.isInteger(rawConfig.tieBreakAt) || rawConfig.tieBreakAt < 1 || rawConfig.tieBreakAt > 20))
    || !Number.isInteger(rawConfig.tieBreakPoints) || rawConfig.tieBreakPoints < 1 || rawConfig.tieBreakPoints > 50
    || !Number.isInteger(rawConfig.gamePointTarget) || rawConfig.gamePointTarget < 1 || rawConfig.gamePointTarget > 50
    || (superTieBreakEnabled && (!Number.isInteger(rawConfig.decidingMatchTieBreakPoints) || rawConfig.decidingMatchTieBreakPoints < 1 || rawConfig.decidingMatchTieBreakPoints > 100))) {
    return { error: "Periksa target game dan poin tie-break (nilai harus berupa angka yang valid)." };
  }
  const config = tournamentRuleConfig(applyScoringRuleOverrides(category, stage, rawConfig));
  const key = scoringRuleKey(category, stage);

  if (isDemo) {
    const store = getDemoStore();
    if (profile.role !== "super_admin" && !store.tournamentUsers.some((item) => item.tournament_id === tournamentId && item.user_id === profile.id && item.role === profile.role)) {
      return { error: "Anda tidak memiliki akses pada turnamen ini." };
    }
    store.scoringRules ??= {};
    store.scoringRules[tournamentId] ??= {};
    store.scoringRules[tournamentId][key] = config;
    for (const match of store.matches) {
      if (match.tournament_id !== tournamentId || match.status !== "scheduled"
        || (match.category ?? "__uncategorized__") !== category || matchStageFromRound(match.stage ?? match.round_name) !== stage
        || !isUnplayedScore(match.score)) continue;
      const score = normalizeScoreState(match.score, config);
      match.score = { ...score, ...config, ruleConfigSource: "tournament" };
    }
  } else {
    const access = await getTournamentAccess(tournamentId);
    if (access.profile.id !== profile.id || !canScheduleRole(access.profile.role)) return { error: "Anda tidak memiliki izin mengatur skor turnamen ini." };
    const supabase = await createClient();
    const { error } = await supabase.from("tournament_scoring_rules").upsert({
      tournament_id: tournamentId,
      category,
      stage,
      config,
      updated_by: profile.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: "tournament_id,category,stage" });
    if (error) {
      console.error("Save tournament scoring rule failed:", error.code, error.message);
      return { error: "Aturan skor gagal disimpan. Pastikan migrasi tournament_scoring_rules sudah diterapkan." };
    }
    const { data: matches, error: matchesError } = await supabase.from("matches")
      .select("id, round_name, stage, score_state")
      .eq("tournament_id", tournamentId).eq("status", "scheduled").eq("category", category);
    if (matchesError) return { error: "Aturan tersimpan, tetapi jadwal match belum berhasil diperbarui." };
    const updates = (matches ?? []).filter((match) => matchStageFromRound(match.stage ?? match.round_name) === stage)
      .map(async (match) => {
        const current = normalizeScoreState(match.score_state, config);
        if (!isUnplayedScore(current)) return { error: null };
        const score_state = { ...current, ...config, ruleConfigSource: "tournament" as const };
        const result = await supabase.from("matches").update({
          score_state,
          scoring_mode: config.scoringMode,
          sets_to_win: config.setsToWin,
          tiebreak_points: config.tieBreakPoints,
        }).eq("id", match.id).eq("tournament_id", tournamentId);
        return { error: result.error };
      });
    const results = await Promise.all(updates);
    if (results.some((result) => result.error)) return { error: "Aturan tersimpan, tetapi sebagian jadwal belum berhasil diperbarui." };
  }
  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  revalidatePath("/scoring");
  revalidatePath("/live-display");
  return { success: "Aturan skor disimpan dan diterapkan ke match terjadwal yang belum dimainkan.", savedAt: Date.now() };
}

export async function createMatchAction(
  _previousState: ActionFeedback,
  formData: FormData,
): Promise<ActionFeedback> {
  const { profile, isDemo } = await requireActiveSession();
  if (!canScheduleRole(profile.role)) {
    return { error: "Role Anda tidak memiliki izin menjadwalkan pertandingan." };
  }

  const tournamentId = String(formData.get("tournament_id") ?? "");
  if (!isTournamentId(tournamentId)) return { error: "ID turnamen tidak valid." };

  const roundName = String(formData.get("round_name") ?? "").trim() || "Group Stage";
  const participantFormat = String(formData.get("participant_format") ?? "team");
  const matchCategory = String(formData.get("category") ?? "").trim();
  const matchNumberRaw = Number(formData.get("match_number") ?? 0);
  const courtOrderRaw = Number(formData.get("court_order") ?? 0);
  const courtId = String(formData.get("court_id") ?? "").trim() || null;
  const refereeId = String(formData.get("assigned_referee_id") ?? "").trim();
  const teamAId = String(formData.get("team_a_id") ?? "").trim();
  const teamBId = String(formData.get("team_b_id") ?? "").trim();
  const scheduledAtInput = String(formData.get("scheduled_at") ?? "").trim();
  const timezoneOffsetMinutes = Number(formData.get("timezone_offset_minutes"));
  const scheduledAtBase = scheduledAtInput
    ? new Date(`${scheduledAtInput}${scheduledAtInput.length === 16 ? ":00" : ""}Z`)
    : null;
  const scheduledAt = scheduledAtBase && Number.isFinite(timezoneOffsetMinutes)
    ? new Date(scheduledAtBase.getTime() + timezoneOffsetMinutes * 60_000)
    : null;
  let rules: ScoringRuleSettings = getCategoryScoringRules(matchCategory, matchStageFromRound(roundName));
  let ruleConfigSource: "tournament" | undefined;
  // A manually created fixture is only saved to the schedule. It becomes
  // visible on the videotron through the separate display action afterwards.
  const status = "scheduled" as const;

  if (!Number.isInteger(matchNumberRaw) || matchNumberRaw < 1 || matchNumberRaw > 999) {
    return { error: "Nomor match harus antara 1 sampai 999." };
  }
  if (!Number.isInteger(courtOrderRaw) || courtOrderRaw < 1 || courtOrderRaw > 999) return { error: "Urutan match pada court harus antara 1 sampai 999." };
  if (participantFormat !== "solo" && participantFormat !== "team") return { error: "Pilih format peserta yang valid." };
  if (!roundName || roundName.length > 60) return { error: "Pilih babak pertandingan yang valid." };
  if (!matchCategory) return { error: "Pilih kategori pertandingan." };
  if (!courtId) return { error: "Pilih court untuk pertandingan ini." };
  if (!refereeId) return { error: "Pilih wasit yang memimpin pertandingan ini." };
  if (!scheduledAt || Number.isNaN(scheduledAt.getTime()) || Math.abs(timezoneOffsetMinutes) > 840) {
    return { error: "Pilih tanggal dan waktu pertandingan yang valid." };
  }
  if (isDemo) {
    const store = getDemoStore();
    const savedRule = store.scoringRules[tournamentId]?.[scoringRuleKey(matchCategory, matchStageFromRound(roundName))];
    if (savedRule) {
      rules = applyScoringRuleOverrides(matchCategory, matchStageFromRound(roundName), savedRule);
      ruleConfigSource = "tournament";
    }
    if (profile.role !== "super_admin") {
      const hasMembership = store.tournamentUsers.some(
        (m) => m.tournament_id === tournamentId && m.user_id === profile.id && m.role === profile.role,
      );
      if (!hasMembership) return { error: "Tidak ada akses membership pada turnamen ini." };
    }
    if (!store.courts.some((court) => court.id === courtId && court.tournament_id === tournamentId)) {
      return { error: "Court tidak valid untuk turnamen ini." };
    }
    if (store.matches.some((match) => match.tournament_id === tournamentId && Number(match.match_number) === matchNumberRaw)) {
      return { error: `Nomor match ${matchNumberRaw} sudah digunakan di turnamen ini.` };
    }
    if (store.matches.some((match) => match.tournament_id === tournamentId && match.court_id === courtId && Number(match.court_order ?? 0) === courtOrderRaw)) {
      return { error: `Urutan ${courtOrderRaw} di court ini sudah digunakan.` };
    }
    const refereeAccount = store.refereeAccounts.find((referee) => referee.id === refereeId && referee.is_active);
    const refereeAssigned = store.tournamentUsers.some((membership) => membership.tournament_id === tournamentId && membership.user_id === refereeId && membership.role === "referee")
      || store.courts.some((court) => court.id === courtId && court.assigned_referee === refereeId);
    if (!refereeAccount || !refereeAssigned) return { error: "Wasit harus aktif dan terdaftar pada turnamen ini." };
    const selectedTeams = store.teams.filter(
      (team) => team.tournament_id === tournamentId && [teamAId, teamBId].includes(team.id),
    );
    if (selectedTeams.length !== 2 || teamAId === teamBId) {
      return { error: participantFormat === "solo" ? "Pilih dua pemain solo yang berbeda." : "Pilih dua tim/pasangan yang berbeda." };
    }
    const formatMismatch = selectedTeams.some((team) => participantFormat === "solo"
      ? !team.player_a_id || Boolean(team.player_b_id)
      : Boolean(team.player_a_id) !== Boolean(team.player_b_id));
    if (formatMismatch) return { error: `Peserta yang dipilih tidak sesuai format ${participantFormat === "solo" ? "Solo" : "Team"}.` };
    const selectedCategoryKey = matchCategory === "__uncategorized__" ? null : matchCategory;
    if (
      selectedTeams.some((team) => normalizeCategory(team.category) !== normalizeCategory(selectedCategoryKey)) ||
      normalizeCategory(selectedTeams[0].category) !== normalizeCategory(selectedTeams[1].category)
    ) {
      return { error: "Pilih dua pasangan dari kategori yang dipilih." };
    }
    const stage = matchStageFromRound(roundName);
    const selectedGroup = selectedTeams[0].group_name ?? null;
    if (stage === "group" && selectedTeams.some((team) => (team.group_name ?? null) !== selectedGroup)) {
      return { error: "Untuk Group Stage, pilih dua tim dari grup yang sama." };
    }
    const [selectedTeamA, selectedTeamB] = selectedTeams;
    store.matches.push({
      id: crypto.randomUUID(),
      tournament_id: tournamentId,
      round_name: roundName,
      match_number: matchNumberRaw,
      category: selectedCategoryKey,
      group_name: stage === "group" ? selectedGroup : null,
      stage,
      status,
      court_id: courtId,
      assigned_referee_id: refereeId,
      court_order: courtOrderRaw,
      scheduled_at: scheduledAt.toISOString(),
      team_a_name: selectedTeamA.team_name,
      team_b_name: selectedTeamB.team_name,
      winner_team: null,
      score: createInitialScoreState({ ...rules, ruleConfigSource }),
      timing: {
        startedAtMs: null,
        accumulatedMs: 0,
        isRunning: false,
        endedAtMs: null,
      },
    });
    addDemoAuditLog(
      tournamentId,
      profile.role,
      "MATCH_CREATED",
      `Jadwal ${categoryLabel(selectedTeamA.category)} Match ${matchNumberRaw}: ${selectedTeamA.team_name} vs ${selectedTeamB.team_name}.`,
    );
    revalidatePath(`/tournaments/${tournamentId}/matches`);
    revalidatePath("/scoring");
    revalidatePath("/live-display");
    revalidatePath("/dashboard");
    return { success: `Match ${matchNumberRaw} berhasil dijadwalkan.`, savedAt: Date.now() };
  }

  const supabase = await createClient();
  const savedRule = await readTournamentScoringRule(supabase, tournamentId, matchCategory, matchStageFromRound(roundName));
  if (savedRule) {
    rules = applyScoringRuleOverrides(matchCategory, matchStageFromRound(roundName), savedRule);
    ruleConfigSource = "tournament";
  }
  if (!teamAId || !teamBId || teamAId === teamBId) return { error: "Pilih dua tim yang berbeda." };
  const [teamsResult, courtResult, refereeProfileResult, refereeMembershipResult, duplicateNumberResult, duplicateCourtOrderResult] = await Promise.all([
    supabase.from("teams").select("id, category, group_name, player_a_id, player_b_id").eq("tournament_id", tournamentId).in("id", [teamAId, teamBId]),
    supabase.from("courts").select("id, assigned_referee, is_active").eq("id", courtId).eq("tournament_id", tournamentId).maybeSingle(),
    supabase.from("profiles").select("id, role, is_active, approval_status").eq("id", refereeId).maybeSingle(),
    supabase.from("tournament_users").select("user_id").eq("tournament_id", tournamentId).eq("user_id", refereeId).eq("role", "referee").maybeSingle(),
    supabase.from("matches").select("id").eq("tournament_id", tournamentId).eq("match_number", matchNumberRaw).maybeSingle(),
    supabase.from("matches").select("id").eq("tournament_id", tournamentId).eq("court_id", courtId).eq("court_order", courtOrderRaw).maybeSingle(),
  ]);
  if (teamsResult.error || teamsResult.data?.length !== 2) return { error: "Tim harus berasal dari turnamen ini." };
  const formatMismatch = teamsResult.data.some((team) => participantFormat === "solo"
    ? !team.player_a_id || Boolean(team.player_b_id)
    : Boolean(team.player_a_id) !== Boolean(team.player_b_id));
  if (formatMismatch) return { error: `Peserta yang dipilih tidak sesuai format ${participantFormat === "solo" ? "Solo" : "Team"}.` };
  const selectedCategoryKey = matchCategory === "__uncategorized__" ? null : matchCategory;
  if (
    teamsResult.data.some((team) => normalizeCategory(team.category) !== normalizeCategory(selectedCategoryKey)) ||
    normalizeCategory(teamsResult.data[0].category) !== normalizeCategory(teamsResult.data[1].category)
  ) return { error: "Pilih dua pasangan dari kategori yang dipilih." };
  const stage = matchStageFromRound(roundName);
  const selectedGroup = teamsResult.data[0].group_name ?? null;
  if (stage === "group" && teamsResult.data.some((team) => (team.group_name ?? null) !== selectedGroup)) return { error: "Untuk Group Stage, pilih dua tim dari grup yang sama." };
  if (courtResult.error || !courtResult.data || !courtResult.data.is_active) return { error: "Court harus aktif dan berasal dari turnamen ini." };
  const refereeProfile = refereeProfileResult.data;
  if (refereeProfileResult.error || !refereeProfile || refereeProfile.role !== "referee" || !refereeProfile.is_active || refereeProfile.approval_status !== "approved") {
    return { error: "Pilih akun wasit aktif yang sudah diverifikasi." };
  }
  if (!refereeMembershipResult.data && courtResult.data.assigned_referee !== refereeId) return { error: "Wasit harus ditugaskan pada turnamen atau court yang dipilih." };
  if (duplicateNumberResult.error || duplicateNumberResult.data) return { error: `Nomor match ${matchNumberRaw} sudah digunakan di turnamen ini.` };
  if (duplicateCourtOrderResult.error || duplicateCourtOrderResult.data) return { error: `Urutan ${courtOrderRaw} di court ini sudah digunakan.` };
  const { error } = await supabase.from("matches").insert({
    tournament_id: tournamentId,
    round_name: roundName,
    category: matchCategory,
    stage: matchStageFromRound(roundName),
    group_name: stage === "group" ? selectedGroup : null,
    match_number: matchNumberRaw,
    status,
    court_id: courtId,
    assigned_referee_id: refereeId,
    court_order: courtOrderRaw,
    team_a: teamAId,
    team_b: teamBId,
    scheduled_at: scheduledAt.toISOString(),
    scoring_mode: rules.scoringMode,
    sets_to_win: rules.setsToWin,
    tiebreak_points: rules.tieBreakPoints,
    score_state: createInitialScoreState({ ...rules, ruleConfigSource }),
    created_by: profile.id,
  });

  if (error) {
    console.error("Create match failed:", error.code, error.message);
    return { error: error.code === "42501" ? "Database menolak pembuatan match (RLS)." : "Gagal menjadwalkan match." };
  }

  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  revalidatePath("/scoring");
  revalidatePath("/live-display");
  return { success: `Match ${matchNumberRaw} berhasil dijadwalkan.`, savedAt: Date.now() };
}

function categoryLabel(category: string | null) {
  if (!category) return "Tanpa kategori";
  const labels: Record<string, string> = {
    lower_bronze_mens: "Lower Bronze Men's",
    lower_bronze_womens: "Lower Bronze Women's",
    mixta_mens: "Mixta Men's",
    mixta_womens: "Mixta Women's",
    men_open: "Men's Open",
    women_open: "Women's Open",
    mixed_open: "Mixed Open",
    men_35_plus: "Men's 35+",
    women_35_plus: "Women's 35+",
    mixed_35_plus: "Mixed 35+",
  };
  return labels[category] ?? category;
}

function normalizeCategory(category: string | null) {
  if (!category) return null;
  const aliases: Record<string, string> = {
    "Men's Open": "men_open",
    "Women's Open": "women_open",
    "Mixed Open": "mixed_open",
    "Men's 35+": "men_35_plus",
    "Women's 35+": "women_35_plus",
    "Mixed 35+": "mixed_35_plus",
  };
  return aliases[category] ?? category;
}

export async function updateMatchScoreAction(formData: FormData) {
  const { profile, isDemo } = await requireActiveSession();
  if (!canScoreRole(profile.role)) return;

  const tournamentId = String(formData.get("tournament_id") ?? "");
  const matchId = String(formData.get("match_id") ?? "");
  const op = String(formData.get("op") ?? "");

  if (!matchId || !tournamentId) return;

  if (isDemo) {
    const store = getDemoStore();
    if (profile.role !== "super_admin") {
      const hasMembership = store.tournamentUsers.some(
        (m) => m.tournament_id === tournamentId && m.user_id === profile.id && m.role === profile.role,
      );
      if (!hasMembership) return;
    }

    const match = store.matches.find((m) => m.id === matchId && m.tournament_id === tournamentId);
    if (!match) return;
    // Always score against the authoritative category/stage rules, including
    // matches created before the current rules were standardized.
    match.score = normalizeMatchScoreState(match.score, match.category ?? null, match.round_name);
    if (op === "start_live" && profile.role !== "referee") return;
    if (op === "skip_group_match") {
      if (match.stage !== "group" || !["scheduled", "live", "paused"].includes(match.status) || !isUnplayedScore(match.score)) return;
      const assignedReferee = match.assigned_referee_id ?? store.courts.find((court) => court.id === match.court_id)?.assigned_referee ?? null;
      if (profile.role === "referee" && assignedReferee !== profile.id) return;
      match.score = { ...match.score, manualSkipped: true };
      match.status = "cancelled";
      match.timing = { ...match.timing, startedAtMs: null, accumulatedMs: 0, isRunning: false, endedAtMs: null };
      addDemoAuditLog(tournamentId, profile.role, "GROUP_MATCH_SKIPPED", `Group Stage Match ${match.match_number} dilewati tanpa skor.`);
      revalidatePath(`/tournaments/${tournamentId}/matches`);
      revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
      revalidatePath("/scoring");
      revalidatePath("/live-display");
      revalidatePath("/dashboard");
      return { ok: true, score: match.score, status: match.status, winner_team: match.winner_team, timing: match.timing };
    }
    if (op === "set_initial_serve" && (profile.role !== "referee" || match.status !== "scheduled")) return;

    if (op === "start_live") {
      const hasParticipants = [match.team_a_name, match.team_b_name].every((name) => name && name !== "BYE" && name !== "Menunggu peserta" && !name.startsWith("Winner Match #"));
      const courtAlreadyLive = store.matches.some((other) => other.id !== match.id && other.court_id === match.court_id && (other.status === "live" || other.status === "paused"));
      const refereeId = match.assigned_referee_id ?? store.courts.find((court) => court.id === match.court_id)?.assigned_referee ?? null;
      const refereeAlreadyLive = refereeId && store.matches.some((other) => other.id !== match.id
        && (other.status === "live" || other.status === "paused")
        && (other.assigned_referee_id ?? store.courts.find((court) => court.id === other.court_id)?.assigned_referee) === refereeId);
      if (match.status !== "scheduled" || !match.court_id || !hasParticipants || !match.score.firstServeConfirmed || courtAlreadyLive || refereeAlreadyLive) return;
    }

    if (profile.role === "referee") {
      const effectiveRefereeId = match.assigned_referee_id ?? store.courts.find((court) => court.id === match.court_id)?.assigned_referee ?? null;
      if (effectiveRefereeId !== profile.id) return;
    }
    if (["point_a", "point_b", "toggle_serve", "walkover_a", "walkover_b", "retire_a", "retire_b", "finish_by_points"].includes(op)
      && match.status !== "live" && !(["point_a", "point_b"].includes(op) && match.status === "scheduled" && match.score.firstServeConfirmed)) return;

    const nowMs = Date.now();
    const startTimerIfNeeded = () => {
      if (!match.timing.isRunning && !match.score.winner) {
        match.timing = {
          ...match.timing,
          isRunning: true,
          startedAtMs: nowMs,
          endedAtMs: null,
        };
      }
    };

    if (op === "start_live") {
      match.status = "live";
      if (!match.referee_name_at_start) {
        const assignedReferee = match.assigned_referee_id ?? store.courts.find((court) => court.id === match.court_id)?.assigned_referee ?? null;
        match.referee_id_at_start = assignedReferee;
        match.referee_name_at_start = assignedReferee
          ? store.refereeAccounts.find((referee) => referee.id === assignedReferee)?.full_name ?? "Belum ditetapkan"
          : "Belum ditetapkan";
      }
      startTimerIfNeeded();
      addDemoAuditLog(tournamentId, profile.role, "MATCH_LIVE", `Match ${match.match_number} dimulai (LIVE).`);
    } else if (op === "set_initial_serve") {
      const servingSide = String(formData.get("serving_side") ?? "");
      if (servingSide !== "A" && servingSide !== "B") return;
      match.score = { ...match.score, serving: servingSide, firstServeConfirmed: true };
      addDemoAuditLog(tournamentId, profile.role, "MATCH_FIRST_SERVE_SET", `Servis pertama Match ${match.match_number}: Team ${servingSide}.`);
    } else if (op === "pause_timer") {
      if (match.timing.isRunning && match.timing.startedAtMs !== null) {
        match.timing = {
          ...match.timing,
          accumulatedMs: match.timing.accumulatedMs + Math.max(0, nowMs - match.timing.startedAtMs),
          startedAtMs: null,
          isRunning: false,
        };
      }
    } else if (op === "resume_timer") {
      if (!match.timing.isRunning && !match.score.winner) {
        match.timing = {
          ...match.timing,
          startedAtMs: nowMs,
          isRunning: true,
        };
      }
    } else if (op === "point_a") {
      if (match.status === "scheduled" && !match.referee_name_at_start) {
        const assignedReferee = match.assigned_referee_id ?? store.courts.find((court) => court.id === match.court_id)?.assigned_referee ?? null;
        match.referee_id_at_start = assignedReferee;
        match.referee_name_at_start = assignedReferee
          ? store.refereeAccounts.find((referee) => referee.id === assignedReferee)?.full_name ?? "Belum ditetapkan"
          : "Belum ditetapkan";
      }
      match.status = "live";
      startTimerIfNeeded();
      match.score = awardPoint(match.score, "A");
    } else if (op === "point_b") {
      if (match.status === "scheduled" && !match.referee_name_at_start) {
        const assignedReferee = match.assigned_referee_id ?? store.courts.find((court) => court.id === match.court_id)?.assigned_referee ?? null;
        match.referee_id_at_start = assignedReferee;
        match.referee_name_at_start = assignedReferee
          ? store.refereeAccounts.find((referee) => referee.id === assignedReferee)?.full_name ?? "Belum ditetapkan"
          : "Belum ditetapkan";
      }
      match.status = "live";
      startTimerIfNeeded();
      match.score = awardPoint(match.score, "B");
    } else if (op === "undo") {
      const wasCompleted = Boolean(match.score.winner);
      match.score = undoLastPoint(match.score);
      if (!match.score.winner) {
        match.winner_team = null;
        match.status = "live";
        if (wasCompleted) {
          match.timing = {
            ...match.timing,
            startedAtMs: nowMs,
            isRunning: true,
            endedAtMs: null,
          };
          if (match.next_match_id && match.next_match_side) {
            const nextMatch = store.matches.find((m) => m.id === match.next_match_id);
            if (nextMatch && nextMatch.status === "scheduled") {
              if (match.next_match_side === "A") {
                nextMatch.team_a_name = nextMatch.placeholder_a ?? `TBD (Winner #${match.match_number ?? ""})`;
              } else {
                nextMatch.team_b_name = nextMatch.placeholder_b ?? `TBD (Winner #${match.match_number ?? ""})`;
              }
            }
          }
        }
      }
    } else if (op === "walkover_a") {
      match.score = setWalkoverOrRetirement(match.score, "A", "walkover");
    } else if (op === "walkover_b") {
      match.score = setWalkoverOrRetirement(match.score, "B", "walkover");
    } else if (op === "retire_a") {
      match.score = setWalkoverOrRetirement(match.score, "B", "retirement");
    } else if (op === "retire_b") {
      match.score = setWalkoverOrRetirement(match.score, "A", "retirement");
    } else if (op === "finish_by_points") {
      const leader = determinePointsLeader(match.score);
      if (!leader) return;
      match.score = { ...match.score, winner: leader, winReason: "normal" };
    } else if (op === "toggle_serve") {
      match.score = { ...match.score, serving: match.score.serving === "A" ? "B" : "A" };
    }

    if (match.score.winner) {
      match.status = "completed";
      match.winner_team = match.score.winner === "A" ? match.team_a_name : match.team_b_name;
      if (match.timing.isRunning && match.timing.startedAtMs !== null) {
        match.timing = {
          accumulatedMs: match.timing.accumulatedMs + Math.max(0, nowMs - match.timing.startedAtMs),
          startedAtMs: null,
          isRunning: false,
          endedAtMs: nowMs,
        };
      } else if (!match.timing.endedAtMs) {
        match.timing = { ...match.timing, isRunning: false, endedAtMs: nowMs };
      }
      addDemoAuditLog(
        tournamentId,
        profile.role,
        "MATCH_COMPLETED",
        `Match ${match.match_number} selesai. Pemenang: ${match.winner_team} (${formatSetsSummary(match.score)}).`,
      );
      if (match.next_match_id && match.next_match_side && match.winner_team) {
        const nextMatch = store.matches.find((m) => m.id === match.next_match_id);
        if (nextMatch) {
          if (match.next_match_side === "A") {
            nextMatch.team_a_name = match.winner_team;
          } else {
            nextMatch.team_b_name = match.winner_team;
          }
          addDemoAuditLog(
            tournamentId,
            profile.role,
            "AUTO_ADVANCE",
            `${match.winner_team} otomatis melaju ke ${nextMatch.round_name ?? "babak berikutnya"} Match #${nextMatch.match_number ?? "-"}.`,
          );
        }
      }
    }

    revalidatePath(`/tournaments/${tournamentId}/matches`);
    revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
    revalidatePath("/scoring");
    revalidatePath("/live-display");
    revalidatePath("/dashboard");
    return { ok: true, score: match.score, status: match.status, winner_team: match.winner_team, timing: match.timing };
  }

  const supabase = await createClient();
  const { data: match, error: readError } = await supabase.from("matches")
    .select("id, match_number, round_name, category, bracket_category, stage, status, court_id, assigned_referee_id, score_state, state_version, scoring_mode, sets_to_win, tiebreak_points, started_at, finished_at, timer_accumulated_ms, timer_paused_at, next_match_id, next_match_side, team_a:teams!matches_team_a_fkey(id, team_name), team_b:teams!matches_team_b_fkey(id, team_name)")
    .eq("id", matchId).eq("tournament_id", tournamentId).maybeSingle();
  if (readError || !match) return;
  if (profile.role === "referee" && !["scheduled", "live", "paused"].includes(match.status) && !(op === "undo" && match.status === "completed")) return;
  const teamA = (Array.isArray(match.team_a) ? match.team_a[0] : match.team_a) as { id: string; team_name: string } | null;
  const teamB = (Array.isArray(match.team_b) ? match.team_b[0] : match.team_b) as { id: string; team_name: string } | null;

  if (op === "start_live" && profile.role !== "referee") return;
  const { data: assignedCourt } = match.court_id
    ? await supabase.from("courts").select("assigned_referee").eq("id", match.court_id).eq("tournament_id", tournamentId).maybeSingle()
    : { data: null };
  const effectiveRefereeId = match.assigned_referee_id ?? assignedCourt?.assigned_referee ?? null;
  if (profile.role === "referee" && effectiveRefereeId !== profile.id) return;
  if (op === "set_initial_serve" && (profile.role !== "referee" || match.status !== "scheduled")) return;
  const score = normalizeMatchScoreState(match.score_state, match.category ?? match.bracket_category, match.round_name);
  if (["point_a", "point_b", "toggle_serve", "walkover_a", "walkover_b", "retire_a", "retire_b", "finish_by_points"].includes(op)
    && match.status !== "live" && !(["point_a", "point_b"].includes(op) && match.status === "scheduled" && score.firstServeConfirmed)) return;

  if (op === "start_live") {
    if (match.status !== "scheduled" || !match.court_id || !teamA || !teamB) return;
    const refereeId = effectiveRefereeId;
    const { data: courtMatch } = await supabase.from("matches").select("id")
      .eq("tournament_id", tournamentId).eq("court_id", match.court_id)
      .in("status", ["live", "paused"]).neq("id", matchId).limit(1).maybeSingle();
    if (courtMatch) return;
    if (refereeId) {
      const { data: refereeMatches } = await supabase.from("matches").select("id, assigned_referee_id, court_id")
        .eq("tournament_id", tournamentId).in("status", ["live", "paused"]).neq("id", matchId)
        .limit(100);
      const liveCourtIds = [...new Set((refereeMatches ?? []).map((other) => other.court_id).filter((id): id is string => Boolean(id)))];
      const { data: liveCourts } = liveCourtIds.length
        ? await supabase.from("courts").select("id, assigned_referee").in("id", liveCourtIds)
        : { data: [] };
      const courtRefs = new Map((liveCourts ?? []).map((court) => [String(court.id), court.assigned_referee ? String(court.assigned_referee) : null]));
      if ((refereeMatches ?? []).some((other) => (other.assigned_referee_id ?? (other.court_id ? courtRefs.get(other.court_id) : null)) === refereeId)) return;
    }
  }

  if (op === "skip_group_match") {
    if (match.stage !== "group" || !["scheduled", "live", "paused"].includes(match.status) || !isUnplayedScore(score)) return;
    const { data: skipped, error } = await supabase.from("matches").update({
      status: "cancelled",
      score_state: { ...score, manualSkipped: true },
      started_at: null,
      finished_at: null,
      timer_accumulated_ms: 0,
      timer_paused_at: null,
      state_version: Number(match.state_version ?? 0) + 1,
    }).eq("id", matchId).eq("tournament_id", tournamentId).eq("state_version", match.state_version).select("id").maybeSingle();
    if (error || !skipped) {
      if (error) console.error("Skip group stage match failed:", error.code, error.message);
      else console.warn("Skip group stage match affected zero rows", { tournamentId, matchId });
      return { ok: false, error: "Match belum tersimpan. Refresh data dan coba lagi." };
    }
    revalidatePath(`/tournaments/${tournamentId}/matches`);
    revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
    revalidatePath("/scoring");
    revalidatePath("/live-display");
    revalidatePath("/dashboard");
    return { ok: true, score: { ...score, manualSkipped: true }, status: "cancelled", winner_team: null };
  }
  if (op === "start_live" && !score.firstServeConfirmed) return;
  if (score.winner && op !== "undo") return;
  if (op === "undo" && score.winner && match.next_match_id) {
    const { data: nextMatch } = await supabase.from("matches").select("status").eq("id", match.next_match_id).maybeSingle();
    if (nextMatch && nextMatch.status !== "scheduled") return;
  }
  let nextScore = score;
  let nextStatus = match.status;
  let startedAt = match.started_at;
  let finishedAt: string | null = null;
  let timerAccumulatedMs = Number(match.timer_accumulated_ms ?? 0);
  const now = new Date().toISOString();

  if (op === "start_live") {
    nextStatus = "live";
    startedAt ??= now;
  } else if (op === "set_initial_serve") {
    const servingSide = String(formData.get("serving_side") ?? "");
    if ((servingSide !== "A" && servingSide !== "B") || match.status !== "scheduled" || profile.role !== "referee") return;
    nextScore = { ...score, serving: servingSide, firstServeConfirmed: true };
  } else if (op === "point_a" || op === "point_b") {
    nextStatus = "live";
    startedAt ??= now;
    nextScore = awardPoint(score, op === "point_a" ? "A" : "B");
  } else if (op === "undo") {
    nextScore = undoLastPoint(score);
    if (!nextScore.winner) {
      nextStatus = "live";
      finishedAt = null;
      if (score.winner) {
        const completedSegment = match.started_at && match.finished_at
          ? Math.max(0, Date.parse(match.finished_at) - Date.parse(match.started_at))
          : 0;
        timerAccumulatedMs += completedSegment;
        startedAt = now;
      }
    }
  } else if (op === "walkover_a" || op === "walkover_b") {
    nextScore = setWalkoverOrRetirement(score, op === "walkover_a" ? "A" : "B", "walkover");
  } else if (op === "retire_a" || op === "retire_b") {
    nextScore = setWalkoverOrRetirement(score, op === "retire_a" ? "B" : "A", "retirement");
  } else if (op === "finish_by_points") {
    const leader = determinePointsLeader(score);
    if (!leader) return;
    nextScore = { ...score, winner: leader, winReason: "normal" };
  } else if (op === "toggle_serve") {
    nextScore = { ...score, serving: score.serving === "A" ? "B" : "A" };
  } else if (op === "pause_timer") {
    const pausedAt = new Date().toISOString();
    if (match.started_at) timerAccumulatedMs += Math.max(0, Date.parse(pausedAt) - Date.parse(match.started_at));
    const { data: updated, error } = await supabase.from("matches").update({
      status: "paused",
      started_at: null,
      timer_accumulated_ms: timerAccumulatedMs,
      timer_paused_at: pausedAt,
      state_version: Number(match.state_version ?? 0) + 1,
    }).eq("id", matchId).eq("tournament_id", tournamentId).eq("state_version", match.state_version).select("id").maybeSingle();
    if (error || !updated) {
      if (error) console.error("Pause match timer failed:", error.code, error.message);
      else console.warn("Pause match timer affected zero rows", { tournamentId, matchId });
      return { ok: false, error: "Timer belum tersimpan. Coba lagi." };
    }
    revalidatePath("/scoring"); revalidatePath("/dashboard"); revalidatePath("/live-display");
    return { ok: true, score, status: "paused", winner_team: null, timing: { startedAtMs: null, accumulatedMs: timerAccumulatedMs, isRunning: false, endedAtMs: null } };
  } else if (op === "resume_timer") {
    const resumedAt = new Date().toISOString();
    const { data: updated, error } = await supabase.from("matches").update({
      status: "live",
      started_at: resumedAt,
      timer_paused_at: null,
      state_version: Number(match.state_version ?? 0) + 1,
    }).eq("id", matchId).eq("tournament_id", tournamentId).eq("state_version", match.state_version).select("id").maybeSingle();
    if (error || !updated) {
      if (error) console.error("Resume match timer failed:", error.code, error.message);
      else console.warn("Resume match timer affected zero rows", { tournamentId, matchId });
      return { ok: false, error: "Timer belum tersimpan. Coba lagi." };
    }
    revalidatePath("/scoring"); revalidatePath("/dashboard"); revalidatePath("/live-display");
    return { ok: true, score, status: "live", winner_team: null, timing: { startedAtMs: Date.now(), accumulatedMs: timerAccumulatedMs, isRunning: true, endedAtMs: null } };
  } else return;

  if (nextScore.winner) {
    nextStatus = "completed";
    finishedAt = now;
    if (startedAt) timerAccumulatedMs += Math.max(0, Date.parse(now) - Date.parse(startedAt));
    startedAt = null;
  }
  const { data: updated, error: updateError } = await supabase.from("matches").update({
    score_state: nextScore,
    scoring_mode: nextScore.scoringMode,
    sets_to_win: nextScore.setsToWin,
    tiebreak_points: nextScore.tieBreakPoints,
    state_version: Number(match.state_version ?? 0) + 1,
    status: nextStatus,
    started_at: startedAt,
    finished_at: finishedAt,
    timer_accumulated_ms: timerAccumulatedMs,
    timer_paused_at: nextScore.winner || nextStatus === "live" ? null : match.timer_paused_at,
    winner_team: nextScore.winner ? (nextScore.winner === "A" ? teamA?.team_name : teamB?.team_name) ?? null : null,
  }).eq("id", matchId).eq("tournament_id", tournamentId).eq("state_version", match.state_version).select("id").maybeSingle();
  if (updateError || !updated) {
    if (updateError) console.error("Save referee score failed:", updateError.code, updateError.message);
    else console.warn("Save referee score affected zero rows (RLS, stale state_version, or match id mismatch)", { tournamentId, matchId, expectedStateVersion: match.state_version });
    return { ok: false, error: "Skor belum tersimpan. Periksa koneksi lalu coba lagi." };
  }

  if (nextScore.winner && match.next_match_id && match.next_match_side) {
    const winningTeam = nextScore.winner === "A" ? teamA : teamB;
    if (winningTeam?.id) {
      const { error } = await supabase.rpc("sync_knockout_advancement", {
        p_source_match_id: matchId,
        p_winner_team_id: winningTeam.id,
        p_retract_team_id: null,
      });
      if (error) console.error("Advance bracket winner failed:", error.code, error.message);
    }
  } else if (op === "undo" && score.winner && match.next_match_id && match.next_match_side) {
    const retractedTeam = score.winner === "A" ? teamA : teamB;
    if (retractedTeam?.id) {
      const { error } = await supabase.rpc("sync_knockout_advancement", {
        p_source_match_id: matchId,
        p_winner_team_id: null,
        p_retract_team_id: retractedTeam.id,
      });
      if (error) console.error("Retract bracket winner failed:", error.code, error.message);
    }
  }

  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  revalidatePath("/scoring");
  revalidatePath("/live-display");
  revalidatePath("/dashboard");
  return {
    ok: true,
    score: nextScore,
    status: nextStatus,
    winner_team: nextScore.winner ? (nextScore.winner === "A" ? teamA?.team_name : teamB?.team_name) ?? null : null,
    timing: {
      startedAtMs: startedAt ? Date.parse(startedAt) : null,
      accumulatedMs: timerAccumulatedMs,
      isRunning: Boolean(startedAt),
      endedAtMs: finishedAt ? Date.parse(finishedAt) : null,
    },
  };
}

export type GroupStageResultEdit = { ok: boolean; message: string };
type ParsedManualGroupResult = { ok: true; score: MatchScoreState } | { ok: false; error: string };

function parseManualGroupResult(formData: FormData, currentScore: ReturnType<typeof normalizeScoreState>): ParsedManualGroupResult {
  const requiredSetWins = currentScore.setsToWin === 1 ? 1 : 2;
  const maxSets = requiredSetWins * 2 - 1;
  const sets: { a: number; b: number }[] = [];
  let winsA = 0;
  let winsB = 0;

  for (let index = 1; index <= maxSets; index += 1) {
    const rawA = String(formData.get(`set_${index}_a`) ?? "").trim();
    const rawB = String(formData.get(`set_${index}_b`) ?? "").trim();
    if (!rawA && !rawB) continue;
    if (!rawA || !rawB) return { ok: false, error: `Lengkapi skor kedua tim untuk Set ${index}.` };
    const a = Number(rawA);
    const b = Number(rawB);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a > 99 || b > 99 || a === b) {
      return { ok: false, error: `Skor Set ${index} harus berupa bilangan 0–99 dan tidak boleh seri.` };
    }
    if (winsA === requiredSetWins || winsB === requiredSetWins) return { ok: false, error: "Hapus set yang tercatat setelah pertandingan seharusnya selesai." };
    sets.push({ a, b });
    if (a > b) winsA += 1;
    else winsB += 1;
  }

  if (winsA !== requiredSetWins && winsB !== requiredSetWins) {
    return { ok: false, error: `Masukkan hasil lengkap sampai salah satu tim menang ${requiredSetWins} set.` };
  }

  const pointsA = Number(String(formData.get("manual_points_a") ?? "0"));
  const pointsB = Number(String(formData.get("manual_points_b") ?? "0"));
  if (!Number.isInteger(pointsA) || !Number.isInteger(pointsB) || pointsA < 0 || pointsB < 0 || pointsA > 999 || pointsB > 999) {
    return { ok: false, error: "Poin kecil harus bilangan bulat antara 0–999." };
  }

  const winner = winsA > winsB ? "A" as const : "B" as const;
  const score: MatchScoreState = {
      ...currentScore,
      sets,
      currentSetGames: { a: 0, b: 0 },
      currentGamePoints: { a: 0, b: 0 },
      isTieBreak: false,
      isMatchTieBreak: false,
      winner,
      winReason: "normal" as const,
      pointHistory: [],
      history: [],
      pointHistoryLength: 0,
      manualSkipped: false,
      manualPoints: { a: pointsA, b: pointsB },
  };
  return { ok: true, score };
}

export async function updateGroupStageResultAction(formData: FormData): Promise<GroupStageResultEdit> {
  const { profile, isDemo } = await requireActiveSession();
  if (!canScheduleRole(profile.role)) return { ok: false, message: "Hanya operator turnamen yang dapat mengoreksi hasil group stage." };

  const tournamentId = String(formData.get("tournament_id") ?? "");
  const matchId = String(formData.get("match_id") ?? "");
  if (!isTournamentId(tournamentId) || !matchId) return { ok: false, message: "Pertandingan tidak valid." };
  const access = await getTournamentAccess(tournamentId);
  if (access.profile.id !== profile.id) return { ok: false, message: "Anda tidak memiliki akses ke turnamen ini." };

  if (isDemo) {
    const store = getDemoStore();
    if (profile.role !== "super_admin" && !store.tournamentUsers.some((member) =>
      member.tournament_id === tournamentId && member.user_id === profile.id && member.role === profile.role)) {
      return { ok: false, message: "Anda tidak memiliki akses ke turnamen ini." };
    }
    const match = store.matches.find((item) => item.id === matchId && item.tournament_id === tournamentId);
    if (!match || match.stage !== "group" || (match.status === "cancelled" && !match.score.manualSkipped) || !match.team_a_name || !match.team_b_name) {
      return { ok: false, message: "Hanya hasil pertandingan group stage yang memiliki dua tim dapat dikoreksi." };
    }
    const result = parseManualGroupResult(formData, match.score);
    if (!result.ok) return { ok: false, message: result.error };
    match.score = result.score;
    match.winner_team = result.score.winner === "A" ? match.team_a_name : match.team_b_name;
    match.status = "completed";
    const now = Date.now();
    if (match.timing.isRunning && match.timing.startedAtMs !== null) {
      match.timing.accumulatedMs += Math.max(0, now - match.timing.startedAtMs);
    }
    match.timing.startedAtMs = null;
    match.timing.isRunning = false;
    match.timing.endedAtMs = now;
    addDemoAuditLog(tournamentId, profile.role, "GROUP_RESULT_CORRECTED", `Hasil Group Stage Match ${match.match_number} dikoreksi manual.`);
    const hasKnockout = store.matches.some((other) => other.tournament_id === tournamentId
      && other.category === match.category && other.stage !== "group" && other.stage !== undefined && other.status !== "cancelled");
    revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
    revalidatePath(`/tournaments/${tournamentId}/matches`);
    revalidatePath("/scoring");
    revalidatePath("/live-display");
    return { ok: true, message: hasKnockout
      ? "Hasil diperbarui dan klasemen dihitung ulang. Bracket knockout yang sudah dibuat belum ikut di-seed ulang."
      : "Hasil diperbarui dan klasemen grup dihitung ulang." };
  }

  const supabase = await createClient();
  const { data: match, error } = await supabase.from("matches")
    .select("id, status, stage, category, bracket_category, group_name, score_state, state_version, started_at, timer_accumulated_ms, team_a_row:teams!matches_team_a_fkey(team_name), team_b_row:teams!matches_team_b_fkey(team_name)")
    .eq("id", matchId).eq("tournament_id", tournamentId).maybeSingle();
  if (error || !match || match.stage !== "group") {
    return { ok: false, message: "Pertandingan group stage tidak dapat dimuat untuk dikoreksi." };
  }
  const currentScore = normalizeMatchScoreState(match.score_state, match.category, "group");
  if (match.status === "cancelled" && !currentScore.manualSkipped) {
    return { ok: false, message: "Pertandingan yang dibatalkan tidak dapat dikoreksi melalui standings." };
  }
  const oneTeam = (value: unknown) => Array.isArray(value) ? value[0] as { team_name?: string } | undefined : value as { team_name?: string } | null;
  const teamAName = oneTeam(match.team_a_row)?.team_name;
  const teamBName = oneTeam(match.team_b_row)?.team_name;
  if (!teamAName || !teamBName) return { ok: false, message: "Pertandingan harus memiliki dua tim sebelum hasil dikoreksi." };

  const result = parseManualGroupResult(formData, currentScore);
  if (!result.ok) return { ok: false, message: result.error };
  const finishedAt = new Date().toISOString();
  const elapsedSinceStart = match.started_at ? Math.max(0, Date.parse(finishedAt) - Date.parse(match.started_at)) : 0;
  const { data: updated, error: updateError } = await supabase.from("matches").update({
    score_state: result.score,
    winner_team: result.score.winner === "A" ? teamAName : teamBName,
    status: "completed",
    finished_at: finishedAt,
    timer_accumulated_ms: Number(match.timer_accumulated_ms ?? 0) + (match.status === "live" ? elapsedSinceStart : 0),
    timer_paused_at: null,
    started_at: null,
    state_version: Number(match.state_version ?? 0) + 1,
  }).eq("id", matchId).eq("tournament_id", tournamentId).eq("state_version", match.state_version).select("id").maybeSingle();
  if (updateError || !updated) return { ok: false, message: "Skor tidak tersimpan. Data pertandingan mungkin berubah; muat ulang lalu coba lagi." };

  const { data: bracketRows } = await supabase.from("matches")
    .select("stage, category, bracket_category, status")
    .eq("tournament_id", tournamentId)
    .neq("stage", "group");
  const hasKnockout = (bracketRows ?? []).some((row) => row.status !== "cancelled"
    && (row.category === match.category || row.bracket_category === match.category));

  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath("/scoring");
  revalidatePath("/live-display");
  return { ok: true, message: hasKnockout
    ? "Hasil diperbarui dan klasemen dihitung ulang. Bracket knockout yang sudah dibuat belum ikut di-seed ulang."
    : "Hasil diperbarui dan klasemen grup dihitung ulang." };
}

export async function setLiveDisplayMatchesAction(formData: FormData) {
  const { profile, isDemo } = await requireActiveSession();
  if (!canScheduleRole(profile.role)) return;

  const tournamentId = String(formData.get("tournament_id") ?? "");
  const mode = String(formData.get("mode") ?? "match");
  let requestedIds: string[] = [];
  try {
    const parsed = JSON.parse(String(formData.get("display_match_ids") ?? "[]")) as unknown;
    if (Array.isArray(parsed)) requestedIds = [...new Set(parsed.filter((id): id is string => typeof id === "string"))];
  } catch {
    return;
  }
  if (!tournamentId || !requestedIds.length || requestedIds.length > 512 || !["match", "remove"].includes(mode)) return;

  let nextIds = requestedIds;
  if (isDemo) {
    const store = getDemoStore();
    const isMember = profile.role === "super_admin" || store.tournamentUsers.some(
      (member) => member.tournament_id === tournamentId && member.user_id === profile.id && member.role === profile.role,
    );
    if (!isMember) return;
    const currentConfig = store.brandingConfigs[tournamentId];
    let config: unknown = {};
    try { config = currentConfig ? JSON.parse(currentConfig) : {}; } catch { /* Recover from invalid saved branding JSON. */ }
    if (mode === "remove") {
      nextIds = readLiveDisplayMatchIds(config).filter((id) => !requestedIds.includes(id));
      store.brandingConfigs[tournamentId] = JSON.stringify(withLiveDisplayView(withLiveDisplayMatchIds(config, nextIds), "broadcast"));
      addDemoAuditLog(tournamentId, profile.role, "DISPLAY_MATCH_REMOVED", `${requestedIds.length} pertandingan dikeluarkan dari display.`);
    } else {
      const eligible = store.matches.filter((match) =>
        requestedIds.includes(match.id)
        && match.tournament_id === tournamentId
        && match.status === "scheduled"
        && Boolean(match.court_id)
        && [match.team_a_name, match.team_b_name].every((name) => name && name !== "BYE" && name !== "Menunggu peserta" && !name.startsWith("Winner Match #")),
      );
      if (eligible.length !== requestedIds.length) return;
      // Keep one scheduled fixture per court, while allowing a selection on
      // every other court to remain visible at the same time.
      const currentIds = readLiveDisplayMatchIds(config);
      const targetCourtIds = new Set(eligible.map((match) => match.court_id).filter((id): id is string => Boolean(id)));
      const existingMatches = store.matches.filter((match) => currentIds.includes(match.id) && match.tournament_id === tournamentId);
      nextIds = [
        ...currentIds.filter((id) => !existingMatches.some((match) => match.id === id && targetCourtIds.has(match.court_id ?? ""))),
        ...eligible.map((match) => match.id),
      ];
      const nextConfig = withLiveDisplayMatchIds(config, nextIds);
      const presentationConfig = withLiveDisplayView(nextConfig, "broadcast");
      store.brandingConfigs[tournamentId] = JSON.stringify(presentationConfig);
      addDemoAuditLog(tournamentId, profile.role, "DISPLAY_MATCH_SELECTED", `${requestedIds.length} pertandingan dipilih untuk Upcoming Next di display.`);
    }
  } else {
    const supabase = await createClient();
    const { data: currentBranding, error: brandingError } = await supabase
      .from("event_branding")
      .select("config")
      .eq("tournament_id", tournamentId)
      .maybeSingle();
    if (brandingError) return;
    const existingIds = readLiveDisplayMatchIds(currentBranding?.config);

    if (mode === "remove") {
      nextIds = existingIds.filter((id) => !requestedIds.includes(id));
    } else {
      const { data: eligibleMatches, error: matchesError } = await supabase
        .from("matches")
        .select("id, status, court_id, team_a, team_b, bracket_category, bracket_round_index")
        .eq("tournament_id", tournamentId)
        .in("id", requestedIds);
      if (matchesError || !eligibleMatches || eligibleMatches.length !== requestedIds.length) return;
      const readyMatches = eligibleMatches.filter((match) => match.status === "scheduled" && match.court_id && match.team_a && match.team_b);
      if (readyMatches.length !== requestedIds.length) return;

      const currentIds = readLiveDisplayMatchIds(currentBranding?.config);
      const { data: existingMatches, error: existingMatchesError } = currentIds.length
        ? await supabase.from("matches").select("id, court_id").eq("tournament_id", tournamentId).in("id", currentIds)
        : { data: [], error: null };
      if (existingMatchesError) return;
      const targetCourtIds = new Set(readyMatches.map((match) => String(match.court_id)));
      nextIds = [
        ...currentIds.filter((id) => !existingMatches?.some((match) => String(match.id) === id && targetCourtIds.has(String(match.court_id ?? "")))),
        ...readyMatches.map((match) => String(match.id)),
      ];
    }

    const nextConfig = withLiveDisplayMatchIds(currentBranding?.config, nextIds);
    const presentationConfig = withLiveDisplayView(nextConfig, "broadcast");
    const { error: saveError } = await supabase.from("event_branding").upsert({
      tournament_id: tournamentId,
      config: presentationConfig,
      updated_by: profile.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: "tournament_id" });
    if (saveError) {
      console.error("Save live display match selection failed:", saveError.code, saveError.message);
      return;
    }
  }

  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
    revalidatePath("/scoring");
  revalidatePath("/live-display");
}

export async function resetKnockoutSimulationAction(formData: FormData) {
  const { profile, isDemo } = await requireActiveSession();
  if (!canScheduleRole(profile.role)) return;
  const tournamentId = String(formData.get("tournament_id") ?? "");
  if (!isTournamentId(tournamentId)) return;

  if (isDemo) {
    const store = getDemoStore();
    if (profile.role !== "super_admin" && !store.tournamentUsers.some((item) => item.tournament_id === tournamentId && item.user_id === profile.id && item.role === profile.role)) return;
    const knockout = store.matches.filter((match) => match.tournament_id === tournamentId && typeof match.bracket_round_index === "number");
    if (!knockout.length || knockout.some((match) => match.status === "live" || match.status === "paused")) return;
    const byeWinners = new Map(knockout.filter((match) => match.score.winReason === "walkover" && match.winner_team).map((match) => [match.id, match.winner_team!]));
    for (const match of knockout) {
      const isBye = byeWinners.has(match.id);
      if (!isBye) {
        match.status = "scheduled";
        match.winner_team = null;
        const currentScore = normalizeMatchScoreState(match.score, match.category ?? null, match.round_name);
        match.score = createInitialScoreState({ ...currentScore, serving: currentScore.serving });
        match.timing = { startedAtMs: null, accumulatedMs: 0, isRunning: false, endedAtMs: null };
        match.referee_id_at_start = null;
        match.referee_name_at_start = null;
      }
      if ((match.bracket_round_index ?? 0) > 0) {
        match.team_a_name = "";
        match.team_b_name = "";
      }
    }
    for (const feeder of knockout) {
      if (!feeder.next_match_id || !feeder.next_match_side) continue;
      const target = knockout.find((match) => match.id === feeder.next_match_id);
      if (!target) continue;
      const label = `Winner Match #${feeder.match_number ?? ""}`;
      const winner = byeWinners.get(feeder.id);
      if (feeder.next_match_side === "A") target.team_a_name = winner ?? label;
      else target.team_b_name = winner ?? label;
    }
    const configRaw = store.brandingConfigs[tournamentId];
    let config: unknown = {};
    try { config = configRaw ? JSON.parse(configRaw) as unknown : {}; } catch { /* Recover from malformed display config. */ }
    const knockoutIds = new Set(knockout.map((match) => match.id));
    const remainingIds = readLiveDisplayMatchIds(config).filter((id) => !knockoutIds.has(id));
    store.brandingConfigs[tournamentId] = JSON.stringify(withLiveDisplayView(withLiveDisplayMatchIds(config, remainingIds), "broadcast"));
    addDemoAuditLog(tournamentId, profile.role, "KNOCKOUT_SIMULATION_RESET", "Hasil simulasi knockout direset ke skor awal.");
  } else {
    const supabase = await createClient();
    const { data: knockout, error } = await supabase.from("matches")
      .select("id, status, round_name, category, bracket_category, bracket_round_index, match_number, team_a, team_b, winner_team, score_state, scoring_mode, sets_to_win, tiebreak_points, state_version, next_match_id, next_match_side")
      .eq("tournament_id", tournamentId).not("bracket_round_index", "is", null);
    if (error || !knockout?.length || knockout.some((match) => match.status === "live" || match.status === "paused")) return;
    const byeWinners = new Map(knockout.filter((match) => (match.score_state as MatchScoreState | null)?.winReason === "walkover" && match.winner_team).map((match) => [String(match.id), String(match.winner_team)]));
    const teamIds = new Set(knockout.flatMap((match) => [match.team_a, match.team_b]).filter((id): id is string => Boolean(id)));
    const { data: teams } = teamIds.size ? await supabase.from("teams").select("id, team_name").in("id", [...teamIds]) : { data: [] };
    const teamNames = new Map((teams ?? []).map((team) => [String(team.id), String(team.team_name)]));
    const updates = knockout.map(async (match) => {
      const isBye = byeWinners.has(String(match.id));
      const round = Number(match.bracket_round_index ?? 0);
      if (isBye && round === 0) return { error: null };
      const update: Record<string, unknown> = {
        status: isBye ? "completed" : "scheduled",
        winner_team: isBye ? match.winner_team : null,
        score_state: match.score_state,
        state_version: Number(match.state_version ?? 0) + 1,
        started_at: null,
        finished_at: null,
        referee_id_at_start: null,
        referee_name_at_start: null,
        timer_accumulated_ms: 0,
        timer_paused_at: null,
        warmup_started_at: null,
        warmup_ends_at: null,
      };
      const currentScore = normalizeMatchScoreState(match.score_state, match.bracket_category ?? match.category, match.round_name);
      if (!isBye) {
        update.score_state = createInitialScoreState({ ...currentScore, serving: "A" });
        update.scoring_mode = currentScore.scoringMode;
        update.sets_to_win = currentScore.setsToWin;
        update.tiebreak_points = currentScore.tieBreakPoints;
      }
      if (round > 0) {
        update.team_a = null;
        update.team_b = null;
        update.placeholder_a = null;
        update.placeholder_b = null;
      }
      const { error: updateError } = await supabase.from("matches").update(update).eq("id", match.id).eq("tournament_id", tournamentId);
      return { error: updateError };
    });
    const updateResults = await Promise.all(updates);
    if (updateResults.some((item) => item.error)) return;

    for (const feeder of knockout) {
      if (!feeder.next_match_id || !feeder.next_match_side) continue;
      const preservedByeWinner = byeWinners.get(String(feeder.id));
      const winnerTeamId = preservedByeWinner
        ? [feeder.team_a, feeder.team_b].find((id) => id && teamNames.get(id) === preservedByeWinner) ?? null
        : null;
      const placeholderColumn = feeder.next_match_side === "A" ? "placeholder_a" : "placeholder_b";
      const teamColumn = feeder.next_match_side === "A" ? "team_a" : "team_b";
      const { error: feederError } = await supabase.from("matches").update({
        [teamColumn]: winnerTeamId,
        [placeholderColumn]: winnerTeamId ? null : `Winner Match #${feeder.match_number ?? ""}`,
      }).eq("id", feeder.next_match_id).eq("tournament_id", tournamentId);
      if (feederError) return;
    }
    await supabase.from("match_events").delete().eq("tournament_id", tournamentId).in("match_id", knockout.map((match) => String(match.id)));
    const { data: branding } = await supabase.from("event_branding").select("config").eq("tournament_id", tournamentId).maybeSingle();
    const knockoutIds = new Set(knockout.map((match) => String(match.id)));
    const remainingIds = readLiveDisplayMatchIds(branding?.config).filter((id) => !knockoutIds.has(id));
    await supabase.from("event_branding").upsert({
      tournament_id: tournamentId,
      config: withLiveDisplayView(withLiveDisplayMatchIds(branding?.config, remainingIds), "broadcast"),
      updated_by: profile.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: "tournament_id" });
    addDemoAuditLog(tournamentId, profile.role, "KNOCKOUT_SIMULATION_RESET", "Hasil simulasi knockout direset ke skor awal.");
  }

  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath("/scoring");
  revalidatePath("/live-display");
  revalidatePath("/dashboard");
}

export async function resetMatchesSimulationAction(formData: FormData) {
  const { profile, isDemo } = await requireActiveSession();
  if (!canScheduleRole(profile.role)) return;
  const tournamentId = String(formData.get("tournament_id") ?? "");
  if (!isTournamentId(tournamentId)) return;
  const access = await getTournamentAccess(tournamentId);
  if (access.profile.id !== profile.id) return;

  if (isDemo) {
    const store = getDemoStore();
    const members = store.tournamentUsers.some((item) => item.tournament_id === tournamentId && item.user_id === profile.id && item.role === profile.role);
    if (profile.role !== "super_admin" && !members) return;
    const matches = store.matches.filter((match) => match.tournament_id === tournamentId && match.status !== "cancelled");
    if (!matches.length || matches.some((match) => match.status === "live" || match.status === "paused")) return;
    const knockout = matches.filter((match) => typeof match.bracket_round_index === "number");
    const byeWinners = new Map(knockout.filter((match) => match.score.winReason === "walkover" && match.winner_team).map((match) => [match.id, match.winner_team!]));
    for (const match of matches) {
      const isBye = byeWinners.has(match.id);
      if (isBye) continue;
      match.status = "scheduled";
      match.winner_team = null;
      const currentScore = normalizeMatchScoreState(match.score, match.category ?? null, match.round_name);
      match.score = createInitialScoreState({ ...currentScore, serving: "A" });
      match.timing = { startedAtMs: null, accumulatedMs: 0, isRunning: false, endedAtMs: null };
      match.referee_id_at_start = null;
      match.referee_name_at_start = null;
      if (typeof match.bracket_round_index === "number" && match.bracket_round_index > 0) {
        match.team_a_name = "";
        match.team_b_name = "";
      }
    }
    for (const feeder of knockout) {
      if (!feeder.next_match_id || !feeder.next_match_side) continue;
      const target = knockout.find((match) => match.id === feeder.next_match_id);
      if (!target) continue;
      const winner = byeWinners.get(feeder.id);
      const participant = winner ?? `Winner Match #${feeder.match_number ?? ""}`;
      if (feeder.next_match_side === "A") target.team_a_name = participant;
      else target.team_b_name = participant;
    }
    const configRaw = store.brandingConfigs[tournamentId];
    let config: unknown = {};
    try { config = configRaw ? JSON.parse(configRaw) as unknown : {}; } catch { /* Recover from malformed display config. */ }
    store.brandingConfigs[tournamentId] = JSON.stringify(withLiveDisplayView(withLiveDisplayMatchIds(config, []), "broadcast"));
    addDemoAuditLog(tournamentId, profile.role, "MATCH_SIMULATION_RESET", "Skor dan hasil simulasi seluruh pertandingan direset ke 0-0.");
  } else {
    const supabase = await createClient();
    const { data: matches, error } = await supabase.from("matches")
      .select("id, status, round_name, category, bracket_category, bracket_round_index, match_number, team_a, team_b, placeholder_a, placeholder_b, winner_team, score_state, scoring_mode, sets_to_win, tiebreak_points, state_version, next_match_id, next_match_side")
      .eq("tournament_id", tournamentId).neq("status", "cancelled");
    if (error || !matches?.length || matches.some((match) => match.status === "live" || match.status === "paused")) return;
    const knockout = matches.filter((match) => match.bracket_round_index !== null);
    const byeWinners = new Map(knockout.filter((match) => (match.score_state as MatchScoreState | null)?.winReason === "walkover" && match.winner_team).map((match) => [String(match.id), String(match.winner_team)]));
    const teamIds = new Set(knockout.flatMap((match) => [match.team_a, match.team_b]).filter((id): id is string => Boolean(id)));
    const { data: teams } = teamIds.size ? await supabase.from("teams").select("id, team_name").in("id", [...teamIds]) : { data: [] };
    const teamNames = new Map((teams ?? []).map((team) => [String(team.id), String(team.team_name)]));

    const results = await Promise.all(matches.map(async (match) => {
      const bracketIndex = match.bracket_round_index === null ? null : Number(match.bracket_round_index);
      const isBye = bracketIndex !== null && byeWinners.has(String(match.id));
      if (isBye) return { error: null };
      const category = String(match.bracket_category ?? match.category ?? "");
      const current = normalizeMatchScoreState(match.score_state, category, match.round_name);
      const update: Record<string, unknown> = {
        status: "scheduled",
        winner_team: null,
        score_state: createInitialScoreState({
          scoringMode: current.scoringMode,
          setsToWin: current.setsToWin,
          targetGames: current.targetGames,
          tieBreakAt: current.tieBreakAt,
          tieBreakPoints: current.tieBreakPoints,
          decidingMatchTieBreak: current.decidingMatchTieBreak,
          decidingMatchTieBreakPoints: current.decidingMatchTieBreakPoints,
          gamePointTarget: current.gamePointTarget,
          gamePointWinByTwo: current.gamePointWinByTwo,
          ...(current.ruleConfigSource ? { ruleConfigSource: current.ruleConfigSource } : {}),
          serving: "A",
        }),
        scoring_mode: current.scoringMode,
        sets_to_win: current.setsToWin,
        tiebreak_points: current.tieBreakPoints,
        state_version: Number(match.state_version ?? 0) + 1,
        started_at: null,
        finished_at: null,
        referee_id_at_start: null,
        referee_name_at_start: null,
        timer_accumulated_ms: 0,
        timer_paused_at: null,
        warmup_started_at: null,
        warmup_ends_at: null,
      };
      if (bracketIndex !== null && bracketIndex > 0) {
        update.team_a = null;
        update.team_b = null;
        update.placeholder_a = null;
        update.placeholder_b = null;
      }
      const { error: updateError } = await supabase.from("matches").update(update).eq("id", match.id).eq("tournament_id", tournamentId);
      return { error: updateError };
    }));
    if (results.some((result) => result.error)) return;

    for (const feeder of knockout) {
      if (!feeder.next_match_id || !feeder.next_match_side) continue;
      const byeWinner = byeWinners.get(String(feeder.id));
      const winnerId = byeWinner ? [feeder.team_a, feeder.team_b].find((id) => id && teamNames.get(String(id)) === byeWinner) ?? null : null;
      const side = feeder.next_match_side;
      const { error: advanceError } = await supabase.from("matches").update({
        [side === "A" ? "team_a" : "team_b"]: winnerId,
        [side === "A" ? "placeholder_a" : "placeholder_b"]: winnerId ? null : `Winner Match #${feeder.match_number ?? ""}`,
      }).eq("id", feeder.next_match_id).eq("tournament_id", tournamentId);
      if (advanceError) return;
    }

    const { error: eventsError } = await supabase.from("match_events").delete().eq("tournament_id", tournamentId).in("match_id", matches.map((match) => String(match.id)));
    if (eventsError) return;
    const { data: branding } = await supabase.from("event_branding").select("config").eq("tournament_id", tournamentId).maybeSingle();
    const { error: brandingError } = await supabase.from("event_branding").upsert({
      tournament_id: tournamentId,
      config: withLiveDisplayView(withLiveDisplayMatchIds(branding?.config, []), "broadcast"),
      updated_by: profile.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: "tournament_id" });
    if (brandingError) return;
  }

  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  revalidatePath("/scoring");
  revalidatePath("/live-display");
  revalidatePath("/dashboard");
}

export async function assignMatchCourtAction(formData: FormData) {
  const { profile, isDemo } = await requireActiveSession();
  if (!canScheduleRole(profile.role)) return;

  const tournamentId = String(formData.get("tournament_id") ?? "");
  const matchId = String(formData.get("match_id") ?? "");
  const courtId = String(formData.get("court_id") ?? "").trim() || null;

  if (isDemo) {
    const store = getDemoStore();
    const match = store.matches.find((m) => m.id === matchId && m.tournament_id === tournamentId);
    if (match) {
      match.court_id = courtId;
      addDemoAuditLog(tournamentId, profile.role, "MATCH_COURT", `Update court pada Match ${match.match_number}.`);
    }
  } else {
    const supabase = await createClient();
    await supabase
      .from("matches")
      .update({ court_id: courtId })
      .eq("id", matchId)
      .eq("tournament_id", tournamentId);
  }

  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath("/scoring");
  revalidatePath("/live-display");
}

export async function saveMatchScheduleAction(formData: FormData) {
  const { profile, isDemo } = await requireActiveSession();
  if (!canScheduleRole(profile.role)) return;
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const matchId = String(formData.get("match_id") ?? "");
  const courtId = String(formData.get("court_id") ?? "").trim();
  const refereeId = String(formData.get("assigned_referee_id") ?? "").trim() || null;
  const courtOrder = Number(formData.get("court_order"));
  const scheduledAtInput = String(formData.get("scheduled_at") ?? "").trim();
  const offset = Number(formData.get("timezone_offset_minutes"));
  const localDate = scheduledAtInput ? new Date(`${scheduledAtInput}${scheduledAtInput.length === 16 ? ":00" : ""}Z`) : null;
  const scheduledAt = localDate && Number.isFinite(offset) ? new Date(localDate.getTime() + offset * 60_000) : null;
  if (!tournamentId || !matchId || !courtId || !Number.isInteger(courtOrder) || courtOrder < 1 || courtOrder > 999
    || !scheduledAt || Number.isNaN(scheduledAt.getTime()) || Math.abs(offset) > 840) return;

  if (isDemo) {
    const store = getDemoStore();
    const match = store.matches.find((item) => item.id === matchId && item.tournament_id === tournamentId);
    const court = store.courts.find((item) => item.id === courtId && item.tournament_id === tournamentId && item.is_active);
    if (!match || !court || match.status !== "scheduled") return;
    if (refereeId && !store.refereeAccounts.some((referee) => referee.id === refereeId && referee.is_active
      && store.tournamentUsers.some((membership) => membership.tournament_id === tournamentId && membership.user_id === refereeId && membership.role === "referee"))) return;
    const previousCourtId = match.court_id;
    const targetQueue = store.matches.filter((item) => item.tournament_id === tournamentId && item.court_id === courtId && item.status === "scheduled" && item.id !== matchId)
      .sort((a, b) => (a.court_order ?? 9999) - (b.court_order ?? 9999) || Date.parse(a.scheduled_at ?? "") - Date.parse(b.scheduled_at ?? ""));
    targetQueue.splice(Math.min(courtOrder - 1, targetQueue.length), 0, match);
    match.court_id = courtId;
    match.assigned_referee_id = refereeId;
    match.scheduled_at = scheduledAt.toISOString();
    targetQueue.forEach((item, index) => { item.court_order = index + 1; });
    if (previousCourtId && previousCourtId !== courtId) {
      store.matches.filter((item) => item.tournament_id === tournamentId && item.court_id === previousCourtId && item.status === "scheduled")
        .sort((a, b) => (a.court_order ?? 9999) - (b.court_order ?? 9999))
        .forEach((item, index) => { item.court_order = index + 1; });
    }
    addDemoAuditLog(tournamentId, profile.role, "MATCH_SCHEDULE_UPDATED", `Match ${match.match_number} diatur ke ${court.court_name ?? `Court ${court.court_number}`} urutan ${courtOrder}.`);
  } else {
    const supabase = await createClient();
    const [courtResult, matchResult, refereeResult] = await Promise.all([
      supabase.from("courts").select("id").eq("id", courtId).eq("tournament_id", tournamentId).eq("is_active", true).maybeSingle(),
      supabase.from("matches").select("id, status, court_id, court_order").eq("id", matchId).eq("tournament_id", tournamentId).maybeSingle(),
      refereeId
        ? supabase.from("profiles").select("id").eq("id", refereeId).eq("role", "referee").eq("is_active", true).eq("approval_status", "approved").maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);
    if (!courtResult.data || !matchResult.data || matchResult.data.status !== "scheduled") return;
    if (refereeId) {
      if (!refereeResult.data) return;
      const { data: membership } = await supabase.from("tournament_users").select("user_id").eq("tournament_id", tournamentId).eq("user_id", refereeId).eq("role", "referee").maybeSingle();
      if (!membership) return;
      const { data: liveMatches } = await supabase.from("matches").select("id, assigned_referee_id, court_id")
        .eq("tournament_id", tournamentId).in("status", ["live", "paused"]).neq("id", matchId);
      const liveCourtIds = [...new Set((liveMatches ?? []).map((item) => item.court_id).filter((value): value is string => Boolean(value)))];
      const { data: liveCourts } = liveCourtIds.length
        ? await supabase.from("courts").select("id, assigned_referee").in("id", liveCourtIds)
        : { data: [] };
      const courtReferees = new Map((liveCourts ?? []).map((item) => [String(item.id), item.assigned_referee ? String(item.assigned_referee) : null]));
      if ((liveMatches ?? []).some((item) => (item.assigned_referee_id ?? (item.court_id ? courtReferees.get(item.court_id) : null)) === refereeId)) return;
    }
    const [targetQueueResult, oldQueueResult] = await Promise.all([
      supabase.from("matches").select("id, court_order, scheduled_at, match_number").eq("tournament_id", tournamentId).eq("court_id", courtId).eq("status", "scheduled").neq("id", matchId),
      matchResult.data.court_id && matchResult.data.court_id !== courtId
        ? supabase.from("matches").select("id, court_order").eq("tournament_id", tournamentId).eq("court_id", matchResult.data.court_id).eq("status", "scheduled").neq("id", matchId)
        : Promise.resolve({ data: [], error: null }),
    ]);
    if (targetQueueResult.error || oldQueueResult.error) return;
    const targetQueue = [...(targetQueueResult.data ?? [])].sort((a, b) =>
      Number(a.court_order ?? 9999) - Number(b.court_order ?? 9999)
      || Date.parse(a.scheduled_at ?? "") - Date.parse(b.scheduled_at ?? "")
      || Number(a.match_number ?? 0) - Number(b.match_number ?? 0));
    const position = Math.min(courtOrder - 1, targetQueue.length);
    targetQueue.splice(position, 0, { id: matchId, court_order: position + 1, scheduled_at: scheduledAt.toISOString(), match_number: null });
    const { error } = await supabase.from("matches").update({
      court_id: courtId,
      assigned_referee_id: refereeId,
      court_order: position + 1,
      scheduled_at: scheduledAt.toISOString(),
    }).eq("id", matchId).eq("tournament_id", tournamentId);
    if (error) {
      console.error("Save match schedule failed:", error.code, error.message);
      return;
    }
    const targetOrderUpdates = targetQueue.filter((item) => item.id !== matchId).map((item, index) =>
      supabase.from("matches").update({ court_order: index < position ? index + 1 : index + 2 }).eq("id", item.id).eq("tournament_id", tournamentId));
    const oldOrderUpdates = (oldQueueResult.data ?? []).map((item, index) =>
      supabase.from("matches").update({ court_order: index + 1 }).eq("id", item.id).eq("tournament_id", tournamentId));
    const orderResults = await Promise.all([...targetOrderUpdates, ...oldOrderUpdates]);
    if (orderResults.some((result) => result.error)) {
      console.error("Resequence court queue failed:", orderResults.find((result) => result.error)?.error?.message);
      return;
    }
  }
  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  revalidatePath("/scoring");
  revalidatePath("/live-display");
  revalidatePath("/dashboard");
}

export async function deleteMatchAction(formData: FormData) {
  const { profile, isDemo } = await requireActiveSession();
  if (profile.role !== "super_admin" && profile.role !== "operator" && profile.role !== "tournament_operator") {
    return;
  }

  const tournamentId = String(formData.get("tournament_id") ?? "");
  const matchId = String(formData.get("match_id") ?? "");
  if (!tournamentId || !matchId) return;
  const access = await getTournamentAccess(tournamentId);
  if (access.profile.id !== profile.id || !canScheduleRole(access.profile.role)) return;

  if (isDemo) {
    const store = getDemoStore();
    store.matches = store.matches.filter(
      (m) => !(m.id === matchId && m.tournament_id === tournamentId),
    );
    addDemoAuditLog(tournamentId, profile.role, "MATCH_DELETED", `Menghapus match (${matchId.slice(0, 8)}).`);
  } else {
    const supabase = await createClient();
    const { data: deleted, error } = await supabase.from("matches").delete().eq("id", matchId).eq("tournament_id", tournamentId).select("id").maybeSingle();
    if (error || !deleted) {
      if (error) console.error("Delete match failed:", error.code, error.message);
      else console.warn("Delete match affected zero rows", { tournamentId, matchId });
      return;
    }
  }

  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  revalidatePath("/scoring");
  revalidatePath("/live-display");
  revalidatePath("/dashboard");
  revalidatePath("/tournaments");
}

export async function generateGroupStageAction(_previousState: ActionFeedback, formData: FormData): Promise<ActionFeedback> {
  const { profile, isDemo } = await requireActiveSession();
  if (isDemo) return { error: "Mode demo tidak mendukung pembuatan group stage. Gunakan project Supabase dev." };
  if (!canScheduleRole(profile.role)) return { error: "Hanya Operator atau Super Admin yang dapat membuat jadwal group stage." };
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const category = String(formData.get("category") ?? "");
  const preset = TOURNAMENT_CATEGORIES.find((item) => item.id === category);
  if (!isTournamentId(tournamentId) || !preset) return { error: "Pilih turnamen dan kategori resmi yang valid." };
  const participantIds = [...new Set(formData.getAll("participant_ids").map((value) => String(value).trim()).filter(Boolean))];
  if (participantIds.length < 3 || participantIds.length > preset.teams) return { error: `Kategori ini membutuhkan 3 sampai ${preset.teams} peserta.` };
  const firstMatchAtInput = String(formData.get("first_match_at") ?? "").trim();
  const offset = Number(formData.get("timezone_offset_minutes"));
  const interval = Number(formData.get("match_interval_minutes"));
  const localDate = firstMatchAtInput ? new Date(`${firstMatchAtInput}${firstMatchAtInput.length === 16 ? ":00" : ""}Z`) : null;
  const firstMatchAt = localDate && Number.isFinite(offset) ? new Date(localDate.getTime() + offset * 60_000) : null;
  if (!firstMatchAt || Number.isNaN(firstMatchAt.getTime()) || Math.abs(offset) > 840 || firstMatchAt.getTime() < Date.now()) return { error: "Pilih waktu mulai group stage yang masih berlaku." };
  if (![60, 90, 120].includes(interval)) return { error: "Pilih interval pertandingan yang tersedia." };

  const supabase = await createClient();
  const [teamsResult, courtsResult, matchesResult, savedRulesResult] = await Promise.all([
    supabase.from("teams").select("id, team_name, category, seed_number, group_name").eq("tournament_id", tournamentId).eq("category", category).in("id", participantIds).order("seed_number", { ascending: true, nullsFirst: true }).order("team_name"),
    supabase.from("courts").select("id, court_number, court_name, assigned_referee").eq("tournament_id", tournamentId).eq("is_active", true).not("assigned_referee", "is", null).order("court_number"),
    supabase.from("matches").select("id, status, court_id, court_order, scheduled_at, category, stage").eq("tournament_id", tournamentId),
    supabase.from("tournament_scoring_rules").select("config").eq("tournament_id", tournamentId).eq("category", category).eq("stage", "group").maybeSingle(),
  ]);
  if (teamsResult.error || teamsResult.data?.length !== participantIds.length) return { error: "Peserta yang dipilih tidak ditemukan pada kategori/turnamen ini." };
  if (courtsResult.error || matchesResult.error || (savedRulesResult.error && !isScoringRulesTableUnavailable(savedRulesResult.error))) return { error: "Data court atau jadwal gagal dibaca." };
  const refereeIds = [...new Set((courtsResult.data ?? []).map((court) => String(court.assigned_referee)))];
  const refereeResult = refereeIds.length ? await supabase.from("profiles").select("id, role, is_active, approval_status").in("id", refereeIds) : { data: [], error: null };
  if (refereeResult.error) return { error: "Status akun wasit tidak dapat diverifikasi." };
  const activeRefs = new Set((refereeResult.data ?? []).filter((ref) => ref.role === "referee" && ref.is_active && ref.approval_status === "approved").map((ref) => String(ref.id)));
  const courts = (courtsResult.data ?? []).filter((court) => activeRefs.has(String(court.assigned_referee)));
  if (!courts.length) return { error: "Tetapkan wasit resmi pada minimal satu court aktif sebelum membuat group stage." };
  if ((matchesResult.data ?? []).some((match) => match.category === category && match.stage === "group")) return { error: "Jadwal group stage kategori ini sudah ada. Hapus jadwal lama sebelum membuat ulang." };

  const selectedTeams = teamsResult.data ?? [];
  const hasAssignedGroups = selectedTeams.some((team) => Boolean(team.group_name));
  if (hasAssignedGroups && selectedTeams.some((team) => !team.group_name)) {
    return { error: "Tentukan grup untuk semua tim kategori ini sebelum membuat jadwal." };
  }
  let groups: { groupName: string; teams: typeof selectedTeams }[];
  if (hasAssignedGroups) {
    groups = groupNames(preset.groups).map((groupName) => ({
      groupName,
      teams: selectedTeams.filter((team) => team.group_name === groupName),
    })).filter((group) => group.teams.length > 0);
    if (groups.some((group) => group.teams.length > preset.teamsPerGroup)) {
      return { error: `Setiap grup maksimal ${preset.teamsPerGroup} tim.` };
    }
  } else {
    const names = groupNames(Math.min(preset.groups, Math.ceil(participantIds.length / preset.teamsPerGroup)));
    groups = names.map((groupName) => ({ groupName, teams: [] as typeof selectedTeams }));
    selectedTeams.forEach((team, index) => groups[index % groups.length].teams.push(team));
  }
  const fixtures = groups.flatMap(({ groupName, teams }) => {
    const groupFixtures: { groupName: string; teamA: string; teamB: string }[] = [];
    for (let a = 0; a < teams.length; a += 1) for (let b = a + 1; b < teams.length; b += 1) groupFixtures.push({ groupName, teamA: teams[a].id, teamB: teams[b].id });
    return groupFixtures;
  });
  const matchCountResult = await supabase.from("matches").select("match_number").eq("tournament_id", tournamentId).order("match_number", { ascending: false }).limit(1).maybeSingle();
  if (matchCountResult.error) return { error: "Nomor jadwal group stage tidak dapat ditentukan." };
  const matchNumber = Number(matchCountResult.data?.match_number ?? 0) + 1;
  const busy = new Map(courts.map((court) => [String(court.id), [] as { start: number; end: number }[]]));
  const duration = interval * 60_000;
  const now = Date.now();
  for (const existing of matchesResult.data ?? []) {
    if (!existing.court_id || !busy.has(String(existing.court_id)) || ["completed", "cancelled"].includes(existing.status)) continue;
    const start = existing.status === "live" || existing.status === "paused" ? now : existing.scheduled_at ? Date.parse(existing.scheduled_at) : firstMatchAt.getTime();
    if (Number.isFinite(start)) busy.get(String(existing.court_id))!.push({ start, end: start + duration });
  }
  const courtOrders = new Map(courts.map((court) => [String(court.id), (matchesResult.data ?? []).filter((match) => match.court_id === court.id).reduce((max, match) => Math.max(max, Number(match.court_order ?? 0)), 0)]));
  const rows = fixtures.map((fixture, index) => {
    const savedConfig = savedRulesResult.data?.config ?? null;
    const rules = applyScoringRuleOverrides(category, "group", savedConfig);
    const courtIndex = index % courts.length;
    const court = courts[courtIndex];
    const wave = Math.floor(index / courts.length);
    const requested = firstMatchAt.getTime() + wave * duration;
    let start = requested;
    for (const slot of busy.get(String(court.id))!.sort((a, b) => a.start - b.start)) if (start < slot.end && start + duration > slot.start) start = slot.end;
    busy.get(String(court.id))!.push({ start, end: start + duration });
    return {
      tournament_id: tournamentId,
      category,
      stage: "group",
      group_name: fixture.groupName,
      bracket_category: category,
      round_name: `Group ${fixture.groupName}`,
      match_number: matchNumber + index,
      status: "scheduled",
      court_id: court.id,
      assigned_referee_id: court.assigned_referee,
      court_order: (courtOrders.set(String(court.id), (courtOrders.get(String(court.id)) ?? 0) + 1), courtOrders.get(String(court.id))),
      scheduled_at: new Date(start).toISOString(),
      team_a: fixture.teamA,
      team_b: fixture.teamB,
      scoring_mode: rules.scoringMode,
      sets_to_win: rules.setsToWin,
      tiebreak_points: rules.tieBreakPoints,
      score_state: createInitialScoreState({ ...rules, ...(savedConfig ? { ruleConfigSource: "tournament" as const } : {}) }),
      timer_accumulated_ms: 0,
      created_by: profile.id,
    };
  });
  const { data: inserted, error: insertError } = await supabase.from("matches").insert(rows).select("id");
  if (insertError) {
    console.error("Generate group fixtures failed:", insertError.code, insertError.message);
    return { error: "Jadwal group stage gagal disimpan." };
  }
  const teamGroupUpdates = groups.flatMap((group) => group.teams.map((team) => supabase.from("teams").update({ group_name: group.groupName }).eq("id", team.id).eq("tournament_id", tournamentId)));
  const results = await Promise.all(teamGroupUpdates);
  if (results.some((result) => result.error)) {
    const restoreGroups = (teamsResult.data ?? []).map((team) => supabase.from("teams").update({ group_name: team.group_name }).eq("id", team.id).eq("tournament_id", tournamentId));
    await Promise.all(restoreGroups);
    await supabase.from("matches").delete().in("id", (inserted ?? []).map((match) => match.id));
    return { error: "Jadwal dibatalkan karena grup peserta tidak dapat disimpan." };
  }
  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath("/scoring");
  revalidatePath("/live-display");
  return { success: `${groups.length} grup dan ${rows.length} jadwal group stage dibuat otomatis.`, savedAt: Date.now() };
}

export async function generateKnockoutBracketAction(
  _previousState: ActionFeedback,
  formData: FormData,
): Promise<ActionFeedback> {
  const { profile, isDemo } = await requireActiveSession();
  if (!canScheduleRole(profile.role)) {
    return { error: "Hanya Operator atau Super Admin yang dapat menyusun bracket pertandingan." };
  }

  const tournamentId = String(formData.get("tournament_id") ?? "");
  if (!isTournamentId(tournamentId)) return { error: "ID turnamen tidak valid." };

  const selectedCategory = String(formData.get("category") ?? "").trim() || "__uncategorized__";
  const category = selectedCategory === "__uncategorized__" ? null : selectedCategory;
  const participantSource = String(formData.get("participant_source") ?? "registered");
  const fromGroups = participantSource === "group_qualifiers";
  const manualRoundOf16 = participantSource === "manual_round_of_16";
  if (fromGroups && !category) return { error: "Pilih kategori resmi untuk mengambil peserta dari klasemen grup." };
  const replaceExisting = formData.get("replace_existing") === "true";
  const firstMatchAtInput = String(formData.get("first_match_at") ?? "").trim();
  const timezoneOffsetMinutes = Number(formData.get("timezone_offset_minutes"));
  const matchIntervalMinutes = Number(formData.get("match_interval_minutes"));
  const firstMatchAtBase = firstMatchAtInput ? new Date(`${firstMatchAtInput}${firstMatchAtInput.length === 16 ? ":00" : ""}Z`) : null;
  const firstMatchAt = firstMatchAtBase && Number.isFinite(timezoneOffsetMinutes)
    ? new Date(firstMatchAtBase.getTime() + timezoneOffsetMinutes * 60_000)
    : null;
  let participantIds = [...new Set(formData.getAll("participant_ids").map((value) => String(value).trim()).filter(Boolean))];
  if (manualRoundOf16 && participantIds.length !== 16) return { error: "Babak 16 besar manual harus berisi tepat 16 tim yang berbeda." };
  if (!fromGroups && participantIds.length < 2) return { error: "Kategori ini membutuhkan minimal dua peserta." };
  if (!firstMatchAt || Number.isNaN(firstMatchAt.getTime()) || Math.abs(timezoneOffsetMinutes) > 840 || firstMatchAt.getTime() < Date.now()) {
    return { error: "Pilih waktu match pertama yang valid dan belum berlalu." };
  }
  if (![60, 90, 120].includes(matchIntervalMinutes)) return { error: "Pilih interval jadwal match yang valid." };

  type Entrant = { id: string; team_name: string; category: string | null };
  type ExistingSchedule = { id: string; match_number: number | null; bracket_round_index?: number | null; bracket_category?: string | null; category?: string | null; status?: string; court_id?: string | null; court_order?: number | null; scheduled_at?: string | null };
  type ScheduleCourt = { id: string; court_number: number; court_name: string; referee_id: string; referee_name: string };
  let entrants: Entrant[] = [];
  let existingMatches: ExistingSchedule[] = [];
  let scheduleCourts: ScheduleCourt[] = [];
  let groupQualifierOrder = manualRoundOf16;
  let store: ReturnType<typeof getDemoStore> | null = null;
  let supabase: Awaited<ReturnType<typeof createClient>> | null = null;

  if (isDemo) {
    store = getDemoStore();
    if (profile.role !== "super_admin") {
      const hasMembership = store.tournamentUsers.some(
        (membership) => membership.tournament_id === tournamentId && membership.user_id === profile.id && membership.role === profile.role,
      );
      if (!hasMembership) return { error: "Anda tidak memiliki akses pada turnamen ini." };
    }
    const requested = fromGroups ? [] : store.teams.filter((team) => participantIds.includes(team.id) && team.tournament_id === tournamentId);
    if (!fromGroups && requested.length !== participantIds.length) return { error: "Ada peserta yang tidak terdaftar pada turnamen ini." };
    if (!fromGroups && requested.some((team) => normalizeCategory(team.category) !== normalizeCategory(category))) {
      return { error: "Seluruh peserta harus berasal dari kategori yang sama." };
    }
    if (fromGroups) {
      const categoryTeams = store.teams.filter((team) => team.tournament_id === tournamentId
        && normalizeCategory(team.category) === normalizeCategory(category));
      if (categoryTeams.some((team) => !team.group_name)) {
        return { error: "Tentukan grup untuk semua tim kategori sebelum mengambil juara dan runner-up." };
      }
      const groupOrder = [...new Set(categoryTeams.map((team) => String(team.group_name)))].sort();
      if (!groupOrder.length) {
        return { error: "Pastikan semua peserta kategori mempunyai grup sebelum mengambil juara dan runner-up." };
      }
      const qualificationByGroup = [] as ReturnType<typeof calculateStandings>[];
      for (const groupName of groupOrder) {
        const teamsInGroup = categoryTeams.filter((team) => team.group_name === groupName);
        const groupMatches = store.matches.filter((match) => match.tournament_id === tournamentId
          && match.stage === "group" && match.group_name === groupName
          && normalizeCategory(match.category ?? null) === normalizeCategory(category));
        const expectedMatchCount = (teamsInGroup.length * (teamsInGroup.length - 1)) / 2;
        if (teamsInGroup.length < 2 || groupMatches.length !== expectedMatchCount
          || groupMatches.some((match) => match.status !== "completed" || !match.winner_team)) {
          return { error: `Semua match Grup ${groupName} harus selesai dan memiliki hasil sebelum juara grup diambil.` };
        }
        const standings = calculateStandings(teamsInGroup.map((team) => ({ id: team.id, team_name: team.team_name, category: team.category ?? null })), groupMatches.map((match) => ({
          status: match.status,
          team_a_name: match.team_a_name,
          team_b_name: match.team_b_name,
          winner_team: match.winner_team,
          score: match.score,
        })));
        if (standings.length < 2) return { error: `Grup ${groupName} belum memiliki dua tim untuk lolos.` };
        qualificationByGroup.push(standings.slice(0, 2));
      }

      // Cross-group seed: each first-round pairing is a group winner versus a different group's runner-up.
      const qualifiers: Entrant[] = [];
      for (let index = 0; index < groupOrder.length; index += 2) {
        const left = qualificationByGroup[index] ?? [];
        const right = qualificationByGroup[index + 1] ?? [];
        if (!right.length) {
          qualifiers.push(...left.map((row) => ({ id: row.teamId, team_name: row.teamName, category })));
          continue;
        }
        qualifiers.push(
          { id: left[0].teamId, team_name: left[0].teamName, category },
          { id: right[1]?.teamId ?? right[0].teamId, team_name: right[1]?.teamName ?? right[0].teamName, category },
          { id: right[0].teamId, team_name: right[0].teamName, category },
          { id: left[1]?.teamId ?? left[0].teamId, team_name: left[1]?.teamName ?? left[0].teamName, category },
        );
      }
      entrants = qualifiers;
      participantIds = qualifiers.map((team) => team.id);
      groupQualifierOrder = true;
    } else {
      entrants = participantIds.map((id) => {
        const team = requested.find((item) => item.id === id)!;
        return { id: team.id, team_name: team.team_name, category: team.category };
      });
    }
    const refereeAccounts = new Map(store.refereeAccounts.filter((referee) => referee.is_active).map((referee) => [referee.id, referee.full_name]));
    scheduleCourts = store.courts
      .filter((court) => court.tournament_id === tournamentId && court.is_active && court.assigned_referee && refereeAccounts.has(court.assigned_referee))
      .sort((a, b) => a.court_number - b.court_number)
      .map((court) => ({ id: court.id, court_number: court.court_number, court_name: court.court_name ?? `Court ${court.court_number}`, referee_id: court.assigned_referee!, referee_name: refereeAccounts.get(court.assigned_referee!)! }));
    existingMatches = store.matches.filter((match) => match.tournament_id === tournamentId).map((match) => ({ id: match.id, match_number: match.match_number, bracket_round_index: match.bracket_round_index, category: match.category, status: match.status, court_id: match.court_id, court_order: match.court_order, scheduled_at: match.scheduled_at }));
    const hasExistingBracket = existingMatches.some((match) => match.bracket_round_index != null && normalizeCategory(match.category ?? null) === normalizeCategory(category));
    if (hasExistingBracket && !replaceExisting) return { error: "Bracket kategori ini sudah ada. Centang opsi ganti bracket jika ingin menyusunnya ulang." };
    if (replaceExisting) {
      store.matches = store.matches.filter((match) =>
        !(match.tournament_id === tournamentId && match.bracket_round_index != null && normalizeCategory(match.category ?? null) === normalizeCategory(category)),
      );
      existingMatches = store.matches.filter((match) => match.tournament_id === tournamentId).map((match) => ({ id: match.id, match_number: match.match_number, bracket_round_index: match.bracket_round_index, category: match.category, status: match.status, court_id: match.court_id, court_order: match.court_order, scheduled_at: match.scheduled_at }));
    }
  } else {
    supabase = await createClient();
    if (fromGroups) {
      const [groupTeamsResult, groupMatchesResult] = await Promise.all([
        supabase.from("teams").select("id, team_name, category, group_name").eq("tournament_id", tournamentId).eq("category", category).order("group_name").order("team_name"),
        supabase.from("matches").select("id, group_name, status, winner_team, team_a, team_b, round_name, stage, score_state, team_a_row:teams!matches_team_a_fkey(team_name), team_b_row:teams!matches_team_b_fkey(team_name)").eq("tournament_id", tournamentId).eq("category", category).eq("stage", "group").order("match_number"),
      ]);
      if (groupTeamsResult.error || groupMatchesResult.error) return { error: "Klasemen group stage tidak dapat dibaca." };
      if ((groupTeamsResult.data ?? []).some((team) => !team.group_name)) {
        return { error: "Tentukan grup untuk semua tim kategori sebelum mengambil juara dan runner-up." };
      }
      const groupedTeams = new Map<string, typeof groupTeamsResult.data>();
      for (const team of groupTeamsResult.data ?? []) {
        if (!team.group_name) continue;
        const entries = groupedTeams.get(team.group_name) ?? [];
        entries.push(team);
        groupedTeams.set(team.group_name, entries);
      }
      if (!groupedTeams.size) return { error: "Buat group stage dan klasemen terlebih dahulu." };
      const groupOrder = [...groupedTeams.keys()].sort();
      const qualifiers: { id: string; team_name: string; category: string | null }[] = [];
      for (const groupName of groupOrder) {
        const teams = groupedTeams.get(groupName) ?? [];
        const matches = (groupMatchesResult.data ?? []).filter((match) => match.group_name === groupName);
        const requiredMatchCount = (teams.length * (teams.length - 1)) / 2;
        if (matches.length !== requiredMatchCount || matches.some((match) => match.status !== "completed" || !match.winner_team)) {
          return { error: `Semua pertandingan Grup ${groupName} harus selesai sebelum peserta knockout diambil.` };
        }
        const oneTeam = (value: unknown) => Array.isArray(value) ? (value[0] as { team_name?: string } | undefined) : value as { team_name?: string } | null;
        const standings = calculateStandings(teams.map((team) => ({ id: team.id, team_name: team.team_name, category: team.category })), matches.map((match) => ({
          status: match.status,
          team_a_id: match.team_a,
          team_b_id: match.team_b,
          team_a_name: oneTeam(match.team_a_row)?.team_name ?? null,
          team_b_name: oneTeam(match.team_b_row)?.team_name ?? null,
          winner_team: match.winner_team,
          score: normalizeMatchScoreState(match.score_state, category, match.stage ?? match.round_name),
        })));
        qualifiers.push(...standings.slice(0, 2).map((row) => ({ id: row.teamId, team_name: row.teamName, category })));
      }
      if (qualifiers.length < 2) return { error: "Belum cukup peserta lolos dari group stage." };
      // Cross-group seeding: each opening pairing uses a group winner against a different group's runner-up.
      const qualificationByGroup = groupOrder.map((groupName) => {
        const teams = groupedTeams.get(groupName) ?? [];
        const matches = (groupMatchesResult.data ?? []).filter((match) => match.group_name === groupName);
        const oneTeam = (value: unknown) => Array.isArray(value) ? (value[0] as { team_name?: string } | undefined) : value as { team_name?: string } | null;
        return calculateStandings(teams.map((team) => ({ id: team.id, team_name: team.team_name, category: team.category })), matches.map((match) => ({ status: match.status, team_a_id: match.team_a, team_b_id: match.team_b, team_a_name: oneTeam(match.team_a_row)?.team_name ?? null, team_b_name: oneTeam(match.team_b_row)?.team_name ?? null, winner_team: match.winner_team, score: normalizeMatchScoreState(match.score_state, category, match.stage ?? match.round_name) }))).slice(0, 2);
      });
      const crossSeeded: { id: string; team_name: string; category: string | null }[] = [];
      for (let index = 0; index < groupOrder.length; index += 2) {
        const left = qualificationByGroup[index] ?? [];
        const right = qualificationByGroup[index + 1] ?? [];
        if (!right.length) {
          crossSeeded.push(...left.map((row) => ({ id: row.teamId, team_name: row.teamName, category })));
          continue;
        }
        crossSeeded.push({ id: left[0].teamId, team_name: left[0].teamName, category }, { id: right[1]?.teamId ?? right[0].teamId, team_name: right[1]?.teamName ?? right[0].teamName, category });
        crossSeeded.push({ id: right[0].teamId, team_name: right[0].teamName, category }, { id: left[1]?.teamId ?? left[0].teamId, team_name: left[1]?.teamName ?? left[0].teamName, category });
      }
      participantIds = crossSeeded.map((team) => team.id);
      groupQualifierOrder = true;
    }
    const [teamsResult, matchesResult, courtsResult] = await Promise.all([
      supabase.from("teams").select("id, team_name, category").eq("tournament_id", tournamentId).in("id", participantIds),
      supabase.from("matches").select("id, match_number, bracket_round_index, bracket_category, status, court_id, court_order, scheduled_at").eq("tournament_id", tournamentId),
      supabase.from("courts").select("id, court_number, court_name, assigned_referee, is_active").eq("tournament_id", tournamentId).eq("is_active", true).not("assigned_referee", "is", null).order("court_number", { ascending: true }),
    ]);
    if (teamsResult.error || teamsResult.data?.length !== participantIds.length) return { error: "Ada peserta yang tidak terdaftar pada turnamen ini." };
    if (matchesResult.error) return { error: "Jadwal turnamen tidak dapat dimuat untuk mencegah bentrok court." };
    if ((teamsResult.data ?? []).some((team) => normalizeCategory(team.category) !== normalizeCategory(category))) {
      return { error: "Seluruh peserta harus berasal dari kategori yang sama." };
    }
    entrants = participantIds.map((id) => {
      const team = teamsResult.data!.find((item) => item.id === id)!;
      return { id: team.id, team_name: team.team_name, category: team.category };
    });
    existingMatches = (matchesResult.data ?? []) as ExistingSchedule[];
    const refereeIds = [...new Set((courtsResult.data ?? []).map((court) => String(court.assigned_referee)).filter(Boolean))];
    const refereeResult = refereeIds.length
      ? await supabase.from("profiles").select("id, full_name, is_active, role, approval_status").in("id", refereeIds)
      : { data: [], error: null };
    if (courtsResult.error || refereeResult.error) return { error: "Court atau data wasit tidak dapat dimuat untuk penjadwalan otomatis." };
    const refereeMap = new Map((refereeResult.data ?? [])
      .filter((referee) => referee.is_active && referee.role === "referee" && referee.approval_status === "approved")
      .map((referee) => [String(referee.id), String(referee.full_name ?? "Wasit")]));
    scheduleCourts = (courtsResult.data ?? [])
      .filter((court) => refereeMap.has(String(court.assigned_referee)))
      .map((court) => ({
        id: String(court.id),
        court_number: Number(court.court_number),
        court_name: String(court.court_name ?? `Court ${court.court_number}`),
        referee_id: String(court.assigned_referee),
        referee_name: refereeMap.get(String(court.assigned_referee))!,
      }));
    const hasExistingBracket = existingMatches.some((match) => match.bracket_round_index != null && normalizeCategory(match.bracket_category ?? null) === normalizeCategory(category));
    if (hasExistingBracket && !replaceExisting) return { error: "Bracket kategori ini sudah ada. Centang opsi ganti bracket jika ingin menyusunnya ulang." };

    if (replaceExisting) {
      let deleteQuery = supabase.from("matches").delete().eq("tournament_id", tournamentId).not("bracket_round_index", "is", null);
      deleteQuery = category === null ? deleteQuery.is("bracket_category", null) : deleteQuery.eq("bracket_category", category);
      const { error } = await deleteQuery;
      if (error) {
        console.error("Replace bracket failed:", error.code, error.message);
        return { error: "Bracket lama tidak dapat diganti. Periksa kebijakan database." };
      }
      const { data } = await supabase.from("matches").select("id, match_number, bracket_round_index, bracket_category, status, court_id, court_order, scheduled_at").eq("tournament_id", tournamentId);
      existingMatches = (data ?? []) as ExistingSchedule[];
    }
  }

  if (scheduleCourts.length === 0) {
    return { error: "Tentukan minimal satu court aktif beserta wasit resminya sebelum generate bracket." };
  }

  const bracketSize = 2 ** Math.ceil(Math.log2(entrants.length));
  if (bracketSize > 128) return { error: "Bracket maksimal mendukung 128 peserta per kategori." };
  let savedRuleConfigs: Record<string, unknown> = store?.scoringRules?.[tournamentId] ?? {};
  if (supabase) {
    const { data: rulesRows, error: rulesError } = await supabase.from("tournament_scoring_rules")
      .select("category, stage, config").eq("tournament_id", tournamentId);
    if (rulesError && !isScoringRulesTableUnavailable(rulesError)) return { error: "Pengaturan skor turnamen gagal dibaca." };
    savedRuleConfigs = Object.fromEntries((rulesRows ?? []).map((row) => [scoringRuleKey(String(row.category), row.stage as MatchStage), row.config]));
  }
  const startMatchNumber = existingMatches.reduce((max, match) => Math.max(max, match.match_number ?? 0), 0) + 1;
  const roundSizes: number[] = [];
  for (let count = bracketSize / 2; count >= 1; count /= 2) roundSizes.push(count);
  const totalRounds = roundSizes.length;
  const roundIds = roundSizes.map((count) => Array.from({ length: count }, () => crypto.randomUUID()));
  const roundNumbers: number[][] = [];
  let nextMatchNumber = startMatchNumber;
  for (const count of roundSizes) roundNumbers.push(Array.from({ length: count }, () => nextMatchNumber++));

  const seedOrder = (size: number) => {
    let order = [1, 2];
    while (order.length < size) {
      const nextSize = order.length * 2;
      order = order.flatMap((seed) => [seed, nextSize + 1 - seed]);
    }
    return order;
  };
  const seededSlots: (Entrant | null)[] = Array(bracketSize).fill(null);
  if (groupQualifierOrder) entrants.forEach((entrant, index) => { seededSlots[index] = entrant; });
  else seedOrder(bracketSize).slice(0, entrants.length).forEach((position, index) => { seededSlots[position - 1] = entrants[index]; });

  type GeneratedMatch = {
    id: string;
    tournament_id: string;
    round_name: string;
    match_number: number;
    status: string;
    court_id: string | null;
    assigned_referee_id: string | null;
    court_order: number | null;
    scheduled_at: string | null;
    winner_team: string | null;
    score: ReturnType<typeof createInitialScoreState>;
    timing: { startedAtMs: number | null; accumulatedMs: number; isRunning: boolean; endedAtMs: number | null };
    bracket_round_index: number;
    bracket_slot_index: number;
    bracket_category: string | null;
    category: string | null;
    stage: string;
    next_match_id: string | null;
    next_match_side: "A" | "B" | null;
    placeholder_a: string | null;
    placeholder_b: string | null;
    team_a_id: string | null;
    team_b_id: string | null;
    team_a_name: string | null;
    team_b_name: string | null;
  };

  const roundLabels = (matchCount: number) => matchCount === 1 ? "Final"
    : matchCount === 2 ? "Semifinal"
      : matchCount === 4 ? "Quarterfinal"
        : matchCount === 8 ? "Round of 16"
          : "Round of " + (matchCount * 2);
  const rounds: GeneratedMatch[][] = [];
  for (let roundIndex = 0; roundIndex < totalRounds; roundIndex++) {
    const matchesInRound = roundSizes[roundIndex];
    const currentRound: GeneratedMatch[] = [];
    for (let slot = 0; slot < matchesInRound; slot++) {
      const nextId = roundIndex + 1 < totalRounds ? roundIds[roundIndex + 1][Math.floor(slot / 2)] : null;
      const previousA = roundIndex > 0 ? roundNumbers[roundIndex - 1][slot * 2] : null;
      const previousB = roundIndex > 0 ? roundNumbers[roundIndex - 1][slot * 2 + 1] : null;
      const entryA = roundIndex === 0 ? seededSlots[slot * 2] : null;
      const entryB = roundIndex === 0 ? seededSlots[slot * 2 + 1] : null;
      const roundName = roundLabels(matchesInRound);
      const roundStage = matchStageFromRound(roundName);
      const ruleKey = scoringRuleKey(category, roundStage);
      const savedConfig = savedRuleConfigs[ruleKey] ?? null;
      const matchRules = applyScoringRuleOverrides(category, roundStage, savedConfig);
      currentRound.push({
        id: roundIds[roundIndex][slot],
        tournament_id: tournamentId,
        round_name: roundName,
        match_number: roundNumbers[roundIndex][slot],
        status: "scheduled",
        court_id: null,
        assigned_referee_id: null,
        court_order: null,
        scheduled_at: null,
        winner_team: null,
        score: createInitialScoreState({ ...matchRules, ...(savedConfig ? { ruleConfigSource: "tournament" as const } : {}) }),
        timing: { startedAtMs: null, accumulatedMs: 0, isRunning: false, endedAtMs: null },
        bracket_round_index: roundIndex,
        bracket_slot_index: slot,
        bracket_category: category,
        category,
        stage: matchStageFromRound(roundName),
        next_match_id: nextId,
        next_match_side: nextId ? slot % 2 === 0 ? "A" : "B" : null,
        placeholder_a: roundIndex > 0 ? "Winner Match #" + previousA : null,
        placeholder_b: roundIndex > 0 ? "Winner Match #" + previousB : null,
        team_a_id: entryA?.id ?? null,
        team_b_id: entryB?.id ?? null,
        team_a_name: entryA?.team_name ?? null,
        team_b_name: entryB?.team_name ?? null,
      });
    }
    rounds.push(currentRound);
  }

  for (let roundIndex = 0; roundIndex < totalRounds; roundIndex++) {
    for (const match of rounds[roundIndex]) {
      const hasA = Boolean(match.team_a_id);
      const hasB = Boolean(match.team_b_id);
      if (!hasA && !hasB) {
        // Empty first-round slots are unused byes; later rounds must remain
        // scheduled so feeder winners can advance into them.
        match.status = roundIndex === 0 ? "cancelled" : "scheduled";
        continue;
      }
      if (hasA === hasB) continue;
      const winnerSide = hasA ? "A" : "B";
      const winnerName = hasA ? match.team_a_name! : match.team_b_name!;
      const winnerId = hasA ? match.team_a_id! : match.team_b_id!;
      match.status = "completed";
      match.winner_team = winnerName;
      const stage = matchStageFromRound(match.round_name);
      const savedConfig = savedRuleConfigs[scoringRuleKey(category, stage)] ?? null;
      match.score = createInitialScoreState({ ...applyScoringRuleOverrides(category, stage, savedConfig), ...(savedConfig ? { ruleConfigSource: "tournament" as const } : {}), winner: winnerSide, winReason: "walkover" });
      if (match.next_match_id && match.next_match_side) {
        const next = rounds[roundIndex + 1]?.find((item) => item.id === match.next_match_id);
        if (next) {
          if (match.next_match_side === "A") {
            next.team_a_id = winnerId;
            next.team_a_name = winnerName;
            next.placeholder_a = null;
          } else {
            next.team_b_id = winnerId;
            next.team_b_name = winnerName;
            next.placeholder_b = null;
          }
        }
      }
    }
  }

  const slotDurationMs = matchIntervalMinutes * 60_000;
  const busySlots = new Map(scheduleCourts.map((court) => [court.id, [] as { start: number; end: number }[]]));
  const nowMs = Date.now();
  for (const existing of existingMatches) {
    if (!existing.court_id || !busySlots.has(existing.court_id) || ["completed", "cancelled"].includes(existing.status ?? "")) continue;
    const start = existing.status === "live" || existing.status === "paused"
      ? nowMs
      : existing.scheduled_at && Number.isFinite(Date.parse(existing.scheduled_at))
        ? Date.parse(existing.scheduled_at)
        : firstMatchAt.getTime();
    busySlots.get(existing.court_id)!.push({ start, end: start + slotDurationMs });
  }
  for (const slots of busySlots.values()) slots.sort((a, b) => a.start - b.start);

  const findFreeStart = (courtId: string, requestedStart: number) => {
    let candidate = requestedStart;
    for (const slot of busySlots.get(courtId) ?? []) {
      if (candidate + slotDurationMs <= slot.start) break;
      if (candidate < slot.end && candidate + slotDurationMs > slot.start) candidate = slot.end;
    }
    return candidate;
  };

  const courtOrders = new Map(scheduleCourts.map((court) => [court.id, existingMatches.filter((match) => match.court_id === court.id).reduce((max, match) => Math.max(max, Number(match.court_order ?? 0)), 0)]));
  let roundStart = firstMatchAt.getTime();
  for (const round of rounds) {
    const scheduledMatches = round.filter((match) => match.status === "scheduled");
    for (let offset = 0; offset < scheduledMatches.length; offset += scheduleCourts.length) {
      const wave = scheduledMatches.slice(offset, offset + scheduleCourts.length);
      const usedCourtIds = new Set<string>();
      let waveEnd = roundStart;
      for (const match of wave) {
        const court = scheduleCourts
          .filter((item) => !usedCourtIds.has(item.id))
          .map((item) => ({ item, start: findFreeStart(item.id, roundStart) }))
          .sort((a, b) => a.start - b.start || a.item.court_number - b.item.court_number)[0];
        if (!court) return { error: "Tidak cukup court berwasit untuk menyusun jadwal bracket." };
        match.court_id = court.item.id;
        match.assigned_referee_id = court.item.referee_id;
        courtOrders.set(court.item.id, (courtOrders.get(court.item.id) ?? 0) + 1);
        match.court_order = courtOrders.get(court.item.id)!;
        match.scheduled_at = new Date(court.start).toISOString();
        usedCourtIds.add(court.item.id);
        const end = court.start + slotDurationMs;
        busySlots.get(court.item.id)!.push({ start: court.start, end });
        busySlots.get(court.item.id)!.sort((a, b) => a.start - b.start);
        waveEnd = Math.max(waveEnd, end);
      }
      roundStart = waveEnd;
    }
  }

  const createdMatches = rounds.flat();
  if (store) {
    const demoRows = createdMatches.map((match) => ({
      id: match.id,
      tournament_id: match.tournament_id,
      round_name: match.round_name,
      match_number: match.match_number,
      category,
      status: match.status,
      court_id: match.court_id,
      assigned_referee_id: match.assigned_referee_id,
      court_order: match.court_order ?? 1,
      scheduled_at: match.scheduled_at,
      team_a_name: match.team_a_name ?? match.placeholder_a ?? "BYE",
      team_b_name: match.team_b_name ?? match.placeholder_b ?? "BYE",
      winner_team: match.winner_team,
      score: match.score,
      timing: match.timing,
      bracket_round_index: match.bracket_round_index,
      stage: match.stage,
      bracket_slot_index: match.bracket_slot_index,
      next_match_id: match.next_match_id,
      next_match_side: match.next_match_side,
      placeholder_a: match.placeholder_a,
      placeholder_b: match.placeholder_b,
    }));
    store.matches.push(...demoRows);
    addDemoAuditLog(tournamentId, profile.role, "BRACKET_GENERATED", "Bracket " + categoryLabel(category) + " untuk " + entrants.length + " peserta berhasil dibuat.");
  } else if (supabase) {
    const databaseRows = createdMatches.map((match) => ({
      id: match.id,
      tournament_id: match.tournament_id,
      round_name: match.round_name,
      match_number: match.match_number,
      status: match.status,
      court_id: match.court_id,
      assigned_referee_id: match.assigned_referee_id,
      court_order: match.court_order ?? 1,
      scheduled_at: match.scheduled_at,
      team_a: match.team_a_id,
      team_b: match.team_b_id,
      winner_team: match.winner_team,
      scoring_mode: match.score.scoringMode,
      sets_to_win: match.score.setsToWin,
      score_state: match.score,
      timer_accumulated_ms: 0,
      bracket_round_index: match.bracket_round_index,
      bracket_slot_index: match.bracket_slot_index,
      bracket_category: category,
      category: match.category,
      stage: match.stage,
      group_name: null,
      next_match_id: match.next_match_id,
      next_match_side: match.next_match_side,
      placeholder_a: match.placeholder_a,
      placeholder_b: match.placeholder_b,
      created_by: profile.id,
    }));
    const { error } = await supabase.from("matches").insert(databaseRows);
    if (error) {
      console.error("Generate bracket failed:", error.code, error.message);
      return { error: "Bracket gagal disimpan ke database." };
    }
  }

  revalidatePath("/live-display");
  revalidatePath("/scoring");
  revalidatePath("/dashboard");
  revalidatePath("/tournaments/" + tournamentId + "/matches");
  revalidatePath("/tournaments/" + tournamentId + "/standings-bracket");
  return {
    success: "Bracket " + categoryLabel(category) + " untuk " + entrants.length + " peserta (" + createdMatches.length + " match) berhasil dibuat.",
    savedAt: Date.now(),
  };
}
