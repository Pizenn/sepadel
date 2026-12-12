import type { ScoringMode } from "@/lib/padel/scoring";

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

export function matchStageFromRound(round: string | null | undefined): MatchStage {
  const value = (round ?? "").toLowerCase().replaceAll(" ", "_");
  if (value.includes("third") || value.includes("juara_3")) return "third_place";
  if (value.includes("final") && !value.includes("semi")) return "final";
  if (value.includes("semi")) return "semifinal";
  if (value.includes("quarter") || value.includes("8_besar")) return "quarterfinal";
  if (value.includes("round_of_16") || value.includes("16_besar")) return "round_of_16";
  return "group";
}

export type CategoryScoringRules = {
  scoringMode: ScoringMode;
  setsToWin: 1 | 2;
  targetGames: number;
  tieBreakAt: number | null;
  tieBreakPoints: 7 | 10;
  decidingMatchTieBreak: boolean;
};

export function getCategoryScoringRules(category: string | null | undefined, stage: MatchStage): CategoryScoringRules {
  const lowerBronze = category === "lower_bronze_mens" || category === "lower_bronze_womens";
  const rules: CategoryScoringRules = {
    scoringMode: "golden_point",
    setsToWin: 1,
    targetGames: 6,
    tieBreakAt: null,
    tieBreakPoints: 7,
    decidingMatchTieBreak: false,
  };

  if (lowerBronze) {
    rules.targetGames = stage === "group" || stage === "round_of_16" || stage === "quarterfinal" || stage === "third_place" ? 4 : stage === "semifinal" ? 5 : 6;
    rules.tieBreakAt = stage === "final" ? 6 : null;
    return rules;
  }

  if (category === "mixta_mens" || category === "mixta_womens") {
    if (stage === "final" && category === "mixta_mens") {
      rules.setsToWin = 2;
      rules.decidingMatchTieBreak = true;
      rules.tieBreakAt = 6;
      // Regular sets still use a 7-point tie-break; the deciding match
      // tie-break is handled as 10 points by the scoring engine.
      rules.tieBreakPoints = 7;
      return rules;
    }
    if (stage === "final" && category === "mixta_womens") {
      rules.targetGames = 8;
      rules.tieBreakAt = 8;
      return rules;
    }
    rules.targetGames = 6;
    rules.tieBreakAt = stage === "semifinal" ? 6 : null;
  }
  return rules;
}

export function groupNames(count: number) {
  return Array.from({ length: count }, (_, index) => String.fromCharCode(65 + index));
}
