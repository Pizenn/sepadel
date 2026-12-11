"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { updateMatchScoreAction } from "@/app/actions/matches";
import { MatchDurationBadge } from "@/components/match-duration-badge";
import { formatPointDisplay } from "@/lib/padel/scoring";
import { createClient } from "@/lib/supabase/client";
import type { ScoringMatchItem } from "@/components/match-scoring-console";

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
  const [selectedId, setSelectedId] = useState<string>(
    (requestedMatchId && matches.some((match) => match.id === requestedMatchId) ? requestedMatchId : null)
      ?? matches.find((m) => m.status === "live")?.id
      ?? matches.find((m) => m.status === "scheduled")?.id
      ?? matches[0]?.id
      ?? "",
  );
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  useEffect(() => {
    if (!tournamentIdsKey) return;
    let channel: ReturnType<ReturnType<typeof createClient>["channel"]> | null = null;
    const supabase = createClient();
    let realtimeConnected = false;
    const refresh = () => router.refresh();
    const timer = window.setInterval(() => { if (!realtimeConnected) refresh(); }, 8000);
    channel = supabase.channel(`referee-scoring:${tournamentIdsKey}`);
    for (const tournamentId of tournamentIdsKey.split(",")) {
      channel
        .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter: `tournament_id=eq.${tournamentId}` }, refresh)
        .on("postgres_changes", { event: "*", schema: "public", table: "courts", filter: `tournament_id=eq.${tournamentId}` }, refresh)
        .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `tournament_id=eq.${tournamentId}` }, refresh);
    }
    channel.subscribe((status) => { realtimeConnected = status === "SUBSCRIBED"; });
    return () => {
      window.clearInterval(timer);
      if (channel) void supabase.removeChannel(channel);
    };
  }, [router, tournamentIdsKey]);

  const activeMatch = (requestedMatchId ? matches.find((match) => match.id === requestedMatchId) : null)
    ?? matches.find((m) => m.id === selectedId)
    ?? matches.find((match) => match.status === "live")
    ?? matches.find((match) => match.status === "scheduled")
    ?? matches[0]
    ?? null;

  function sendOp(op: string, extra?: Record<string, string>) {
    if (!activeMatch) return;
    const fd = new FormData();
    fd.set("tournament_id", activeMatch.tournament_id);
    fd.set("match_id", activeMatch.id);
    fd.set("op", op);
    if (extra) {
      Object.entries(extra).forEach(([k, v]) => fd.set(k, v));
    }
    startTransition(async () => {
      await updateMatchScoreAction(fd);
      notifyLiveDisplayTabs(activeMatch.tournament_id);
      router.refresh();
    });
  }

  if (!activeMatch) {
    return (
      <section className="pro-umpire-empty">
        <div className="empty-icon">♙</div>
        <h2>Belum ada pertandingan ditugaskan untuk Anda</h2>
        <p>
          Halo <b>{refereeName}</b>.{" "}
          {assignedCourts.length > 0
            ? `Anda ditugaskan oleh Operator di ${assignedCourts.map((c) => c.court_name).join(", ")}, namun belum ada jadwal pertandingan aktif di lapangan tersebut.`
            : "Operator belum menugaskan Anda ke lapangan mana pun. Hubungi Operator turnamen untuk penugasan court."}
        </p>
      </section>
    );
  }

  const score = activeMatch.score;
  const pts = score ? formatPointDisplay(score) : null;
  const timing = activeMatch.timing ?? null;

  return (
    <div className="pro-umpire-wrap">
      <div className="pro-umpire-topbar">
        <div className="pro-umpire-identity">
          <span className="pro-court-tag">{activeMatch.court_label}</span>
          <span className="pro-tourney-tag">
            {activeMatch.tournament_name ?? "Tournament"} · {activeMatch.round_name ?? "Match"} #{activeMatch.match_number ?? "-"}
          </span>
        </div>

        <div className="pro-umpire-sync">
          {timing && <MatchDurationBadge timing={timing} className="pro-timer-large" />}
          <span className={`pro-live-indicator ${activeMatch.status === "live" ? "on" : ""}`}>
            <i /> {activeMatch.status === "live" ? "LIVE DI VIDEOTRON" : activeMatch.status.toUpperCase()}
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

      {matches.length > 1 && (
        <div className="pro-match-switcher" role="tablist" aria-label="Pertandingan yang ditugaskan">
          {matches.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={m.id === activeMatch.id}
              className={`pro-switch-pill ${m.id === activeMatch.id ? "active" : ""}`}
              onClick={() => setSelectedId(m.id)}
            >
              <span className={`match-pill ${m.status}`}>{m.status}</span>
              <b>{m.court_label} · Match #{m.match_number}</b>
              <small>{m.team_a_name.split(" (")[0]} vs {m.team_b_name.split(" (")[0]}</small>
            </button>
          ))}
        </div>
      )}

      {score && pts ? (
        <section className="pro-umpire-stage">
          <div className="pro-stage-header">
            <span>WASIT BERTUGAS (PENUGASAN OPERATOR): <b>{refereeName}</b></span>
            <span className="pro-rule-chip">
              {score.scoringMode === "golden_point" ? "GOLDEN POINT" : "ADVANTAGE (DEUCE)"} · BEST OF{" "}
              {score.setsToWin === 2 ? "3" : "1"} · <b>{pts.label.toUpperCase()}</b>
            </span>
          </div>

          {activeMatch.status === "scheduled" && !score.winner && (
            <div className="pro-start-banner">
              <div>
                <b>Pertandingan siap dimulai</b>
                <p>Tekan tombol di kanan untuk memulai stopwatch pertandingan dan menayangkan skor LIVE ke LED Videotron.</p>
              </div>
              <button
                type="button"
                className="primary-button"
                disabled={pending}
                onClick={() => sendOp("start_live")}
              >
                ▶ Mulai Pertandingan & Timer
              </button>
            </div>
          )}

          <div className="pro-court-duel">
            {/* TEAM A */}
            <div className={`pro-team-panel ${score.winner === "A" ? "is-winner" : ""} ${score.serving === "A" && !score.winner ? "is-serving" : ""}`}>
              <div className="pro-team-head">
                <span className="pro-side-label">TEAM A</span>
                {score.serving === "A" && !score.winner && (
                  <span className="pro-serve-badge"><i /> SERVING</span>
                )}
              </div>
              <h2 className="pro-team-name">{activeMatch.team_a_name}</h2>

              <div className="pro-score-readout">
                <div className="pro-sets-column">
                  {score.sets.map((s, idx) => (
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

              {!score.winner && (
                <button
                  type="button"
                  className="pro-point-btn"
                  disabled={pending}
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
                {score.serving === "B" && !score.winner && (
                  <span className="pro-serve-badge"><i /> SERVING</span>
                )}
              </div>
              <h2 className="pro-team-name">{activeMatch.team_b_name}</h2>

              <div className="pro-score-readout">
                <div className="pro-sets-column">
                  {score.sets.map((s, idx) => (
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

              {!score.winner && (
                <button
                  type="button"
                  className="pro-point-btn"
                  disabled={pending}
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

          <div className="pro-umpire-actions">
            <button
              type="button"
              className="secondary-button"
              disabled={pending || score.history.length === 0}
              onClick={() => sendOp("undo")}
            >
              ↶ Undo Poin Terakhir
            </button>

            {!score.winner && (
              <>
                {timing?.isRunning ? (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={pending}
                    onClick={() => sendOp("pause_timer")}
                  >
                    ⏸ Jeda Timer (Break)
                  </button>
                ) : activeMatch.status === "live" ? (
                  <button
                    type="button"
                    className="secondary-button active-toggle"
                    disabled={pending}
                    onClick={() => sendOp("resume_timer")}
                  >
                    ▶ Lanjut Timer
                  </button>
                ) : null}

                <button
                  type="button"
                  className="secondary-button"
                  disabled={pending}
                  onClick={() => sendOp("toggle_serve")}
                >
                  ⇄ Pindah Giliran Servis
                </button>

                <details className="wo-dropdown">
                  <summary>Keputusan Khusus (WO / Retire)</summary>
                  <div className="wo-menu">
                    <button type="button" disabled={pending} onClick={() => sendOp("walkover_a")}>
                      Walkover → {activeMatch.team_a_name.split(" (")[0]} Menang
                    </button>
                    <button type="button" disabled={pending} onClick={() => sendOp("walkover_b")}>
                      Walkover → {activeMatch.team_b_name.split(" (")[0]} Menang
                    </button>
                    <button type="button" disabled={pending} onClick={() => sendOp("retire_a")}>
                      Team A Retire (Team B Menang)
                    </button>
                    <button type="button" disabled={pending} onClick={() => sendOp("retire_b")}>
                      Team B Retire (Team A Menang)
                    </button>
                  </div>
                </details>
              </>
            )}
          </div>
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
                className="primary-button"
                disabled={pending}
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
                <input name="winner_team" type="text" placeholder="Nama tim pemenang" required disabled={pending} />
                <button type="submit" className="primary-button" disabled={pending}>
                  Selesaikan Match
                </button>
              </form>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
