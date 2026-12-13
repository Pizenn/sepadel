"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { updateMatchScoreAction } from "@/app/actions/matches";
import { MatchDurationBadge } from "@/components/match-duration-badge";
import { awardPoint, determinePointsLeader, formatPointDisplay, setWalkoverOrRetirement, undoLastPoint } from "@/lib/padel/scoring";
import { getMatchRuleConfigForScore } from "@/lib/padel/categories";
import { createClient } from "@/lib/supabase/client";
import type { ScoringMatchItem } from "@/components/match-scoring-console";

function refereeMatchPriority(match: ScoringMatchItem) {
  if (match.status === "live" || match.status === "paused") return 0;
  if (match.status === "scheduled" && match.display_selected) return 1;
  if (match.status === "scheduled") return 2;
  return 3;
}

function preferredRefereeMatch(matches: ScoringMatchItem[]) {
  return [...matches].sort((a, b) => refereeMatchPriority(a) - refereeMatchPriority(b)
    || (a.court_order ?? Number.MAX_SAFE_INTEGER) - (b.court_order ?? Number.MAX_SAFE_INTEGER)
    || Date.parse(a.scheduled_at ?? "9999-12-31") - Date.parse(b.scheduled_at ?? "9999-12-31")
    || (a.match_number ?? 0) - (b.match_number ?? 0))[0];
}

function notifyLiveDisplayTabs(tournamentId: string) {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel("sepadel-live-sync");
    channel.postMessage({ type: "score-updated", tournamentId, at: Date.now() });
    channel.close();
  } catch {
    // Ignore unsupported BroadcastChannel environments
  }
}

