export type GameHole = { number: number; par: number };
export type GamePlayer = { id: string; name: string };
export type GameScores = Readonly<Record<string, string>>;

export function parseBaht(value: string): number | null {
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(value.trim())) return null;
  const [whole, fractional = ""] = value.trim().split(".");
  return Number(whole) * 100 + Number(fractional.padEnd(2, "0"));
}

export function isTurboHole(number: number) {
  return number === 9 || number === 18;
}

export function dogfightTotals(
  players: readonly GamePlayer[],
  holes: readonly GameHole[],
  scores: GameScores,
  options: { birdieDouble: boolean; turbo: boolean },
) {
  const points = players.map(() => 0);
  let counted = 0;
  if (players.length < 2) return { points, counted };
  for (const hole of holes) {
    const strokes = players.map(({ id }) => {
      const value = scores[`${id}-${hole.number}`] ?? "";
      return /^\d+$/.test(value) ? Number(value) : NaN;
    });
    // A missing score isn't zero and doesn't count as a loss.
    if (!strokes.every((score) => Number.isSafeInteger(score) && score > 0)) continue;
    counted++;
    for (let left = 0; left < strokes.length; left++) {
      for (let right = left + 1; right < strokes.length; right++) {
        if (strokes[left] === strokes[right]) continue;
        const winner = strokes[left] < strokes[right] ? left : right;
        const loser = winner === left ? right : left;
        const delta = strokes[winner] - hole.par;
        // The published GolfMate preset, expressed in points.
        const base = strokes[winner] === 1 ? 50 : delta <= -3 ? 4 : delta === -2 ? 3 : delta === -1 && options.birdieDouble ? 2 : 1;
        const pointsWon = base * (options.turbo && isTurboHole(hole.number) ? 2 : 1);
        points[winner] += pointsWon;
        points[loser] -= pointsWon;
      }
    }
  }
  return { points, counted };
}

export type RankHoleResult = {
  hole: number;
  status: "counted" | "incomplete" | "tie" | "rounding";
  amounts: number[];
};

export function isRankSchedule(amounts: readonly number[]) {
  return amounts.length >= 2
    && amounts.every((x, index) => Number.isSafeInteger(x) && Math.abs(x) <= 999 && (index === 0 || x <= amounts[index - 1]))
    && amounts[0] > 0 && amounts.at(-1)! < 0
    && amounts.reduce((sum, x) => sum + x, 0) === 0;
}

export function rankedHoleAmounts(
  players: readonly GamePlayer[],
  holes: readonly GameHole[],
  scores: GameScores,
  rankAmounts: readonly number[],
  satangPerUnit?: number,
  turbo = false,
): RankHoleResult[] {
  if (rankAmounts.length !== players.length || !isRankSchedule(rankAmounts)) return [];
  const orderedHoles = [...holes].sort((a, b) => a.number - b.number);
  const scoresByHole = orderedHoles.map(({ number }) => players.map(({ id }) => {
    const raw = scores[`${id}-${number}`] ?? "";
    const value = /^\d+$/.test(raw) ? Number(raw) : NaN;
    return Number.isSafeInteger(value) && value > 0 ? value : NaN;
  }));
  type TieStatus = "tie" | "rounding";

  return orderedHoles.map(({ number }, origin) => {
    // A tail playoff inherits its original hole's value, never the later hole's multiplier.
    const multiplier = (satangPerUnit ?? 1) * (turbo && isTurboHole(number) ? 2 : 1);
    const amounts = players.map(() => 0);
    function assign(indices: number[], slots: readonly number[], index: number): TieStatus | null {
      if (slots.every((value) => value === slots[0])) {
        indices.forEach((player) => { amounts[player] = slots[0] * multiplier; });
        return null;
      }
      // Head: split the sum of their original places equally, with no money created.
      if (slots.at(-1)! >= 0) {
        const share = slots.reduce((sum, value) => sum + value, 0) * multiplier / indices.length;
        if (satangPerUnit !== undefined && !Number.isInteger(share)) return "rounding";
        indices.forEach((player) => { amounts[player] = share; });
        return null;
      }
      // No implicit head-versus-tail transfer for a tie spanning both signs.
      if (slots[0] > 0) return "tie";

      // Tail: only the still-tied players play off; all amounts stay on the original hole.
      const next = scoresByHole[index];
      if (!next || indices.some((player) => !Number.isFinite(next[player]))) return "tie";
      const sorted = [...indices].sort((a, b) => next[a] - next[b]);
      return distribute(sorted, slots, index);
    }

    function distribute(sorted: number[], slots: readonly number[], index: number): TieStatus | null {
      const strokes = scoresByHole[index];
      for (let start = 0; start < sorted.length;) {
        let end = start + 1;
        while (end < sorted.length && strokes[sorted[start]] === strokes[sorted[end]]) end++;
        const status = assign(sorted.slice(start, end), slots.slice(start, end), index + 1);
        if (status) return status;
        start = end;
      }
      return null;
    }

    const roundScores = scoresByHole[origin];
    if (roundScores.some((score) => !Number.isFinite(score))) return { hole: number, status: "incomplete", amounts };
    const sorted = players.map((_, player) => player).sort((a, b) => roundScores[a] - roundScores[b]);
    const status = distribute(sorted, rankAmounts, origin);
    return status
      ? { hole: number, status, amounts: amounts.map(() => 0) }
      : { hole: number, status: "counted", amounts };
  });
}

export function parseRankUnit(value: string) {
  return /^[+-]?\d{1,3}$/.test(value.trim()) ? Number(value) : NaN;
}

export function rankCapAllows(rankUnits: readonly number[], satangPerUnit: number, capSatang: number, turboInRound = false) {
  return isRankSchedule(rankUnits)
    && Number.isSafeInteger(satangPerUnit) && satangPerUnit >= 0
    && Number.isSafeInteger(capSatang) && capSatang >= 0
    && Math.abs(rankUnits.at(-1)!) * satangPerUnit * (turboInRound ? 2 : 1) <= capSatang;
}
