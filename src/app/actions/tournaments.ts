"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActiveSession } from "@/lib/auth/authorization";
import { isTournamentId } from "@/lib/auth/tournaments";
import { createClient } from "@/lib/supabase/server";
import { addDemoAuditLog, getDemoStore } from "@/lib/demo/store";
import { applyScoringRuleOverrides, getCategoryScoringRules, isScoringRulesTableUnavailable, TOURNAMENT_CATEGORIES, groupNames } from "@/lib/padel/categories";
import { createInitialScoreState } from "@/lib/padel/scoring";
import { prepareOopCsv, validateOopSchedule } from "@/lib/oop/csv";

export type CreateTournamentState = {
  error?: string;
  success?: string;
  savedAt?: number;
};

export type ActionFeedback = {
  error?: string;
  success?: string;
  savedAt?: number;
};

export async function importOopScheduleAction(_previousState: ActionFeedback, formData: FormData): Promise<ActionFeedback> {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const csvText = String(formData.get("csv_data") ?? "");
  if (!csvText.trim()) return { error: "Pilih file CSV terlebih dahulu." };
  if (csvText.length > 1_000_000) return { error: "Ukuran file maksimal 1 MB." };

  const preview = prepareOopCsv(csvText);
  if (preview.errors.length || !preview.teams.length) {
    return { error: preview.errors.slice(0, 4).join(" ") || "CSV tidak memiliki pasangan yang dapat diimpor." };
  }
  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return { error: access.error };
  const normalizeName = (name: string) => name.normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase("id-ID");
  const pairKey = (category: string, group: string, a: string, b: string) => `${category}|${group}|${[normalizeName(a), normalizeName(b)].sort().join("|")}`;

  if (access.isDemo) {
    const store = access.store;
    const existingPairs = new Set(store.teams.filter((team) => team.tournament_id === tournamentId).map((team) => {
      const playerA = store.players.find((player) => player.id === team.player_a_id)?.full_name ?? "";
      const playerB = store.players.find((player) => player.id === team.player_b_id)?.full_name ?? "";
      return pairKey(team.category ?? "", team.group_name ?? "", playerA, playerB);
    }));
    const players = new Map(store.players.filter((player) => player.tournament_id === tournamentId).map((player) => [`${player.category ?? ""}|${normalizeName(player.full_name)}`, player.id]));
    let added = 0;
    for (const team of preview.teams) {
      const key = pairKey(team.category, team.groupName, team.playerOne, team.playerTwo);
      if (existingPairs.has(key)) continue;
      const ensurePlayer = (name: string) => {
        const playerKey = `${team.category}|${normalizeName(name)}`;
        const previousId = players.get(playerKey);
        if (previousId) return previousId;
        const id = crypto.randomUUID();
        store.players.push({ id, tournament_id: tournamentId, full_name: name, category: team.category, created_at: new Date().toISOString() });
        players.set(playerKey, id);
        return id;
      };
      const playerAId = ensurePlayer(team.playerOne);
      const playerBId = ensurePlayer(team.playerTwo);
      store.teams.push({ id: crypto.randomUUID(), tournament_id: tournamentId, team_name: team.teamName, category: team.category, group_name: team.groupName, player_a_id: playerAId, player_b_id: playerBId });
      existingPairs.add(key);
      added += 1;
    }
    addDemoAuditLog(tournamentId, access.profile.role, "OOP_TEAMS_IMPORTED", `Impor ${added} pasangan dari CSV.`);
    if (added === 0) return { success: "Semua pasangan dari file sudah terdaftar. Tidak ada duplikat yang dibuat.", savedAt: Date.now() };
  } else {
    const supabase = access.supabase;
    const [{ data: existingTeams, error: teamsError }, { data: existingPlayers, error: playersError }] = await Promise.all([
      supabase.from("teams").select("id, category, group_name, player_a:players!teams_player_a_id_fkey(full_name), player_b:players!teams_player_b_id_fkey(full_name)").eq("tournament_id", tournamentId),
      supabase.from("players").select("id, full_name, category").eq("tournament_id", tournamentId),
    ]);
    if (teamsError || playersError) {
      const dbError = teamsError ?? playersError;
      if (dbError?.code === "42703" || dbError?.code === "PGRST204") {
        return { error: "Skema grup belum tersedia di Supabase. Terapkan migrasi 20261211130000_category_rules_group_stages_display_media.sql, lalu coba lagi." };
      }
      return { error: `Data pemain/tim gagal dibaca (${dbError?.message ?? "kesalahan database"}). Periksa izin RLS Supabase.` };
    }
    const joinedName = (value: unknown) => Array.isArray(value) ? String((value[0] as { full_name?: string } | undefined)?.full_name ?? "") : String((value as { full_name?: string } | null)?.full_name ?? "");
    const existingPairKeys = new Set((existingTeams ?? []).map((team) => pairKey(String(team.category ?? ""), String(team.group_name ?? ""), joinedName(team.player_a), joinedName(team.player_b))));
    const teamsToAdd = preview.teams.filter((team) => !existingPairKeys.has(pairKey(team.category, team.groupName, team.playerOne, team.playerTwo)));
    if (!teamsToAdd.length) return { success: "Semua pasangan dari file sudah terdaftar. Tidak ada duplikat yang dibuat.", savedAt: Date.now() };

    const existingPlayersByName = new Map<string, string>();
    for (const player of existingPlayers ?? []) {
      const key = `${player.category ?? ""}|${normalizeName(String(player.full_name))}`;
      if (!existingPlayersByName.has(key)) existingPlayersByName.set(key, String(player.id));
    }
    const assignedNames = new Set((existingTeams ?? []).flatMap((team) => [joinedName(team.player_a), joinedName(team.player_b)]
      .filter(Boolean).map((name) => `${team.category ?? ""}|${normalizeName(name)}`)));
    for (const team of teamsToAdd) {
      for (const name of [team.playerOne, team.playerTwo]) {
        const key = `${team.category}|${normalizeName(name)}`;
        if (assignedNames.has(key)) return { error: `Pemain "${name}" sudah tergabung dalam tim lain pada kategori ini. Periksa tim yang sudah tersimpan sebelum impor.` };
        assignedNames.add(key);
      }
    }

    const playersToInsert = new Map<string, { tournament_id: string; full_name: string; category: string }>();
    for (const team of teamsToAdd) for (const name of [team.playerOne, team.playerTwo]) {
      const key = `${team.category}|${normalizeName(name)}`;
      if (!existingPlayersByName.has(key)) playersToInsert.set(key, { tournament_id: tournamentId, full_name: name, category: team.category });
    }
    const insertedPlayerIds: string[] = [];
    if (playersToInsert.size) {
      const result = await supabase.from("players").insert([...playersToInsert.values()]).select("id, full_name, category");
      if (result.error || !result.data) return { error: mapSupabaseWriteError(result.error ?? { message: "Player insert failed." }, "Gagal menyimpan pemain dari CSV.") };
      for (const player of result.data) {
        const key = `${player.category ?? ""}|${normalizeName(String(player.full_name))}`;
        existingPlayersByName.set(key, String(player.id));
        insertedPlayerIds.push(String(player.id));
      }
    }
    const teamRows = teamsToAdd.map((team) => ({
      tournament_id: tournamentId,
      team_name: team.teamName,
      category: team.category,
      group_name: team.groupName,
      player_a_id: existingPlayersByName.get(`${team.category}|${normalizeName(team.playerOne)}`),
      player_b_id: existingPlayersByName.get(`${team.category}|${normalizeName(team.playerTwo)}`),
    }));
    const result = await supabase.from("teams").insert(teamRows);
    if (result.error) {
      if (insertedPlayerIds.length) await supabase.from("players").delete().in("id", insertedPlayerIds).eq("tournament_id", tournamentId);
      if (result.error.code === "42703" || result.error.code === "PGRST204") {
        return { error: "Kolom grup belum tersedia di Supabase. Terapkan migrasi 20261211130000_category_rules_group_stages_display_media.sql, lalu coba lagi." };
      }
      return { error: mapSupabaseWriteError(result.error, `Gagal menyimpan tim (${result.error.message}).` ) };
    }
    await supabase.from("audit_logs").insert({ tournament_id: tournamentId, actor_id: access.profile.id, action: "OOP_TEAMS_IMPORTED", detail: { teams: teamsToAdd.length } });
  }

  revalidatePath(`/tournaments/${tournamentId}`);
  revalidatePath(`/tournaments/${tournamentId}/teams`);
  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  return { success: `Impor selesai: ${preview.teams.length} pasangan unik berhasil dimasukkan ke kategori dan grup. Tidak ada jadwal pertandingan yang dibuat.`, savedAt: Date.now() };
}

