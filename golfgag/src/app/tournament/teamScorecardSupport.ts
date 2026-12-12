export function supportsTeamScorecard(type: string, format: string, scoring: string) {
  return type === "team" && (
    (["stroke_play", "scramble", "four_ball", "foursomes"].includes(format) && (scoring === "gross" || scoring === "net")) ||
    (format === "stableford" && scoring === "stableford") ||
    (format === "stroke_play" && (scoring === "system_36" || scoring === "double_peoria"))
  );
}
