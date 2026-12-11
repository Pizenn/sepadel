export type ScoringMode = "advantage" | "golden_point";
export type TeamSide = "A" | "B";
export type WinReason = "normal" | "walkover" | "retirement";

export type SetScore = {
  a: number;
  b: number;
  tieBreak?: { a: number; b: number };
};

export type MatchScoreSnapshot = {
  sets: SetScore[];
  currentSetGames: { a: number; b: number };
  currentGamePoints: { a: number; b: number };
  isTieBreak: boolean;
  serving: TeamSide;
  winner: TeamSide | null;
  winReason: WinReason | null;
  pointHistoryLength?: number;
  pointHistory?: PointHistoryEntry[];
};

export type PointHistoryEntry = {
  setNumber: number;
  gamesA: number;
  gamesB: number;
  pointsA: string;
  pointsB: string;
  pointWinner: TeamSide;
  tieBreak: boolean;
};

export type MatchScoreState = MatchScoreSnapshot & {
  scoringMode: ScoringMode;
  setsToWin: 1 | 2;
  history: MatchScoreSnapshot[];
  pointHistory: PointHistoryEntry[];
};

const POINT_LABELS = ["0", "15", "30", "40"] as const;

export function createInitialScoreState(options?: {
  scoringMode?: ScoringMode;
  setsToWin?: 1 | 2;
  serving?: TeamSide;
  sets?: SetScore[];
  currentSetGames?: { a: number; b: number };
  currentGamePoints?: { a: number; b: number };
  isTieBreak?: boolean;
  winner?: TeamSide | null;
  winReason?: WinReason | null;
}): MatchScoreState {
  return {
    sets: options?.sets ? options.sets.map((s) => ({ ...s })) : [],
    currentSetGames: options?.currentSetGames ? { ...options.currentSetGames } : { a: 0, b: 0 },
    currentGamePoints: options?.currentGamePoints ? { ...options.currentGamePoints } : { a: 0, b: 0 },
    isTieBreak: options?.isTieBreak ?? false,
    serving: options?.serving ?? "A",
    scoringMode: options?.scoringMode ?? "golden_point",
    setsToWin: options?.setsToWin ?? 2,
    winner: options?.winner ?? null,
    winReason: options?.winReason ?? null,
    history: [],
    pointHistory: [],
  };
}

function cloneSnapshot(state: MatchScoreSnapshot): MatchScoreSnapshot {
  return {
    sets: state.sets.map((s) => ({
      a: s.a,
      b: s.b,
      ...(s.tieBreak ? { tieBreak: { ...s.tieBreak } } : {}),
    })),
    currentSetGames: { ...state.currentSetGames },
    currentGamePoints: { ...state.currentGamePoints },
    isTieBreak: state.isTieBreak,
    serving: state.serving,
    winner: state.winner,
    winReason: state.winReason,
    pointHistoryLength: state.pointHistory?.length ?? 0,
  };
}

function checkMatchWinner(sets: SetScore[], setsToWin: 1 | 2): TeamSide | null {
  let wonA = 0;
  let wonB = 0;
  for (const s of sets) {
    if (s.a > s.b) wonA += 1;
    else if (s.b > s.a) wonB += 1;
  }
  if (wonA >= setsToWin) return "A";
  if (wonB >= setsToWin) return "B";
  return null;
}

