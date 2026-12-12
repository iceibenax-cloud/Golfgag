export function supportsTournamentScorecard(type: string, format: string, scoring: string): boolean {
  return type === "individual" && format === "stroke_play" && (scoring === "gross" || scoring === "net" || scoring === "system_36");
}

export const tournamentScorecardFormats = "จดสกอร์ในแอปได้เฉพาะ บุคคล → Stroke Play → Gross Score, Net Score หรือ System 36";
