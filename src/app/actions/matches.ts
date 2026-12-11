"use server";

import { revalidatePath } from "next/cache";
import { requireActiveSession } from "@/lib/auth/authorization";
import { isTournamentId } from "@/lib/auth/tournaments";
import { createClient } from "@/lib/supabase/server";
import { addDemoAuditLog, getDemoStore } from "@/lib/demo/store";
import { readLiveDisplayMatchIds, withLiveDisplayMatchIds } from "@/lib/live-display/display-selection";
import {
  awardPoint,
  createInitialScoreState,
  formatSetsSummary,
  setWalkoverOrRetirement,
  undoLastPoint,
  type ScoringMode,
} from "@/lib/padel/scoring";
import type { ActionFeedback } from "@/app/actions/tournaments";

function canScoreRole(role: string) {
  return ["super_admin", "operator", "tournament_operator", "referee"].includes(role);
}

function canScheduleRole(role: string) {
  return ["super_admin", "operator", "tournament_operator"].includes(role);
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
  const courtId = String(formData.get("court_id") ?? "").trim() || null;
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
  const scoringMode: ScoringMode = formData.get("scoring_mode") === "advantage" ? "advantage" : "golden_point";
  const setsToWin: 1 | 2 = formData.get("sets_to_win") === "1" ? 1 : 2;
  const status = formData.get("status") === "live" ? "live" : "scheduled";

  if (!Number.isInteger(matchNumberRaw) || matchNumberRaw < 1 || matchNumberRaw > 999) {
    return { error: "Nomor match harus antara 1 sampai 999." };
  }
  if (participantFormat !== "solo" && participantFormat !== "team") return { error: "Pilih format peserta yang valid." };
  if (!matchCategory) return { error: "Pilih kategori pertandingan." };
  if (!courtId) return { error: "Pilih court untuk pertandingan ini." };
  if (!scheduledAt || Number.isNaN(scheduledAt.getTime()) || Math.abs(timezoneOffsetMinutes) > 840) {
    return { error: "Pilih tanggal dan waktu pertandingan yang valid." };
  }
  if (isDemo) {
    const store = getDemoStore();
    if (profile.role !== "super_admin") {
      const hasMembership = store.tournamentUsers.some(
        (m) => m.tournament_id === tournamentId && m.user_id === profile.id && m.role === profile.role,
      );
      if (!hasMembership) return { error: "Tidak ada akses membership pada turnamen ini." };
    }
    if (!store.courts.some((court) => court.id === courtId && court.tournament_id === tournamentId)) {
      return { error: "Court tidak valid untuk turnamen ini." };
    }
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
    const [selectedTeamA, selectedTeamB] = selectedTeams;
    const nowMs = Date.now();
    store.matches.push({
      id: crypto.randomUUID(),
      tournament_id: tournamentId,
      round_name: roundName,
      match_number: matchNumberRaw,
      status,
      court_id: courtId,
      scheduled_at: scheduledAt.toISOString(),
      team_a_name: selectedTeamA.team_name,
      team_b_name: selectedTeamB.team_name,
      winner_team: null,
      score: createInitialScoreState({ scoringMode, setsToWin }),
      timing: {
        startedAtMs: status === "live" ? nowMs : null,
        accumulatedMs: 0,
        isRunning: status === "live",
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
  if (!teamAId || !teamBId || teamAId === teamBId) return { error: "Pilih dua tim yang berbeda." };
  const [teamsResult, courtResult] = await Promise.all([
    supabase.from("teams").select("id, category, player_a_id, player_b_id").eq("tournament_id", tournamentId).in("id", [teamAId, teamBId]),
    supabase.from("courts").select("id").eq("id", courtId).eq("tournament_id", tournamentId).maybeSingle(),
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
  if (courtResult.error || !courtResult.data) return { error: "Court tidak valid untuk turnamen ini." };
  const { error } = await supabase.from("matches").insert({
    tournament_id: tournamentId,
    round_name: roundName,
    match_number: matchNumberRaw,
    status,
    court_id: courtId,
    team_a: teamAId,
    team_b: teamBId,
    scheduled_at: scheduledAt.toISOString(),
    scoring_mode: scoringMode,
    sets_to_win: setsToWin,
    score_state: createInitialScoreState({ scoringMode, setsToWin }),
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

    if (op === "start_live") {
      const hasParticipants = [match.team_a_name, match.team_b_name].every((name) => name && name !== "BYE" && name !== "Menunggu peserta" && !name.startsWith("Winner Match #"));
      const courtAlreadyLive = store.matches.some((other) => other.id !== match.id && other.court_id === match.court_id && (other.status === "live" || other.status === "paused"));
      if (match.status !== "scheduled" || !match.court_id || !hasParticipants || courtAlreadyLive) return;
    }

    if (profile.role === "referee") {
      const assignedCourt = store.courts.find(
        (c) => c.id === match.court_id && c.assigned_referee === profile.id,
      );
      if (!assignedCourt) return;
    }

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
        const assignedReferee = store.courts.find((court) => court.id === match.court_id)?.assigned_referee ?? null;
        match.referee_id_at_start = assignedReferee;
        match.referee_name_at_start = assignedReferee
          ? store.refereeAccounts.find((referee) => referee.id === assignedReferee)?.full_name ?? "Belum ditetapkan"
          : "Belum ditetapkan";
      }
      startTimerIfNeeded();
      addDemoAuditLog(tournamentId, profile.role, "MATCH_LIVE", `Match ${match.match_number} dimulai (LIVE).`);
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
        const assignedReferee = store.courts.find((court) => court.id === match.court_id)?.assigned_referee ?? null;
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
        const assignedReferee = store.courts.find((court) => court.id === match.court_id)?.assigned_referee ?? null;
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
    return;
  }

  const supabase = await createClient();
  const { data: match, error: readError } = await supabase.from("matches")
    .select("id, match_number, status, court_id, score_state, state_version, scoring_mode, sets_to_win, started_at, finished_at, timer_accumulated_ms, timer_paused_at, next_match_id, next_match_side, team_a:teams!matches_team_a_fkey(id, team_name), team_b:teams!matches_team_b_fkey(id, team_name)")
    .eq("id", matchId).eq("tournament_id", tournamentId).maybeSingle();
  if (readError || !match) return;
  if (profile.role === "referee" && !["scheduled", "live", "paused"].includes(match.status) && !(op === "undo" && match.status === "completed")) return;
  const teamA = (Array.isArray(match.team_a) ? match.team_a[0] : match.team_a) as { id: string; team_name: string } | null;
  const teamB = (Array.isArray(match.team_b) ? match.team_b[0] : match.team_b) as { id: string; team_name: string } | null;

  if (op === "start_live") {
    if (match.status !== "scheduled" || !match.court_id || !teamA || !teamB) return;
    const { data: courtMatch } = await supabase.from("matches").select("id")
      .eq("tournament_id", tournamentId).eq("court_id", match.court_id)
      .in("status", ["live", "paused"]).neq("id", matchId).limit(1).maybeSingle();
    if (courtMatch) return;
  }

  const score = (match.score_state ?? createInitialScoreState({
    scoringMode: match.scoring_mode === "advantage" ? "advantage" : "golden_point",
    setsToWin: match.sets_to_win === 1 ? 1 : 2,
  })) as ReturnType<typeof createInitialScoreState>;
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
  } else if (op === "toggle_serve") {
    nextScore = { ...score, serving: score.serving === "A" ? "B" : "A" };
  } else if (op === "pause_timer") {
    const pausedAt = new Date().toISOString();
    if (match.started_at) timerAccumulatedMs += Math.max(0, Date.parse(pausedAt) - Date.parse(match.started_at));
    const { error } = await supabase.from("matches").update({
      status: "paused",
      started_at: null,
      timer_accumulated_ms: timerAccumulatedMs,
      timer_paused_at: pausedAt,
      state_version: Number(match.state_version ?? 0) + 1,
    }).eq("id", matchId).eq("state_version", match.state_version);
    if (error) console.error("Pause match timer failed:", error.code, error.message);
    revalidatePath("/scoring"); revalidatePath("/dashboard"); revalidatePath("/live-display");
    return;
  } else if (op === "resume_timer") {
    const resumedAt = new Date().toISOString();
    const { error } = await supabase.from("matches").update({
      status: "live",
      started_at: resumedAt,
      timer_paused_at: null,
      state_version: Number(match.state_version ?? 0) + 1,
    }).eq("id", matchId).eq("state_version", match.state_version);
    if (error) console.error("Resume match timer failed:", error.code, error.message);
    revalidatePath("/scoring"); revalidatePath("/dashboard"); revalidatePath("/live-display");
    return;
  } else return;

  if (nextScore.winner) {
    nextStatus = "completed";
    finishedAt = now;
    if (startedAt) timerAccumulatedMs += Math.max(0, Date.parse(now) - Date.parse(startedAt));
    startedAt = null;
  }
  const { data: updated, error: updateError } = await supabase.from("matches").update({
    score_state: nextScore,
    state_version: Number(match.state_version ?? 0) + 1,
    status: nextStatus,
    started_at: startedAt,
    finished_at: finishedAt,
    timer_accumulated_ms: timerAccumulatedMs,
    timer_paused_at: nextScore.winner || nextStatus === "live" ? null : match.timer_paused_at,
    winner_team: nextScore.winner ? (nextScore.winner === "A" ? teamA?.team_name : teamB?.team_name) ?? null : null,
  }).eq("id", matchId).eq("tournament_id", tournamentId).eq("state_version", match.state_version).select("id").maybeSingle();
  if (updateError || !updated) return;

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
  if (!tournamentId || !requestedIds.length || requestedIds.length > 512 || !["match", "round"].includes(mode)) return;

  let nextIds = requestedIds;
  if (isDemo) {
    const store = getDemoStore();
    const isMember = profile.role === "super_admin" || store.tournamentUsers.some(
      (member) => member.tournament_id === tournamentId && member.user_id === profile.id && member.role === profile.role,
    );
    if (!isMember) return;
    const eligible = store.matches.filter((match) =>
      requestedIds.includes(match.id)
      && match.tournament_id === tournamentId
      && match.status === "scheduled"
      && Boolean(match.court_id)
      && [match.team_a_name, match.team_b_name].every((name) => name && name !== "BYE" && name !== "Menunggu peserta" && !name.startsWith("Winner Match #")),
    );
    if (eligible.length !== requestedIds.length) return;
    if (mode === "round") {
      const category = String(formData.get("category") ?? "");
      const previousRound = Number(formData.get("previous_round_index"));
      const targetRound = Number(formData.get("round_index"));
      if (!category || !Number.isInteger(targetRound) || targetRound < 0) return;
      if (targetRound > 0) {
        if (!Number.isInteger(previousRound) || targetRound !== previousRound + 1) return;
        const previousMatches = store.matches.filter((match) => match.tournament_id === tournamentId && match.bracket_round_index === previousRound && (match.category ?? "") === category);
        if (!previousMatches.length || previousMatches.some((match) => !["completed", "cancelled"].includes(match.status))) return;
      }
      if (eligible.some((match) => match.bracket_round_index !== targetRound || (match.category ?? "") !== category)) return;
    }
    const currentConfig = store.brandingConfigs[tournamentId];
    let config: unknown = {};
    try { config = currentConfig ? JSON.parse(currentConfig) : {}; } catch { /* Recover from invalid saved branding JSON. */ }
    const existingIds = readLiveDisplayMatchIds(config);
    const stillUpcomingIds = new Set(store.matches
      .filter((match) => match.tournament_id === tournamentId
        && match.status === "scheduled"
        && Boolean(match.court_id)
        && Boolean(match.team_a_name && match.team_b_name)
        && match.team_a_name !== "BYE" && match.team_b_name !== "BYE"
        && match.team_a_name !== "Menunggu peserta" && match.team_b_name !== "Menunggu peserta"
        && !match.team_a_name.startsWith("Winner Match #") && !match.team_b_name.startsWith("Winner Match #"))
      .map((match) => match.id));
    nextIds = [...new Set([...existingIds.filter((id) => stillUpcomingIds.has(id)), ...requestedIds])];
    store.brandingConfigs[tournamentId] = JSON.stringify(withLiveDisplayMatchIds(config, nextIds));
    addDemoAuditLog(tournamentId, profile.role, "DISPLAY_MATCH_SELECTED", `${requestedIds.length} pertandingan dipilih untuk Upcoming Next di display.`);
  } else {
    const supabase = await createClient();
    const { data: eligibleMatches, error: matchesError } = await supabase
      .from("matches")
      .select("id, status, court_id, team_a, team_b, bracket_category, bracket_round_index")
      .eq("tournament_id", tournamentId)
      .in("id", requestedIds);
    if (matchesError || !eligibleMatches || eligibleMatches.length !== requestedIds.length) return;
    const readyMatches = eligibleMatches.filter((match) => match.status === "scheduled" && match.court_id && match.team_a && match.team_b);
    if (readyMatches.length !== requestedIds.length) return;

    const { data: currentBranding, error: brandingError } = await supabase.from("event_branding").select("config").eq("tournament_id", tournamentId).maybeSingle();
    if (brandingError) return;
    const existingIds = readLiveDisplayMatchIds(currentBranding?.config);
    const existingSelection = existingIds.length
      ? await supabase.from("matches").select("id, status, court_id, team_a, team_b").eq("tournament_id", tournamentId).in("id", existingIds.slice(0, 512))
      : { data: [], error: null };
    if (existingSelection.error) return;
    const stillUpcomingIds = (existingSelection.data ?? [])
      .filter((match) => match.status === "scheduled" && match.court_id && match.team_a && match.team_b)
      .map((match) => String(match.id));

    if (mode === "round") {
      const category = String(formData.get("category") ?? "");
      const previousRound = Number(formData.get("previous_round_index"));
      const targetRound = Number(formData.get("round_index"));
      if (!category || !Number.isInteger(targetRound) || targetRound < 0) return;
      if (targetRound > 0) {
        if (!Number.isInteger(previousRound) || targetRound !== previousRound + 1) return;
        const { data: previousMatches, error: previousError } = await supabase
          .from("matches").select("status")
          .eq("tournament_id", tournamentId).eq("bracket_category", category).eq("bracket_round_index", previousRound);
        if (previousError || !previousMatches?.length || previousMatches.some((match) => !["completed", "cancelled"].includes(match.status))) return;
      }
      if (readyMatches.some((match) => match.bracket_round_index !== targetRound || match.bracket_category !== category)) return;
      const { data: targetMatches, error: targetError } = await supabase
        .from("matches").select("id, status, court_id, team_a, team_b")
        .eq("tournament_id", tournamentId).eq("bracket_category", category).eq("bracket_round_index", targetRound);
      if (targetError) return;
      const expectedIds = (targetMatches ?? [])
        .filter((match) => match.status === "scheduled" && match.court_id && match.team_a && match.team_b)
        .map((match) => String(match.id)).sort();
      if (expectedIds.length !== requestedIds.length || expectedIds.some((id, index) => id !== [...requestedIds].sort()[index])) return;
    }

    nextIds = [...new Set([...stillUpcomingIds, ...requestedIds])];
    const nextConfig = withLiveDisplayMatchIds(currentBranding?.config, nextIds);
    const { error: saveError } = await supabase.from("event_branding").upsert({
      tournament_id: tournamentId,
      config: nextConfig,
      updated_by: profile.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: "tournament_id" });
    if (saveError) {
      console.error("Save live display match selection failed:", saveError.code, saveError.message);
      return;
    }
  }

  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  revalidatePath("/live-display");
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

export async function deleteMatchAction(formData: FormData) {
  const { profile, isDemo } = await requireActiveSession();
  if (profile.role !== "super_admin" && profile.role !== "operator" && profile.role !== "tournament_operator") {
    return;
  }

  const tournamentId = String(formData.get("tournament_id") ?? "");
  const matchId = String(formData.get("match_id") ?? "");
  if (!tournamentId || !matchId) return;

  if (isDemo) {
    const store = getDemoStore();
    store.matches = store.matches.filter(
      (m) => !(m.id === matchId && m.tournament_id === tournamentId),
    );
    addDemoAuditLog(tournamentId, profile.role, "MATCH_DELETED", `Menghapus match (${matchId.slice(0, 8)}).`);
  } else {
    const supabase = await createClient();
    const { error } = await supabase.from("matches").delete().eq("id", matchId).eq("tournament_id", tournamentId);
    if (error) {
      console.error("Delete match failed:", error.code, error.message);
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
  const scoringMode: ScoringMode = formData.get("scoring_mode") === "advantage" ? "advantage" : "golden_point";
  const setsToWin: 1 | 2 = formData.get("sets_to_win") === "1" ? 1 : 2;
  const replaceExisting = formData.get("replace_existing") === "true";
  const firstMatchAtInput = String(formData.get("first_match_at") ?? "").trim();
  const timezoneOffsetMinutes = Number(formData.get("timezone_offset_minutes"));
  const matchIntervalMinutes = Number(formData.get("match_interval_minutes"));
  const firstMatchAtBase = firstMatchAtInput ? new Date(`${firstMatchAtInput}${firstMatchAtInput.length === 16 ? ":00" : ""}Z`) : null;
  const firstMatchAt = firstMatchAtBase && Number.isFinite(timezoneOffsetMinutes)
    ? new Date(firstMatchAtBase.getTime() + timezoneOffsetMinutes * 60_000)
    : null;
  const participantIds = [...new Set(formData.getAll("participant_ids").map((value) => String(value).trim()).filter(Boolean))];
  if (participantIds.length < 2) return { error: "Kategori ini membutuhkan minimal dua peserta." };
  if (!firstMatchAt || Number.isNaN(firstMatchAt.getTime()) || Math.abs(timezoneOffsetMinutes) > 840 || firstMatchAt.getTime() < Date.now()) {
    return { error: "Pilih waktu match pertama yang valid dan belum berlalu." };
  }
  if (![60, 90, 120].includes(matchIntervalMinutes)) return { error: "Pilih interval jadwal match yang valid." };

  type Entrant = { id: string; team_name: string; category: string | null };
  type ExistingSchedule = { id: string; match_number: number | null; bracket_round_index?: number | null; bracket_category?: string | null; category?: string | null; status?: string; court_id?: string | null; scheduled_at?: string | null };
  type ScheduleCourt = { id: string; court_number: number; court_name: string; referee_id: string; referee_name: string };
  let entrants: Entrant[] = [];
  let existingMatches: ExistingSchedule[] = [];
  let scheduleCourts: ScheduleCourt[] = [];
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
    const requested = store.teams.filter((team) => participantIds.includes(team.id) && team.tournament_id === tournamentId);
    if (requested.length !== participantIds.length) return { error: "Ada peserta yang tidak terdaftar pada turnamen ini." };
    if (requested.some((team) => normalizeCategory(team.category) !== normalizeCategory(category))) {
      return { error: "Seluruh peserta harus berasal dari kategori yang sama." };
    }
    entrants = participantIds.map((id) => {
      const team = requested.find((item) => item.id === id)!;
      return { id: team.id, team_name: team.team_name, category: team.category };
    });
    const refereeAccounts = new Map(store.refereeAccounts.filter((referee) => referee.is_active).map((referee) => [referee.id, referee.full_name]));
    scheduleCourts = store.courts
      .filter((court) => court.tournament_id === tournamentId && court.is_active && court.assigned_referee && refereeAccounts.has(court.assigned_referee))
      .sort((a, b) => a.court_number - b.court_number)
      .map((court) => ({ id: court.id, court_number: court.court_number, court_name: court.court_name ?? `Court ${court.court_number}`, referee_id: court.assigned_referee!, referee_name: refereeAccounts.get(court.assigned_referee!)! }));
    existingMatches = store.matches.filter((match) => match.tournament_id === tournamentId).map((match) => ({ id: match.id, match_number: match.match_number, bracket_round_index: match.bracket_round_index, category: match.category, status: match.status, court_id: match.court_id, scheduled_at: match.scheduled_at }));
    const hasExistingBracket = existingMatches.some((match) => match.bracket_round_index != null && normalizeCategory(match.category ?? null) === normalizeCategory(category));
    if (hasExistingBracket && !replaceExisting) return { error: "Bracket kategori ini sudah ada. Centang opsi ganti bracket jika ingin menyusunnya ulang." };
    if (replaceExisting) {
      store.matches = store.matches.filter((match) =>
        !(match.tournament_id === tournamentId && match.bracket_round_index != null && normalizeCategory(match.category ?? null) === normalizeCategory(category)),
      );
      existingMatches = store.matches.filter((match) => match.tournament_id === tournamentId).map((match) => ({ id: match.id, match_number: match.match_number, bracket_round_index: match.bracket_round_index, category: match.category, status: match.status, court_id: match.court_id, scheduled_at: match.scheduled_at }));
    }
  } else {
    supabase = await createClient();
    const [teamsResult, matchesResult, courtsResult] = await Promise.all([
      supabase.from("teams").select("id, team_name, category").eq("tournament_id", tournamentId).in("id", participantIds),
      supabase.from("matches").select("id, match_number, bracket_round_index, bracket_category, status, court_id, scheduled_at").eq("tournament_id", tournamentId),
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
      const { data } = await supabase.from("matches").select("id, match_number, bracket_round_index, bracket_category, status, court_id, scheduled_at").eq("tournament_id", tournamentId);
      existingMatches = (data ?? []) as ExistingSchedule[];
    }
  }

  if (scheduleCourts.length === 0) {
    return { error: "Tentukan minimal satu court aktif beserta wasit resminya sebelum generate bracket." };
  }

  const bracketSize = 2 ** Math.ceil(Math.log2(entrants.length));
  if (bracketSize > 128) return { error: "Bracket maksimal mendukung 128 peserta per kategori." };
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
  seedOrder(bracketSize).slice(0, entrants.length).forEach((position, index) => {
    seededSlots[position - 1] = entrants[index];
  });

  type GeneratedMatch = {
    id: string;
    tournament_id: string;
    round_name: string;
    match_number: number;
    status: string;
    court_id: string | null;
    scheduled_at: string | null;
    winner_team: string | null;
    score: ReturnType<typeof createInitialScoreState>;
    timing: { startedAtMs: number | null; accumulatedMs: number; isRunning: boolean; endedAtMs: number | null };
    bracket_round_index: number;
    bracket_slot_index: number;
    bracket_category: string | null;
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
      currentRound.push({
        id: roundIds[roundIndex][slot],
        tournament_id: tournamentId,
        round_name: roundLabels(matchesInRound),
        match_number: roundNumbers[roundIndex][slot],
        status: "scheduled",
        court_id: null,
        scheduled_at: null,
        winner_team: null,
        score: createInitialScoreState({ scoringMode, setsToWin }),
        timing: { startedAtMs: null, accumulatedMs: 0, isRunning: false, endedAtMs: null },
        bracket_round_index: roundIndex,
        bracket_slot_index: slot,
        bracket_category: category,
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
      match.score = createInitialScoreState({ scoringMode, setsToWin, winner: winnerSide, winReason: "walkover" });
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
      scheduled_at: match.scheduled_at,
      team_a_name: match.team_a_name ?? match.placeholder_a ?? "BYE",
      team_b_name: match.team_b_name ?? match.placeholder_b ?? "BYE",
      winner_team: match.winner_team,
      score: match.score,
      timing: match.timing,
      bracket_round_index: match.bracket_round_index,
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
      scheduled_at: match.scheduled_at,
      team_a: match.team_a_id,
      team_b: match.team_b_id,
      winner_team: match.winner_team,
      scoring_mode: scoringMode,
      sets_to_win: setsToWin,
      score_state: match.score,
      timer_accumulated_ms: 0,
      bracket_round_index: match.bracket_round_index,
      bracket_slot_index: match.bracket_slot_index,
      bracket_category: category,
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
