import { formatPointDisplay, formatSetsSummary, type MatchScoreState } from "@/lib/padel/scoring";

export type BracketNodeMatch = {
  id: string;
  round_name: string | null;
  match_number: number | null;
  category: string | null;
  status: string;
  court_label: string;
  court_id: string | null;
  court_order: number | null;
  assigned_referee_id: string | null;
  referee_label: string | null;
  scheduled_at: string | null;
  team_a_name: string;
  team_b_name: string;
  winner_team: string | null;
  winner_side: "A" | "B" | null;
  score_a_display: string;
  score_b_display: string;
  sets_detail: string;
  bracket_round_index: number;
  bracket_slot_index: number;
  next_match_id: string | null;
  next_match_side: "A" | "B" | null;
};

export type BracketRoundColumn = {
  roundIndex: number;
  roundTitle: string;
  matches: BracketNodeMatch[];
};

export function formatBracketRoundLabel(value: string | null | undefined): string {
  const title = String(value ?? "").trim();
  const normalized = title.replace(/\s+#\d+$/, "").trim().toLowerCase();
  if (normalized === "round of 16") return "16 Besar";
  if (normalized === "quarterfinal" || normalized === "quarterfinals") return "Perempat Final";
  if (normalized === "semifinal" || normalized === "semifinals") return "Semifinal";
  if (normalized === "final") return "Final";
  const numberedRound = normalized.match(/^round of (\d+)$/);
  if (numberedRound) return `${numberedRound[1]} Besar`;
  if (normalized.startsWith("group ")) return `Grup ${title.slice(6)}`;
  return title;
}

export function groupBracketRounds(matches: BracketNodeMatch[]): BracketRoundColumn[] {
  const byRound = new Map<number, BracketNodeMatch[]>();
  for (const m of matches) {
    const idx = m.bracket_round_index ?? 0;
    const list = byRound.get(idx) ?? [];
    list.push(m);
    byRound.set(idx, list);
  }

  return [...byRound.entries()]
    .sort(([a], [b]) => a - b)
    .map(([roundIndex, list]) => {
      const sorted = [...list].sort((a, b) => (a.bracket_slot_index ?? 0) - (b.bracket_slot_index ?? 0));
      return {
        roundIndex,
        roundTitle: sorted[0]?.round_name ?? `Round ${roundIndex + 1}`,
        matches: sorted,
      };
    });
}

export function buildBracketNodeMatches(
  matches: {
    id: string;
    round_name: string | null;
    match_number: number | null;
    category?: string | null;
    status: string;
    court_id: string | null;
    court_order?: number | null;
    assigned_referee_id?: string | null;
    referee_name_at_start?: string | null;
    referee_label?: string | null;
    scheduled_at?: string | null;
    team_a_name: string;
    team_b_name: string;
    placeholder_a?: string | null;
    placeholder_b?: string | null;
    winner_team: string | null;
    winner_side?: "A" | "B" | null;
    score: MatchScoreState;
    bracket_round_index?: number | null;
    bracket_slot_index?: number | null;
    next_match_id?: string | null;
    next_match_side?: "A" | "B" | null;
  }[],
  courtMap: Map<string, string>,
  refereeMap: Map<string, string> = new Map(),
): BracketNodeMatch[] {
  const bracketItems = matches.filter(
    (m) => typeof m.bracket_round_index === "number" && m.bracket_round_index !== null,
  );

  return bracketItems.map((m) => {
    const isScheduled = m.status === "scheduled";
    let scoreA = "0";
    let scoreB = "0";
    let setsDetail = "0-0";

    if (m.status === "completed") {
      if (m.score.sets.length > 0) {
        scoreA = m.score.sets.map((s) => s.a).join("  ");
        scoreB = m.score.sets.map((s) => s.b).join("  ");
        setsDetail = `Final: ${formatSetsSummary(m.score)}`;
      } else {
        scoreA = (m.winner_side ?? (m.winner_team === m.team_a_name && m.winner_team !== m.team_b_name ? "A" : null)) === "A" ? "W" : "0";
        scoreB = (m.winner_side ?? (m.winner_team === m.team_b_name && m.winner_team !== m.team_a_name ? "B" : null)) === "B" ? "W" : "0";
        setsDetail = m.score.winReason === "walkover" ? "Walkover" : "Final";
      }
    } else if (m.status === "live") {
      const pts = formatPointDisplay(m.score);
      const setsA = [...m.score.sets.map((s) => s.a), m.score.currentSetGames.a];
      const setsB = [...m.score.sets.map((s) => s.b), m.score.currentSetGames.b];
      scoreA = setsA.join("  ");
      scoreB = setsB.join("  ");
      setsDetail = `Live · Poin: ${pts.a} - ${pts.b}`;
    } else if (isScheduled) {
      scoreA = "0";
      scoreB = "0";
      setsDetail = "0-0";
    }

    return {
      id: m.id,
      round_name: m.round_name,
      match_number: m.match_number,
      category: m.category ?? null,
      status: m.status,
      court_label: (m.court_id && courtMap.get(m.court_id)) || "TBD",
      court_id: m.court_id,
      court_order: m.court_order ?? null,
      assigned_referee_id: m.assigned_referee_id ?? null,
      referee_label: m.referee_name_at_start ?? m.referee_label ?? (m.court_id ? refereeMap.get(m.court_id) ?? null : null),
      scheduled_at: m.scheduled_at ?? null,
      team_a_name: m.team_a_name || m.placeholder_a || "BYE",
      team_b_name: m.team_b_name || m.placeholder_b || "BYE",
      winner_team: m.winner_team,
      winner_side: m.score.winner ?? m.winner_side ?? null,
      score_a_display: scoreA,
      score_b_display: scoreB,
      sets_detail: setsDetail,
      bracket_round_index: m.bracket_round_index ?? 0,
      bracket_slot_index: m.bracket_slot_index ?? 0,
      next_match_id: m.next_match_id ?? null,
      next_match_side: m.next_match_side ?? null,
    };
  });
}
