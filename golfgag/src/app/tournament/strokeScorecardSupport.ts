export function supportsTournamentScorecard(type: string, format: string, scoring: string): boolean {
  return type === "individual" && format === "stroke_play" && (scoring === "gross" || scoring === "net");
}

export const tournamentScorecardFormats = "จดสกอร์ในแอปได้เฉพาะ บุคคล → Stroke Play → Gross Score หรือ Net Score";
