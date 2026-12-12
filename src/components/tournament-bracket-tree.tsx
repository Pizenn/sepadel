"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatBracketRoundLabel, groupBracketRounds, type BracketNodeMatch } from "@/lib/padel/bracket";
import { saveMatchScheduleAction } from "@/app/actions/matches";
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
  defaultCategory,
  scheduleCourts = [],
  scheduleReferees = [],
}: {
  matches: BracketNodeMatch[];
  title?: string;
  subtitle?: string;
  compact?: boolean;
  canManageDisplay?: boolean;
  tournamentId?: string;
  displayMatchIds?: string[];
  defaultCategory?: string | null;
  scheduleCourts?: { id: string; name: string }[];
  scheduleReferees?: { id: string; name: string }[];
}) {
  const router = useRouter();
  const categories = useMemo(() => [...new Set(matches.map((match) => match.category ?? "__uncategorized__"))], [matches]);
  const [selectedCategory, setSelectedCategory] = useState(defaultCategory && categories.includes(defaultCategory) ? defaultCategory : categories[0] ?? "");

  useEffect(() => {
    if (defaultCategory) setSelectedCategory(defaultCategory);
  }, [defaultCategory]);

  useEffect(() => {
    if (!categories.length) {
      setSelectedCategory("");
    } else if (!categories.includes(selectedCategory)) {
      setSelectedCategory(categories[0]);
    }
  }, [categories, selectedCategory]);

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
      {categories.length > 0 && (
        <nav className="maindraw-category-tabs" aria-label="Pilih kategori bracket">
          {categories.map((category) => {
            const name = category === "__uncategorized__" ? "Tanpa Kategori" : labels[category] ?? category;
            return <button key={category} type="button" aria-pressed={selectedCategory === category} className={selectedCategory === category ? "active" : ""} onClick={() => setSelectedCategory(category)}>{name}</button>;
          })}
        </nav>
      )}
      {categories.filter((category) => category === selectedCategory).map((category) => {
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
                      <div className="maindraw-round-title-wrap">
                        <div className="maindraw-round-title">{formatBracketRoundLabel(round.roundTitle)}</div>
                      </div>
                      <div className="maindraw-round-slots">
                        {pairGroups.map((pair, pairIndex) => (
                          <div key={`pair-${round.roundIndex}-${pairIndex}`} className={`maindraw-pair ${hasNext && pair.length === 2 ? "with-connector" : ""}`}>
                            {pair.map((match) => {
                              const winA = match.winner_side === "A";
                              const winB = match.winner_side === "B";
                              const isScheduled = match.status === "scheduled";
                              const hasParticipants = [match.team_a_name, match.team_b_name].every((name) => name && name !== "BYE" && name !== "Menunggu peserta" && !name.startsWith("Winner Match #"));
                              return (
                                <article key={match.id} className={`maindraw-match status-${match.status}`}>
                                  <div className="maindraw-match-meta">
                                    <span>#{match.match_number ?? "-"} · {match.court_label}</span>
                                    <em className={`maindraw-pill ${match.status}`}>
                                      {match.status === "completed" ? "FINAL" : match.status === "live" ? "● LIVE" : match.status === "cancelled" ? "BYE" : hasParticipants ? "SCHEDULED" : "MENUNGGU PESERTA"}
                                    </em>
                                  </div>
                                  <div className="maindraw-match-round">Babak {formatBracketRoundLabel(round.roundTitle)}</div>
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
                                    </div>
                                  )}
                                  {canManageDisplay && tournamentId && isScheduled && scheduleCourts.length > 0 && (
                                    <details className="bracket-schedule-editor">
                                      <summary>Atur jadwal</summary>
                                      <form action={saveMatchScheduleAction} className="bracket-schedule-form">
                                        <input type="hidden" name="tournament_id" value={tournamentId} />
                                        <input type="hidden" name="match_id" value={match.id} />
                                        <input type="hidden" name="timezone_offset_minutes" value="-420" />
                                        <label>Court
                                          <select name="court_id" defaultValue={match.court_id ?? scheduleCourts[0]?.id} required>
                                            {scheduleCourts.map((court) => <option key={court.id} value={court.id}>{court.name}</option>)}
                                          </select>
                                        </label>
                                        <label>Wasit
                                          <select name="assigned_referee_id" defaultValue={match.assigned_referee_id ?? ""}>
                                            <option value="">Ikuti wasit court</option>
                                            {scheduleReferees.map((referee) => <option key={referee.id} value={referee.id}>{referee.name}</option>)}
                                          </select>
                                        </label>
                                        <label>Urutan
                                          <input type="number" name="court_order" min="1" max="999" defaultValue={match.court_order ?? 1} required />
                                        </label>
                                        <label>Tanggal & waktu
                                          <input type="datetime-local" name="scheduled_at" defaultValue={match.scheduled_at ? new Date(Date.parse(match.scheduled_at) - 7 * 60 * 60 * 1000).toISOString().slice(0, 16) : ""} required />
                                        </label>
                                        <button type="submit" className="maindraw-schedule-save">Simpan jadwal</button>
                                      </form>
                                    </details>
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
