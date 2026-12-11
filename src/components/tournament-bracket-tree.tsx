"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { groupBracketRounds, type BracketNodeMatch } from "@/lib/padel/bracket";
import { setLiveDisplayMatchesAction } from "@/app/actions/matches";
import { createClient } from "@/lib/supabase/client";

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

export function TournamentBracketTree({
  matches,
  title = "MAIN DRAW KNOCKOUT BRACKET",
  subtitle = "Pemenang otomatis melaju ke babak berikutnya hingga Final",
  compact = false,
  canManageDisplay = false,
  tournamentId,
  displayMatchIds = [],
}: {
  matches: BracketNodeMatch[];
  title?: string;
  subtitle?: string;
  compact?: boolean;
  canManageDisplay?: boolean;
  tournamentId?: string;
  displayMatchIds?: string[];
}) {
  const router = useRouter();
  const categories = [...new Set(matches.map((match) => match.category ?? "__uncategorized__"))];

  useEffect(() => {
    if (!tournamentId) return;
    let realtimeConnected = false;
    const refresh = () => router.refresh();
    const timer = window.setInterval(() => { if (!realtimeConnected) refresh(); }, 8000);
    const supabase = createClient();
    const channel = supabase.channel(`bracket-sync:${tournamentId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "matches", filter: `tournament_id=eq.${tournamentId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "courts", filter: `tournament_id=eq.${tournamentId}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "teams", filter: `tournament_id=eq.${tournamentId}` }, refresh)
      .subscribe((status) => { realtimeConnected = status === "SUBSCRIBED"; });
    return () => {
      window.clearInterval(timer);
      void supabase.removeChannel(channel);
    };
  }, [router, tournamentId]);

  if (categories.length === 0) {
    return (
      <div className="bracket-empty-box">
        <b>Belum ada bracket knockout terjadwal</b>
        <p>Pilih kategori dan generate bracket pada halaman Standings / Bracket.</p>
      </div>
    );
  }

  return (
    <>
      {categories.map((category) => {
        const categoryMatches = matches.filter((match) => (match.category ?? "__uncategorized__") === category);
        const rounds = groupBracketRounds(categoryMatches);
        if (!rounds.length) return null;
        const finalRound = rounds[rounds.length - 1];
        const finalMatch = finalRound?.matches[0] ?? null;
        const champion = finalMatch?.status === "completed" ? finalMatch.winner_team : null;
        const visibleCategory = category === "__uncategorized__" ? "Tanpa Kategori" : labels[category] ?? category;

        return (
          <section key={category} className={`maindraw-board ${compact ? "is-compact" : ""}`} aria-label={`${title} ${visibleCategory}`}>
            <header className="maindraw-header">
              <div>
                <span className="maindraw-kicker">{visibleCategory.toUpperCase()}</span>
                <h3>{title}</h3>
                <p>{subtitle}</p>
              </div>
              <div className="maindraw-legend">
                <span><i className="dot-live" /> Live</span>
                <span><i className="dot-final" /> Selesai</span>
                <span><i className="dot-sched" /> Belum Mulai (0-0)</span>
              </div>
            </header>

            <div className="maindraw-scroll">
              <div className="maindraw-tree">
                {rounds.map((round, roundPos) => {
                  const hasNext = roundPos < rounds.length - 1;
                  const previousRound = rounds[roundPos - 1];
                  const previousRoundComplete = Boolean(previousRound?.matches.length)
                    && previousRound!.matches.every((match) => match.status === "completed" || match.status === "cancelled");
                  const canShowRound = round.roundIndex === 0 || previousRoundComplete;
                  const readyMatchesInRound = round.matches.filter((match) =>
                    match.status === "scheduled"
                    && match.court_label !== "TBD"
                    && [match.team_a_name, match.team_b_name].every((name) => name && name !== "BYE" && name !== "Menunggu peserta" && !name.startsWith("Winner Match #")),
                  );
                  const pairGroups: BracketNodeMatch[][] = [];
                  for (let index = 0; index < round.matches.length; index += 2) pairGroups.push(round.matches.slice(index, index + 2));

                  return (
                    <div key={round.roundIndex} className="maindraw-round-col">
                      <div className="maindraw-round-title-wrap">
                        <div className="maindraw-round-title">{round.roundTitle}</div>
                        {canManageDisplay && tournamentId && canShowRound && readyMatchesInRound.length > 0 && (
                          <form action={setLiveDisplayMatchesAction} className="maindraw-round-display-form">
                            <input type="hidden" name="tournament_id" value={tournamentId} />
                            <input type="hidden" name="mode" value="round" />
                            <input type="hidden" name="category" value={category} />
                            <input type="hidden" name="previous_round_index" value={previousRound?.roundIndex ?? ""} />
                            <input type="hidden" name="round_index" value={round.roundIndex} />
                            <input type="hidden" name="display_match_ids" value={JSON.stringify(readyMatchesInRound.map((match) => match.id))} />
                            <button type="submit" className="maindraw-round-display-button">↪ Tampilkan Semua Match Babak Ini</button>
                          </form>
                        )}
                      </div>
                      <div className="maindraw-round-slots">
                        {pairGroups.map((pair, pairIndex) => (
                          <div key={`pair-${round.roundIndex}-${pairIndex}`} className={`maindraw-pair ${hasNext && pair.length === 2 ? "with-connector" : ""}`}>
                            {pair.map((match) => {
                              const winA = match.winner_side === "A";
                              const winB = match.winner_side === "B";
                              const isScheduled = match.status === "scheduled";
                              const hasParticipants = [match.team_a_name, match.team_b_name].every((name) => name && name !== "BYE" && name !== "Menunggu peserta" && !name.startsWith("Winner Match #"));
                              const isDisplaySelected = displayMatchIds.includes(match.id);
                              const isUpcoming = isScheduled && hasParticipants && isDisplaySelected;
                              return (
                                <article key={match.id} className={`maindraw-match status-${match.status}`}>
                                  <div className="maindraw-match-meta">
                                    <span>#{match.match_number ?? "-"} · {match.court_label}</span>
                                    <em className={`maindraw-pill ${isUpcoming ? "upcoming" : match.status}`}>
                                      {match.status === "completed" ? "FINAL" : match.status === "live" ? "● LIVE" : match.status === "cancelled" ? "BYE" : isUpcoming ? "UPCOMING NEXT" : hasParticipants ? "SCHEDULED" : "MENUNGGU PESERTA"}
                                    </em>
                                  </div>
                                  {(match.referee_label || match.scheduled_at) && (
                                    <div className="maindraw-schedule-meta">
                                      {match.referee_label ? `Wasit: ${match.referee_label}` : "Wasit belum ditetapkan"}
                                      {match.scheduled_at ? ` · ${new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(Date.parse(match.scheduled_at))} WIB` : ""}
                                    </div>
                                  )}
                                  <div className={`maindraw-team-row ${winA ? "is-winner" : ""}`}>
                                    <span className="maindraw-team-name" title={match.team_a_name}>{match.team_a_name}</span>
                                    <span className={`maindraw-score-box ${isScheduled ? "is-zero" : ""}`}>{isScheduled ? "0" : match.score_a_display}</span>
                                  </div>
                                  <div className={`maindraw-team-row ${winB ? "is-winner" : ""}`}>
                                    <span className="maindraw-team-name" title={match.team_b_name}>{match.team_b_name}</span>
                                    <span className={`maindraw-score-box ${isScheduled ? "is-zero" : ""}`}>{isScheduled ? "0" : match.score_b_display}</span>
                                  </div>
                                  {canManageDisplay && tournamentId && hasParticipants && match.status !== "cancelled" && (
                                    <div className="maindraw-match-actions">
                                      <Link href={`/scoring?match=${encodeURIComponent(match.id)}`} className="maindraw-live-score-link">
                                        ◉ Live Score
                                      </Link>
                                      {isScheduled && (
                                        <form action={setLiveDisplayMatchesAction} className="maindraw-start-form">
                                          <input type="hidden" name="tournament_id" value={tournamentId} />
                                          <input type="hidden" name="mode" value="match" />
                                          <input type="hidden" name="display_match_ids" value={JSON.stringify([match.id])} />
                                          <button type="submit" className="maindraw-start-button" disabled={isDisplaySelected}>
                                            {isDisplaySelected ? "✓ Upcoming Next" : "Tampilkan di Display"}
                                          </button>
                                        </form>
                                      )}
                                    </div>
                                  )}
                                  {match.sets_detail && !isScheduled && <div className="maindraw-sets-foot">{match.sets_detail}</div>}
                                </article>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}

                <div className="maindraw-round-col maindraw-champion-col">
                  <div className="maindraw-round-title">Champion</div>
                  <div className="maindraw-round-slots">
                    <article className={`maindraw-champion-card ${champion ? "crowned" : ""}`}>
                      <span>🏆 JUARA KATEGORI</span>
                      <b>{champion ?? "Menunggu Final"}</b>
                      {finalMatch?.status === "completed" && finalMatch.sets_detail && <small>Skor Final: {finalMatch.sets_detail}</small>}
                    </article>
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      })}
    </>
  );
}
