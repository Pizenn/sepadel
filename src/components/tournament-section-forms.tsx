"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  assignCourtRefereeAction,
  assignRefereeToTournamentAction,
  createCourtAction,
  createPlayerAction,
  createRefereeAccountAction,
  createTeamAction,
  updateTournamentStatusAction,
  type ActionFeedback,
} from "@/app/actions/tournaments";
import { createMatchAction } from "@/app/actions/matches";

const initialFeedback: ActionFeedback = {};

function useRefreshOnSave(savedAt?: number) {
  const router = useRouter();
  const prev = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (savedAt && prev.current !== savedAt) {
      prev.current = savedAt;
      router.refresh();
    }
  }, [router, savedAt]);
}

export function AssignCourtRefereeForm({
  tournamentId,
  courtId,
  courtLabel,
  assignedRefereeId,
  referees,
}: {
  tournamentId: string;
  courtId: string;
  courtLabel: string;
  assignedRefereeId: string | null;
  referees: { user_id: string; label: string }[];
}) {
  const [state, formAction, pending] = useActionState(
    async (_previous: ActionFeedback, formData: FormData) => assignCourtRefereeAction(formData),
    initialFeedback,
  );
  useRefreshOnSave(state.savedAt);

  return (
    <form action={formAction} className="inline-mini-form">
      <input type="hidden" name="tournament_id" value={tournamentId} />
      <input type="hidden" name="court_id" value={courtId} />
      <select
        name="referee_id"
        defaultValue={assignedRefereeId ?? ""}
        aria-label={`Pilih wasit ${courtLabel}`}
        disabled={pending}
      >
        <option value="">Tanpa wasit</option>
        {referees.map((referee) => (
          <option key={referee.user_id} value={referee.user_id}>{referee.label}</option>
        ))}
      </select>
      <button type="submit" className="mini-btn" disabled={pending}>
        {pending ? "Menyimpan…" : "Simpan Wasit"}
      </button>
      {state.error && <span className="inline-feedback error" role="alert">{state.error}</span>}
      {state.success && <span className="inline-feedback success" role="status">{state.success}</span>}
    </form>
  );
}

export function TournamentStatusForm({
  tournamentId,
  currentStatus,
}: {
  tournamentId: string;
  currentStatus: string;
}) {
  const [state, formAction, pending] = useActionState(
    async (_prev: ActionFeedback, fd: FormData) => updateTournamentStatusAction(fd),
    initialFeedback,
  );
  useRefreshOnSave(state.savedAt);

  return (
    <form action={formAction} className="inline-status-form">
      <input type="hidden" name="tournament_id" value={tournamentId} />
      <select name="status" defaultValue={currentStatus} disabled={pending} aria-label="Status turnamen">
        <option value="draft">Draft</option>
        <option value="scheduled">Scheduled</option>
        <option value="live">Live</option>
        <option value="completed">Completed</option>
        <option value="cancelled">Cancelled</option>
      </select>
      <button type="submit" className="secondary-button" disabled={pending}>
        {pending ? "Updating…" : "Update status"}
      </button>
      {state.error && <span className="inline-feedback error">{state.error}</span>}
      {state.success && <span className="inline-feedback success">{state.success}</span>}
    </form>
  );
}

export function AddPlayerForm({ tournamentId }: { tournamentId: string }) {
  const [state, formAction, pending] = useActionState(createPlayerAction, initialFeedback);
  const formRef = useRef<HTMLFormElement>(null);
  useRefreshOnSave(state.savedAt);

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state.success, state.savedAt]);

  return (
    <form ref={formRef} action={formAction} className="inline-crud-form">
      <input type="hidden" name="tournament_id" value={tournamentId} />
      <select name="category" defaultValue="mixed_open" required disabled={pending} aria-label="Kategori pemain">
        <option value="men_open">{"Men's Open"}</option>
        <option value="women_open">{"Women's Open"}</option>
        <option value="mixed_open">Mixed Open</option>
        <option value="men_35_plus">{"Men's 35+"}</option>
        <option value="women_35_plus">{"Women's 35+"}</option>
        <option value="mixed_35_plus">Mixed 35+</option>
      </select>
      <input
        name="full_name"
        type="text"
        placeholder="Nama lengkap pemain (mis. Rafi Pratama)"
        maxLength={100}
        required
        disabled={pending}
      />
      <button type="submit" className="primary-button" disabled={pending}>
        {pending ? "Menyimpan…" : "＋ Tambah pemain"}
      </button>
      {state.error && <p className="inline-feedback error">{state.error}</p>}
      {state.success && <p className="inline-feedback success">{state.success}</p>}
    </form>
  );
}