export function ProRefereeConsole({
  refereeName,
  assignedCourts,
  matches,
}: {
  refereeName: string;
  assignedCourts: { id: string; tournament_id: string; court_number: number; court_name: string; tournament_name: string }[];
  matches: ScoringMatchItem[];
  isDemo: boolean;
}) {
  const searchParams = useSearchParams();
  const requestedMatchId = searchParams.get("match");
  const tournamentIdsKey = [...new Set([
    ...matches.map((match) => match.tournament_id),
    ...assignedCourts.map((court) => court.tournament_id),
  ])].join(",");
  const tournaments = [...new Map([
    ...matches.map((match) => [match.tournament_id, match.tournament_name ?? "Tournament"] as const),
    ...assignedCourts.map((court) => [court.tournament_id, court.tournament_name] as const),
  ]).entries()].map(([id, name]) => ({ id, name }));
  const [selectedId, setSelectedId] = useState<string>(
    (requestedMatchId && matches.some((match) => match.id === requestedMatchId) ? requestedMatchId : null)
      ?? preferredRefereeMatch(matches)?.id
      ?? "",
  );
  const [selectedTournamentId, setSelectedTournamentId] = useState<string>(
    (requestedMatchId ? matches.find((match) => match.id === requestedMatchId)?.tournament_id : null)
      ?? preferredRefereeMatch(matches)?.tournament_id
      ?? tournaments[0]?.id
      ?? "",
  );
  const [manualSelection, setManualSelection] = useState(false);
  const [scoreNotice, setScoreNotice] = useState<{ matchId: string; setNumber: number; scoreText: string; winner: string | null; matchFinished: boolean } | null>(null);
  const router = useRouter();
  const [, startTransition] = useTransition();
  const matchesRef = useRef(matches);
  const [optimisticMatches, setOptimisticMatches] = useState<Record<string, ScoringMatchItem>>({});
  const [syncWarning, setSyncWarning] = useState("");
  const actionQueue = useRef<Promise<void>>(Promise.resolve());
  const actionSequence = useRef(new Map<string, number>());
  const localActionAt = useRef(new Map<string, number>());
  const renderedMatches = matches.map((match) => optimisticMatches[match.id] ?? match);
  const previousScores = useRef(new Map(matches.map((match) => [match.id, {
    sets: match.score?.sets.length ?? 0,
    winner: match.score?.winner ?? null,
  }])));

  useEffect(() => { matchesRef.current = matches; }, [matches]);

  useEffect(() => {
    for (const match of matches) {
      const previous = previousScores.current.get(match.id);
      const currentSets = match.score?.sets.length ?? 0;
      const currentWinner = match.score?.winner ?? null;
      if (previous && (currentSets > previous.sets || (!previous.winner && currentWinner))) {
        const latestSet = match.score?.sets.at(-1);
        const finished = Boolean(!previous.winner && currentWinner);
        setScoreNotice({
          matchId: match.id,
          setNumber: currentSets,
          scoreText: latestSet ? `${latestSet.a}–${latestSet.b}${latestSet.matchTieBreak ? " · Super TB" : latestSet.tieBreak ? " · Tie-Break" : ""}` : "",
          winner: currentWinner === "A" ? match.team_a_name : currentWinner === "B" ? match.team_b_name : null,
          matchFinished: finished,
        });
      }
      previousScores.current.set(match.id, { sets: currentSets, winner: currentWinner });
    }
  }, [matches]);

  useEffect(() => {
    if (!tournaments.length) return;
    if (!tournaments.some((tournament) => tournament.id === selectedTournamentId)) {
      setSelectedTournamentId(tournaments[0].id);
      setSelectedId(preferredRefereeMatch(matches.filter((match) => match.tournament_id === tournaments[0].id))?.id ?? "");
      setManualSelection(false);
    }
  }, [matches, selectedTournamentId, tournaments]);

  useEffect(() => {
    if (!tournamentIdsKey) return;
    const supabase = createClient();
    const channels: ReturnType<typeof supabase.channel>[] = [];
    const refresh = () => {
      const hasLocalInput = [...localActionAt.current.values()].some((at) => Date.now() - at < 1500);
      if (document.visibilityState === "visible" && !hasLocalInput) router.refresh();
    };
    const onVisible = () => { if (document.visibilityState === "visible") router.refresh(); };
    // Tournament broadcasts are the immediate update path. A short poll is a
    // recovery path for sleeping tabs, demo mode, or dropped Realtime events.
    const timer = window.setInterval(refresh, 4000);
    let broadcast: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        broadcast = new BroadcastChannel("sepadel-live-sync");
        broadcast.onmessage = (event: MessageEvent<{ tournamentId?: string; matchId?: string }>) => {
          if (!event.data?.tournamentId || tournamentIdsKey.split(",").includes(event.data.tournamentId)) {
            if (event.data.matchId && Date.now() - (localActionAt.current.get(event.data.matchId) ?? 0) < 1500) return;
            // Keep the requested id even if this render has not received its new
            // assignment yet; the refreshed server payload will resolve it below.
            if (event.data?.matchId) {
              setSelectedId(event.data.matchId);
              const pushedMatch = matchesRef.current.find((match) => match.id === event.data?.matchId);
              if (pushedMatch) setSelectedTournamentId(pushedMatch.tournament_id);
            }
            setManualSelection(false);
            refresh();
          }
        };
      } catch {
        // Supabase Realtime remains the cross-device fallback.
      }
    }
    for (const tournamentId of tournamentIdsKey.split(",")) {
      const channel = supabase.channel(`tournament:${tournamentId}`)
        .on("broadcast", { event: "changed" }, (message) => {
          const body = message.payload as { tournament_id?: string; match_id?: string } | undefined;
          if (!body?.tournament_id || body.tournament_id === tournamentId) {
            const now = Date.now();
            const matchId = body?.match_id;
            if (matchId && now - (localActionAt.current.get(matchId) ?? 0) < 1500) return;
            if ([...localActionAt.current.values()].some((at) => now - at < 1500)) return;
            setManualSelection(false);
            refresh();
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter: `tournament_id=eq.${tournamentId}` }, (payload) => {
          const matchId = String((payload.new as { id?: string } | undefined)?.id ?? (payload.old as { id?: string } | undefined)?.id ?? "");
          if (matchId && Date.now() - (localActionAt.current.get(matchId) ?? 0) < 1500) return;
          refresh();
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "courts", filter: `tournament_id=eq.${tournamentId}` }, refresh)
        .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `tournament_id=eq.${tournamentId}` }, refresh)
        .on("postgres_changes", { event: "*", schema: "public", table: "event_branding", filter: `tournament_id=eq.${tournamentId}` }, (payload) => {
          const config = (payload.new as { config?: unknown } | undefined)?.config;
          const control = config && typeof config === "object" ? (config as Record<string, unknown>).displayControl : null;
          const ids = control && typeof control === "object" ? (control as Record<string, unknown>).matchIds : null;
          if (Array.isArray(ids)) {
            const displayed = preferredRefereeMatch(matchesRef.current.filter((match) => ids.includes(match.id) && match.status === "scheduled"));
            if (displayed) setSelectedId(displayed.id);
            setManualSelection(false);
          }
          refresh();
        })
        .subscribe();
      channels.push(channel);
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      broadcast?.close();
      channels.forEach((channel) => { void supabase.removeChannel(channel); });
    };
  }, [router, tournamentIdsKey]);

  const tournamentMatches = renderedMatches.filter((match) => match.tournament_id === selectedTournamentId);
  const selectedMatch = tournamentMatches.find((match) => match.id === selectedId);
  const activeDisplayMatch = preferredRefereeMatch(tournamentMatches.filter((match) => match.display_selected && match.status === "scheduled"));
  const activeMatch = (manualSelection && selectedMatch && ["scheduled", "live", "paused"].includes(selectedMatch.status)
    ? selectedMatch
    : selectedMatch && ["live", "paused"].includes(selectedMatch.status)
      ? selectedMatch
      : activeDisplayMatch ?? preferredRefereeMatch(tournamentMatches.filter((match) => ["scheduled", "live", "paused"].includes(match.status))))
    ?? selectedMatch
    ?? null;
  const canSkipZeroZeroGroupMatch = Boolean(activeMatch?.stage === "group" && activeMatch.score
    && activeMatch.score.sets.length === 0
    && activeMatch.score.currentSetGames.a === 0 && activeMatch.score.currentSetGames.b === 0
    && activeMatch.score.currentGamePoints.a === 0 && activeMatch.score.currentGamePoints.b === 0
    && (activeMatch.score.pointHistory?.length ?? 0) === 0 && !activeMatch.score.winner);

  useEffect(() => {
    setOptimisticMatches((current) => {
      let changed = false;
      const next = { ...current };
      for (const serverMatch of matches) {
        const optimistic = current[serverMatch.id];
        if (!optimistic) continue;
        const scoreCaughtUp = JSON.stringify(serverMatch.score) === JSON.stringify(optimistic.score);
        if (scoreCaughtUp && serverMatch.status === optimistic.status && serverMatch.winner_team === optimistic.winner_team) {
          delete next[serverMatch.id];
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, [matches]);

  function optimisticMatchUpdate(match: ScoringMatchItem, op: string, extra?: Record<string, string>): ScoringMatchItem {
    if (!match.score) return match;
    const now = Date.now();
    let score = match.score;
    let status = match.status;
    let timing = match.timing ?? { startedAtMs: null, accumulatedMs: 0, isRunning: false, endedAtMs: null };
    const startTimer = () => { if (!timing.isRunning) timing = { ...timing, startedAtMs: now, isRunning: true, endedAtMs: null }; };
    if (op === "set_initial_serve" && (extra?.serving_side === "A" || extra?.serving_side === "B")) {
      score = { ...score, serving: extra.serving_side, firstServeConfirmed: true };
    } else if (op === "start_live") {
      status = "live";
      startTimer();
    } else if (op === "point_a" || op === "point_b") {
      status = "live";
      startTimer();
      score = awardPoint(score, op === "point_a" ? "A" : "B");
    } else if (op === "undo") {
      score = undoLastPoint(score);
      if (!score.winner) { status = "live"; startTimer(); }
    } else if (op === "toggle_serve") {
      score = { ...score, serving: score.serving === "A" ? "B" : "A" };
    } else if (op === "walkover_a" || op === "walkover_b") {
      score = setWalkoverOrRetirement(score, op === "walkover_a" ? "A" : "B", "walkover");
    } else if (op === "retire_a" || op === "retire_b") {
      score = setWalkoverOrRetirement(score, op === "retire_a" ? "B" : "A", "retirement");
    } else if (op === "finish_by_points") {
      const winner = determinePointsLeader(score);
      if (winner) score = { ...score, winner, winReason: "normal" };
    } else if (op === "pause_timer") {
      const elapsed = timing.startedAtMs === null ? 0 : Math.max(0, now - timing.startedAtMs);
      timing = { ...timing, accumulatedMs: timing.accumulatedMs + elapsed, startedAtMs: null, isRunning: false };
      status = "paused";
    } else if (op === "resume_timer") {
      timing = { ...timing, startedAtMs: now, isRunning: true };
      status = "live";
    } else if (op === "skip_group_match") {
      score = { ...score, manualSkipped: true };
      timing = { ...timing, startedAtMs: null, accumulatedMs: 0, isRunning: false, endedAtMs: null };
      status = "cancelled";
    }
    let winnerTeam = score.winner === "A" ? match.team_a_name : score.winner === "B" ? match.team_b_name : null;
    if (score.winner) {
      status = "completed";
      timing = { ...timing, accumulatedMs: timing.accumulatedMs + (timing.isRunning && timing.startedAtMs !== null ? Math.max(0, now - timing.startedAtMs) : 0), startedAtMs: null, isRunning: false, endedAtMs: now };
    }
    return { ...match, score, status, timing, winner_team: winnerTeam, finished_at: score.winner ? new Date(now).toISOString() : null };
  }

  function sendOp(op: string, extra?: Record<string, string>) {
    if (!activeMatch) return;
    // Keep every scoring/start operation pinned to the match the referee acted on.
    // Other queue/display updates must not move the console to the next fixture.
    setSelectedId(activeMatch.id);
    setManualSelection(true);
    const matchSnapshot = activeMatch;
    const sequence = (actionSequence.current.get(matchSnapshot.id) ?? 0) + 1;
    actionSequence.current.set(matchSnapshot.id, sequence);
    localActionAt.current.set(matchSnapshot.id, Date.now());
    setSyncWarning("");
    const optimistic = optimisticMatchUpdate(matchSnapshot, op, extra);
    setOptimisticMatches((current) => ({ ...current, [matchSnapshot.id]: optimistic }));
    const fd = new FormData();
    fd.set("tournament_id", matchSnapshot.tournament_id);
    fd.set("match_id", matchSnapshot.id);
    fd.set("op", op);
    if (extra) {
      Object.entries(extra).forEach(([k, v]) => fd.set(k, v));
    }
    const persist = async () => {
      try {
        const result = await new Promise((resolve, reject) => {
          startTransition(() => { void updateMatchScoreAction(fd).then(resolve, reject); });
        }) as { ok?: boolean; error?: string; score?: ScoringMatchItem["score"]; status?: string; winner_team?: string | null; timing?: ScoringMatchItem["timing"] } | undefined;
        if (!result?.ok) {
          setSyncWarning(result?.error ?? "Perubahan belum tersimpan. Cek koneksi lalu coba lagi.");
          window.setTimeout(() => setSyncWarning(""), 5000);
          if (actionSequence.current.get(matchSnapshot.id) === sequence) {
            setOptimisticMatches((current) => { const next = { ...current }; delete next[matchSnapshot.id]; return next; });
          }
          console.warn("Referee score sync failed", { tournamentId: matchSnapshot.tournament_id, matchId: matchSnapshot.id, op, message: result?.error ?? "No updated row/result" });
          router.refresh();
          return;
        }
        if (actionSequence.current.get(matchSnapshot.id) === sequence && result.score) {
          setOptimisticMatches((current) => ({
            ...current,
            [matchSnapshot.id]: { ...optimistic, score: result.score!, status: result.status ?? optimistic.status, winner_team: result.winner_team ?? optimistic.winner_team, timing: result.timing ?? optimistic.timing },
          }));
        }
        notifyLiveDisplayTabs(matchSnapshot.tournament_id);
        router.refresh();
      } catch (error) {
        console.warn("Referee score request failed", error);
        setSyncWarning("Koneksi terputus; perubahan skor gagal disimpan.");
        window.setTimeout(() => setSyncWarning(""), 5000);
        if (actionSequence.current.get(matchSnapshot.id) === sequence) {
          setOptimisticMatches((current) => { const next = { ...current }; delete next[matchSnapshot.id]; return next; });
        }
      }
    };
    actionQueue.current = actionQueue.current.then(persist, persist);
  }

  if (!activeMatch) {
    return (
      <section className="pro-umpire-empty">
        {tournaments.length > 1 && <label className="referee-tournament-picker"><span>Pilih turnamen</span><select value={selectedTournamentId} onChange={(event) => {
          const tournamentId = event.target.value;
          setSelectedTournamentId(tournamentId);
          setSelectedId(preferredRefereeMatch(matches.filter((match) => match.tournament_id === tournamentId))?.id ?? "");
          setManualSelection(false);
        }}>{tournaments.map((tournament) => <option key={tournament.id} value={tournament.id}>{tournament.name}</option>)}</select></label>}
        <div className="empty-icon">♙</div>
        <h2>Belum ada pertandingan ditugaskan untuk Anda</h2>
        <p>
          Halo <b>{refereeName}</b>.{" "}
          {assignedCourts.filter((court) => court.tournament_id === selectedTournamentId).length > 0
            ? `Anda ditugaskan oleh Operator di ${assignedCourts.filter((court) => court.tournament_id === selectedTournamentId).map((c) => c.court_name).join(", ")}, namun belum ada jadwal pertandingan aktif di turnamen ini.`
            : "Operator belum menugaskan Anda ke lapangan mana pun. Hubungi Operator turnamen untuk penugasan court."}
        </p>
      </section>
    );
  }

  const score = activeMatch.score;
  const pts = score ? formatPointDisplay(score) : null;
  const timing = activeMatch.timing ?? null;
  const ruleConfig = getMatchRuleConfigForScore(score, activeMatch.category, activeMatch.stage ?? activeMatch.round_name);

  return (
    <div className="pro-umpire-wrap">
      <div className="pro-umpire-topbar">
        <div className="pro-umpire-identity">
          <span className="pro-court-tag">{activeMatch.court_label}</span>
          <span className="pro-tourney-tag">
            {activeMatch.tournament_name ?? "Tournament"} · {activeMatch.category ?? activeMatch.round_name ?? "Match"}
            {activeMatch.group_name ? ` · Grup ${activeMatch.group_name}` : ""} · Match #{activeMatch.match_number ?? "-"}
            {activeMatch.court_order ? ` · Urutan ${activeMatch.court_order}` : ""}
          </span>
        </div>

        <div className="pro-umpire-sync">
          {tournaments.length > 1 && <label className="referee-tournament-picker"><span>Turnamen</span><select value={selectedTournamentId} onChange={(event) => {
            const tournamentId = event.target.value;
            setSelectedTournamentId(tournamentId);
            setSelectedId(preferredRefereeMatch(matches.filter((match) => match.tournament_id === tournamentId))?.id ?? "");
            setManualSelection(false);
          }}>{tournaments.map((tournament) => <option key={tournament.id} value={tournament.id}>{tournament.name}</option>)}</select></label>}
          {timing && <MatchDurationBadge timing={timing} className="pro-timer-large" />}
            <span className={`pro-live-indicator ${activeMatch.status === "live" ? "on" : activeMatch.display_selected && activeMatch.status === "scheduled" ? "on" : ""}`}>
            <i /> {activeMatch.status === "live" ? "LIVE DI VIDEOTRON" : activeMatch.display_selected && activeMatch.status === "scheduled" ? "LIVE · MENUNGGU WASIT MEMULAI" : activeMatch.status.toUpperCase()}
          </span>
          <Link
            href={`/live-display?tournament=${activeMatch.tournament_id}`}
            target="_blank"
            className="secondary-button button-link"
          >
            Lihat Videotron ↗
          </Link>
        </div>
      </div>

      {tournamentMatches.length > 1 && (
        <div className="pro-match-switcher" role="tablist" aria-label="Pertandingan yang ditugaskan">
          {[...tournamentMatches].sort((a, b) => a.court_label.localeCompare(b.court_label, "id")
            || (a.court_order ?? Number.MAX_SAFE_INTEGER) - (b.court_order ?? Number.MAX_SAFE_INTEGER)
            || Date.parse(a.scheduled_at ?? "9999-12-31") - Date.parse(b.scheduled_at ?? "9999-12-31")
            || (a.match_number ?? 0) - (b.match_number ?? 0)).map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={m.id === activeMatch.id}
              className={`pro-switch-pill ${m.id === activeMatch.id ? "active" : ""}`}
              onClick={() => { setSelectedId(m.id); setManualSelection(true); }}
            >
              <span className={`match-pill ${m.display_selected && m.status === "scheduled" ? "upcoming" : m.status}`}>
                {m.display_selected && m.status === "scheduled" ? "LIVE · MENUNGGU WASIT" : m.status}
              </span>
              <b>{m.court_label} · Match #{m.match_number ?? "—"}</b>
              <small>{m.court_order ? `Urutan court ${m.court_order} · ` : ""}{m.team_a_name.split(" (")[0]} vs {m.team_b_name.split(" (")[0]}{m.scheduled_at ? ` · ${new Intl.DateTimeFormat("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jakarta", hourCycle: "h23" }).format(Date.parse(m.scheduled_at))}` : ""}</small>
            </button>
          ))}
        </div>
      )}

      {score && pts ? (
        <section className="pro-umpire-stage">
          <div className="pro-stage-header">
            <span>WASIT BERTUGAS (PENUGASAN OPERATOR): <b>{refereeName}</b></span>
            <span className="pro-rule-chip">
              {ruleConfig.stageLabel} · {ruleConfig.ruleLabel}
            </span>
          </div>

          {score.isTieBreak && <div role="status" className={`pro-scoring-phase ${score.isMatchTieBreak ? "super" : "tie"}`}>
            {score.isMatchTieBreak ? "SUPER TIE-BREAK · FIRST TO 10 (SELISIH 2)" : "TIE-BREAK · FIRST TO 7 (SELISIH 2)"}
          </div>}

          {activeMatch.status === "scheduled" && !score.winner && (
            <div className="pro-start-banner">
              <div>
                <b>{activeMatch.display_selected ? "Pertandingan tampil di videotron · menunggu Anda" : "Pertandingan siap dimulai"}</b>
                <p>{activeMatch.display_selected
                  ? "Operator telah menandai pertandingan ini sebagai LIVE / Upcoming Next. Mulai dari sini untuk mengaktifkan skor dan stopwatch."
                  : "Mulai dari sini untuk mengaktifkan skor dan stopwatch; display akan langsung mengikuti secara realtime."}</p>
              </div>
              <fieldset className="pro-first-serve-picker">
                <legend>Hasil tos · servis pertama</legend>
                <button type="button" className={`umpire-touch-control ${score.firstServeConfirmed && score.serving === "A" ? "selected" : ""}`} aria-pressed={score.firstServeConfirmed && score.serving === "A"} onClick={() => sendOp("set_initial_serve", { serving_side: "A" })}>
                  Team A · {activeMatch.team_a_name}
                </button>
                <button type="button" className={`umpire-touch-control ${score.firstServeConfirmed && score.serving === "B" ? "selected" : ""}`} aria-pressed={score.firstServeConfirmed && score.serving === "B"} onClick={() => sendOp("set_initial_serve", { serving_side: "B" })}>
                  Team B · {activeMatch.team_b_name}
                </button>
              </fieldset>
              <div className="pro-start-actions">
                {!score.firstServeConfirmed && <small>Pilih hasil tos sebelum pertandingan dimulai.</small>}
                <button type="button" className="primary-button umpire-touch-control" disabled={!score.firstServeConfirmed} onClick={() => sendOp("start_live")}>
                  ▶ Mulai Pertandingan & Timer
                </button>
                {canSkipZeroZeroGroupMatch && <button type="button" className="pro-skip-match-btn umpire-touch-control" onClick={() => {
                  if (window.confirm(`Lewati Match #${activeMatch.match_number ?? "—"} tanpa skor? Hasilnya bisa dilengkapi nanti di Standings / Bracket.`)) sendOp("skip_group_match");
                }}>Lewati match 0–0</button>}
              </div>
            </div>
          )}

          <div className="pro-court-duel">
            {/* TEAM A */}
            <div className={`pro-team-panel ${score.winner === "A" ? "is-winner" : ""} ${score.serving === "A" && !score.winner ? "is-serving" : ""}`}>
              <div className="pro-team-head">
                <span className="pro-side-label">TEAM A</span>
                {score.serving === "A" && !score.winner && (activeMatch.status === "live" || activeMatch.status === "paused" || score.firstServeConfirmed) && (
                  <span className="pro-serve-badge"><i /> {activeMatch.status === "scheduled" ? "SERVE PERTAMA" : "SERVING"}</span>
                )}
              </div>
              <h2 className="pro-team-name">{activeMatch.team_a_name}</h2>

              <div className="pro-score-readout">
                <div className="pro-sets-column">
                  {score.setsToWin !== 1 && score.sets.map((s, idx) => (
                    <div key={`a-set-${idx}`} className="pro-set-chip">
                      <small>SET {idx + 1}</small>
                      <b>{s.a}</b>
                    </div>
                  ))}
                  {!score.winner && (
                    <div className="pro-set-chip current">
                      <small>GAMES</small>
                      <b>{score.currentSetGames.a}</b>
                    </div>
                  )}
                </div>
                <div className="pro-point-big" aria-label="Poin Team A">
                  <span>POINT</span>
                  <strong>{pts.a}</strong>
                </div>
              </div>

              {!score.winner && (activeMatch.status === "live" || (activeMatch.status === "scheduled" && score.firstServeConfirmed)) && (
                <button
                  type="button"
                  className="pro-point-btn umpire-touch-control touch-manipulation select-none active:scale-95 transition-transform"
                  onClick={() => sendOp("point_a")}
                >
                  ＋ 1 POINT TEAM A
                </button>
              )}
            </div>

            {/* TEAM B */}
            <div className={`pro-team-panel ${score.winner === "B" ? "is-winner" : ""} ${score.serving === "B" && !score.winner ? "is-serving" : ""}`}>
              <div className="pro-team-head">
                <span className="pro-side-label">TEAM B</span>
                {score.serving === "B" && !score.winner && (activeMatch.status === "live" || activeMatch.status === "paused" || score.firstServeConfirmed) && (
                  <span className="pro-serve-badge"><i /> {activeMatch.status === "scheduled" ? "SERVE PERTAMA" : "SERVING"}</span>
                )}
              </div>
              <h2 className="pro-team-name">{activeMatch.team_b_name}</h2>

              <div className="pro-score-readout">
                <div className="pro-sets-column">
                  {score.setsToWin !== 1 && score.sets.map((s, idx) => (
                    <div key={`b-set-${idx}`} className="pro-set-chip">
                      <small>SET {idx + 1}</small>
                      <b>{s.b}</b>
                    </div>
                  ))}
                  {!score.winner && (
                    <div className="pro-set-chip current">
                      <small>GAMES</small>
                      <b>{score.currentSetGames.b}</b>
                    </div>
                  )}
                </div>
                <div className="pro-point-big" aria-label="Poin Team B">
                  <span>POINT</span>
                  <strong>{pts.b}</strong>
                </div>
              </div>

              {!score.winner && (activeMatch.status === "live" || (activeMatch.status === "scheduled" && score.firstServeConfirmed)) && (
                <button
                  type="button"
                  className="pro-point-btn umpire-touch-control touch-manipulation select-none active:scale-95 transition-transform"
                  onClick={() => sendOp("point_b")}
                >
                  ＋ 1 POINT TEAM B
                </button>
              )}
            </div>
          </div>

          {activeMatch.winner_team && (
            <div className="winner-banner pro-winner-banner">
              🏆 Pertandingan Selesai — Pemenang: <b>{activeMatch.winner_team}</b>
              {score.winReason && score.winReason !== "normal" ? ` (${score.winReason})` : ""}
            </div>
          )}

          {(activeMatch.status === "live" || activeMatch.status === "paused") && <div className="pro-umpire-actions">
            {canSkipZeroZeroGroupMatch && <button type="button" className="pro-skip-match-btn umpire-touch-control" onClick={() => {
              if (window.confirm(`Lewati Match #${activeMatch.match_number ?? "—"} tanpa skor? Hasilnya bisa dilengkapi nanti di Standings / Bracket.`)) sendOp("skip_group_match");
            }}>Lewati match 0–0</button>}
            <button
              type="button"
              className="secondary-button umpire-touch-control"
              disabled={score.history.length === 0}
              onClick={() => sendOp("undo")}
            >
              ↶ Undo Poin Terakhir
            </button>

            {!score.winner && (
              <>
                {timing?.isRunning ? (
                  <button
                    type="button"
                    className="secondary-button umpire-touch-control"
                    onClick={() => sendOp("pause_timer")}
                  >
                    ⏸ Jeda Timer (Break)
                  </button>
                ) : activeMatch.status === "live" || activeMatch.status === "paused" ? (
                  <button
                    type="button"
                    className="secondary-button active-toggle umpire-touch-control"
                    onClick={() => sendOp("resume_timer")}
                  >
                    ▶ Lanjut Timer
                  </button>
                ) : null}

                <button
                  type="button"
                  className="secondary-button umpire-touch-control"
                  onClick={() => sendOp("toggle_serve")}
                >
                  ⇄ Pindah Giliran Servis
                </button>

                <details className="wo-dropdown">
                  <summary>Keputusan Khusus (WO / Retire)</summary>
                  <div className="wo-menu">
                    <button type="button" className="umpire-touch-control" onClick={() => sendOp("walkover_a")}>
                      Walkover → {activeMatch.team_a_name.split(" (")[0]} Menang
                    </button>
                    <button type="button" className="umpire-touch-control" onClick={() => sendOp("walkover_b")}>
                      Walkover → {activeMatch.team_b_name.split(" (")[0]} Menang
                    </button>
                    <button type="button" className="umpire-touch-control" onClick={() => sendOp("retire_a")}>
                      Team A Retire (Team B Menang)
                    </button>
                    <button type="button" className="umpire-touch-control" onClick={() => sendOp("retire_b")}>
                      Team B Retire (Team A Menang)
                    </button>
                  </div>
                </details>
                <button
                  type="button"
                  className="secondary-button umpire-touch-control"
                  disabled={!determinePointsLeader(score)}
                  title={!determinePointsLeader(score) ? "Skor set, game, dan poin masih imbang." : undefined}
                  onClick={() => sendOp("finish_by_points")}
                >
                  Selesaikan Laga · Poin Terbanyak
                </button>
              </>
            )}
          </div>}
        </section>
      ) : (
        <section className="pro-umpire-stage">
          <div className="pro-stage-header">
            <span>WASIT BERTUGAS: <b>{refereeName}</b></span>
            <span>Status: {activeMatch.status.toUpperCase()}</span>
          </div>
          <p className="pro-supabase-note">
            Winner tercatat: <b>{activeMatch.winner_team ?? "Belum ada pemenang"}</b>
          </p>
          <div className="pro-umpire-actions">
            {activeMatch.status === "scheduled" && (
              <button
                type="button"
                className="primary-button umpire-touch-control"
                onClick={() => sendOp("start_live")}
              >
                ▶ Set Match Live
              </button>
            )}
            {activeMatch.status !== "completed" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget);
                  sendOp("complete_winner", { winner_team: String(fd.get("winner_team") ?? "") });
                }}
                className="winner-inline-form"
              >
                <input name="winner_team" type="text" placeholder="Nama tim pemenang" required />
                <button type="submit" className="primary-button umpire-touch-control">
                  Selesaikan Match
                </button>
              </form>
            )}
          </div>
        </section>
      )}
      {syncWarning && <div className="referee-sync-toast" role="alert">{syncWarning}</div>}
      {scoreNotice?.matchId === activeMatch.id && (
        <div role="dialog" aria-modal="true" aria-labelledby="score-notice-title" className="pro-score-notice-backdrop">
          <section className="pro-score-notice">
            <button type="button" className="pro-score-notice-close" aria-label="Tutup" onClick={() => setScoreNotice(null)}>×</button>
            <span className="section-overline">{scoreNotice.matchFinished ? "MATCH FINISHED" : `SET ${scoreNotice.setNumber} SELESAI`}</span>
            <h2 id="score-notice-title">{scoreNotice.matchFinished ? "Pertandingan selesai" : "Set selesai"}</h2>
            {scoreNotice.scoreText && <p>Skor set: <b>{scoreNotice.scoreText}</b></p>}
            {scoreNotice.winner && <p>Pemenang: <b>{scoreNotice.winner}</b></p>}
            <div className="pro-score-notice-actions">
              <button type="button" className="secondary-button umpire-touch-control" disabled={!score?.history.length} onClick={() => { setScoreNotice(null); sendOp("undo"); }}>↶ Undo Point</button>
              <button type="button" className="primary-button" onClick={() => setScoreNotice(null)}>Lanjut</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
