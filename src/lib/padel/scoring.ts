export type ScoringMode = "advantage" | "golden_point" | "first_to_points";
export type TeamSide = "A" | "B";
export type WinReason = "normal" | "walkover" | "retirement";

export type SetScore = {
  a: number;
  b: number;
  tieBreak?: { a: number; b: number };
  matchTieBreak?: boolean;
};

export type MatchScoreSnapshot = {
  sets: SetScore[];
  currentSetGames: { a: number; b: number };
  currentGamePoints: { a: number; b: number };
  isTieBreak: boolean;
  isMatchTieBreak?: boolean;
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
  firstServeConfirmed: boolean;
  manualSkipped?: boolean;
  manualPoints?: { a: number; b: number } | null;
  scoringMode: ScoringMode;
  setsToWin: 1 | 2;
  targetGames: number;
  tieBreakAt: number | null;
  tieBreakPoints: number;
  decidingMatchTieBreak: boolean;
  decidingMatchTieBreakPoints: number;
  gamePointTarget: number;
  gamePointWinByTwo: boolean;
  ruleConfigSource?: "tournament";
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
  isMatchTieBreak?: boolean;
  targetGames?: number;
  tieBreakAt?: number | null;
  tieBreakPoints?: number;
  decidingMatchTieBreak?: boolean;
  decidingMatchTieBreakPoints?: number;
  gamePointTarget?: number;
  gamePointWinByTwo?: boolean;
  ruleConfigSource?: "tournament";
  winner?: TeamSide | null;
  winReason?: WinReason | null;
}): MatchScoreState {
  return {
    sets: options?.sets ? options.sets.map((s) => ({ ...s })) : [],
    currentSetGames: options?.currentSetGames ? { ...options.currentSetGames } : { a: 0, b: 0 },
    currentGamePoints: options?.currentGamePoints ? { ...options.currentGamePoints } : { a: 0, b: 0 },
    isTieBreak: options?.isTieBreak ?? false,
    isMatchTieBreak: options?.isMatchTieBreak ?? false,
    serving: options?.serving ?? "A",
    firstServeConfirmed: false,
    scoringMode: options?.scoringMode ?? "golden_point",
    setsToWin: options?.setsToWin ?? 2,
    targetGames: options?.targetGames ?? 6,
    tieBreakAt: options?.tieBreakAt === undefined ? 6 : options.tieBreakAt,
    tieBreakPoints: options?.tieBreakPoints ?? 7,
    decidingMatchTieBreak: options?.decidingMatchTieBreak ?? false,
    decidingMatchTieBreakPoints: options?.decidingMatchTieBreakPoints ?? 10,
    gamePointTarget: options?.gamePointTarget ?? 4,
    gamePointWinByTwo: options?.gamePointWinByTwo ?? true,
    ruleConfigSource: options?.ruleConfigSource,
    winner: options?.winner ?? null,
    winReason: options?.winReason ?? null,
    history: [],
    pointHistory: [],
  };
}

