"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { assignMatchCourtAction, deleteMatchAction, updateMatchScoreAction } from "@/app/actions/matches";
import { MatchDurationBadge } from "@/components/match-duration-badge";
import type { MatchTiming } from "@/lib/padel/timing";
import { formatPointDisplay, type MatchScoreState } from "@/lib/padel/scoring";

export type ScoringMatchItem = {
  id: string;
  tournament_id: string;
  tournament_name?: string;
  round_name: string | null;
  match_number: number | null;
  status: string;
  court_id: string | null;
  court_label: string;
  category?: string | null;
  participant_format?: "solo" | "team" | null;
  scheduled_at?: string | null;
  team_a_name: string;
  team_b_name: string;
  winner_team: string | null;
  score: MatchScoreState | null;
  timing?: MatchTiming | null;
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
  return labels[category] ?? category;
}

export function MatchScoringConsole({
  matches,
  courts,
  canAssignCourt = false,
  canDeleteMatch = false,
}: {
  matches: ScoringMatchItem[];
  courts: { id: string; tournament_id: string; label: string }[];
  isDemo: boolean;
  canAssignCourt?: boolean;
  canDeleteMatch?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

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

  if (matches.length === 0) {
    return (
      <div className="notice">
        <span>i</span>
        <p>Belum ada pertandingan untuk dinilai. Jadwalkan pertandingan terlebih dahulu.</p>
      </div>
    );
  }

  return (
    <div className="scoring-grid">
      {matches.map((match) => {
        const score = match.score;
        const pts = score ? formatPointDisplay(score) : null;
        const matchCourts = courts.filter((c) => c.tournament_id === match.tournament_id);

        return (
          <article key={match.id} className={`scoring-card status-${match.status}`}>
            <header className="scoring-card-head">
              <div>
                <span className="scoring-meta">
                  {match.tournament_name ? `${match.tournament_name} · ` : ""}
                  {displayCategory(match.category) ?? match.round_name ?? "Match"}{match.participant_format ? ` · ${match.participant_format === "solo" ? "Solo" : "Team"}` : ""} #{match.match_number ?? "-"} · {match.court_label}
                  {match.scheduled_at ? ` · ${new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(Date.parse(match.scheduled_at))} WIB` : ""}
                </span>
                <div className="scoring-badges">
                  <span className={`match-pill ${match.status}`}>{match.status.toUpperCase()}</span>
                  {score && (
                    <span className="match-rule-pill">
                      {score.scoringMode === "golden_point" ? "Golden Point" : "Advantage"} · Best of{" "}
                      {score.setsToWin === 2 ? "3" : "1"}
                    </span>
                  )}
                  {pts && <span className="match-rule-pill">{pts.label}</span>}
                  {match.timing && <MatchDurationBadge timing={match.timing} />}
                </div>
              </div>
              <div className="record-actions">
                {canAssignCourt && matchCourts.length > 0 && (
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
                {canDeleteMatch && (
                  <form action={deleteMatchAction}>
                    <input type="hidden" name="tournament_id" value={match.tournament_id} />
                    <input type="hidden" name="match_id" value={match.id} />
                    <button type="submit" className="mini-danger-btn" title="Hapus match">
                      Hapus
                    </button>
                  </form>
                )}
              </div>
            </header>

            {score && pts ? (
              <>
                <div className="scoreboard-table">
                  <div className="scoreboard-row scoreboard-head">
                    <span>TEAM</span>
                    {score.sets.map((_, i) => (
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
                    {score.sets.map((s, i) => (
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
                    {score.sets.map((s, i) => (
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

                <div className="scoring-controls">
                  {!score.winner && (
                    <>
                      {match.status === "scheduled" && (
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={pending}
                          onClick={() => triggerScoreOp(match.tournament_id, match.id, "start_live")}
                        >
                          ▶ Mulai Live
                        </button>
                      )}
                      <button
                        type="button"
                        className="primary-button"
                        disabled={pending}
                        onClick={() => triggerScoreOp(match.tournament_id, match.id, "point_a")}
                      >
                        +1 Poin {match.team_a_name.split(" (")[0]}
                      </button>
                      <button
                        type="button"
                        className="primary-button"
                        disabled={pending}
                        onClick={() => triggerScoreOp(match.tournament_id, match.id, "point_b")}
                      >
                        +1 Poin {match.team_b_name.split(" (")[0]}
                      </button>
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={pending}
                        onClick={() => triggerScoreOp(match.tournament_id, match.id, "toggle_serve")}
                        title="Pindah giliran servis"
                      >
                        ⇄ Serve
                      </button>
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
                </div>
              </>
            ) : (
              <div className="supabase-match-controls">
                <p>
                  Winner: <b>{match.winner_team ?? "Belum ditentukan"}</b>
                </p>
                <div className="scoring-controls">
                  {match.status !== "live" && match.status !== "completed" && (
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={pending}
                      onClick={() => triggerScoreOp(match.tournament_id, match.id, "start_live")}
                    >
                      ▶ Set Live
                    </button>
                  )}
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
          </article>
        );
      })}
    </div>
  );
}