function applyAwardPoint(state: MatchScoreState, side: TeamSide): MatchScoreState {
  if (state.winner) return state;

  const history = [...state.history.slice(-49), cloneSnapshot(state)];
  const other: TeamSide = side === "A" ? "B" : "A";
  const sideKey = side === "A" ? "a" : "b";
  const otherKey = other === "A" ? "a" : "b";

  const pts = { ...state.currentGamePoints };
  const games = { ...state.currentSetGames };
  const sets = state.sets.map((s) => ({ ...s }));
  let isTieBreak = state.isTieBreak;
  let serving = state.serving;

  if (isTieBreak) {
    pts[sideKey] += 1;
    const totalTbPoints = pts.a + pts.b;
    // In tie-break, serve alternates after the first point, then every 2 points.
    if (totalTbPoints % 2 === 1) {
      serving = serving === "A" ? "B" : "A";
    }
    if (pts[sideKey] >= 7 && pts[sideKey] - pts[otherKey] >= 2) {
      games[sideKey] += 1;
      sets.push({
        a: games.a,
        b: games.b,
        tieBreak: { a: pts.a, b: pts.b },
      });
      const winner = checkMatchWinner(sets, state.setsToWin);
      return {
        ...state,
        sets,
        currentSetGames: { a: 0, b: 0 },
        currentGamePoints: { a: 0, b: 0 },
        isTieBreak: false,
        serving: serving === "A" ? "B" : "A",
        winner,
        winReason: winner ? "normal" : null,
        history,
      };
    }
    return {
      ...state,
      currentGamePoints: pts,
      serving,
      history,
    };
  }

  // Standard Padel Game Scoring
  let gameWon = false;
  if (state.scoringMode === "golden_point") {
    if (pts[sideKey] >= 3) {
      gameWon = true;
    } else {
      pts[sideKey] += 1;
    }
  } else {
    // Advantage mode
    if (pts[sideKey] === 3 && pts[otherKey] === 3) {
      pts[sideKey] = 4; // Advantage
    } else if (pts[sideKey] === 3 && pts[otherKey] === 4) {
      pts[otherKey] = 3; // Back to Deuce
    } else if (pts[sideKey] >= 3) {
      gameWon = true;
    } else {
      pts[sideKey] += 1;
    }
  }

  if (!gameWon) {
    return {
      ...state,
      currentGamePoints: pts,
      history,
    };
  }

  // Game won -> increment set games
  games[sideKey] += 1;
  pts.a = 0;
  pts.b = 0;
  serving = serving === "A" ? "B" : "A";

  // Check if set is won (6+ games with 2-game lead, or 7-5)
  if (games[sideKey] >= 6 && games[sideKey] - games[otherKey] >= 2) {
    sets.push({ a: games.a, b: games.b });
    const winner = checkMatchWinner(sets, state.setsToWin);
    return {
      ...state,
      sets,
      currentSetGames: { a: 0, b: 0 },
      currentGamePoints: { a: 0, b: 0 },
      isTieBreak: false,
      serving,
      winner,
      winReason: winner ? "normal" : null,
      history,
    };
  }

  // Check for 6-6 tie-break
  if (games.a === 6 && games.b === 6) {
    isTieBreak = true;
  }

  return {
    ...state,
    sets,
    currentSetGames: games,
    currentGamePoints: { a: 0, b: 0 },
    isTieBreak,
    serving,
    history,
  };
}

function pointLabel(value: number): string {
  if (value >= 4) return "AD";
  return POINT_LABELS[value] ?? "40";
}

export function awardPoint(state: MatchScoreState, side: TeamSide): MatchScoreState {
  if (state.winner) return state;
  const next = applyAwardPoint(state, side);
  const sideKey = side === "A" ? "a" : "b";
  const pointHistory: PointHistoryEntry[] = state.pointHistory ?? [];
  const wonGame = next.currentSetGames[sideKey] > state.currentSetGames[sideKey];
  let pointsA: string;
  let pointsB: string;

  if (state.isTieBreak) {
    pointsA = String(state.currentGamePoints.a + (side === "A" ? 1 : 0));
    pointsB = String(state.currentGamePoints.b + (side === "B" ? 1 : 0));
  } else {
    const pointA = state.currentGamePoints.a + (side === "A" && !wonGame ? 1 : 0);
    const pointB = state.currentGamePoints.b + (side === "B" && !wonGame ? 1 : 0);
    pointsA = wonGame && side === "A" ? pointLabel(state.currentGamePoints.a) : pointLabel(pointA);
    pointsB = wonGame && side === "B" ? pointLabel(state.currentGamePoints.b) : pointLabel(pointB);
  }

  return {
    ...next,
    pointHistory: [...pointHistory, {
      setNumber: state.sets.length + 1,
      gamesA: state.currentSetGames.a,
      gamesB: state.currentSetGames.b,
      pointsA,
      pointsB,
      pointWinner: side,
      tieBreak: state.isTieBreak,
    }],
  };
}

export function undoLastPoint(state: MatchScoreState): MatchScoreState {
  if (state.history.length === 0) return state;
  const previous = state.history[state.history.length - 1];
  return {
    ...state,
    ...cloneSnapshot(previous),
    history: state.history.slice(0, -1),
    pointHistory: (state.pointHistory ?? []).slice(0, previous.pointHistoryLength ?? Math.max(0, (state.pointHistory ?? []).length - 1)),
  };
}

export function setWalkoverOrRetirement(
  state: MatchScoreState,
  winner: TeamSide,
  reason: "walkover" | "retirement",
): MatchScoreState {
  const history = [...state.history.slice(-49), cloneSnapshot(state)];
  return {
    ...state,
    winner,
    winReason: reason,
    history,
  };
}