export async function generateOopMatchesAction(_previousState: ActionFeedback, formData: FormData): Promise<ActionFeedback> {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const csvText = String(formData.get("csv_data") ?? "");
  if (!csvText.trim()) return { error: "Pilih file Order of Play CSV terlebih dahulu." };
  if (csvText.length > 1_000_000) return { error: "Ukuran file maksimal 1 MB." };
  const preview = prepareOopCsv(csvText);
  if (preview.errors.length || !preview.matches.length) {
    return { error: preview.errors.slice(0, 4).join(" ") || "File tidak memiliki baris jadwal pertandingan." };
  }

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return { error: access.error };
  const timeToIso = (date: string, instruction: string) => {
    const fixedTime = instruction.match(/^(?:dimulai|not\s+before)\s+(\d{1,2}:\d{2})$/i)?.[1];
    return fixedTime ? new Date(`${date}T${fixedTime}:00+07:00`).toISOString() : null;
  };
  const normalizeName = (name: string) => name.normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase("id-ID");
  const teamKey = (category: string, group: string, playerA: string, playerB: string) =>
    `${category}|${group}|${[normalizeName(playerA), normalizeName(playerB)].sort().join("|")}`;
  const scheduleErrors = validateOopSchedule(preview.matches);
  if (scheduleErrors.length) return { error: scheduleErrors.join(" ") };

  if (access.isDemo) {
    const store = access.store;
    const existingTeams = store.teams.filter((team) => team.tournament_id === tournamentId);
    const teamIdByKey = new Map<string, string>();
    for (const team of existingTeams) {
      const playerA = store.players.find((player) => player.id === team.player_a_id)?.full_name ?? "";
      const playerB = store.players.find((player) => player.id === team.player_b_id)?.full_name ?? "";
      teamIdByKey.set(teamKey(team.category ?? "", team.group_name ?? "", playerA, playerB), team.id);
    }
    const courts = store.courts.filter((court) => court.tournament_id === tournamentId && court.is_active);
    const courtByNumber = new Map(courts.map((court) => [court.court_number, court]));
    const scheduledCourtNumbers = [...new Set(preview.matches.map((match) => match.courtNumber))];
    for (const number of scheduledCourtNumbers) if (!courtByNumber.has(number)) return { error: `Court ${number} belum dibuat atau tidak aktif.` };
    for (const match of preview.matches) {
      if (!teamIdByKey.has(match.teamA.key) || !teamIdByKey.has(match.teamB.key)) {
        return { error: `Pasangan pada ${match.sourceMatchId} belum ditemukan di menu Teams. Impor peserta dari file yang sama terlebih dahulu.` };
      }
    }
    const categorySet = new Set(preview.matches.map((match) => match.category));
    if (store.matches.some((match) => match.tournament_id === tournamentId && match.stage === "group" && categorySet.has(match.category ?? ""))) {
      return { error: "Jadwal group stage untuk kategori di file ini sudah ada. Hapus jadwal lama sebelum generate ulang." };
    }
    const matchRows = preview.matches.map((match) => {
      const court = courtByNumber.get(match.courtNumber)!;
      const savedConfig = store.scoringRules?.[tournamentId]?.[`${match.category}::group`] ?? null;
      const rules = savedConfig ? applyScoringRuleOverrides(match.category, "group", savedConfig) : getCategoryScoringRules(match.category, "group");
      return {
        id: crypto.randomUUID(), tournament_id: tournamentId, round_name: "Group Stage", match_number: match.matchNumber,
        category: match.category, group_name: match.groupName, stage: "group", status: "scheduled",
        court_id: court.id, assigned_referee_id: court.assigned_referee, court_order: match.courtOrder,
        scheduled_at: timeToIso(match.date, match.timeInstruction),
        team_a_name: store.teams.find((team) => team.id === teamIdByKey.get(match.teamA.key))!.team_name,
        team_b_name: store.teams.find((team) => team.id === teamIdByKey.get(match.teamB.key))!.team_name,
        winner_team: null, score: createInitialScoreState({ ...rules, ...(savedConfig ? { ruleConfigSource: "tournament" as const } : {}) }),
        timing: { startedAtMs: null, accumulatedMs: 0, isRunning: false, endedAtMs: null },
      };
    });
    store.matches.push(...matchRows);
    addDemoAuditLog(tournamentId, access.profile.role, "OOP_MATCHES_GENERATED", `Generate ${matchRows.length} match dari Order of Play CSV.`);
  } else {
    const supabase = access.supabase;
    const categoryIds = [...new Set(preview.matches.map((match) => match.category))];
    const courtNumbers = [...new Set(preview.matches.map((match) => match.courtNumber))];
    const [{ data: teams, error: teamsError }, { data: courts, error: courtsError }, { data: scoringRule, error: scoringRuleError }] = await Promise.all([
      supabase.from("teams").select("id, team_name, category, group_name, player_a:players!teams_player_a_id_fkey(full_name), player_b:players!teams_player_b_id_fkey(full_name)").eq("tournament_id", tournamentId).in("category", categoryIds),
      supabase.from("courts").select("id, court_number, court_name, assigned_referee, is_active").eq("tournament_id", tournamentId).in("court_number", courtNumbers),
      supabase.from("tournament_scoring_rules").select("category, config").eq("tournament_id", tournamentId).in("category", categoryIds).eq("stage", "group"),
    ]);
    if (teamsError || courtsError || (scoringRuleError && !isScoringRulesTableUnavailable(scoringRuleError))) {
      const error = teamsError ?? courtsError ?? scoringRuleError;
      if (error?.code === "42703" || error?.code === "PGRST204") return { error: "Kolom kategori/grup belum tersedia. Terapkan migrasi kategori dan penugasan match terlebih dahulu." };
      return { error: `Data peserta/court tidak bisa dimuat (${error?.message ?? "kesalahan database"}).` };
    }
    const readPlayerName = (value: unknown) => Array.isArray(value) ? String((value[0] as { full_name?: string } | undefined)?.full_name ?? "") : String((value as { full_name?: string } | null)?.full_name ?? "");
    const teamIdByKey = new Map((teams ?? []).map((team) => [teamKey(String(team.category ?? ""), String(team.group_name ?? ""), readPlayerName(team.player_a), readPlayerName(team.player_b)), String(team.id)]));
    const courtByNumber = new Map((courts ?? []).map((court) => [Number(court.court_number), court]));
    for (const number of courtNumbers) {
      const court = courtByNumber.get(number);
      if (!court?.is_active) return { error: `Court ${number} belum dibuat atau tidak aktif di turnamen ini.` };
    }
    for (const match of preview.matches) {
      if (!teamIdByKey.has(match.teamA.key) || !teamIdByKey.has(match.teamB.key)) {
        return { error: `Pasangan pada ${match.sourceMatchId} belum ditemukan di menu Teams. Impor peserta dari file yang sama terlebih dahulu.` };
      }
    }

    const [{ data: existingGroupMatches, error: groupMatchesError }, { data: courtQueue, error: courtQueueError }] = await Promise.all([
      supabase.from("matches").select("id, category").eq("tournament_id", tournamentId).eq("stage", "group").in("category", categoryIds).neq("status", "cancelled"),
      supabase.from("matches").select("id, court_id, court_order, status").eq("tournament_id", tournamentId).in("court_id", (courts ?? []).map((court) => String(court.id))).neq("status", "cancelled"),
    ]);
    if (groupMatchesError || courtQueueError) {
      const error = groupMatchesError ?? courtQueueError;
      return { error: `Jadwal yang sudah ada gagal diperiksa (${error?.message ?? "kesalahan database"}).` };
    }
    if (existingGroupMatches?.length) return { error: "Jadwal group stage untuk kategori di file ini sudah ada. Hapus jadwal lama sebelum generate ulang." };
    const scheduledOrders = new Set((courtQueue ?? []).map((match) => `${match.court_id}:${match.court_order}`));
    const occupied = preview.matches.find((match) => {
      const court = courtByNumber.get(match.courtNumber);
      return court && scheduledOrders.has(`${court.id}:${match.courtOrder}`);
    });
    if (occupied) return { error: `Urutan ${occupied.courtOrder} di Court ${occupied.courtNumber} sudah dipakai match lain. Kosongkan urutan tersebut sebelum generate.` };

    const savedConfigByCategory = new Map((scoringRule ?? []).map((item) => [String(item.category), item.config]));
    const rows = preview.matches.map((match) => {
      const court = courtByNumber.get(match.courtNumber)!;
      const savedConfig = savedConfigByCategory.get(match.category) ?? null;
      const rules = savedConfig ? applyScoringRuleOverrides(match.category, "group", savedConfig) : getCategoryScoringRules(match.category, "group");
      return {
        tournament_id: tournamentId, round_name: "Group Stage", match_number: match.matchNumber,
        status: "scheduled", court_id: court.id, assigned_referee_id: court.assigned_referee,
        court_order: match.courtOrder, scheduled_at: timeToIso(match.date, match.timeInstruction),
        category: match.category, stage: "group", group_name: match.groupName,
        team_a: teamIdByKey.get(match.teamA.key), team_b: teamIdByKey.get(match.teamB.key),
        scoring_mode: rules.scoringMode, sets_to_win: rules.setsToWin, tiebreak_points: rules.tieBreakPoints,
        score_state: createInitialScoreState({ ...rules, ...(savedConfig ? { ruleConfigSource: "tournament" as const } : {}) }), created_by: access.profile.id,
      };
    });
    const { error } = await supabase.from("matches").insert(rows);
    if (error) return { error: mapSupabaseWriteError(error, `Gagal membuat jadwal (${error.message}). Pastikan migrasi penjadwalan sudah diterapkan.`) };
    await supabase.from("audit_logs").insert({ tournament_id: tournamentId, actor_id: access.profile.id, action: "OOP_MATCHES_GENERATED", detail: { matches: rows.length, courts: courtNumbers.length } });
  }

  revalidatePath(`/tournaments/${tournamentId}`);
  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  revalidatePath("/scoring");
  revalidatePath("/live-display");
  return { success: `${preview.matches.length} pertandingan berhasil dijadwalkan sesuai urutan Order of Play di ${new Set(preview.matches.map((match) => match.courtNumber)).size} court. Wasit mengikuti penugasan masing-masing court.`, savedAt: Date.now() };
}
const allowedStatuses = ["draft", "scheduled", "live", "completed", "cancelled"] as const;
type TournamentStatus = (typeof allowedStatuses)[number];

