"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireActiveSession } from "@/lib/auth/authorization";
import { isTournamentId } from "@/lib/auth/tournaments";
import { createClient } from "@/lib/supabase/server";
import { addDemoAuditLog, getDemoStore } from "@/lib/demo/store";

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
  const category = String(formData.get("category") ?? "men_open");
  const allowedCategories = ["men_open", "women_open", "mixed_open", "men_35_plus", "women_35_plus", "mixed_35_plus"];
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
  const participantFormat = String(formData.get("participant_format") ?? "team");
  const playerAId = String(formData.get("player_a_id") ?? "").trim() || null;
  const playerBId = String(formData.get("player_b_id") ?? "").trim() || null;
  const allowedCategories = ["men_open", "women_open", "mixed_open", "men_35_plus", "women_35_plus", "mixed_35_plus"];

  if (!allowedCategories.includes(category)) return { error: "Pilih kategori tim yang valid." };
  if (participantFormat !== "solo" && participantFormat !== "team") return { error: "Pilih format peserta yang valid." };
  if (!playerAId || (participantFormat === "solo" && playerBId) || (participantFormat === "team" && !playerBId)) {
    return { error: participantFormat === "solo" ? "Pilih satu pemain untuk kategori solo." : "Pilih dua pemain untuk kategori team." };
  }
  if (playerAId === playerBId) return { error: "Pemain dalam satu pasangan harus berbeda." };
  if (teamName.length > 120) return { error: "Nama tim maksimal 120 karakter." };

  const access = await verifyTournamentWriteAccess(tournamentId);
  if (!access.ok) return { error: access.error };

  let pairName: string | null = null;
  if (access.isDemo) {
    const playerIds = [playerAId, playerBId].filter((playerId): playerId is string => Boolean(playerId));
    const pairPlayers = access.store.players.filter(
      (player) => player.tournament_id === tournamentId && playerIds.includes(player.id),
    );
    if (pairPlayers.length !== playerIds.length || pairPlayers.some((player) => player.category !== category)) {
      return { error: "Pemain harus terdaftar di turnamen ini dan memiliki kategori yang sama." };
    }
    pairName = pairPlayers.map((player) => player.full_name).join(" / ");
    const finalTeamName = teamName || pairName;
    if (!finalTeamName) return { error: "Nama pasangan tidak dapat dibuat." };
    access.store.teams.push({
      id: crypto.randomUUID(),
      tournament_id: tournamentId,
      team_name: finalTeamName,
      category,
      player_a_id: playerAId,
      player_b_id: playerBId,
    });
    addDemoAuditLog(tournamentId, access.profile.role, "TEAM_ADDED", `Menambahkan tim ${finalTeamName}.`);
  } else {
    const playerIds = [playerAId, playerBId].filter((playerId): playerId is string => Boolean(playerId));
    const { data: pairPlayers, error: playersError } = await access.supabase
      .from("players")
      .select("id, full_name, category")
      .eq("tournament_id", tournamentId)
      .in("id", playerIds);
    if (playersError || pairPlayers?.length !== playerIds.length || pairPlayers.some((player) => player.category !== category)) {
      return { error: "Pemain harus terdaftar di turnamen ini dan memiliki kategori yang sama." };
    }
    pairName = pairPlayers.map((player) => player.full_name).join(" / ");
    const finalTeamName = teamName || pairName;
    if (!finalTeamName) return { error: "Nama pasangan tidak dapat dibuat." };
    const { error } = await access.supabase.from("teams").insert({
      tournament_id: tournamentId,
      team_name: finalTeamName,
      category,
      player_a_id: playerAId,
      player_b_id: playerBId,
    });
    if (error) return { error: mapSupabaseWriteError(error, "Gagal menambahkan tim.") };
  }

  revalidatePath(`/tournaments/${tournamentId}/teams`);
  revalidatePath(`/tournaments/${tournamentId}/matches`);
  revalidatePath(`/tournaments/${tournamentId}/standings-bracket`);
  return { success: `${participantFormat === "solo" ? "Pemain solo" : "Pasangan"} "${teamName || pairName}" ditambahkan.`, savedAt: Date.now() };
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