export function formatPointDisplay(state: MatchScoreState): { a: string; b: string; label: string } {
  if (state.winner) {
    return {
      a: state.winner === "A" ? "WIN" : "—",
      b: state.winner === "B" ? "WIN" : "—",
      label: state.winReason === "walkover" ? "Walkover" : state.winReason === "retirement" ? "Retired" : "Final",
    };
  }
  if (state.isTieBreak) {
    return {
      a: String(state.currentGamePoints.a),
      b: String(state.currentGamePoints.b),
      label: "Tie-Break",
    };
  }
  const a = state.currentGamePoints.a;
  const b = state.currentGamePoints.b;
  const labelA = a >= 4 ? "AD" : POINT_LABELS[a] ?? "40";
  const labelB = b >= 4 ? "AD" : POINT_LABELS[b] ?? "40";
  let label = "In Play";
  if (a === 3 && b === 3) {
    label = state.scoringMode === "golden_point" ? "Golden Point" : "Deuce";
  } else if (a === 4 || b === 4) {
    label = "Advantage";
  }
  return { a: labelA, b: labelB, label };
}

export function formatSetsSummary(state: MatchScoreState): string {
  const parts = state.sets.map((s) =>
    s.tieBreak ? `${s.a}-${s.b}(${Math.min(s.tieBreak.a, s.tieBreak.b)})` : `${s.a}-${s.b}`,
  );
  if (!state.winner && (state.currentSetGames.a > 0 || state.currentSetGames.b > 0 || state.sets.length === 0)) {
    parts.push(`${state.currentSetGames.a}-${state.currentSetGames.b}`);
  }
  return parts.join(" · ") || "0-0";
}

export type StandingRow = {
  teamId: string;
  teamName: string;
  category: string | null;
  played: number;
  won: number;
  lost: number;
  setsWon: number;
  setsLost: number;
  gamesWon: number;
  gamesLost: number;
  points: number;
};

export function calculateStandings(
  teams: { id: string; team_name: string; category: string | null }[],
  matches: {
    status: string;
    team_a_id?: string | null;
    team_b_id?: string | null;
    team_a_name?: string | null;
    team_b_name?: string | null;
    winner_team: string | null;
    score?: MatchScoreState | null;
  }[],
): StandingRow[] {
  const map = new Map<string, StandingRow>();
  for (const team of teams) {
    map.set(team.team_name, {
      teamId: team.id,
      teamName: team.team_name,
      category: team.category,
      played: 0,
      won: 0,
      lost: 0,
      setsWon: 0,
      setsLost: 0,
      gamesWon: 0,
      gamesLost: 0,
      points: 0,
    });
  }

  for (const match of matches) {
    if (match.status !== "completed" || !match.winner_team) continue;
    const teamA = match.team_a_name ? map.get(match.team_a_name) : undefined;
    const teamB = match.team_b_name ? map.get(match.team_b_name) : undefined;
    if (!teamA && !teamB) continue;

    if (teamA) teamA.played += 1;
    if (teamB) teamB.played += 1;

    if (teamA && match.winner_team === teamA.teamName) {
      teamA.won += 1;
      teamA.points += 3;
      if (teamB) teamB.lost += 1;
    } else if (teamB && match.winner_team === teamB.teamName) {
      teamB.won += 1;
      teamB.points += 3;
      if (teamA) teamA.lost += 1;
    }

    if (match.score) {
      for (const s of match.score.sets) {
        if (teamA) {
          teamA.gamesWon += s.a;
          teamA.gamesLost += s.b;
          if (s.a > s.b) teamA.setsWon += 1;
          else if (s.b > s.a) teamA.setsLost += 1;
        }
        if (teamB) {
          teamB.gamesWon += s.b;
          teamB.gamesLost += s.a;
          if (s.b > s.a) teamB.setsWon += 1;
          else if (s.a > s.b) teamB.setsLost += 1;
        }
      }
    }
  }

  return [...map.values()].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    const setDiffA = a.setsWon - a.setsLost;
    const setDiffB = b.setsWon - b.setsLost;
    if (setDiffB !== setDiffA) return setDiffB - setDiffA;
    const gameDiffA = a.gamesWon - a.gamesLost;
    const gameDiffB = b.gamesWon - b.gamesLost;
    if (gameDiffB !== gameDiffA) return gameDiffB - gameDiffA;
    return a.teamName.localeCompare(b.teamName);
  });
}