function makeSlug(value: string) {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "tournament";
}

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function canManageTournamentRole(role: string) {
  return role === "super_admin" || role === "operator" || role === "tournament_operator";
}

async function verifyTournamentWriteAccess(tournamentId: string) {
  if (!isTournamentId(tournamentId)) {
    return { ok: false as const, error: "ID turnamen tidak valid." };
  }
  const { profile, isDemo } = await requireActiveSession();
  if (!canManageTournamentRole(profile.role)) {
    return { ok: false as const, error: "Role Anda tidak memiliki izin mengelola turnamen." };
  }

  if (isDemo) {
    const store = getDemoStore();
    if (profile.role !== "super_admin") {
      const hasMembership = store.tournamentUsers.some(
        (m) => m.tournament_id === tournamentId && m.user_id === profile.id && m.role === profile.role,
      );
      if (!hasMembership) {
        return { ok: false as const, error: "Anda tidak memiliki membership pada turnamen ini." };
      }
    }
    const tournament = store.tournaments.find((t) => t.id === tournamentId);
    if (!tournament) return { ok: false as const, error: "Turnamen tidak ditemukan." };
    return { ok: true as const, profile, isDemo: true as const, supabase: null, store, tournament };
  }

  const supabase = await createClient();
  if (profile.role !== "super_admin") {
    const { data: membership, error: membershipError } = await supabase
      .from("tournament_users")
      .select("tournament_id")
      .eq("tournament_id", tournamentId)
      .eq("user_id", profile.id)
      .eq("role", profile.role)
      .maybeSingle();
    if (membershipError || !membership) {
      return { ok: false as const, error: "Anda tidak memiliki akses pada turnamen ini." };
    }
  }

  return { ok: true as const, profile, isDemo: false as const, supabase, store: null, tournament: null };
}