export function normalizeScoreState(value: unknown, rules?: Parameters<typeof createInitialScoreState>[0]): MatchScoreState {
  const defaults = createInitialScoreState(rules);
  if (!value || typeof value !== "object" || Array.isArray(value)) return defaults;
  const saved = value as Partial<MatchScoreState>;
  const hasPersistedRuleSet = typeof saved.targetGames === "number" && saved.tieBreakAt !== undefined;
  const normalized: MatchScoreState = {
    ...defaults,
    ...saved,
    sets: Array.isArray(saved.sets) ? saved.sets : defaults.sets,
    currentSetGames: saved.currentSetGames && typeof saved.currentSetGames === "object" ? saved.currentSetGames : defaults.currentSetGames,
    currentGamePoints: saved.currentGamePoints && typeof saved.currentGamePoints === "object" ? saved.currentGamePoints : defaults.currentGamePoints,
    firstServeConfirmed: saved.firstServeConfirmed === true,
    manualSkipped: saved.manualSkipped === true,
    manualPoints: saved.manualPoints && Number.isInteger(saved.manualPoints.a) && Number.isInteger(saved.manualPoints.b)
      && saved.manualPoints.a >= 0 && saved.manualPoints.b >= 0
      ? { a: saved.manualPoints.a, b: saved.manualPoints.b }
      : null,
    history: Array.isArray(saved.history) ? saved.history : [],
    pointHistory: Array.isArray(saved.pointHistory) ? saved.pointHistory : [],
    scoringMode: rules?.scoringMode ?? (hasPersistedRuleSet && ["advantage", "golden_point", "first_to_points"].includes(saved.scoringMode ?? "") ? saved.scoringMode! : defaults.scoringMode),
    setsToWin: rules?.setsToWin ?? (hasPersistedRuleSet ? (saved.setsToWin === 1 ? 1 : 2) : defaults.setsToWin),
    targetGames: rules?.targetGames ?? (typeof saved.targetGames === "number" ? saved.targetGames : defaults.targetGames),
    tieBreakAt: rules && "tieBreakAt" in rules ? rules.tieBreakAt ?? null : saved.tieBreakAt !== undefined ? saved.tieBreakAt : defaults.tieBreakAt,
    tieBreakPoints: rules?.tieBreakPoints ?? (saved.tieBreakPoints === 10 ? 10 : defaults.tieBreakPoints),
    decidingMatchTieBreak: rules?.decidingMatchTieBreak ?? (typeof saved.decidingMatchTieBreak === "boolean" ? saved.decidingMatchTieBreak : defaults.decidingMatchTieBreak),
    decidingMatchTieBreakPoints: rules?.decidingMatchTieBreakPoints ?? (typeof saved.decidingMatchTieBreakPoints === "number" ? saved.decidingMatchTieBreakPoints : defaults.decidingMatchTieBreakPoints),
    gamePointTarget: rules?.gamePointTarget ?? (typeof saved.gamePointTarget === "number" ? saved.gamePointTarget : defaults.gamePointTarget),
    gamePointWinByTwo: rules?.gamePointWinByTwo ?? (typeof saved.gamePointWinByTwo === "boolean" ? saved.gamePointWinByTwo : defaults.gamePointWinByTwo),
    ruleConfigSource: saved.ruleConfigSource === "tournament" ? "tournament" : rules?.ruleConfigSource,
  };
  const setWinsA = normalized.sets.filter((set) => set.a > set.b).length;
  const setWinsB = normalized.sets.filter((set) => set.b > set.a).length;
  if (normalized.decidingMatchTieBreak && !normalized.winner && setWinsA === 1 && setWinsB === 1) {
    normalized.currentSetGames = { a: 0, b: 0 };
    normalized.currentGamePoints = { a: 0, b: 0 };
    normalized.isTieBreak = true;
    normalized.isMatchTieBreak = true;
  }
  return normalized;
}