export function AddTeamForm({
  tournamentId,
  players,
}: {
  tournamentId: string;
  players: { id: string; full_name: string; category: string | null }[];
}) {
  const [state, formAction, pending] = useActionState(createTeamAction, initialFeedback);
  const [category, setCategory] = useState("mixed_open");
  const [participantFormat, setParticipantFormat] = useState<"solo" | "team">("team");
  const [playerAId, setPlayerAId] = useState("");
  const [playerBId, setPlayerBId] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  useRefreshOnSave(state.savedAt);

  useEffect(() => {
    if (state.success) {
      formRef.current?.reset();
      startTransition(() => {
        setCategory("men_open");
        setParticipantFormat("team");
        setPlayerAId("");
        setPlayerBId("");
      });
    }
  }, [state.success, state.savedAt]);

  const categoryPlayers = players.filter((player) => player.category === category);

  return (
    <form ref={formRef} action={formAction} className="inline-crud-form">
      <input type="hidden" name="tournament_id" value={tournamentId} />
      <input
        name="team_name"
        type="text"
        placeholder={`Nama ${participantFormat === "solo" ? "pemain" : "pasangan"} (opsional, otomatis dari pemain)`}
        maxLength={120}
        disabled={pending}
      />
      <select name="participant_format" value={participantFormat} onChange={(event) => {
        const nextFormat = event.target.value as "solo" | "team";
        setParticipantFormat(nextFormat);
        setPlayerAId("");
        setPlayerBId("");
      }} required disabled={pending} aria-label="Format peserta">
        <option value="team">Team / pasangan · 2 pemain</option>
        <option value="solo">Solo · 1 pemain</option>
      </select>
      <select name="category" value={category} onChange={(event) => {
        setCategory(event.target.value);
        setPlayerAId("");
        setPlayerBId("");
      }} required disabled={pending} aria-label="Kategori tim">
        <option value="men_open">{"Men's Open"}</option>
        <option value="women_open">{"Women's Open"}</option>
        <option value="mixed_open">Mixed Open</option>
        <option value="men_35_plus">{"Men's 35+"}</option>
        <option value="women_35_plus">{"Women's 35+"}</option>
        <option value="mixed_35_plus">Mixed 35+</option>
      </select>
      <select name="player_a_id" value={playerAId} onChange={(event) => {
        setPlayerAId(event.target.value);
        if (event.target.value === playerBId) setPlayerBId("");
      }} required disabled={pending || categoryPlayers.length === 0} aria-label={participantFormat === "solo" ? "Pemain solo" : "Pemain pertama pasangan"}>
        <option value="">{participantFormat === "solo" ? "Pilih pemain" : "Pilih pemain pertama"}</option>
        {categoryPlayers.filter((player) => player.id !== playerBId).map((player) => (
          <option key={player.id} value={player.id}>{player.full_name}</option>
        ))}
      </select>
      <select name="player_b_id" value={playerBId} onChange={(event) => setPlayerBId(event.target.value)} required={participantFormat === "team"} disabled={pending || participantFormat === "solo" || categoryPlayers.length < 2} aria-label="Pemain kedua pasangan">
        <option value="">Pilih pemain kedua</option>
        {categoryPlayers.filter((player) => player.id !== playerAId).map((player) => (
          <option key={player.id} value={player.id}>{player.full_name}</option>
        ))}
      </select>
      <button type="submit" className="primary-button" disabled={pending}>
        {pending ? "Menyimpan…" : `＋ Tambah ${participantFormat === "solo" ? "pemain solo" : "pasangan"}`}
      </button>
      {categoryPlayers.length === 0 && <p className="inline-feedback">Belum ada pemain pada kategori ini. Tambahkan pemain di tab Players dahulu.</p>}
      {state.error && <p className="inline-feedback error">{state.error}</p>}
      {state.success && <p className="inline-feedback success">{state.success}</p>}
    </form>
  );
}