function mapSupabaseWriteError(error: { code?: string; message: string }, fallback: string) {
  console.error("Database write failed:", error.code, error.message);
  if (error.code === "42501") {
    return "Database menolak perubahan berdasarkan izin atau RLS.";
  }
  if (error.code === "23505") {
    return "Data duplikat sudah ada di database.";
  }
  if (error.code === "23503") {
    return "Referensi data terkait (foreign key) tidak valid atau tidak ditemukan.";
  }
  if (error.code === "23514") {
    return "Nilai yang dikirim tidak memenuhi batasan database.";
  }
  return fallback;
}

export async function createTournamentAction(
  _previousState: CreateTournamentState,
  formData: FormData,
): Promise<CreateTournamentState> {
  const { profile, isDemo } = await requireActiveSession();
  if (profile.role !== "super_admin") {
    return { error: "Hanya Super Admin yang dapat membuat turnamen dari aplikasi." };
  }

  const name = String(formData.get("name") ?? "").trim();
  const location = String(formData.get("location") ?? "").trim();
  const startDate = String(formData.get("start_date") ?? "").trim();
  const rawStatus = String(formData.get("status") ?? "draft").trim();

  if (!name) return { error: "Nama turnamen wajib diisi." };
  if (name.length > 120) return { error: "Nama turnamen maksimal 120 karakter." };
  if (location.length > 180) return { error: "Lokasi maksimal 180 karakter." };
  if (startDate && !isValidDate(startDate)) return { error: "Tanggal event tidak valid." };
  if (!allowedStatuses.includes(rawStatus as TournamentStatus)) {
    return { error: "Status turnamen tidak valid." };
  }

  const slug = makeSlug(name);

  if (isDemo) {
    const store = getDemoStore();
    if (store.tournaments.some((t) => t.slug === slug)) {
      return { error: "Nama ini menghasilkan slug yang sudah digunakan. Gunakan nama turnamen yang berbeda." };
    }
    const id = crypto.randomUUID();
    store.tournaments.unshift({
      id,
      name,
      slug,
      location: location || null,
      start_date: startDate || null,
      end_date: null,
      status: rawStatus as TournamentStatus,
      created_at: new Date().toISOString(),
      created_by: profile.id,
    });
    addDemoAuditLog(id, profile.role, "TOURNAMENT_CREATED", `Membuat turnamen "${name}".`);
    revalidatePath("/tournaments");
    revalidatePath("/dashboard");
    return { success: "Turnamen berhasil dibuat (Mode Demo).", savedAt: Date.now() };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("tournaments").insert({
    name,
    slug,
    location: location || null,
    start_date: startDate || null,
    status: rawStatus as TournamentStatus,
    created_by: profile.id,
  });

  if (error) {
    console.error("Tournament creation failed:", error.code, error.message);
    if (error.code === "42501") {
      return { error: "Database menolak penyimpanan berdasarkan izin atau RLS. Tidak ada perubahan kebijakan yang dilakukan." };
    }
    if (error.code === "23505") {
      return { error: "Nama ini menghasilkan slug yang sudah digunakan. Gunakan nama turnamen yang berbeda." };
    }
    if (error.code === "23514") {
      return { error: "Nilai yang dikirim tidak memenuhi batasan status pada database." };
    }
    return { error: "Turnamen belum tersimpan. Periksa data dan coba lagi." };
  }

  revalidatePath("/tournaments");
  revalidatePath("/dashboard");
  return { success: "Turnamen berhasil dibuat.", savedAt: Date.now() };
}

export async function updateTournamentStatusAction(formData: FormData): Promise<ActionFeedback> {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const status = String(formData.get("status") ?? "").trim();
  if (!allowedStatuses.includes(status as TournamentStatus)) {
    return { error: "Status turnamen tidak valid." };
  }

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return { error: access.error };

  if (access.isDemo) {
    access.tournament.status = status;
    addDemoAuditLog(tournamentId, access.profile.role, "TOURNAMENT_STATUS", `Status diubah ke ${status}.`);
  } else {
    const { error } = await access.supabase
      .from("tournaments")
      .update({ status })
      .eq("id", tournamentId);
    if (error) return { error: mapSupabaseWriteError(error, "Gagal memperbarui status turnamen.") };
  }

  revalidatePath(`/tournaments/${tournamentId}`);
  revalidatePath("/tournaments");
  revalidatePath("/dashboard");
  revalidatePath("/live-display");
  return { success: `Status turnamen diperbarui ke ${status}.`, savedAt: Date.now() };
}

export async function createPlayerAction(
  _previousState: ActionFeedback,
  formData: FormData,
): Promise<ActionFeedback> {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const fullName = String(formData.get("full_name") ?? "").trim();
  const category = String(formData.get("category") ?? "lower_bronze_mens");
  const allowedCategories: readonly string[] = TOURNAMENT_CATEGORIES.map((item) => item.id);
  if (!fullName) return { error: "Nama pemain wajib diisi." };
  if (fullName.length > 100) return { error: "Nama pemain maksimal 100 karakter." };
  if (!allowedCategories.includes(category)) return { error: "Kategori pemain tidak valid." };

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return { error: access.error };

  if (access.isDemo) {
    access.store.players.push({
      id: crypto.randomUUID(),
      tournament_id: tournamentId,
      full_name: fullName,
      category,
      created_at: new Date().toISOString(),
    });
    addDemoAuditLog(tournamentId, access.profile.role, "PLAYER_ADDED", `Menambahkan pemain ${fullName}.`);
  } else {
    const { error } = await access.supabase.from("players").insert({
      tournament_id: tournamentId,
      full_name: fullName,
      category,
    });
    if (error) return { error: mapSupabaseWriteError(error, "Gagal menambahkan pemain.") };
  }

  revalidatePath(`/tournaments/${tournamentId}/players`);
  return { success: `Pemain "${fullName}" ditambahkan.`, savedAt: Date.now() };
}

export async function deletePlayerAction(formData: FormData) {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const playerId = String(formData.get("player_id") ?? "");
  if (!playerId) return;

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return;

  if (access.isDemo) {
    access.store.players = access.store.players.filter(
      (p) => !(p.id === playerId && p.tournament_id === tournamentId),
    );
    addDemoAuditLog(tournamentId, access.profile.role, "PLAYER_REMOVED", `Menghapus pemain (${playerId}).`);
  } else {
    await access.supabase.from("players").delete().eq("id", playerId).eq("tournament_id", tournamentId);
  }
  revalidatePath(`/tournaments/${tournamentId}/players`);
}

export async function createTeamAction(
  _previousState: ActionFeedback,
  formData: FormData,
): Promise<ActionFeedback> {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const teamName = String(formData.get("team_name") ?? "").trim();
  const category = String(formData.get("category") ?? "").trim();
  const playerAName = String(formData.get("player_a_name") ?? "").trim();
  const playerBName = String(formData.get("player_b_name") ?? "").trim();
  const groupName = String(formData.get("group_name") ?? "").trim().toUpperCase();
  const preset = TOURNAMENT_CATEGORIES.find((item) => item.id === category);

  if (!preset) return { error: "Pilih salah satu dari empat kategori resmi." };
  if (!playerAName || !playerBName) return { error: "Nama kedua pemain wajib diisi." };
  if (playerAName.length > 100 || playerBName.length > 100) return { error: "Nama pemain maksimal 100 karakter." };
  if (playerAName.toLocaleLowerCase() === playerBName.toLocaleLowerCase()) return { error: "Nama pemain dalam satu pasangan harus berbeda." };
  if (teamName.length > 120) return { error: "Nama tim maksimal 120 karakter." };
  if (!groupNames(preset.groups).includes(groupName)) return { error: "Pilih grup yang valid untuk kategori ini." };

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return { error: access.error };

  const pairName = `${playerAName} / ${playerBName}`;
  const finalTeamName = teamName || pairName;
  const normalizePlayerName = (name: string) => name.normalize("NFKC").trim().toLocaleLowerCase("id-ID");
  const submittedPlayerNames = [normalizePlayerName(playerAName), normalizePlayerName(playerBName)];
  if (access.isDemo) {
    const categoryTeams = access.store.teams.filter((team) => team.tournament_id === tournamentId && team.category === category);
    if (categoryTeams.length >= preset.teams) return { error: `Kategori ${preset.label} sudah mencapai batas ${preset.teams} tim.` };
    if (categoryTeams.filter((team) => team.group_name === groupName).length >= preset.teamsPerGroup) return { error: `Grup ${groupName} sudah penuh (${preset.teamsPerGroup} tim).` };
    const usedPlayerNames = new Set(categoryTeams.flatMap((team) => [team.player_a_id, team.player_b_id]
      .map((playerId) => access.store.players.find((player) => player.id === playerId)?.full_name)
      .filter((name): name is string => Boolean(name)).map(normalizePlayerName)));
    if (submittedPlayerNames.some((name) => usedPlayerNames.has(name))) return { error: "Pemain tersebut sudah terdaftar pada pasangan lain di kategori ini." };
    const playerAId = crypto.randomUUID();
    const playerBId = crypto.randomUUID();
    access.store.players.push(
      { id: playerAId, tournament_id: tournamentId, full_name: playerAName, category, created_at: new Date().toISOString() },
      { id: playerBId, tournament_id: tournamentId, full_name: playerBName, category, created_at: new Date().toISOString() },
    );
    access.store.teams.push({
      id: crypto.randomUUID(),
      tournament_id: tournamentId,
      team_name: finalTeamName,
      category,
      player_a_id: playerAId,
      player_b_id: playerBId,
      group_name: groupName,
    });
    addDemoAuditLog(tournamentId, access.profile.role, "TEAM_ADDED", `Menambahkan tim ${finalTeamName}.`);
  } else {
    const [teamsCountResult, groupCountResult, existingPlayersResult] = await Promise.all([
      access.supabase.from("teams").select("id", { count: "exact", head: true }).eq("tournament_id", tournamentId).eq("category", category),
      access.supabase.from("teams").select("id", { count: "exact", head: true }).eq("tournament_id", tournamentId).eq("category", category).eq("group_name", groupName),
      access.supabase.from("teams").select("player_a:players!teams_player_a_id_fkey(full_name), player_b:players!teams_player_b_id_fkey(full_name)").eq("tournament_id", tournamentId).eq("category", category),
    ]);
    if (teamsCountResult.error || groupCountResult.error || existingPlayersResult.error) return { error: "Batas atau daftar peserta kategori/grup tidak dapat diperiksa." };
    if ((teamsCountResult.count ?? 0) >= preset.teams) return { error: `Kategori ${preset.label} sudah mencapai batas ${preset.teams} tim.` };
    if ((groupCountResult.count ?? 0) >= preset.teamsPerGroup) return { error: `Grup ${groupName} sudah penuh (${preset.teamsPerGroup} tim).` };
    const existingPlayerNames = new Set((existingPlayersResult.data ?? []).flatMap((team) => {
      const playerA = Array.isArray(team.player_a) ? team.player_a[0] : team.player_a;
      const playerB = Array.isArray(team.player_b) ? team.player_b[0] : team.player_b;
      return [playerA?.full_name, playerB?.full_name].filter((name): name is string => Boolean(name)).map(normalizePlayerName);
    }));
    if (submittedPlayerNames.some((name) => existingPlayerNames.has(name))) return { error: "Pemain tersebut sudah terdaftar pada pasangan lain di kategori ini." };

    const { data: players, error: playerInsertError } = await access.supabase.from("players").insert([
      { tournament_id: tournamentId, full_name: playerAName, category },
      { tournament_id: tournamentId, full_name: playerBName, category },
    ]).select("id");
    if (playerInsertError || players?.length !== 2) return { error: mapSupabaseWriteError(playerInsertError ?? { message: "Two player rows were not created." }, "Gagal menyimpan nama pemain.") };
    const { error } = await access.supabase.from("teams").insert({
      tournament_id: tournamentId,
      team_name: finalTeamName,
      category,
      player_a_id: players[0].id,
      player_b_id: players[1].id,
      group_name: groupName,
    });
    if (error) {
      await access.supabase.from("players").delete().in("id", players.map((player) => player.id)).eq("tournament_id", tournamentId);
      return { error: mapSupabaseWriteError(error, "Gagal menambahkan tim.") };
    }
  }

  revalidatePath(`/tournaments/${tournamentId}`);
  revalidatePath(`/tournaments/${tournamentId}/teams`);
  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  return { success: `Tim "${finalTeamName}" ditambahkan ke Grup ${groupName}.`, savedAt: Date.now() };
}

export async function deleteTeamAction(formData: FormData) {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const teamId = String(formData.get("team_id") ?? "");
  if (!teamId) return;

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return;

  if (access.isDemo) {
    access.store.teams = access.store.teams.filter(
      (t) => !(t.id === teamId && t.tournament_id === tournamentId),
    );
    addDemoAuditLog(tournamentId, access.profile.role, "TEAM_REMOVED", `Menghapus tim (${teamId}).`);
  } else {
    await access.supabase.from("teams").delete().eq("id", teamId).eq("tournament_id", tournamentId);
  }
  revalidatePath(`/tournaments/${tournamentId}/teams`);
}

export async function createCourtAction(
  _previousState: ActionFeedback,
  formData: FormData,
): Promise<ActionFeedback> {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const courtNumber = Number(formData.get("court_number") ?? 0);
  const courtName = String(formData.get("court_name") ?? "").trim();

  if (!Number.isInteger(courtNumber) || courtNumber < 1 || courtNumber > 99) {
    return { error: "Nomor court harus antara 1 sampai 99." };
  }

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return { error: access.error };

  const finalName = courtName || `Court ${courtNumber}`;

  if (access.isDemo) {
    const duplicate = access.store.courts.some(
      (c) => c.tournament_id === tournamentId && c.court_number === courtNumber,
    );
    if (duplicate) {
      return { error: `Court nomor ${courtNumber} sudah ada pada turnamen ini.` };
    }
    access.store.courts.push({
      id: crypto.randomUUID(),
      tournament_id: tournamentId,
      court_number: courtNumber,
      court_name: finalName,
      assigned_referee: null,
      is_active: true,
    });
    addDemoAuditLog(tournamentId, access.profile.role, "COURT_ADDED", `Menambahkan ${finalName}.`);
  } else {
    const { error } = await access.supabase.from("courts").insert({
      tournament_id: tournamentId,
      court_number: courtNumber,
      court_name: finalName,
      is_active: true,
    });
    if (error) return { error: mapSupabaseWriteError(error, "Gagal menambahkan court.") };
  }

  revalidatePath(`/tournaments/${tournamentId}/courts`);
  revalidatePath("/courts");
  revalidatePath("/live-display");
  return { success: `${finalName} berhasil ditambahkan.`, savedAt: Date.now() };
}

export async function toggleCourtActiveAction(formData: FormData) {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const courtId = String(formData.get("court_id") ?? "");
  const nextActive = formData.get("is_active") === "true";

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return;

  if (access.isDemo) {
    const court = access.store.courts.find((c) => c.id === courtId && c.tournament_id === tournamentId);
    if (court) {
      court.is_active = nextActive;
      addDemoAuditLog(
        tournamentId,
        access.profile.role,
        "COURT_TOGGLED",
        `${court.court_name ?? `Court ${court.court_number}`} ${nextActive ? "diaktifkan" : "dinonaktifkan"}.`,
      );
    }
  } else {
    await access.supabase
      .from("courts")
      .update({ is_active: nextActive })
      .eq("id", courtId)
      .eq("tournament_id", tournamentId);
  }

  revalidatePath(`/tournaments/${tournamentId}/courts`);
  revalidatePath("/courts");
  revalidatePath("/live-display");
}

export async function assignCourtRefereeAction(formData: FormData): Promise<ActionFeedback> {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const courtId = String(formData.get("court_id") ?? "");
  const refereeId = String(formData.get("referee_id") ?? "").trim() || null;

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return { error: access.error };
  if (!isTournamentId(tournamentId) || !courtId) {
    return { error: "Turnamen atau court tidak valid." };
  }

  if (access.isDemo) {
    const court = access.store.courts.find((c) => c.id === courtId && c.tournament_id === tournamentId);
    if (!court) return { error: "Court tidak ditemukan pada turnamen ini." };
    if (refereeId) {
      const isAssignedToTournament = access.store.tournamentUsers.some(
        (membership) => membership.tournament_id === tournamentId && membership.user_id === refereeId && membership.role === "referee",
      );
      const isActiveAccount = access.store.refereeAccounts.some(
        (account) => account.id === refereeId && account.is_active,
      );
      if (!isAssignedToTournament || !isActiveAccount) {
        return { error: "Pilih akun wasit aktif yang sudah ditugaskan ke turnamen ini." };
      }
      const otherCourt = access.store.courts.find((c) => c.tournament_id === tournamentId && c.id !== courtId && c.assigned_referee === refereeId);
      if (otherCourt) {
        const courtMatches = access.store.matches.filter((match) => match.tournament_id === tournamentId && match.court_id === otherCourt.id);
        const released = courtMatches.length > 0 && courtMatches.every((match) => ["completed", "cancelled"].includes(match.status));
        if (!released) return { error: "Wasit masih ditugaskan di court lain. Penugasan bebas setelah seluruh match di court tersebut selesai." };
      }
    }
    court.assigned_referee = refereeId;
    addDemoAuditLog(tournamentId, access.profile.role, "COURT_REFEREE", `Update wasit pada ${court.court_name ?? court.court_number}.`);
  } else {
    if (refereeId) {
      const { data: membership, error: membershipError } = await access.supabase
        .from("tournament_users")
        .select("user_id")
        .eq("tournament_id", tournamentId)
        .eq("user_id", refereeId)
        .eq("role", "referee")
        .maybeSingle();
      if (membershipError) {
        return { error: mapSupabaseWriteError(membershipError, "Gagal memvalidasi penugasan wasit.") };
      }
      if (!membership) return { error: "Wasit belum terdaftar pada turnamen ini." };

      const { data: assignedCourts, error: assignedCourtsError } = await access.supabase
        .from("courts")
        .select("id")
        .eq("tournament_id", tournamentId)
        .eq("assigned_referee", refereeId)
        .neq("id", courtId);
      if (assignedCourtsError) return { error: mapSupabaseWriteError(assignedCourtsError, "Gagal memeriksa court wasit.") };

      const assignedCourtIds = (assignedCourts ?? []).map((court) => String(court.id));
      if (assignedCourtIds.length > 0) {
        const { data: allCourtMatches, error: activeMatchesError } = await access.supabase
          .from("matches")
          .select("id, court_id, status")
          .eq("tournament_id", tournamentId)
          .in("court_id", assignedCourtIds);
        if (activeMatchesError) return { error: mapSupabaseWriteError(activeMatchesError, "Gagal memeriksa jadwal court wasit.") };
        const released = assignedCourtIds.every((assignedCourtId) => {
          const matchesForCourt = (allCourtMatches ?? []).filter((match) => String(match.court_id) === assignedCourtId);
          return matchesForCourt.length > 0 && matchesForCourt.every((match) => ["completed", "cancelled"].includes(String(match.status)));
        });
        if (!released) return { error: "Wasit masih ditugaskan di court lain. Penugasan bebas setelah seluruh match di court tersebut selesai." };
      }
    }

    const { data: updatedCourt, error } = await access.supabase
      .from("courts")
      .update({ assigned_referee: refereeId })
      .eq("id", courtId)
      .eq("tournament_id", tournamentId)
      .select("id")
      .maybeSingle();
    if (error) return { error: mapSupabaseWriteError(error, "Gagal menyimpan penugasan wasit.") };
    if (!updatedCourt) return { error: "Court tidak diperbarui. Periksa izin database untuk mengubah penugasan court." };
  }

  revalidatePath(`/tournaments/${tournamentId}/courts`);
  revalidatePath("/courts");
  revalidatePath("/scoring");
  return { success: refereeId ? "Wasit berhasil ditugaskan ke court." : "Penugasan wasit dihapus.", savedAt: Date.now() };
}

export async function assignRefereeToTournamentAction(
  _previousState: ActionFeedback,
  formData: FormData,
): Promise<ActionFeedback> {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const userId = String(formData.get("user_id") ?? "").trim();

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return { error: access.error };

  if (access.isDemo) {
    const referee = access.store.refereeAccounts.find(
      (account) => account.id === userId && account.is_active,
    );
    if (!referee) return { error: "Pilih akun wasit resmi yang aktif." };
    if (access.store.tournamentUsers.some(
      (membership) => membership.tournament_id === tournamentId && membership.user_id === userId && membership.role === "referee",
    )) {
      return { error: "Wasit ini sudah ditugaskan ke turnamen." };
    }
    access.store.tournamentUsers.push({
      tournament_id: tournamentId,
      user_id: referee.id,
      role: "referee",
      display_name: referee.full_name,
      created_at: new Date().toISOString(),
    });
    addDemoAuditLog(tournamentId, access.profile.role, "REFEREE_ASSIGNED", `Menugaskan ${referee.full_name}.`);
    revalidatePath(`/tournaments/${tournamentId}/referees`);
    revalidatePath(`/tournaments/${tournamentId}/courts`);
    revalidatePath("/referees");
    return { success: `${referee.full_name} ditugaskan sebagai wasit.`, savedAt: Date.now() };
  }

  if (!isTournamentId(userId)) {
    return { error: "Pilih akun wasit resmi yang valid." };
  }

  const { data: existingAssignment, error: assignmentCheckError } = await access.supabase
    .from("tournament_users")
    .select("user_id")
    .eq("tournament_id", tournamentId)
    .eq("user_id", userId)
    .eq("role", "referee")
    .maybeSingle();
  if (assignmentCheckError) {
    return { error: mapSupabaseWriteError(assignmentCheckError, "Gagal memeriksa penugasan wasit.") };
  }
  if (existingAssignment) return { error: "Wasit ini sudah ditugaskan ke turnamen." };

  const { error } = await access.supabase.from("tournament_users").insert({
    tournament_id: tournamentId,
    user_id: userId,
    role: "referee",
  });
  if (error) return { error: mapSupabaseWriteError(error, "Gagal menugaskan wasit.") };

  revalidatePath(`/tournaments/${tournamentId}/referees`);
  revalidatePath("/referees");
  return { success: "Wasit berhasil ditugaskan ke turnamen.", savedAt: Date.now() };
}

export async function deleteTournamentAction(_previousState: ActionFeedback, formData: FormData): Promise<ActionFeedback> {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const redirectTo = String(formData.get("redirect_to") ?? "").trim();
  if (!isTournamentId(tournamentId)) return { error: "ID turnamen tidak valid." };
  if (redirectTo && redirectTo !== "/tournaments") return { error: "Alamat pengalihan tidak valid." };

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return { error: access.error };
  if (access.profile.role !== "super_admin") return { error: "Hanya Super Admin yang dapat menghapus turnamen." };

  if (access.isDemo) {
    access.store.tournaments = access.store.tournaments.filter((t) => t.id !== tournamentId);
    access.store.tournamentUsers = access.store.tournamentUsers.filter((u) => u.tournament_id !== tournamentId);
    access.store.players = access.store.players.filter((p) => p.tournament_id !== tournamentId);
    access.store.teams = access.store.teams.filter((t) => t.tournament_id !== tournamentId);
    access.store.courts = access.store.courts.filter((c) => c.tournament_id !== tournamentId);
    access.store.matches = access.store.matches.filter((m) => m.tournament_id !== tournamentId);
    access.store.auditLogs = access.store.auditLogs.filter((log) => log.tournament_id !== tournamentId);
    delete access.store.brandingConfigs[tournamentId];
  } else {
    const { data: deleted, error } = await access.supabase
      .from("tournaments")
      .delete()
      .eq("id", tournamentId)
      .select("id")
      .maybeSingle();
    if (error) return { error: mapSupabaseWriteError(error, "Turnamen gagal dihapus.") };
    if (!deleted) return { error: "Turnamen tidak terhapus. Periksa kembali akses Super Admin dan data turnamen." };
  }

  revalidatePath("/tournaments");
  revalidatePath("/courts");
  revalidatePath("/referees");
  revalidatePath("/scoring");
  revalidatePath("/dashboard");
  revalidatePath("/live-display");
  revalidatePath("/branding-studio");
  revalidatePath(`/tournaments/${tournamentId}`);

  if (redirectTo === "/tournaments") {
    redirect("/tournaments");
  }
  return { success: "Turnamen dan data terkait berhasil dihapus.", savedAt: Date.now() };
}

export async function deleteCourtAction(formData: FormData) {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const courtId = String(formData.get("court_id") ?? "");
  if (!courtId) return;

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return;

  if (access.isDemo) {
    access.store.courts = access.store.courts.filter(
      (c) => !(c.id === courtId && c.tournament_id === tournamentId),
    );
    access.store.matches.forEach((m) => {
      if (m.tournament_id === tournamentId && m.court_id === courtId) {
        m.court_id = null;
      }
    });
    addDemoAuditLog(tournamentId, access.profile.role, "COURT_DELETED", `Menghapus court (${courtId.slice(0, 8)}).`);
  } else {
    const { error } = await access.supabase.from("courts").delete().eq("id", courtId).eq("tournament_id", tournamentId);
    if (error) console.error("Delete court failed:", error.code, error.message);
  }

  revalidatePath(`/tournaments/${tournamentId}/courts`);
  revalidatePath("/courts");
  revalidatePath("/scoring");
  revalidatePath("/live-display");
}

export async function deleteTournamentRefereeAction(formData: FormData) {
  const tournamentId = String(formData.get("tournament_id") ?? "");
  const userId = String(formData.get("user_id") ?? "");
  if (!userId) return;

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return;

  if (access.isDemo) {
    access.store.tournamentUsers = access.store.tournamentUsers.filter(
      (u) => !(u.tournament_id === tournamentId && u.user_id === userId && u.role === "referee"),
    );
    access.store.courts.forEach((c) => {
      if (c.tournament_id === tournamentId && c.assigned_referee === userId) {
        c.assigned_referee = null;
      }
    });
    addDemoAuditLog(tournamentId, access.profile.role, "REFEREE_REMOVED", `Menghapus penugasan wasit.`);
  } else {
    const { error } = await access.supabase
      .from("tournament_users")
      .delete()
      .eq("tournament_id", tournamentId)
      .eq("user_id", userId)
      .eq("role", "referee");
    if (error) console.error("Delete tournament referee failed:", error.code, error.message);
  }

  revalidatePath(`/tournaments/${tournamentId}/referees`);
  revalidatePath(`/tournaments/${tournamentId}/courts`);
  revalidatePath("/referees");
}

export async function createRefereeAccountAction(
  _previousState: ActionFeedback,
  formData: FormData,
): Promise<ActionFeedback> {
  const { profile, isDemo } = await requireActiveSession();
  if (profile.role !== "super_admin") {
    return { error: "Hanya Super Admin yang dapat membuat akun wasit." };
  }

  const fullName = String(formData.get("full_name") ?? "").trim();
  const rawEmail = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const tournamentId = String(formData.get("tournament_id") ?? "").trim();

  if (!fullName) return { error: "Nama wasit wajib diisi." };
  if (fullName.length > 80) return { error: "Nama wasit maksimal 80 karakter." };
  if (password.length < 6) return { error: "Password wasit minimal 6 karakter." };

  const email = rawEmail || `${makeSlug(fullName)}@sepadel.demo`;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: "Format email login wasit tidak valid." };
  }

  if (isDemo) {
    const store = getDemoStore();
    if (store.refereeAccounts.some((r) => r.email.toLowerCase() === email)) {
      return { error: `Email ${email} sudah digunakan oleh akun wasit lain.` };
    }
    const newId = crypto.randomUUID();
    const now = new Date().toISOString();
    store.refereeAccounts.push({
      id: newId,
      full_name: fullName,
      email,
      password,
      is_active: true,
      created_at: now,
    });
    if (tournamentId && isTournamentId(tournamentId)) {
      store.tournamentUsers.push({
        tournament_id: tournamentId,
        user_id: newId,
        role: "referee",
        display_name: fullName,
        created_at: now,
      });
      addDemoAuditLog(tournamentId, profile.role, "REFEREE_ACCOUNT_CREATED", `Akun wasit ${fullName} (${email}) dibuat.`);
    }
    revalidatePath("/referees");
    if (tournamentId) {
      revalidatePath(`/tournaments/${tournamentId}/referees`);
      revalidatePath(`/tournaments/${tournamentId}/courts`);
    }
    return {
      success: `Akun wasit "${fullName}" dibuat! Login: ${email} / Password: ${password}`,
      savedAt: Date.now(),
    };
  }

  // Supabase Mode requires SUPABASE_SERVICE_ROLE_KEY for auth.admin.createUser
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  if (!serviceRoleKey || !supabaseUrl) {
    return {
      error: "Pembuatan akun Auth Supabase dari aplikasi memerlukan SUPABASE_SERVICE_ROLE_KEY di environment server (.env.local).",
    };
  }

  const { createClient: createSupabaseAdmin } = await import("@supabase/supabase-js");
  const adminClient = createSupabaseAdmin(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: created, error: createError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });

  if (createError || !created.user) {
    return { error: createError?.message ?? "Gagal membuat user di Supabase Auth." };
  }

  const { error: profileError } = await adminClient.from("profiles").upsert({
    id: created.user.id,
    full_name: fullName,
    role: "referee",
    is_active: true,
    approval_status: "approved",
    created_by: profile.id,
    approved_by: profile.id,
    approved_at: new Date().toISOString(),
    must_change_password: true,
  });

  if (profileError) {
    return { error: `User dibuat tetapi gagal menyimpan profile: ${profileError.message}` };
  }

  if (tournamentId && isTournamentId(tournamentId)) {
    await adminClient.from("tournament_users").insert({
      tournament_id: tournamentId,
      user_id: created.user.id,
      role: "referee",
    });
  }

  revalidatePath("/referees");
  if (tournamentId) revalidatePath(`/tournaments/${tournamentId}/referees`);
  return {
    success: `Akun wasit Supabase "${fullName}" (${email}) berhasil dibuat.`,
    savedAt: Date.now(),
  };
}

export async function deleteRefereeAccountAction(formData: FormData) {
  const userId = String(formData.get("user_id") ?? "");
  if (!userId) return;

  const { profile, isDemo } = await requireActiveSession();
  if (profile.role !== "super_admin") return;

  if (isDemo) {
    const store = getDemoStore();
    store.refereeAccounts = store.refereeAccounts.filter((r) => r.id !== userId);
    store.tournamentUsers = store.tournamentUsers.filter((u) => u.user_id !== userId);
    store.courts.forEach((c) => {
      if (c.assigned_referee === userId) c.assigned_referee = null;
    });
  } else {
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
    if (serviceRoleKey && supabaseUrl) {
      const { createClient: createSupabaseAdmin } = await import("@supabase/supabase-js");
      const adminClient = createSupabaseAdmin(supabaseUrl, serviceRoleKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      await adminClient.auth.admin.deleteUser(userId);
    }
  }

  revalidatePath("/referees");
  revalidatePath("/courts");
  revalidatePath("/tournaments");
}
