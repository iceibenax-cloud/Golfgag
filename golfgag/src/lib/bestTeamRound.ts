import type { GameHole, GameScores } from "./roundGameTotals";

export const BEST_PAYOUTS = [
  { label: "1 : 0 : −1", halves: [2, 0, -2] },
  { label: "2 : −1 : −1", halves: [4, -2, -2] },
  { label: "2 : −0.5 : −1.5", halves: [4, -1, -3] },
] as const;

export type Best = 1 | 2 | 3;
export type BestTeam = 0 | 1 | 2;
export type BestPayout = 0 | 1 | 2;

type Row = {
  hole: number;
  status: "incomplete" | "void" | "settled";
  points: number[];
  units: number[];
  satang: number[] | null;
};

function winPoints(strokes: number, par: number) {
  if (strokes === 1) return 10;
  if (strokes === par - 2) return 3;
  if (strokes === par - 1) return 2;
  return 1;
}

function roundTransfers(quarters: number[], rate: number) {
  const amounts = quarters.map((q) => Math.trunc(q * rate / 4));
  const sum = amounts.reduce((a,b) => a+b, 0);
  if (sum) {
    // A two-way tie stays equal even when a share is not a whole satang.
    const target = new Set(quarters).size === 2
      ? quarters.findIndex((q) => quarters.filter((x) => q === x).length === 1)
      : quarters.map((q, i) => ({ q, i })).filter(({ q }) => Math.sign(q) === -Math.sign(sum))
        .sort((a,b) => Math.abs(b.q * rate % 4) - Math.abs(a.q * rate % 4))[0].i;
    amounts[target] -= sum;
  }
  return amounts.map((n) => n || 0);
}

export function settleBestTeamRound(
  teams: ReadonlyArray<readonly string[]>,
  holes: readonly GameHole[],
  scores: GameScores,
  { best, payout, unitSatang }: { best: Best; payout: BestPayout; unitSatang: number | null },
): Row[] {
  const ids = teams.flat();
  const n = teams.length;
  const schedule: readonly number[] | undefined = n === 2 ? [2, -2] : BEST_PAYOUTS[payout]?.halves;
  if ((n !== 2 && n !== 3) || ![1, 2, 3].includes(best) || !schedule ||
    teams.some((team) => team.length !== teams[0].length || team.length < best) ||
    ids.some((id) => !id) || new Set(ids).size !== ids.length ||
    (unitSatang !== null && (!Number.isSafeInteger(unitSatang) || unitSatang <= 0 || unitSatang > 99_999_999))) return [];
  return [...holes].sort((a,b) => a.number-b.number).map(({ number, par }) => {
    const strokes = teams.map((team) => team.map((id) => {
      const raw = scores[id + "-" + number] ?? "";
      const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
      return Number.isSafeInteger(n) && n > 0 ? n : NaN;
    }));
    const points = teams.map(() => 0);
    const quarters = teams.map(() => 0);
    const row = (status: Row["status"]): Row => ({
      hole: number, status, points, units: quarters.map((q) => q / 4),
      satang: unitSatang === null ? null : roundTransfers(quarters, unitSatang),
    });
    if (strokes.some((team) => team.some((n) => !Number.isFinite(n)))) return row("incomplete");
    strokes.forEach((team) => team.sort((a,b) => a-b));
    for (let a=0; a<n; a++) for (let b=a+1; b<n; b++) for (let r=0; r<best; r++) {
      const left = strokes[a][r], right = strokes[b][r];
      if (left < right) points[a] += winPoints(left, par);
      if (right < left) points[b] += winPoints(right, par);
    }
    if (points.every((p) => p === points[0])) return row("void");
    const order = points.map((_,i) => i).sort((a,b) => points[b]-points[a]);
    for (let start=0; start<n;) {
      let stop=start+1;
      while (stop<n && points[order[stop]] === points[order[start]]) stop++;
      const halves = schedule.slice(start,stop).reduce<number>((a,b) => a+b,0);
      for (let r=start; r<stop; r++) quarters[order[r]] = halves * (2 / (stop-start));
      start=stop;
    }
    return row("settled");
  });
}