export function AddCourtForm({
  tournamentId,
  nextCourtNumber,
}: {
  tournamentId: string;
  nextCourtNumber: number;
}) {
  const [state, formAction, pending] = useActionState(createCourtAction, initialFeedback);
  const formRef = useRef<HTMLFormElement>(null);
  useRefreshOnSave(state.savedAt);

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state.success, state.savedAt]);

  return (
    <form ref={formRef} action={formAction} className="inline-crud-form">
      <input type="hidden" name="tournament_id" value={tournamentId} />
      <input
        name="court_number"
        type="number"
        min={1}
        max={99}
        defaultValue={nextCourtNumber}
        required
        disabled={pending}
        style={{ maxWidth: 100 }}
        aria-label="Nomor court"
      />
      <input
        name="court_name"
        type="text"
        placeholder={`Nama court (mis. Court ${nextCourtNumber} · Center)`}
        maxLength={80}
        disabled={pending}
      />
      <button type="submit" className="primary-button" disabled={pending}>
        {pending ? "Menyimpan…" : "＋ Tambah court"}
      </button>
      {state.error && <p className="inline-feedback error">{state.error}</p>}
      {state.success && <p className="inline-feedback success">{state.success}</p>}
    </form>
  );
}

export function AddRefereeForm({
  tournamentId,
  referees,
}: {
  tournamentId: string;
  referees: { id: string; full_name: string }[];
}) {
  const [state, formAction, pending] = useActionState(assignRefereeToTournamentAction, initialFeedback);
  const formRef = useRef<HTMLFormElement>(null);
  useRefreshOnSave(state.savedAt);

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state.success, state.savedAt]);

  return (
    <form ref={formRef} action={formAction} className="inline-crud-form">
      <input type="hidden" name="tournament_id" value={tournamentId} />
      <select name="user_id" defaultValue="" required disabled={pending || referees.length === 0} aria-label="Pilih akun wasit">
        <option value="" disabled>Pilih wasit resmi</option>
        {referees.map((referee) => (
          <option key={referee.id} value={referee.id}>{referee.full_name}</option>
        ))}
      </select>
      <button type="submit" className="primary-button" disabled={pending || referees.length === 0}>
        {pending ? "Menugaskan…" : "＋ Tugaskan wasit"}
      </button>
      {referees.length === 0 && <p className="inline-feedback">Belum ada akun wasit resmi yang aktif.</p>}
      {state.error && <p className="inline-feedback error">{state.error}</p>}
      {state.success && <p className="inline-feedback success">{state.success}</p>}
    </form>
  );
}

