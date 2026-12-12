export function supportsTournamentMatchPlay(type: string, format: string, scoring: string): boolean {
  return (type === "individual" || type === "team") && format === "match_play" && scoring === "match_play";
}
