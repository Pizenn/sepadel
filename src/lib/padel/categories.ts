import { normalizeScoreState, type MatchScoreState, type ScoringMode } from "@/lib/padel/scoring";

export const TOURNAMENT_CATEGORIES = [
  { id: "lower_bronze_mens", label: "Lower Bronze Men's", teams: 32, groups: 8, teamsPerGroup: 4, qualifiersPerGroup: 2 },
  { id: "lower_bronze_womens", label: "Lower Bronze Women's", teams: 24, groups: 8, teamsPerGroup: 3, qualifiersPerGroup: 2 },
  { id: "mixta_mens", label: "Mixta Men's (Silver x Bronze Men's)", teams: 16, groups: 4, teamsPerGroup: 4, qualifiersPerGroup: 2 },
  { id: "mixta_womens", label: "Mixta Women's (Silver x Bronze Women's)", teams: 12, groups: 4, teamsPerGroup: 3, qualifiersPerGroup: 2 },
] as const;

export type SepadelCategoryId = typeof TOURNAMENT_CATEGORIES[number]["id"];
export type MatchStage = "group" | "round_of_16" | "quarterfinal" | "semifinal" | "final" | "third_place";

export function categoryLabel(category: string | null | undefined) {
  return TOURNAMENT_CATEGORIES.find((item) => item.id === category)?.label ?? category ?? "Tanpa kategori";
}

export type CategoryScoringRules = {
  scoringMode: ScoringMode;
  setsToWin: 1 | 2;
  targetGames: number;
  tieBreakAt: number | null;
  tieBreakPoints: number;
  decidingMatchTieBreak: boolean;
  decidingMatchTieBreakPoints: number;
  gamePointTarget: number;
  gamePointWinByTwo: boolean;
};

export type ScoringRuleSettings = CategoryScoringRules;

export function isScoringRulesTableUnavailable(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { code?: unknown; message?: unknown };
  const code = String(record.code ?? "");
  const message = String(record.message ?? "").toLowerCase();
  return code === "PGRST205" || code === "42P01"
    || (message.includes("tournament_scoring_rules") && (message.includes("could not find") || message.includes("does not exist") || message.includes("schema cache")));
}

export type MatchRuleConfig = CategoryScoringRules & {
  division: string | null;
  stage: MatchStage;
  stageLabel: string;
  totalSets: 1 | 3;
  gamesToWinSet: number;
  hasTieBreak: boolean;
  tieBreakTriggerAt: number | null;
  tieBreakTargetPoints: number;
  hasSuperTieBreakSet3: boolean;
  superTieBreakTargetPoints: number;
  ruleLabel: string;
};