export function ScheduleMatchForm({
  tournamentId,
  nextMatchNumber,
  courts,
  teams,
  isDemo,
}: {
  tournamentId: string;
  nextMatchNumber: number;
  courts: { id: string; court_number: number; court_name: string | null }[];
  teams: {
    id: string;
    team_name: string;
    category?: string | null;
    player_a_id?: string | null;
    player_b_id?: string | null;
  }[];
  isDemo: boolean;
}) {
  const [state, formAction, pending] = useActionState(createMatchAction, initialFeedback);
  const [participantFormat, setParticipantFormat] = useState<"solo" | "team">("team");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [selectedTeamA, setSelectedTeamA] = useState("");
  const [selectedTeamB, setSelectedTeamB] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const timezoneOffsetRef = useRef<HTMLInputElement>(null);
  const scheduledAtRef = useRef<HTMLInputElement>(null);
  useRefreshOnSave(state.savedAt);

  useEffect(() => {
    if (state.success) {
      formRef.current?.reset();
      startTransition(() => {
        setSelectedCategory("");
        setParticipantFormat("team");
        setSelectedTeamA("");
        setSelectedTeamB("");
      });
    }
  }, [state.success, state.savedAt]);

  const categoryLabel = (category: string | null) => {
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
  };
  const categoryKey = (category: string | null | undefined) => {
    if (!category) return "__uncategorized__";
    const aliases: Record<string, string> = {
      "Men's Open": "men_open",
      "Women's Open": "women_open",
      "Mixed Open": "mixed_open",
      "Men's 35+": "men_35_plus",
      "Women's 35+": "women_35_plus",
      "Mixed 35+": "mixed_35_plus",
    };
    return aliases[category] ?? category;
  };
  const matchesFormat = (team: (typeof teams)[number]) => participantFormat === "solo"
    ? Boolean(team.player_a_id) && !team.player_b_id
    : Boolean(team.player_a_id && team.player_b_id) || (!team.player_a_id && !team.player_b_id);
  const teamsInFormat = teams.filter(matchesFormat);
  const categories = Array.from(new Set(teamsInFormat.map((team) => categoryKey(team.category))));
  const teamsInCategory = teamsInFormat.filter((team) => categoryKey(team.category) === selectedCategory);

  return (
    <form
      ref={formRef}
      action={formAction}
      className="match-schedule-form"
      onSubmit={() => {
        if (timezoneOffsetRef.current) timezoneOffsetRef.current.value = String(new Date().getTimezoneOffset());
        const date = formRef.current?.elements.namedItem("scheduled_date");
        const time = formRef.current?.elements.namedItem("scheduled_time");
        if (scheduledAtRef.current && date instanceof HTMLInputElement && time instanceof HTMLInputElement) {
          scheduledAtRef.current.value = date.value && time.value ? `${date.value}T${time.value}` : "";
        }
      }}
    >
      <input type="hidden" name="tournament_id" value={tournamentId} />
      <input type="hidden" name="round_name" value="Group Stage" />
      <input ref={scheduledAtRef} type="hidden" name="scheduled_at" />
      <input ref={timezoneOffsetRef} type="hidden" name="timezone_offset_minutes" value="0" />
      <div className="match-schedule-grid">
        <label className="schedule-format-field">
          <span>Format peserta</span>
          <select name="participant_format" value={participantFormat} onChange={(event) => {
            setParticipantFormat(event.target.value as "solo" | "team");
            setSelectedCategory("");
            setSelectedTeamA("");
            setSelectedTeamB("");
          }} required disabled={pending}>
            <option value="team">Team · 2 pemain</option>
            <option value="solo">Solo · 1 pemain</option>
          </select>
        </label>
        <label className="schedule-category-field">
          <span>Kategori</span>
          <select name="category" value={selectedCategory} onChange={(event) => {
            setSelectedCategory(event.target.value);
            setSelectedTeamA("");
            setSelectedTeamB("");
          }} required disabled={pending || categories.length === 0}>
            <option value="" disabled>{categories.length ? "Pilih kategori" : "Tambahkan tim dahulu"}</option>
            {categories.map((category) => (
              <option key={category} value={category}>{categoryLabel(category === "__uncategorized__" ? null : category)}</option>
            ))}
          </select>
        </label>
        <label className="schedule-number-field">
          <span>Match #</span>
          <input name="match_number" type="number" min={1} max={999} defaultValue={nextMatchNumber} required disabled={pending} />
        </label>
        <label className="schedule-court-field">
          <span>Court</span>
          <select name="court_id" defaultValue="" required disabled={pending || courts.length === 0}>
            <option value="" disabled>{courts.length ? "Pilih court" : "Tambahkan court dahulu"}</option>
            {courts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.court_name ?? `Court ${c.court_number}`}
              </option>
            ))}
          </select>
        </label>
        <label className="schedule-team-field">
          <span>{participantFormat === "solo" ? "Pemain A" : "Tim / Pasangan A"}</span>
          <select name="team_a_id" required disabled={pending || !selectedCategory || teamsInCategory.length < 2} value={selectedTeamA} onChange={(event) => {
            setSelectedTeamA(event.target.value);
            if (event.target.value === selectedTeamB) setSelectedTeamB("");
          }}>
            <option value="" disabled>{selectedCategory ? "Pilih pasangan" : "Pilih kategori dahulu"}</option>
            {teamsInCategory.filter((team) => team.id !== selectedTeamB).map((team) => <option key={team.id} value={team.id}>{team.team_name}</option>)}
          </select>
        </label>
        <label className="schedule-team-field">
          <span>{participantFormat === "solo" ? "Pemain B" : "Tim / Pasangan B"}</span>
          <select name="team_b_id" required disabled={pending || !selectedCategory || teamsInCategory.length < 2} value={selectedTeamB} onChange={(event) => setSelectedTeamB(event.target.value)}>
            <option value="" disabled>{selectedCategory ? "Pilih pasangan" : "Pilih kategori dahulu"}</option>
            {teamsInCategory.filter((team) => team.id !== selectedTeamA).map((team) => <option key={team.id} value={team.id}>{team.team_name}</option>)}
          </select>
        </label>
        <label className="schedule-datetime-field">
          <span>Tanggal pertandingan</span>
          <input name="scheduled_date" type="date" required disabled={pending} />
        </label>
        <label className="schedule-datetime-field">
          <span>Waktu pertandingan (WIB)</span>
          <input name="scheduled_time" type="time" required disabled={pending} />
        </label>
        {isDemo && (
          <>
            <label>
              <span>Aturan Poin</span>
              <select name="scoring_mode" defaultValue="golden_point" disabled={pending}>
                <option value="golden_point">Golden Point (No-Ad)</option>
                <option value="advantage">Advantage (Deuce)</option>
              </select>
            </label>
            <label>
              <span>Format Set</span>
              <select name="sets_to_win" defaultValue="2" disabled={pending}>
                <option value="2">Best of 3 Sets</option>
                <option value="1">1 Set (Pro Set)</option>
              </select>
            </label>
          </>
        )}
      </div>
      {selectedCategory && teamsInCategory.length < 2 && (
        <p className="inline-feedback">Kategori ini membutuhkan minimal dua {participantFormat === "solo" ? "pemain solo" : "tim/pasangan"} di menu Teams sebelum match dapat dijadwalkan.</p>
      )}
      {!categories.length && (
        <p className="inline-feedback">Daftarkan minimal dua {participantFormat === "solo" ? "pemain solo" : "pasangan team"} pada kategori ini di menu Teams terlebih dahulu.</p>
      )}
      <div className="match-schedule-actions">
        <button type="submit" className="primary-button" disabled={pending}>
          {pending ? "Menjadwalkan…" : "＋ Jadwalkan match"}
        </button>
        {state.error && <span className="inline-feedback error">{state.error}</span>}
        {state.success && <span className="inline-feedback success">{state.success}</span>}
      </div>
    </form>
  );
}

