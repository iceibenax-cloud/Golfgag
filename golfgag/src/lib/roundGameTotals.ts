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
  { splitLossTies = false }: { splitLossTies?: boolean } = {},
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
      // Equal scores share their applicable rank payouts without changing the total.
      if (slots.at(-1)! >= 0 || (splitLossTies && slots[0] <= 0)) {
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

export const RANK_UNIT_SATANG = 2_000;
export const MAX_RANK_UNIT_SATANG = 100_000;

function validRankUnit(value: number) {
  return Number.isSafeInteger(value) && value >= 1 && value <= MAX_RANK_UNIT_SATANG;
}
export const RANK_CAP_SATANG = 8_000;
export const MAX_RANK_CAP_SATANG = 99_999_999;

type RankedSettlement = {
  hole: number;
  status: RankHoleResult["status"] | "partial" | "void";
  amounts: number[];
  capped: boolean;
  rounded?: boolean;
};

// Allocate an integer satang pot proportionally, keeping players with equal
// weights equal. Return null if that exact pot cannot be shared fairly.
function splitPot(weights: readonly number[], pot: number): number[] | null {
  if (!pot) return weights.map(() => 0);
  const total = weights.reduce((a, b) => a + b, 0);
  if (!total) return null;
  const exactTotal = BigInt(total);
  const numerator = (weight: number) => BigInt(weight) * BigInt(pot);
  const residue = (weight: number) => Number(numerator(weight) % exactTotal);
  const base = weights.map((weight) => Number(numerator(weight) / exactTotal));
  const remainder = pot - base.reduce((a, b) => a + b, 0);
  if (!remainder) return base;
  const grouped = new Map<number, number[]>();
  weights.forEach((weight, i) => {
    if (weight > 0 && residue(weight) !== 0) {
      const ids = grouped.get(weight) ?? [];
      ids.push(i);
      grouped.set(weight, ids);
    }
  });
  const groups = [...grouped.entries()].sort(([a], [b]) => residue(b) - residue(a) || b - a);
  const paths = new Map<number, number[]>([[0, []]]);
  for (const [, ids] of groups) {
    for (const [n, chosen] of [...paths]) {
      const next = n + ids.length;
      if (next <= remainder && !paths.has(next)) paths.set(next, [...chosen, ...ids]);
    }
  }
  const extra = paths.get(remainder);
  if (!extra) return null;
  extra.forEach((i) => { base[i]++; });
  return base;
}

function cappedRankPot(base: readonly number[], multipliers: readonly number[], cap: number, scale = 1) {
  const wanted = base.map((value, i) => Math.max(0, value) * multipliers[i]);
  const shares = base.map((value) => Math.max(0, -value));
  const desired = Math.floor(wanted.reduce((a, b) => a + b, 0) / scale);
  const totalShares = shares.reduce((a, b) => a + b, 0);
  const maxShare = Math.max(...shares, 0);
  if (!maxShare || !desired) return { amounts: base.map(() => 0), capped: false };
  const ceiling = Math.min(desired, Number(BigInt(cap) * BigInt(totalShares) / BigInt(maxShare)));
  for (let pot = ceiling; pot >= 0; pot--) {
    const receive = splitPot(wanted, pot);
    const pay = splitPot(shares, pot);
    if (receive && pay && pay.every((p) => p <= cap)) {
      return { amounts: receive.map((r, i) => r - pay[i]), capped: ceiling < desired, ...(pot < ceiling ? { rounded: true } : {}) };
    }
  }
  return { amounts: base.map(() => 0), capped: ceiling < desired };
}

export function settleRankedRound(
  players: readonly GamePlayer[],
  holes: readonly GameHole[],
  scores: GameScores,
  rankAmounts: readonly number[],
  { turbo = false, capSatang = RANK_CAP_SATANG, unitSatang = RANK_UNIT_SATANG }: { turbo?: boolean; capSatang?: number; unitSatang?: number } = {},
): RankedSettlement[] {
  if (players.length > 32 || rankAmounts.length !== players.length || !isRankSchedule(rankAmounts) ||
    !validRankUnit(unitSatang) || !Number.isSafeInteger(capSatang) || capSatang < 0 || capSatang > MAX_RANK_CAP_SATANG) return [];
  const ordered = [...holes].sort((a, b) => a.number - b.number);
  const strokes = ordered.map(({ number }) => players.map(({ id }) => {
    const raw = scores[`${id}-${number}`] ?? "";
    const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
    return Number.isSafeInteger(n) && n > 0 ? n : NaN;
  }));
  return ordered.map(({ number, par }, i): RankedSettlement => {
    const values = strokes[i];
    const zero = players.map(() => 0);
    if (!values.every(Number.isFinite)) return { hole: number, status: "incomplete", amounts: zero, capped: false };
    const order = players.map((_, index) => index).sort((a, b) => values[a] - values[b]);
    const ranked = order.map((index) => values[index]);
    if (ranked[0] === ranked.at(-1)) return { hole: number, status: "void", amounts: zero, capped: false };
    const holeFactor = turbo && isTurboHole(number) ? 2 : 1;
    const factor = values.map((n) => (n === par - 1 ? 2 : n === par - 2 ? 3 : 1) * holeFactor);
    const place = (amounts: readonly number[]) => {
      const result = [...zero];
      order.forEach((index, rank) => { result[index] = amounts[rank]; });
      return result;
    };

    if (players.length === 5) {
      const [a, b, , d, e] = ranked;
      if (a < b && b === d && d < e) {
        const top = rankAmounts[0] * unitSatang;
        const main = cappedRankPot(place([top, 0, 0, 0, -top]), factor, capSatang);
        const middle = order.slice(1, 4);
        for (let next = i + 1; next < ordered.length; next++) {
          const later = strokes[next];
          if (middle.some((index) => !Number.isFinite(later[index]))) break;
          if (new Set(middle.map((index) => later[index])).size !== 3) continue;
          const sorted = [...middle].sort((x, y) => later[x] - later[y]);
          const side = [...zero];
          side[sorted[0]] = 2 * unitSatang;
          side[sorted[2]] = -2 * unitSatang;
          // The middle group is a separate pot; the outer winner's birdie
          // does not affect it. Turbo follows the original, not later, hole.
          const playoff = cappedRankPot(side, zero.map(() => holeFactor), capSatang);
          return { hole: number, status: "counted", amounts: main.amounts.map((v, index) => v + playoff.amounts[index]), capped: main.capped || playoff.capped };
        }
        return { hole: number, status: "partial", ...main };
      }
    }

    // Each equal-score block shares the combined slots. The leading block
    // keeps its winning slots even if it occupies lower slots as well.
    const groups: { start: number; size: number; amount: number }[] = [];
    for (let start = 0; start < order.length;) {
      let end = start + 1;
      while (end < order.length && ranked[end] === ranked[start]) end++;
      const amount = rankAmounts.slice(start, end).reduce((sum, value) => sum + (start === 0 ? Math.max(0, value) : value), 0);
      groups.push({ start, size: end - start, amount: amount * unitSatang });
      start = end;
    }
    const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a;
    const scale = groups.reduce((lcm, { size }) => lcm * size / gcd(lcm, size), 1);
    const allocations = [...zero];
    for (const { start, size, amount } of groups) {
      for (let j = start; j < start + size; j++) allocations[order[j]] = amount * (scale / size);
    }
    return { hole: number, status: "counted", ...cappedRankPot(allocations, factor, capSatang, scale) };

  });
}

// The signed base schedule records transfers, not just the winning slots.
const GROUP_RANK_RULES: Readonly<Record<number, readonly number[]>> = {
  3: [1, 0, -1],
  4: [1, 1, -1, -1],
  5: [2, 1, -1, -1, -1],
  6: [2, 1, 0, -1, -1, -1],
};

export function groupRankRule(size: number): readonly number[] | undefined {
  return GROUP_RANK_RULES[size];
}

// 60 is divisible by every possible group size (1–6), so no intermediate
// rounding is needed when people with the same score share rank slots.
const TIE_SCALE = 60;

export function settleGroupRankedRound(
  players: readonly GamePlayer[],
  holes: readonly GameHole[],
  scores: GameScores,
  { turbo = false, capSatang = RANK_CAP_SATANG, unitSatang = RANK_UNIT_SATANG }: { turbo?: boolean; capSatang?: number; unitSatang?: number } = {},
): RankedSettlement[] {
  const schedule = groupRankRule(players.length);
  if (!schedule || new Set(players.map(({ id }) => id)).size !== players.length ||
    !validRankUnit(unitSatang) || !Number.isSafeInteger(capSatang) || capSatang < 0 || capSatang > MAX_RANK_CAP_SATANG) return [];

  return [...holes].sort((a, b) => a.number - b.number).map(({ number, par }): RankedSettlement => {
    const values = players.map(({ id }) => {
      const raw = scores[id + "-" + number] ?? "";
      const n = /^\d+$/.test(raw) ? Number(raw) : NaN;
      return Number.isSafeInteger(n) && n > 0 ? n : NaN;
    });
    const amounts = players.map(() => 0);
    if (!values.every(Number.isFinite)) return { hole: number, status: "incomplete", amounts, capped: false };
    const order = amounts.map((_, i) => i).sort((a, b) => values[a] - values[b]);
    const [a, b, c, d] = order.map((i) => values[i]);
    if (a === values[order[order.length - 1]]) return { hole: number, status: "void", amounts, capped: false };

    const specialFour = players.length === 4;
    const base = [...amounts];
    if (specialFour && a === c) {
      order.forEach((index, rank) => { base[index] = rank === 3 ? -TIE_SCALE : TIE_SCALE / 3; });
    } else if (specialFour && b === d) {
      order.forEach((index, rank) => { base[index] = rank === 0 ? TIE_SCALE : -TIE_SCALE / 3; });
    } else {
      for (let start = 0; start < order.length;) {
        let end = start + 1;
        while (end < order.length && values[order[end]] === values[order[start]]) end++;
        const shared = schedule.slice(start, end).reduce((x, y) => x + y, 0) * (TIE_SCALE / (end - start));
        for (let rank = start; rank < end; rank++) base[order[rank]] = shared;
        start = end;
      }
    }

    const totalReceive = base.reduce((sum, units) => sum + Math.max(units, 0), 0);
    const denom = TIE_SCALE * (totalReceive || 1);
    const matchFour = specialFour && a !== b && b !== c && c !== d;
    const bonus: number[] = values.map((n) => n === par - 2 ? 2 : n === par - 1 ? 1 : 0);
    const multiplier = turbo && isTurboHole(number) ? 2 : 1;
    const unit = unitSatang * multiplier;
    const extras = bonus.map((level) => bonus.reduce((sum, other) => sum + Math.max(0, other - level) * unit, 0));
    const rankDebits = base.map((signed) => Math.max(0, -signed) * unit);
    const rankPaid = rankDebits.map((raw) => Math.floor(raw / TIE_SCALE));

    // If nobody hits the cap, round only the pooled placement amounts.
    // Splitting ranks independently for each payer would turn 40 and 20
    // baht into 39.99 and 20.01 even though both exact amounts are payable.
    if (rankPaid.every((paid, i) => paid + extras[i] <= capSatang)) {
      const basePot = rankPaid.reduce((sum, paid) => sum + paid, 0);
      const receipts = splitPot(base.map((value) => Math.max(0, value)), basePot);
      if (receipts) {
        const net = receipts.map((received, i) => received - rankPaid[i] - extras[i] +
          bonus.reduce((sum, other) => sum + Math.max(0, bonus[i] - other) * unit, 0));
        return { hole: number, status: "counted", amounts: net, capped: false,
          ...(rankDebits.some((raw) => raw % TIE_SCALE !== 0) ? { rounded: true } : {}) };
      }
    }

    let capped = false;
    let rounded = false;
    for (let payer = 0; payer < order.length; payer++) {
      const weights = base.map((receive, payee) => {
        if (payer === payee) return 0;
        // In a four-player match with distinct scores: 4 pays 1, 3 pays 2.
        // When tied, distributing the same base pot across the tied players
        // avoids making their final amounts depend on the scorecard order.
        const matched = (payer === order[3] && payee === order[0]) || (payer === order[2] && payee === order[1]);
        const regular = matchFour ? (matched ? denom : 0) : Math.max(0, -base[payer]) * Math.max(0, receive);
        const extra = Math.max(0, bonus[payee] - bonus[payer]) * denom;
        return (regular + extra) * unit;
      });
      const numerator = weights.reduce((sum, value) => sum + value, 0);
      const desired = Math.floor(numerator / denom);
      capped ||= desired > capSatang;
      const limit = Math.min(desired, capSatang);
      rounded ||= numerator % denom !== 0 && limit === desired;
      for (let pot = limit; pot >= 0; pot--) {
        const shares = splitPot(weights, pot);
        if (!shares) continue;
        rounded ||= pot < limit;
        rounded ||= pot > 0 && weights.some((weight) => (BigInt(weight) * BigInt(pot)) % BigInt(numerator) !== BigInt(0));
        shares.forEach((value, payee) => { amounts[payee] += value; });
        amounts[payer] -= pot;
        break;
      }
    }
    return { hole: number, status: "counted", amounts, capped, ...(rounded ? { rounded: true } : {}) };
  });
}