export function matchStageFromRound(round: string | null | undefined): MatchStage {
  const value = (round ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (/third place|juara\s*3|perebutan juara 3/.test(value)) return "third_place";
  if (/round of 16|16 besar/.test(value)) return "round_of_16";
  if (/quarter.?final|8 besar|perempat final/.test(value)) return "quarterfinal";
  if (/semi.?final/.test(value)) return "semifinal";
  if (/^final(?:\s|$|#)/.test(value) || /\bbabak final\b/.test(value)) return "final";
  return "group";
}

export function matchStageLabel(stage: MatchStage): string {
  switch (stage) {
    case "group": return "Babak Grup";
    case "round_of_16": return "16 Besar";
    case "quarterfinal": return "8 Besar (Perempat Final)";
    case "semifinal": return "Semi Final";
    case "third_place": return "Juara 3";
    case "final": return "Final";
  }
}

export function getMatchRuleConfig(category: string | null | undefined, stage: MatchStage | string): MatchRuleConfig {
  const canonicalStage = typeof stage === "string" && ["group", "round_of_16", "quarterfinal", "semifinal", "final", "third_place"].includes(stage)
    ? stage as MatchStage
    : matchStageFromRound(stage);
  const categoryKey = (category ?? "").toLowerCase().replace(/['’]/g, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  const lowerBronze = categoryKey.includes("lower bronze") && (categoryKey.includes("men") || categoryKey.includes("women"));
  const mixtaMens = categoryKey === "mixta mens" || categoryKey.includes("mixta men") || categoryKey.includes("mixta mens");
  const mixtaWomens = categoryKey === "mixta womens" || categoryKey.includes("mixta women");
  const rules: CategoryScoringRules = {
    scoringMode: "golden_point",
    setsToWin: 1,
    targetGames: 6,
    tieBreakAt: null,
    tieBreakPoints: 7,
    decidingMatchTieBreak: false,
    decidingMatchTieBreakPoints: 10,
    gamePointTarget: 4,
    gamePointWinByTwo: true,
  };

  if (lowerBronze) {
    rules.targetGames = canonicalStage === "group" || canonicalStage === "third_place"
      ? 4
      : canonicalStage === "round_of_16" || canonicalStage === "quarterfinal"
        ? 5
        : 6;
    rules.tieBreakAt = canonicalStage === "round_of_16" || canonicalStage === "quarterfinal"
      ? 4
      : canonicalStage === "final" || canonicalStage === "semifinal" ? 6 : null;
  } else if (mixtaMens || mixtaWomens) {
    if (canonicalStage === "final" && mixtaMens) {
      rules.setsToWin = 2;
      rules.decidingMatchTieBreak = true;
      rules.tieBreakAt = 6;
    } else if (canonicalStage === "final" && mixtaWomens) {
      rules.targetGames = 8;
      rules.tieBreakAt = 8;
    } else {
      rules.targetGames = 6;
      rules.tieBreakAt = canonicalStage === "semifinal" ? 6 : null;
    }
  }

  const totalSets: 1 | 3 = rules.setsToWin === 2 ? 3 : 1;
  const ruleLabel = rules.decidingMatchTieBreak
    ? `Best of 3 Sets · Set 3 Super TB ${rules.decidingMatchTieBreakPoints}`
    : rules.tieBreakAt !== null
      ? `First to ${rules.targetGames} Games · TB 7 at ${rules.tieBreakAt}-${rules.tieBreakAt}`
      : `First to ${rules.targetGames} Games · No Tie-Break`;
  return {
    ...rules,
    division: category ?? null,
    stage: canonicalStage,
    stageLabel: matchStageLabel(canonicalStage),
    totalSets,
    gamesToWinSet: rules.targetGames,
    hasTieBreak: rules.tieBreakAt !== null,
    tieBreakTriggerAt: rules.tieBreakAt,
    tieBreakTargetPoints: 7,
    hasSuperTieBreakSet3: rules.decidingMatchTieBreak,
    superTieBreakTargetPoints: rules.decidingMatchTieBreakPoints,
    ruleLabel,
  };
}

export function applyScoringRuleOverrides(
  category: string | null | undefined,
  stage: MatchStage | string,
  value: unknown,
): MatchRuleConfig {
  const base = getMatchRuleConfig(category, stage);
  if (!value || typeof value !== "object" || Array.isArray(value)) return base;
  const input = value as Record<string, unknown>;
  const numberInRange = (candidate: unknown, fallback: number, min: number, max: number) =>
    typeof candidate === "number" && Number.isInteger(candidate) && candidate >= min && candidate <= max ? candidate : fallback;
  const scoringMode: ScoringMode = input.scoringMode === "advantage" || input.scoringMode === "golden_point" || input.scoringMode === "first_to_points" ? input.scoringMode : base.scoringMode;
  const setsToWin: 1 | 2 = input.setsToWin === 1 || input.setsToWin === 2 ? input.setsToWin : base.setsToWin;
  const targetGames = numberInRange(input.targetGames, base.targetGames, 1, 20);
  const tieBreakAt = input.tieBreakAt === null ? null : numberInRange(input.tieBreakAt, base.tieBreakAt ?? targetGames, 1, 20);
  const tieBreakPoints = numberInRange(input.tieBreakPoints, base.tieBreakPoints, 1, 50);
  const decidingMatchTieBreak = typeof input.decidingMatchTieBreak === "boolean" ? input.decidingMatchTieBreak : base.decidingMatchTieBreak;
  const decidingMatchTieBreakPoints = numberInRange(input.decidingMatchTieBreakPoints, base.decidingMatchTieBreakPoints, 1, 100);
  const gamePointTarget = numberInRange(input.gamePointTarget, base.gamePointTarget, 1, 50);
  const gamePointWinByTwo = typeof input.gamePointWinByTwo === "boolean" ? input.gamePointWinByTwo : base.gamePointWinByTwo;
  const rules: CategoryScoringRules = { scoringMode, setsToWin, targetGames, tieBreakAt, tieBreakPoints, decidingMatchTieBreak, decidingMatchTieBreakPoints, gamePointTarget, gamePointWinByTwo };
  const ruleLabel = decidingMatchTieBreak
    ? `Best of 3 Sets · Set 3 Super TB ${decidingMatchTieBreakPoints}`
    : `${setsToWin === 2 ? "Best of 3 Sets" : "1 Set"} · First to ${targetGames} Games · ${tieBreakAt === null ? "No Tie-Break" : `TB ${tieBreakPoints} at ${tieBreakAt}-${tieBreakAt}`} · ${scoringMode === "first_to_points" ? `First to ${gamePointTarget} points${gamePointWinByTwo ? ", win by 2" : ""}` : scoringMode === "golden_point" ? "Golden Point" : "Advantage"}`;
  return {
    ...base,
    ...rules,
    totalSets: setsToWin === 2 ? 3 : 1,
    gamesToWinSet: targetGames,
    hasTieBreak: tieBreakAt !== null,
    tieBreakTriggerAt: tieBreakAt,
    tieBreakTargetPoints: tieBreakPoints,
    hasSuperTieBreakSet3: decidingMatchTieBreak,
    superTieBreakTargetPoints: decidingMatchTieBreakPoints,
    ruleLabel,
  };
}

export function getMatchRuleConfigForScore(value: unknown, category: string | null | undefined, round: string | null | undefined) {
  if (value && typeof value === "object" && !Array.isArray(value)
    && (value as Record<string, unknown>).ruleConfigSource === "tournament") {
    return applyScoringRuleOverrides(category, matchStageFromRound(round), value);
  }
  return getMatchRuleConfig(category, matchStageFromRound(round));
}

export function normalizeMatchScoreState(value: unknown, category: string | null | undefined, round: string | null | undefined): MatchScoreState {
  return normalizeScoreState(value, getMatchRuleConfigForScore(value, category, round));
}

export function getCategoryScoringRules(category: string | null | undefined, stage: MatchStage): CategoryScoringRules {
  const { scoringMode, setsToWin, targetGames, tieBreakAt, tieBreakPoints, decidingMatchTieBreak, decidingMatchTieBreakPoints, gamePointTarget, gamePointWinByTwo } = getMatchRuleConfig(category, stage);
  return { scoringMode, setsToWin, targetGames, tieBreakAt, tieBreakPoints, decidingMatchTieBreak, decidingMatchTieBreakPoints, gamePointTarget, gamePointWinByTwo };
}

export function groupNames(count: number) {
  return Array.from({ length: count }, (_, index) => String.fromCharCode(65 + index));
}
