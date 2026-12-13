"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { assignMatchCourtAction, deleteMatchAction, resetMatchesSimulationAction, saveMatchScheduleAction, setLiveDisplayMatchesAction, updateMatchScoreAction } from "@/app/actions/matches";
import { MatchDurationBadge } from "@/components/match-duration-badge";
import type { MatchTiming } from "@/lib/padel/timing";
import { formatPointDisplay, formatSetsSummary, type MatchScoreState, type PointHistoryEntry } from "@/lib/padel/scoring";
import { createClient } from "@/lib/supabase/client";
import { formatBracketRoundLabel } from "@/lib/padel/bracket";

export type ScoringMatchItem = {
  id: string;
  tournament_id: string;
  tournament_name?: string;
  round_name: string | null;
  match_number: number | null;
  stage?: string | null;
  bracket_round_index?: number | null;
  status: string;
  court_id: string | null;
  court_label: string;
  referee_label?: string | null;
  assigned_referee_id?: string | null;
  court_order?: number;
  display_selected?: boolean;
  unavailable_referee_ids?: string[];
  participants_ready?: boolean;
  category?: string | null;
  group_name?: string | null;
  participant_format?: "solo" | "team" | null;
  scheduled_at?: string | null;
  schedule_note?: string | null;
  team_a_name: string;
  team_b_name: string;
  winner_team: string | null;
  score: MatchScoreState | null;
  timing?: MatchTiming | null;
  finished_at?: string | null;
};

