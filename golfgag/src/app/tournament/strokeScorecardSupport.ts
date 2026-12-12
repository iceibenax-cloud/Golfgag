export function supportsTournamentScorecard(type: string, format: string, scoring: string): boolean {
  return type === "individual" && ((format === "stroke_play" && ["gross", "net", "system_36", "double_peoria"].includes(scoring))
    || (format === "stableford" && scoring === "stableford"));
}

export const tournamentScorecardFormats = "บุคคล: จดสกอร์ในแอปได้ใน Stroke Play (Gross, Net, System 36, Double Peoria) และ Stableford แบบ Gross";