export function CreateRefereeAccountForm({
  tournaments,
  defaultTournamentId,
}: {
  tournaments?: { id: string; name: string }[];
  defaultTournamentId?: string;
}) {
  const [state, formAction, pending] = useActionState(createRefereeAccountAction, initialFeedback);
  const formRef = useRef<HTMLFormElement>(null);
  useRefreshOnSave(state.savedAt);

  useEffect(() => {
    if (state.success) formRef.current?.reset();
  }, [state.success, state.savedAt]);

  return (
    <form ref={formRef} action={formAction} className="match-schedule-form referee-account-form">
      <div className="form-header-inline">
        <span className="section-overline">SUPER ADMIN · BUAT AKUN LOGIN WASIT</span>
      </div>
      <div className="match-schedule-grid referee-account-grid">
        <label>
          <span>Nama Lengkap Wasit *</span>
          <input name="full_name" type="text" placeholder="Contoh: Andi Wijaya" maxLength={80} required disabled={pending} />
        </label>
        <label>
          <span>Email Login (opsional di Mode Demo)</span>
          <input name="email" type="email" placeholder="andi.wasit@sepadel.demo" disabled={pending} />
        </label>
        <label>
          <span>Password * (min. 6 karakter)</span>
          <input name="password" type="text" minLength={6} placeholder="Minimal 6 karakter" required disabled={pending} />
        </label>
        {tournaments && tournaments.length > 0 ? (
          <label>
            <span>Tugaskan ke Turnamen</span>
            <select name="tournament_id" defaultValue={defaultTournamentId ?? ""} disabled={pending}>
              <option value="">Tidak langsung ditugaskan</option>
              {tournaments.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </label>
        ) : defaultTournamentId ? (
          <input type="hidden" name="tournament_id" value={defaultTournamentId} />
        ) : null}
      </div>
      <div className="match-schedule-actions">
        <button type="submit" className="primary-button" disabled={pending}>
          {pending ? "Membuat akun…" : "＋ Buat Akun Wasit"}
        </button>
        {state.error && <span className="inline-feedback error">{state.error}</span>}
        {state.success && <span className="inline-feedback success">{state.success}</span>}
      </div>
    </form>
  );
}