function displayCategory(category: string | null | undefined) {
  if (!category) return null;
  const labels: Record<string, string> = {
    men_open: "Men's Open",
    women_open: "Women's Open",
    mixed_open: "Mixed Open",
    men_35_plus: "Men's 35+",
    women_35_plus: "Women's 35+",
    mixed_35_plus: "Mixed 35+",
  };
  return labels[category] ?? category.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function isKnockoutMatch(match: ScoringMatchItem) {
  if (match.bracket_round_index !== null && match.bracket_round_index !== undefined) return true;
  if (match.stage?.toLowerCase().includes("knockout")) return true;
  return /round of \d+|quarter.?final|semi.?final|\bfinal\b|\d+ besar/i.test(match.round_name ?? "");
}

function bracketRoundLabel(match: ScoringMatchItem) {
  if (match.round_name) return formatBracketRoundLabel(match.round_name);
  if (match.bracket_round_index === null || match.bracket_round_index === undefined) return "Knockout";
  const roundSize = 2 ** (match.bracket_round_index + 1);
  return roundSize && roundSize > 2 ? `${roundSize} Besar` : "Final";
}

function bracketRoundTone(match: ScoringMatchItem) {
  const label = bracketRoundLabel(match).toLocaleLowerCase("id");
  if (label.includes("final") && !label.includes("semi") && !label.includes("perempat")) return "final";
  if (label.includes("semi")) return "semifinal";
  if (label.includes("perempat")) return "quarterfinal";
  if (label.includes("16")) return "round16";
  if (label.includes("32")) return "round32";
  if (label.includes("8 besar")) return "round8";
  return `round-${Math.max(0, match.bracket_round_index ?? 0) % 6}`;
}

export function MatchScoringConsole({
  matches,
  courts,
  referees = [],
  canAssignCourt = false,
  canDeleteMatch = false,
  readOnly = false,
  canManageSchedule = false,
}: {
  matches: ScoringMatchItem[];
  courts: { id: string; tournament_id: string; label: string }[];
  referees?: { id: string; tournament_id: string; label: string }[];
  isDemo: boolean;
  canAssignCourt?: boolean;
  canDeleteMatch?: boolean;
  readOnly?: boolean;
  canManageSchedule?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [groupFilter, setGroupFilter] = useState("all");
  const [timezoneOffsetMinutes, setTimezoneOffsetMinutes] = useState(0);
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedMatchId = searchParams.get("match");

  useEffect(() => {
    setTimezoneOffsetMinutes(new Date().getTimezoneOffset());
  }, []);
  const tournamentIdsKey = [...new Set(matches.map((match) => match.tournament_id))].join(",");
  const categoryOptions = [...new Set(matches.map((match) => match.category).filter((value): value is string => Boolean(value)))].sort();
  const groupOptions = [...new Set(matches
    .filter((match) => categoryFilter === "all" || match.category === categoryFilter)
    .map((match) => match.group_name).filter((value): value is string => Boolean(value)))].sort();
  const filteredMatches = matches.filter((match) =>
    (categoryFilter === "all" || match.category === categoryFilter)
    && (groupFilter === "all" || match.group_name === groupFilter));
  const activeMatches = filteredMatches.filter((match) => match.status !== "completed" && match.status !== "cancelled");
  const completedMatches = filteredMatches.filter((match) => match.status === "completed")
    .sort((a, b) => Date.parse(b.finished_at ?? "") - Date.parse(a.finished_at ?? ""));
  const scheduleLanes = (() => {
    const activeTournamentIds = new Set(activeMatches.map((match) => match.tournament_id));
    const courtLanes = courts.filter((court) => activeTournamentIds.has(court.tournament_id)).map((court) => {
      const laneMatches = activeMatches.filter((match) => match.court_id === court.id && match.tournament_id === court.tournament_id);
      const tournament = activeMatches.find((match) => match.tournament_id === court.tournament_id)?.tournament_name;
      return { key: `${court.tournament_id}:${court.id}`, label: court.label, tournament, matches: laneMatches };
    });
    const assignedIds = new Set(courtLanes.flatMap((lane) => lane.matches.map((match) => match.id)));
    const noCourt = activeMatches.filter((match) => !match.court_id || !assignedIds.has(match.id));
    const groups: { key: string; label: string; tournament?: string; matches: ScoringMatchItem[] }[] = [...courtLanes];
    if (noCourt.length) groups.push({ key: "unassigned", label: "Belum ditentukan", tournament: undefined, matches: noCourt });
    for (const lane of groups) {
      lane.matches.sort((a, b) => (a.status === "live" ? 0 : 1) - (b.status === "live" ? 0 : 1)
        || (a.court_order ?? Number.MAX_SAFE_INTEGER) - (b.court_order ?? Number.MAX_SAFE_INTEGER)
        || Date.parse(a.scheduled_at ?? "") - Date.parse(b.scheduled_at ?? "")
        || (a.match_number ?? 0) - (b.match_number ?? 0));
    }
    return groups;
  })();

  useEffect(() => {
    if (!requestedMatchId) return;
    const timer = window.setTimeout(() => document.getElementById(`match-${requestedMatchId}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 100);
    return () => window.clearTimeout(timer);
  }, [requestedMatchId, matches.length]);

  useEffect(() => {
    if (!tournamentIdsKey) return;
    const supabase = createClient();
    let realtimeConnected = false;
    const refresh = () => router.refresh();
    const timer = window.setInterval(() => { if (!realtimeConnected) refresh(); }, 8000);
    const channel = supabase.channel(`operator-scoring:${tournamentIdsKey}`);
    for (const tournamentId of tournamentIdsKey.split(",")) {
      channel
        .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter: `tournament_id=eq.${tournamentId}` }, refresh)
        .on("postgres_changes", { event: "*", schema: "public", table: "courts", filter: `tournament_id=eq.${tournamentId}` }, refresh)
        .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `tournament_id=eq.${tournamentId}` }, refresh);
    }
    channel.subscribe((status) => { realtimeConnected = status === "SUBSCRIBED"; });
    return () => {
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [router, tournamentIdsKey]);

  function triggerScoreOp(tournamentId: string, matchId: string, op: string, extra?: Record<string, string>) {
    const fd = new FormData();
    fd.set("tournament_id", tournamentId);
    fd.set("match_id", matchId);
    fd.set("op", op);
    if (extra) {
      Object.entries(extra).forEach(([k, v]) => fd.set(k, v));
    }
    startTransition(async () => {
      await updateMatchScoreAction(fd);
      if (typeof window !== "undefined" && typeof BroadcastChannel !== "undefined") {
        try {
          const ch = new BroadcastChannel("sepadel-live-sync");
          ch.postMessage({ type: "score-updated", tournamentId, at: Date.now() });
          ch.close();
        } catch {}
      }
      router.refresh();
    });
  }

  function triggerCourtAssign(tournamentId: string, matchId: string, courtId: string) {
    const fd = new FormData();
    fd.set("tournament_id", tournamentId);
    fd.set("match_id", matchId);
    fd.set("court_id", courtId);
    startTransition(async () => {
      await assignMatchCourtAction(fd);
      router.refresh();
    });
  }

  function toggleDisplayMatch(tournamentId: string, matchId: string, selected: boolean) {
    const fd = new FormData();
    fd.set("tournament_id", tournamentId);
    fd.set("display_match_ids", JSON.stringify([matchId]));
    fd.set("mode", selected ? "remove" : "match");
    startTransition(async () => {
      await setLiveDisplayMatchesAction(fd);
      if (typeof BroadcastChannel !== "undefined") {
        try {
          const channel = new BroadcastChannel("sepadel-live-sync");
          channel.postMessage({ type: "display-selection-updated", tournamentId, matchId, at: Date.now() });
          channel.close();
        } catch {
          // Supabase Realtime and route refresh remain the cross-device fallback.
        }
      }
      router.refresh();
    });
  }

  if (matches.length === 0) {
    return (
      <div className="notice">
        <span>i</span>
          <p>Belum ada pertandingan. Daftarkan peserta, lalu generate bracket agar jadwal dan scoring siap digunakan.</p>
      </div>
    );
  }

  return (
    <>
      {canManageSchedule && <div className="match-simulation-toolbar">
        <div><b>Simulasi pertandingan</b><span>Reset mengembalikan skor dan hasil turnamen ini ke kondisi awal, tanpa mengubah jadwal, court, atau peserta.</span></div>
        <form action={resetMatchesSimulationAction} onSubmit={(event) => {
          if (!window.confirm("Reset semua skor dan hasil simulasi di turnamen ini? Jadwal, court, dan peserta tetap tersimpan.")) event.preventDefault();
        }}>
          <input type="hidden" name="tournament_id" value={matches[0].tournament_id} />
          <button type="submit" className="match-reset-button" disabled={pending || matches.some((match) => match.status === "live" || match.status === "paused")}>↺ Reset semua skor</button>
        </form>
      </div>}
      <div className="match-list-filters">
        <label>
          <span>Kategori</span>
          <select value={categoryFilter} onChange={(event) => { setCategoryFilter(event.target.value); setGroupFilter("all"); }}>
            <option value="all">Semua kategori</option>
            {categoryOptions.map((category) => <option key={category} value={category}>{displayCategory(category)}</option>)}
          </select>
        </label>
        <label>
          <span>Grup</span>
          <select value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)}>
            <option value="all">Semua grup</option>
            {groupOptions.map((group) => <option key={group} value={group}>Grup {group}</option>)}
          </select>
        </label>
        <span className="match-list-count">{filteredMatches.length} pertandingan</span>
      </div>
      {activeMatches.length ? <div className="court-schedule-board">
      {scheduleLanes.map((lane) => <section className="court-schedule-lane" key={lane.key}>
      <header className="court-schedule-lane-head"><div><h3>{lane.label}</h3>{lane.tournament && <small>{lane.tournament}</small>}</div><span className="court-match-count">{lane.matches.length} match</span></header>
      <div className="court-schedule-lane-matches">{lane.matches.map((match) => {
        const score = match.score;
        const pts = score ? formatPointDisplay(score) : null;
        const matchCourts = courts.filter((c) => c.tournament_id === match.tournament_id);

        return (
          <article id={`match-${match.id}`} key={match.id} className={`scoring-card status-${match.status} ${isKnockoutMatch(match) ? `is-knockout-match round-tone-${bracketRoundTone(match)}` : "is-group-match"}`}>
            <header className="scoring-card-head match-card-heading">
              <div className="match-card-heading-main">
                <div className="match-card-kicker">
                  <span className="match-number-chip">Match #{match.match_number ?? "-"} · {match.court_label}</span>
                  {isKnockoutMatch(match)
                    ? <span className={`match-stage-chip knockout round-chip-${bracketRoundTone(match)}`}>KNOCKOUT · {bracketRoundLabel(match)}</span>
                    : <span className="match-stage-chip group-stage">GROUP STAGE{match.group_name ? ` · GRUP ${match.group_name}` : ""}</span>}
                  {match.tournament_name && <span className="match-tournament-name">{match.tournament_name}</span>}
                  <span className={`match-pill ${match.status}`}>{match.status === "scheduled" ? "Terjadwal" : match.status === "live" ? "Live" : match.status === "completed" ? "Selesai" : match.status}</span>
                  {match.timing && <MatchDurationBadge timing={match.timing} />}
                </div>
                <div className="match-card-category-round">
                  <span className="match-category-label">{displayCategory(match.category) ?? "Tanpa kategori"}</span>
                  {match.group_name && <span className="match-group-label">Grup {match.group_name}</span>}
                </div>
                <div className="match-card-context">
                  {match.referee_label ? <span>Wasit: {match.referee_label}</span> : <span className="is-unassigned">Wasit belum dipilih</span>}
                  {match.scheduled_at && <span>{new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(Date.parse(match.scheduled_at))} WIB</span>}
                  {!match.scheduled_at && match.schedule_note && <span>{match.schedule_note}</span>}
                </div>
              </div>
              {canDeleteMatch && (
                <form action={deleteMatchAction} onSubmit={(event) => {
                  if (!window.confirm(`Hapus Match #${match.match_number ?? "—"} dari jadwal turnamen?`)) event.preventDefault();
                }}>
                  <input type="hidden" name="tournament_id" value={match.tournament_id} />
                  <input type="hidden" name="match_id" value={match.id} />
                  <button type="submit" className="mini-danger-btn" title="Hapus match">Hapus match</button>
                </form>
              )}
            </header>

            {canManageSchedule && match.status !== "completed" && match.status !== "cancelled" && (
              <form action={saveMatchScheduleAction} className="match-schedule-controls match-schedule-controls-card">
                <input type="hidden" name="tournament_id" value={match.tournament_id} />
                <input type="hidden" name="match_id" value={match.id} />
                <label className="match-schedule-field"><span>Court</span><select name="court_id" aria-label="Court pertandingan" defaultValue={match.court_id ?? ""} disabled={pending}>
                  <option value="">Pilih court</option>
                  {matchCourts.map((court) => <option key={court.id} value={court.id}>{court.label}</option>)}
                </select></label>
                <label className="match-schedule-field"><span>Wasit</span><select name="assigned_referee_id" aria-label="Wasit pertandingan" defaultValue={match.assigned_referee_id ?? ""} disabled={pending}>
                  <option value="">Ikuti wasit court</option>
                  {referees.filter((referee) => referee.tournament_id === match.tournament_id
                    && (!match.unavailable_referee_ids?.includes(referee.id) || referee.id === match.assigned_referee_id)).map((referee) => <option key={referee.id} value={referee.id}>{referee.label}</option>)}
                </select></label>
                <label className="match-schedule-field order-field"><span>Urutan</span><input type="number" name="court_order" min="1" max="999" defaultValue={match.court_order ?? match.match_number ?? 1} disabled={pending} /></label>
                <label className="match-schedule-field time-field"><span>Tanggal & waktu</span><input aria-label="Tanggal dan waktu" type="datetime-local" name="scheduled_at" defaultValue={match.scheduled_at ? new Date(Date.parse(match.scheduled_at) - new Date(Date.parse(match.scheduled_at)).getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : ""} disabled={pending} /></label>
                <input type="hidden" name="timezone_offset_minutes" value={timezoneOffsetMinutes} />
                <button type="submit" className="secondary-button schedule-save-button" disabled={pending}>{pending ? "Menyimpan…" : "Simpan jadwal"}</button>
              </form>
            )}

            <div className="match-card-actions">
                {!readOnly && canAssignCourt && matchCourts.length > 0 && (
                  <select
                    aria-label={`Pilih court untuk match ${match.match_number ?? match.id}`}
                    className="court-mini-select"
                    defaultValue={match.court_id ?? ""}
                    disabled={pending}
                    onChange={(e) => triggerCourtAssign(match.tournament_id, match.id, e.target.value)}
                  >
                    <option value="">No court</option>
                    {matchCourts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                )}
            </div>

            {score && pts ? (
              <>
                <div className="scoreboard-table">
                  <div className="scoreboard-row scoreboard-head">
                    <span>TEAM</span>
                    {score.setsToWin !== 1 && score.sets.map((_, i) => (
                      <span key={`s-h-${i}`}>S{i + 1}</span>
                    ))}
                    {!score.winner && <span>GAME</span>}
                    <span>PTS</span>
                  </div>
                  <div className={`scoreboard-row ${score.winner === "A" ? "winner-row" : ""}`}>
                    <span className="team-cell">
                      {score.serving === "A" && !score.winner && <i className="serve-dot" title="Serving" />}
                      <b>{match.team_a_name}</b>
                    </span>
                    {score.setsToWin !== 1 && score.sets.map((s, i) => (
                      <span key={`a-s-${i}`} className="set-val">{s.a}</span>
                    ))}
                    {!score.winner && <span className="game-val">{score.currentSetGames.a}</span>}
                    <span className="pts-val">{pts.a}</span>
                  </div>
                  <div className={`scoreboard-row ${score.winner === "B" ? "winner-row" : ""}`}>
                    <span className="team-cell">
                      {score.serving === "B" && !score.winner && <i className="serve-dot" title="Serving" />}
                      <b>{match.team_b_name}</b>
                    </span>
                    {score.setsToWin !== 1 && score.sets.map((s, i) => (
                      <span key={`b-s-${i}`} className="set-val">{s.b}</span>
                    ))}
                    {!score.winner && <span className="game-val">{score.currentSetGames.b}</span>}
                    <span className="pts-val">{pts.b}</span>
                  </div>
                </div>

                {match.winner_team && (
                  <div className="winner-banner">
                    🏆 Pemenang: <b>{match.winner_team}</b>
                    {score.winReason && score.winReason !== "normal" ? ` (${score.winReason})` : ""}
                  </div>
                )}

                {score.pointHistory?.length > 0 && (
                  <PointHistoryRows entries={score.pointHistory} teamA={match.team_a_name} teamB={match.team_b_name} />
                )}

                {!readOnly && <div className="scoring-controls">
                  {!score.winner && (
                    <>
                      {match.status === "live" && <>
                        <button type="button" className="primary-button" disabled={pending} onClick={() => triggerScoreOp(match.tournament_id, match.id, "point_a")}>
                          +1 Poin {match.team_a_name.split(" (")[0]}
                        </button>
                        <button type="button" className="primary-button" disabled={pending} onClick={() => triggerScoreOp(match.tournament_id, match.id, "point_b")}>
                          +1 Poin {match.team_b_name.split(" (")[0]}
                        </button>
                        <button type="button" className="secondary-button" disabled={pending} onClick={() => triggerScoreOp(match.tournament_id, match.id, "toggle_serve")} title="Pindah giliran servis">
                          ⇄ Serve
                        </button>
                      </>}
                    </>
                  )}
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={pending || score.history.length === 0}
                    onClick={() => triggerScoreOp(match.tournament_id, match.id, "undo")}
                  >
                    ↶ Undo
                  </button>
                  {!score.winner && (
                    <details className="wo-dropdown">
                      <summary>WO / Retire</summary>
                      <div className="wo-menu">
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => triggerScoreOp(match.tournament_id, match.id, "walkover_a")}
                        >
                          WO → {match.team_a_name.split(" (")[0]} Menang
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => triggerScoreOp(match.tournament_id, match.id, "walkover_b")}
                        >
                          WO → {match.team_b_name.split(" (")[0]} Menang
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => triggerScoreOp(match.tournament_id, match.id, "retire_a")}
                        >
                          Team A Retire
                        </button>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => triggerScoreOp(match.tournament_id, match.id, "retire_b")}
                        >
                          Team B Retire
                        </button>
                      </div>
                    </details>
                  )}
                </div>}
              </>
            ) : readOnly ? (
              <div className="notice"><span>!</span><p>Data skor pertandingan belum tersedia.</p></div>
            ) : (
              <div className="supabase-match-controls">
                <p>
                  Winner: <b>{match.winner_team ?? "Belum ditentukan"}</b>
                </p>
                <div className="scoring-controls">
                  {match.status === "scheduled" && <span className="match-display-waiting">Menunggu wasit memulai dari panel scoring</span>}
                  {match.status !== "completed" && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const fd = new FormData(e.currentTarget);
                        triggerScoreOp(match.tournament_id, match.id, "complete_winner", {
                          winner_team: String(fd.get("winner_team") ?? ""),
                        });
                      }}
                      className="winner-inline-form"
                    >
                      <input name="winner_team" type="text" placeholder="Nama tim pemenang" required disabled={pending} />
                      <button type="submit" className="primary-button" disabled={pending}>
                        Selesaikan Match
                      </button>
                    </form>
                  )}
                </div>
              </div>
            )}
            {canManageSchedule && match.status === "scheduled" && match.court_id && (
              <div className="match-display-actions">
                  <button type="button" className={match.display_selected ? "secondary-button display-match-button is-selected" : "primary-button display-match-button"} disabled={pending || (!match.display_selected && !match.participants_ready)} onClick={() => toggleDisplayMatch(match.tournament_id, match.id, Boolean(match.display_selected))}>{match.display_selected ? "✓ Sembunyikan dari videotron" : "▣ Tampilkan di videotron"}</button>
                {match.display_selected && <span className="match-display-waiting">UPCOMING NEXT · MENUNGGU WASIT</span>}
              </div>
            )}
          </article>
        );
      })}</div></section>)}
      </div> : <div className="notice"><span>i</span><p>{completedMatches.length ? "Semua pertandingan pada filter ini sudah selesai. Riwayatnya ada di bawah." : "Tidak ada match untuk filter kategori dan grup ini."}</p></div>}
      {completedMatches.length > 0 && <section className="completed-match-archive" aria-labelledby="completed-match-title">
        <header className="completed-match-archive-head">
          <div><span className="section-overline">ARSIP PERTANDINGAN</span><h3 id="completed-match-title">Match selesai</h3><p>{completedMatches.length} pertandingan · pemenang dan riwayat skor</p></div>
        </header>
        <div className="completed-match-grid">
          {completedMatches.map((match) => (
            <article className={`completed-match-card ${isKnockoutMatch(match) ? `is-knockout-match round-tone-${bracketRoundTone(match)}` : "is-group-match"}`} key={match.id}>
              <header>
                <div><span className="completed-match-kicker">{match.court_label} · Match #{match.match_number ?? "–"}</span>{isKnockoutMatch(match) ? <span className={`match-stage-chip knockout round-chip-${bracketRoundTone(match)}`}>KNOCKOUT · {bracketRoundLabel(match)}</span> : <span className="match-stage-chip group-stage">GROUP STAGE{match.group_name ? ` · GRUP ${match.group_name}` : ""}</span>}<h4>{displayCategory(match.category) ?? "Tanpa kategori"}{match.group_name ? ` · Grup ${match.group_name}` : ""}</h4></div>
                <span className="completed-match-badge">MATCH COMPLETED</span>
              </header>
              <div className="completed-result-row"><span className={match.winner_team === match.team_a_name ? "is-match-winner" : ""}>{match.team_a_name}</span><b>{match.score ? formatSetsSummary(match.score) : "—"}</b></div>
              <div className="completed-result-row"><span className={match.winner_team === match.team_b_name ? "is-match-winner" : ""}>{match.team_b_name}</span><b>{match.score ? formatSetsSummary(match.score) : "—"}</b></div>
              <p className="completed-match-winner">🏆 Pemenang: <strong>{match.winner_team ?? "Belum tercatat"}</strong></p>
              {match.score?.pointHistory?.length ? <details className="completed-score-history">
                <summary>Lihat riwayat skor per game</summary>
                <PointHistoryRows entries={match.score.pointHistory} teamA={match.team_a_name} teamB={match.team_b_name} />
              </details> : <p className="completed-history-empty">Riwayat poin tidak tersedia untuk pertandingan ini.</p>}
            </article>
          ))}
        </div>
      </section>}
    </>
  );
}

