import type { Team } from "@/types";

export type KnockoutFormat = "FINAL_ONLY" | "SEMIS_AND_FINAL";

/** The fields of a match this module needs. Works for admin and public rows. */
export interface KnockoutMatch {
  id: string;
  stage: string;
  status: string;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
  homePenalties?: number | null;
  awayPenalties?: number | null;
  bracketSlot?: number | null;
}

export function seedCount(format: KnockoutFormat): number {
  return format === "FINAL_ONLY" ? 2 : 4;
}

export function isKnockoutMatch(match: { stage: string }): boolean {
  return match.stage !== "GROUP";
}

export function knockoutStageName(stage: string): string {
  switch (stage) {
    case "SEMI_FINAL":
      return "Semi-final";
    case "THIRD_PLACE":
      return "Third place";
    case "FINAL":
      return "Final";
    default:
      return "Group stage";
  }
}

/** Id of the winning team, or null while undecided. */
export function matchWinnerId(match: KnockoutMatch): string | null {
  if (match.status !== "FINISHED") return null;

  if (match.homeScore !== match.awayScore) {
    return match.homeScore > match.awayScore
      ? match.homeTeamId
      : match.awayTeamId;
  }

  if (
    match.homePenalties == null ||
    match.awayPenalties == null ||
    match.homePenalties === match.awayPenalties
  ) {
    return null;
  }

  return match.homePenalties > match.awayPenalties
    ? match.homeTeamId
    : match.awayTeamId;
}

/** "(4-3 pens)" when the match was decided on penalties, otherwise null. */
export function penaltiesText(match: {
  homePenalties?: number | null;
  awayPenalties?: number | null;
}): string | null {
  if (match.homePenalties == null || match.awayPenalties == null) return null;

  return `${match.homePenalties}-${match.awayPenalties} on penalties`;
}

/**
 * Teams that are level on points, goal difference and goals scored and whose
 * order therefore came down to the alphabet. Only ties that touch the places
 * being seeded (or the cut-off) are returned, as groups of team names.
 */
export function findSeedTies(standings: Team[], seeded: number): string[][] {
  const groups: string[][] = [];
  let index = 0;

  while (index < standings.length) {
    let end = index + 1;

    while (
      end < standings.length &&
      standings[end].points === standings[index].points &&
      standings[end].goalDiff === standings[index].goalDiff &&
      standings[end].goalsFor === standings[index].goalsFor
    ) {
      end += 1;
    }

    if (end - index > 1 && index < seeded) {
      groups.push(standings.slice(index, end).map((team) => team.name));
    }

    index = end;
  }

  return groups;
}
