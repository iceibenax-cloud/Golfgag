import type { GameHole, GameScores } from "./roundGameTotals";

export const BEST_PAYOUTS = [
  { label: "1 : 0 : −1", halves: [2, 0, -2] },
  { label: "2 : −1 : −1", halves: [4, -2, -2] },
  { label: "2 : −0.5 : −1.5", halves: [4, -1, -3] },
] as const;

export type Best = 1 | 2 | 3;
export type BestTeam = 0 | 1 | 2;
export type BestPayout = 0 | 1 | 2;

type BestPair = { left: string; right: string; units: number };

type Row = {
  hole: number;
  status: "incomplete" | "void" | "settled";
  points: number[];
  units: number[];
  satang: number[] | null;
  pairs: BestPair[];
  bonuses: { playerId: string; multiplier: number }[];
  turboMultiplier: 1 | 2;
  teamBonusMultiplier: number;
};

function winPoints(strokes: number, par: number) {
  if (strokes === 1) return 10;
  if (strokes === par - 3) return 4;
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
  { best, payout, unitSatang, settlement = "hole", turboHoles = [], applyTeamBonus = false, allowUnevenTeams = false }: {
    best: Best; payout: BestPayout; unitSatang: number | null;
    settlement?: "hole" | "person";
    turboHoles?: readonly number[];
    applyTeamBonus?: boolean;
    allowUnevenTeams?: boolean;
  },
): Row[] {
  const ids = teams.flat();
  const n = teams.length;
  const schedule: readonly number[] | undefined = n === 2 ? [2, -2] : BEST_PAYOUTS[payout]?.halves;
  if ((n !== 2 && n !== 3) || ![1, 2, 3].includes(best) || !schedule ||
    teams.some((team) => team.length < best || (!allowUnevenTeams && team.length !== teams[0].length)) ||
    ids.some((id) => !id) || new Set(ids).size !== ids.length ||
    (unitSatang !== null && (!Number.isSafeInteger(unitSatang) || unitSatang <= 0 || unitSatang > 99_999_999))) return [];
  return [...holes].sort((a,b) => a.number-b.number).map(({ number, par }) => {
    const strokes = teams.map((team) => team.map((id) => {
      const raw = scores[id + "-" + number] ?? "";
      const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
      return { id, strokes: Number.isSafeInteger(n) && n > 0 ? n : NaN };
    }));
    const points = teams.map(() => 0);
    const quarters = teams.map(() => 0);
    const pairs: BestPair[] = [];
    const turboMultiplier = turboHoles.includes(number) ? 2 : 1;
    const teamBonuses = teams.map(() => 1);
    const winningBonuses = new Map<string, number>();
    let teamBonusMultiplier = 1;
    const row = (status: Row["status"]): Row => ({
      hole: number, status, points, pairs, turboMultiplier, teamBonusMultiplier,
      bonuses: Array.from(winningBonuses, ([playerId, multiplier]) => ({ playerId, multiplier })),
      units: quarters.map((q) => q / 4 || 0),
      satang: unitSatang === null ? null : roundTransfers(quarters, unitSatang),
    });
    if (strokes.some((team) => team.some(({ strokes }) => !Number.isFinite(strokes)))) return row("incomplete");
    strokes.forEach((team) => team.sort((a,b) => a.strokes-b.strokes));
    for (let a=0; a<n; a++) for (let b=a+1; b<n; b++) for (let r=0; r<best; r++) {
      const left = strokes[a][r], right = strokes[b][r];
      const winner = left.strokes < right.strokes ? { team: a, player: left, sign: 1 }
        : right.strokes < left.strokes ? { team: b, player: right, sign: -1 } : null;
      const bonus = winner ? winPoints(winner.player.strokes, par) : 1;
      const signed = winner ? winner.sign * bonus * turboMultiplier : 0;
      if (winner) {
        points[winner.team] += Math.abs(signed);
        teamBonuses[winner.team] = Math.max(teamBonuses[winner.team], bonus);
        if (bonus > 1) winningBonuses.set(winner.player.id, bonus);
      }
      if (n === 2 && settlement === "person") pairs.push({ left: left.id, right: right.id, units: signed });
    }
    if (n === 2 && settlement === "person") {
      const net = pairs.reduce((sum, pair) => sum + pair.units, 0);
      quarters[0] = net * 4;
      quarters[1] = -net * 4;
      return row(pairs.some(({ units }) => units !== 0) ? "settled" : "void");
    }
    if (points.every((p) => p === points[0])) return row("void");
    const order = points.map((_,i) => i).sort((a,b) => points[b]-points[a]);
    if (applyTeamBonus) {
      teamBonusMultiplier = Math.max(...order.filter((i) => points[i] === points[order[0]]).map((i) => teamBonuses[i]));
    }
    for (let start=0; start<n;) {
      let stop=start+1;
      while (stop<n && points[order[stop]] === points[order[start]]) stop++;
      const halves = schedule.slice(start,stop).reduce<number>((a,b) => a+b,0);
      for (let r=start; r<stop; r++) quarters[order[r]] = halves * (2 / (stop-start)) * turboMultiplier * teamBonusMultiplier;
      start=stop;
    }
    return row("settled");
  });
}