function PointHistoryRows({ entries, teamA, teamB }: { entries: PointHistoryEntry[]; teamA: string; teamB: string }) {
  const games = new Map<string, PointHistoryEntry[]>();
  for (const entry of entries) {
    const key = `${entry.setNumber}:${entry.gamesA}-${entry.gamesB}${entry.tieBreak ? ":tb" : ""}`;
    games.set(key, [...(games.get(key) ?? []), entry]);
  }

  return (
    <section className="point-history" aria-label="Riwayat poin pertandingan">
      <div className="point-history-title">RIWAYAT POIN · SET {entries[entries.length - 1]?.setNumber}</div>
      <div className="point-history-list">
        {[...games.entries()].reverse().map(([key, gameEntries]) => {
          const first = gameEntries[0];
          return (
            <div className="point-history-game" key={key}>
              {[{ name: teamA, side: "A" as const, field: "pointsA" as const }, { name: teamB, side: "B" as const, field: "pointsB" as const }].map((row) => (
                <div className="point-history-row" key={row.side}>
                  <span className="point-history-name" title={row.name}>{row.name}</span>
                  <span className="point-history-games">{first.gamesA}–{first.gamesB}</span>
                  <div className="point-history-sequence">
                    {gameEntries.map((entry, index) => (
                      <b className={entry.pointWinner === row.side ? "point-won" : ""} key={`${key}-${index}`}>
                        {entry[row.field]}
                      </b>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </section>
  );
}