function cloneSnapshot(state: MatchScoreSnapshot): MatchScoreSnapshot {
  return {
    sets: state.sets.map((s) => ({
      a: s.a,
      b: s.b,
      ...(s.tieBreak ? { tieBreak: { ...s.tieBreak } } : {}),
      ...(s.matchTieBreak ? { matchTieBreak: true } : {}),
    })),
    currentSetGames: { ...state.currentSetGames },
    currentGamePoints: { ...state.currentGamePoints },
    isTieBreak: state.isTieBreak,
    isMatchTieBreak: state.isMatchTieBreak,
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
  const isMatchTieBreak = state.isMatchTieBreak ?? false;
  const tieBreakPoints = state.tieBreakPoints ?? 7;
  const tieBreakAt = state.tieBreakAt === undefined ? 6 : state.tieBreakAt;
  const targetGames = state.targetGames ?? 6;
  let serving = state.serving;

  if (isTieBreak) {
    pts[sideKey] += 1;
    const totalTbPoints = pts.a + pts.b;
    // In tie-break, serve alternates after the first point, then every 2 points.
    if (totalTbPoints % 2 === 1) {
      serving = serving === "A" ? "B" : "A";
    }
    const targetTieBreakPoints = isMatchTieBreak ? state.decidingMatchTieBreakPoints ?? 10 : tieBreakPoints;
    if (pts[sideKey] >= targetTieBreakPoints && pts[sideKey] - pts[otherKey] >= 2) {
      if (isMatchTieBreak) {
        const matchTieBreakSet = { a: pts.a, b: pts.b, tieBreak: { a: pts.a, b: pts.b }, matchTieBreak: true };
        const sets = [...state.sets, matchTieBreakSet];
        return { ...state, sets, currentSetGames: { a: 0, b: 0 }, currentGamePoints: { a: 0, b: 0 }, isTieBreak: false, isMatchTieBreak: false, serving, winner: side, winReason: "normal", history };
      }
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
        isMatchTieBreak: false,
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
  if (state.scoringMode === "first_to_points") {
    pts[sideKey] += 1;
    gameWon = pts[sideKey] >= (state.gamePointTarget ?? 4)
      && (!state.gamePointWinByTwo || pts[sideKey] - pts[otherKey] >= 2);
  } else if (state.scoringMode === "golden_point") {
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

  // These tournament formats decide the set as soon as one side reaches its
  // game target while ahead. A tie-break is played only when both reach the
  // configured tie-break score (such as 6-6 or 8-8).
  const setWon = games[sideKey] >= targetGames && games[sideKey] > games[otherKey];
  if (setWon) {
    sets.push({ a: games.a, b: games.b });
    const winner = checkMatchWinner(sets, state.setsToWin);
    const setWinsA = sets.filter((set) => set.a > set.b).length;
    const setWinsB = sets.filter((set) => set.b > set.a).length;
    const startsSuperTieBreak = !winner && state.decidingMatchTieBreak && setWinsA === 1 && setWinsB === 1;
    return {
      ...state,
      sets,
      currentSetGames: { a: 0, b: 0 },
      currentGamePoints: { a: 0, b: 0 },
      isTieBreak: startsSuperTieBreak,
      isMatchTieBreak: startsSuperTieBreak,
      serving,
      winner,
      winReason: winner ? "normal" : null,
      history,
    };
  }

  // A category can require a tie-break at a different game target, or no tie-break at all.
  if (tieBreakAt !== null && games.a === tieBreakAt && games.b === tieBreakAt) {
    const decidedSets = checkMatchWinner(sets, state.setsToWin);
    if (state.decidingMatchTieBreak && !decidedSets && sets.filter((set) => set.a > set.b).length === 1 && sets.filter((set) => set.b > set.a).length === 1) {
      isTieBreak = true;
      return { ...state, currentSetGames: { a: 0, b: 0 }, currentGamePoints: { a: 0, b: 0 }, isTieBreak, isMatchTieBreak: true, serving, history };
    }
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
    if (state.scoringMode === "first_to_points") {
      pointsA = String(state.currentGamePoints.a + (wonGame && side === "A" ? 1 : 0));
      pointsB = String(state.currentGamePoints.b + (wonGame && side === "B" ? 1 : 0));
    } else {
      pointsA = wonGame && side === "A" ? pointLabel(state.currentGamePoints.a) : pointLabel(pointA);
      pointsB = wonGame && side === "B" ? pointLabel(state.currentGamePoints.b) : pointLabel(pointB);
    }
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

/** Decide an early finish by sets, games, then points won; return null on a tie. */
export function determinePointsLeader(state: MatchScoreState): TeamSide | null {
  const totals = { a: { sets: 0, games: 0, points: 0 }, b: { sets: 0, games: 0, points: 0 } };
  for (const set of state.sets) {
    totals.a.games += set.a;
    totals.b.games += set.b;
    if (set.a > set.b) totals.a.sets += 1;
    if (set.b > set.a) totals.b.sets += 1;
  }
  totals.a.games += state.currentSetGames.a;
  totals.b.games += state.currentSetGames.b;
  for (const point of state.pointHistory ?? []) {
    totals[point.pointWinner === "A" ? "a" : "b"].points += 1;
  }
  const compare = (key: keyof typeof totals.a) => totals.a[key] - totals.b[key];
  return compare("sets") > 0 ? "A"
    : compare("sets") < 0 ? "B"
      : compare("games") > 0 ? "A"
        : compare("games") < 0 ? "B"
          : compare("points") > 0 ? "A"
            : compare("points") < 0 ? "B"
              : state.currentGamePoints.a > state.currentGamePoints.b ? "A"
                : state.currentGamePoints.b > state.currentGamePoints.a ? "B" : null;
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
  if (state.scoringMode === "first_to_points") {
    const isTargetPoint = Math.max(a, b) >= (state.gamePointTarget ?? 4)
      && Math.abs(a - b) === 1;
    return {
      a: String(a),
      b: String(b),
      label: isTargetPoint ? `Game point · first to ${state.gamePointTarget}${state.gamePointWinByTwo ? ", win by 2" : ""}` : `First to ${state.gamePointTarget}`,
    };
  }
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
    s.matchTieBreak ? `${s.a}-${s.b} (Super TB)` : s.tieBreak ? `${s.a}-${s.b}(${Math.min(s.tieBreak.a, s.tieBreak.b)})` : `${s.a}-${s.b}`,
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
  smallPointsWon: number;
  smallPointsLost: number;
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
  const rowsByName = new Map<string, StandingRow[]>();
  for (const team of teams) {
    const row: StandingRow = {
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
      smallPointsWon: 0,
      smallPointsLost: 0,
      points: 0,
    };
    map.set(team.id, row);
    rowsByName.set(team.team_name, [...(rowsByName.get(team.team_name) ?? []), row]);
  }

  const headToHead = new Map<string, string>();

  for (const match of matches) {
    if (match.status !== "completed" || !match.winner_team) continue;
    const teamA = (match.team_a_id ? map.get(match.team_a_id) : undefined)
      ?? (match.team_a_name && rowsByName.get(match.team_a_name)?.length === 1 ? rowsByName.get(match.team_a_name)?.[0] : undefined);
    const teamB = (match.team_b_id ? map.get(match.team_b_id) : undefined)
      ?? (match.team_b_name && rowsByName.get(match.team_b_name)?.length === 1 ? rowsByName.get(match.team_b_name)?.[0] : undefined);
    if (!teamA && !teamB) continue;

    if (teamA) teamA.played += 1;
    if (teamB) teamB.played += 1;

    const winnerSide = match.score?.winner
      ?? (match.winner_team === teamA?.teamName && match.winner_team !== teamB?.teamName ? "A"
        : match.winner_team === teamB?.teamName && match.winner_team !== teamA?.teamName ? "B" : null);
    if (teamA && winnerSide === "A") {
      teamA.won += 1;
      teamA.points += 3;
      if (teamB) {
        teamB.lost += 1;
        headToHead.set(`${teamA.teamId}:${teamB.teamId}`, teamA.teamId);
        headToHead.set(`${teamB.teamId}:${teamA.teamId}`, teamA.teamId);
      }
    } else if (teamB && winnerSide === "B") {
      teamB.won += 1;
      teamB.points += 3;
      if (teamA) {
        teamA.lost += 1;
        headToHead.set(`${teamA.teamId}:${teamB.teamId}`, teamB.teamId);
        headToHead.set(`${teamB.teamId}:${teamA.teamId}`, teamB.teamId);
      }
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
      if (match.score.manualPoints) {
        if (teamA) {
          teamA.smallPointsWon += match.score.manualPoints.a;
          teamA.smallPointsLost += match.score.manualPoints.b;
        }
        if (teamB) {
          teamB.smallPointsWon += match.score.manualPoints.b;
          teamB.smallPointsLost += match.score.manualPoints.a;
        }
      } else {
        for (const point of match.score.pointHistory ?? []) {
          if (teamA) {
            if (point.pointWinner === "A") teamA.smallPointsWon += 1;
            else teamA.smallPointsLost += 1;
          }
          if (teamB) {
            if (point.pointWinner === "B") teamB.smallPointsWon += 1;
            else teamB.smallPointsLost += 1;
          }
        }
      }
    }
  }

  const rows = [...map.values()];
  const winRate = (row: StandingRow) => row.played > 0 ? row.won / row.played : 0;
  const ranked = [...rows].sort((a, b) => winRate(b) - winRate(a));
  const output: StandingRow[] = [];
  for (let index = 0; index < ranked.length;) {
    const rate = winRate(ranked[index]);
    const tied = ranked.slice(index).filter((row) => winRate(row) === rate);
    let ordered = tied;
    if (tied.length === 2) {
      const [first, second] = tied;
      const directWinner = headToHead.get(`${first.teamId}:${second.teamId}`);
      if (directWinner) ordered = directWinner === first.teamId ? tied : [second, first];
    } else if (tied.length > 2) {
      ordered = [...tied].sort((a, b) => {
        const gamesA = a.gamesWon - a.gamesLost;
        const gamesB = b.gamesWon - b.gamesLost;
        if (gamesA !== gamesB) return gamesB - gamesA;
        const pointsA = a.smallPointsWon - a.smallPointsLost;
        const pointsB = b.smallPointsWon - b.smallPointsLost;
        if (pointsA !== pointsB) return pointsB - pointsA;
        return a.teamName.localeCompare(b.teamName);
      });
    }
    output.push(...ordered);
    index += tied.length;
  }
  return output;
}
