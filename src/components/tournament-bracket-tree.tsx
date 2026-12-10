"use client";

import { groupBracketRounds, type BracketNodeMatch } from "@/lib/padel/bracket";

const labels: Record<string, string> = {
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
}: {
  matches: BracketNodeMatch[];
  title?: string;
  subtitle?: string;
  compact?: boolean;
}) {
  const categories = [...new Set(matches.map((match) => match.category ?? "__uncategorized__"))];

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
                  const pairGroups: BracketNodeMatch[][] = [];
                  for (let index = 0; index < round.matches.length; index += 2) pairGroups.push(round.matches.slice(index, index + 2));

                  return (
                    <div key={round.roundIndex} className="maindraw-round-col">
                      <div className="maindraw-round-title">{round.roundTitle}</div>
                      <div className="maindraw-round-slots">
                        {pairGroups.map((pair, pairIndex) => (
                          <div key={`pair-${round.roundIndex}-${pairIndex}`} className={`maindraw-pair ${hasNext && pair.length === 2 ? "with-connector" : ""}`}>
                            {pair.map((match) => {
                              const winA = Boolean(match.winner_team && match.winner_team === match.team_a_name);
                              const winB = Boolean(match.winner_team && match.winner_team === match.team_b_name);
                              const isScheduled = match.status === "scheduled";
                              return (
                                <article key={match.id} className={`maindraw-match status-${match.status}`}>
                                  <div className="maindraw-match-meta">
                                    <span>#{match.match_number ?? "-"} · {match.court_label}</span>
                                    <em className={`maindraw-pill ${match.status}`}>
                                      {match.status === "completed" ? "FINAL" : match.status === "live" ? "● LIVE" : match.status === "cancelled" ? "BYE" : "0-0"}
                                    </em>
                                  </div>
                                  <div className={`maindraw-team-row ${winA ? "is-winner" : ""}`}>
                                    <span className="maindraw-team-name" title={match.team_a_name}>{match.team_a_name}</span>
                                    <span className={`maindraw-score-box ${isScheduled ? "is-zero" : ""}`}>{isScheduled ? "0" : match.score_a_display}</span>
                                  </div>
                                  <div className={`maindraw-team-row ${winB ? "is-winner" : ""}`}>
                                    <span className="maindraw-team-name" title={match.team_b_name}>{match.team_b_name}</span>
                                    <span className={`maindraw-score-box ${isScheduled ? "is-zero" : ""}`}>{isScheduled ? "0" : match.score_b_display}</span>
                                  </div>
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
