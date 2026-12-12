"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  assignCourtRefereeAction,
  assignRefereeToTournamentAction,
  createCourtAction,
  createRefereeAccountAction,
  createTeamAction,
  updateTournamentStatusAction,
  type ActionFeedback,
} from "@/app/actions/tournaments";
import { createMatchAction } from "@/app/actions/matches";
import { TOURNAMENT_CATEGORIES, groupNames } from "@/lib/padel/categories";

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

export function AddTeamForm({ tournamentId }: { tournamentId: string }) {
  const [state, formAction, pending] = useActionState(createTeamAction, initialFeedback);
  const [category, setCategory] = useState<string>(TOURNAMENT_CATEGORIES[0].id);
  const [groupName, setGroupName] = useState("A");
  const formRef = useRef<HTMLFormElement>(null);
  useRefreshOnSave(state.savedAt);

  useEffect(() => {
    if (state.success) {
      formRef.current?.reset();
      startTransition(() => {
        setCategory(TOURNAMENT_CATEGORIES[0].id);
        setGroupName("A");
      });
    }
  }, [state.success, state.savedAt]);

  const preset = TOURNAMENT_CATEGORIES.find((item) => item.id === category) ?? TOURNAMENT_CATEGORIES[0];

  return (
    <form ref={formRef} action={formAction} className="inline-crud-form">
      <input type="hidden" name="tournament_id" value={tournamentId} />
      <input
        name="team_name"
        type="text"
        placeholder="Nama tim/pasangan (opsional, otomatis dari nama pemain)"
        maxLength={120}
        disabled={pending}
      />
      <select name="category" value={category} onChange={(event) => {
        setCategory(event.target.value);
        setGroupName("A");
      }} required disabled={pending} aria-label="Kategori tim">
        {TOURNAMENT_CATEGORIES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
      <input name="player_a_name" type="text" placeholder="Nama pemain 1" maxLength={100} required disabled={pending} />
      <input name="player_b_name" type="text" placeholder="Nama pemain 2" maxLength={100} required disabled={pending} />
      <select name="group_name" value={groupName} onChange={(event) => setGroupName(event.target.value)} required disabled={pending} aria-label="Grup tim">
        {groupNames(preset.groups).map((group) => <option key={group} value={group}>Grup {group}</option>)}
      </select>
      <button type="submit" className="primary-button" disabled={pending}>
        {pending ? "Menyimpan…" : "＋ Tambah tim"}
      </button>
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
  nextCourtOrderById,
  courts,
  referees,
  teams,
  isDemo,
}: {
  tournamentId: string;
  nextMatchNumber: number;
  nextCourtOrderById: Record<string, number>;
  courts: { id: string; court_number: number; court_name: string | null }[];
  referees: { id: string; full_name: string }[];
  teams: {
    id: string;
    team_name: string;
    category?: string | null;
    group_name?: string | null;
    player_names?: string;
    player_a_id?: string | null;
    player_b_id?: string | null;
  }[];
  isDemo: boolean;
}) {
  const [state, formAction, pending] = useActionState(createMatchAction, initialFeedback);
  const [participantFormat, setParticipantFormat] = useState<"solo" | "team">("team");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [roundName, setRoundName] = useState("Group Stage");
  const [selectedCourt, setSelectedCourt] = useState(courts[0]?.id ?? "");
  const [courtOrder, setCourtOrder] = useState(nextCourtOrderById[courts[0]?.id ?? ""] ?? 1);
  const [matchNumber, setMatchNumber] = useState(nextMatchNumber);
  const [selectedTeamA, setSelectedTeamA] = useState("");
  const [selectedTeamB, setSelectedTeamB] = useState("");
  const [teamSearchA, setTeamSearchA] = useState("");
  const [teamSearchB, setTeamSearchB] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const timezoneOffsetRef = useRef<HTMLInputElement>(null);
  const scheduledAtRef = useRef<HTMLInputElement>(null);
  useRefreshOnSave(state.savedAt);

  useEffect(() => setMatchNumber(nextMatchNumber), [nextMatchNumber]);

  useEffect(() => {
    if (state.success) {
      formRef.current?.reset();
      startTransition(() => {
        setSelectedCategory("");
        setParticipantFormat("team");
        setRoundName("Group Stage");
        setSelectedTeamA("");
        setSelectedTeamB("");
        setTeamSearchA("");
        setTeamSearchB("");
        setMatchNumber(nextMatchNumber + 1);
      });
    }
  }, [state.success, state.savedAt]);

  const categoryLabel = (category: string | null) => {
    if (!category) return "Tanpa kategori";
    const labels: Record<string, string> = {
      lower_bronze_mens: "Lower Bronze Men's",
      lower_bronze_womens: "Lower Bronze Women's",
      mixta_mens: "Mixta Men's · Silver x Bronze Men's",
      mixta_womens: "Mixta Women's · Silver x Bronze Women's",
      men_open: "Men's Open",
      women_open: "Women's Open",
      mixed_open: "Mixed Open",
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
  const teamSearchLabel = (team: (typeof teams)[number]) => [team.player_names || team.team_name, team.group_name ? `Grup ${team.group_name}` : null].filter(Boolean).join(" · ");
  const teamMatchesSearch = (team: (typeof teams)[number], search: string) => {
    const query = search.trim().toLocaleLowerCase("id-ID");
    return !query || `${team.team_name} ${team.player_names ?? ""} ${team.group_name ?? ""}`.toLocaleLowerCase("id-ID").includes(query);
  };
  const searchResultsA = teamsInCategory.filter((team) => team.id !== selectedTeamB && teamMatchesSearch(team, teamSearchA)).slice(0, 8);
  const searchResultsB = teamsInCategory.filter((team) => team.id !== selectedTeamA && teamMatchesSearch(team, teamSearchB)).slice(0, 8);
  const selectedA = teams.find((team) => team.id === selectedTeamA);
  const selectedB = teams.find((team) => team.id === selectedTeamB);

  return (
    <form
      ref={formRef}
      action={formAction}
      className="match-schedule-form"
      onSubmit={() => {
        if (!selectedTeamA || !selectedTeamB) return;
        if (timezoneOffsetRef.current) timezoneOffsetRef.current.value = String(new Date().getTimezoneOffset());
        const date = formRef.current?.elements.namedItem("scheduled_date");
        const time = formRef.current?.elements.namedItem("scheduled_time");
        if (scheduledAtRef.current && date instanceof HTMLInputElement && time instanceof HTMLInputElement) {
          scheduledAtRef.current.value = date.value && time.value ? `${date.value}T${time.value}` : "";
        }
      }}
    >
      <input type="hidden" name="tournament_id" value={tournamentId} />
      <input ref={scheduledAtRef} type="hidden" name="scheduled_at" />
      <input ref={timezoneOffsetRef} type="hidden" name="timezone_offset_minutes" value="0" />
      <div className="match-schedule-grid">
        <label className="schedule-format-field">
          <span>Babak</span>
          <select name="round_name" value={roundName} onChange={(event) => setRoundName(event.target.value)} required disabled={pending}>
            <option value="Group Stage">Group Stage</option>
            <option value="Round of 16">16 Besar</option>
            <option value="Quarterfinal">Perempat Final</option>
            <option value="Semifinal">Semifinal</option>
            <option value="Final">Final</option>
            <option value="Third Place">Perebutan Juara 3</option>
          </select>
        </label>
        <label className="schedule-format-field">
          <span>Format peserta</span>
          <select name="participant_format" value={participantFormat} onChange={(event) => {
            setParticipantFormat(event.target.value as "solo" | "team");
            setSelectedCategory("");
            setSelectedTeamA("");
            setSelectedTeamB("");
            setTeamSearchA("");
            setTeamSearchB("");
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
          <input name="match_number" type="number" min={1} max={999} value={matchNumber} onChange={(event) => setMatchNumber(Number(event.target.value))} required disabled={pending} />
        </label>
        <label className="schedule-court-field">
          <span>Court</span>
          <select name="court_id" value={selectedCourt} required disabled={pending || courts.length === 0} onChange={(event) => {
            setSelectedCourt(event.target.value);
            setCourtOrder(nextCourtOrderById[event.target.value] ?? 1);
          }}>
            <option value="" disabled>{courts.length ? "Pilih court" : "Tambahkan court dahulu"}</option>
            {courts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.court_name ?? `Court ${c.court_number}`}
              </option>
            ))}
          </select>
        </label>
        <label className="schedule-number-field">
          <span>Urutan di court</span>
          <input name="court_order" type="number" min={1} max={999} value={courtOrder} onChange={(event) => setCourtOrder(Number(event.target.value))} required disabled={pending} />
        </label>
        <label className="schedule-court-field">
          <span>Wasit</span>
          <select name="assigned_referee_id" defaultValue="" required disabled={pending || referees.length === 0}>
            <option value="" disabled>{referees.length ? "Pilih wasit" : "Tambahkan wasit dahulu"}</option>
            {referees.map((referee) => <option key={referee.id} value={referee.id}>{referee.full_name}</option>)}
          </select>
        </label>
        <div className="schedule-team-field schedule-search-field">
          <label>
            <span>{participantFormat === "solo" ? "Cari pemain A" : "Cari tim/pemain A"}</span>
            <input type="search" value={teamSearchA} placeholder="Cari nama pemain atau pasangan…" autoComplete="off" disabled={pending || !selectedCategory} onChange={(event) => { setTeamSearchA(event.target.value); setSelectedTeamA(""); }} />
          </label>
          <input type="hidden" name="team_a_id" value={selectedTeamA} />
          {selectedA && <button type="button" className="schedule-selected-team" onClick={() => { setSelectedTeamA(""); setTeamSearchA(""); }} disabled={pending}>{teamSearchLabel(selectedA)} <b>×</b></button>}
          {!selectedA && selectedCategory && <div className="schedule-search-results" role="listbox" aria-label="Hasil pencarian tim A">
            {searchResultsA.map((team) => <button key={team.id} type="button" role="option" aria-selected="false" disabled={pending} onClick={() => { setSelectedTeamA(team.id); setTeamSearchA(teamSearchLabel(team)); if (team.id === selectedTeamB) { setSelectedTeamB(""); setTeamSearchB(""); } }}>{teamSearchLabel(team)}</button>)}
            {searchResultsA.length === 0 && <small>Tidak ada pemain/tim yang cocok.</small>}
          </div>}
        </div>
        <div className="schedule-team-field schedule-search-field">
          <label>
            <span>{participantFormat === "solo" ? "Cari pemain B" : "Cari tim/pemain B"}</span>
            <input type="search" value={teamSearchB} placeholder="Cari nama pemain atau pasangan…" autoComplete="off" disabled={pending || !selectedCategory} onChange={(event) => { setTeamSearchB(event.target.value); setSelectedTeamB(""); }} />
          </label>
          <input type="hidden" name="team_b_id" value={selectedTeamB} />
          {selectedB && <button type="button" className="schedule-selected-team" onClick={() => { setSelectedTeamB(""); setTeamSearchB(""); }} disabled={pending}>{teamSearchLabel(selectedB)} <b>×</b></button>}
          {!selectedB && selectedCategory && <div className="schedule-search-results" role="listbox" aria-label="Hasil pencarian tim B">
            {searchResultsB.map((team) => <button key={team.id} type="button" role="option" aria-selected="false" disabled={pending} onClick={() => { setSelectedTeamB(team.id); setTeamSearchB(teamSearchLabel(team)); if (team.id === selectedTeamA) { setSelectedTeamA(""); setTeamSearchA(""); } }}>{teamSearchLabel(team)}</button>)}
            {searchResultsB.length === 0 && <small>Tidak ada pemain/tim yang cocok.</small>}
          </div>}
        </div>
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
        <button type="submit" className="primary-button" disabled={pending || !selectedTeamA || !selectedTeamB || !selectedCourt || referees.length === 0}>
          {pending ? "Menyimpan match…" : "＋ Simpan match"}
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
