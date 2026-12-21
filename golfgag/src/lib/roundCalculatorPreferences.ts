import type { Best, BestPayout, BestTeam } from "./bestTeamRound";

export type CalculatorMode = "dogfight" | "ranked" | "best";
const prefix = "golfgag:round-calculator:v1:";

export function calculatorPreferenceKey(accountId: string | null, scope: "group" | "casual", roundId: string, playerIds: string[]) {
  return accountId ? prefix + JSON.stringify([accountId, scope, roundId, [...playerIds].sort()]) : null;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function price(value: unknown) {
  return typeof value === "string" && value.length <= 9 ? value : "";
}

export function readMainPreferences(value: unknown, ids: string[]) {
  const data = record(value);
  const savedIds = data.selectedIds;
  const mode: CalculatorMode = data.game === "ranked" || data.game === "best" ? data.game : "dogfight";
  return {
    game: ids.length >= 2 ? mode : "dogfight" as CalculatorMode,
    selectedIds: Array.isArray(savedIds) ? ids.filter((id) => savedIds.includes(id)) : ids,
    rate: price(data.rate),
    birdieDouble: data.birdieDouble !== false,
    turbo: data.turbo === true,
  };
}

export function readBestPreferences(value: unknown, ids: string[]) {
  const data = record(value);
  const defaults = ids.length >= 3 ? 3 : 2;
  const count: 2 | 3 = data.count === 2 ? 2 : defaults;
  const maxSize = Math.max(1, Math.floor(ids.length / count));
  const size = typeof data.size === "number" && Number.isInteger(data.size) && data.size >= 0 && data.size <= maxSize ? data.size : 1;
  const best: Best = (data.best === 2 || data.best === 3) && data.best <= (size === 0 ? maxSize : size) ? data.best : 1;
  const payout: BestPayout = data.payout === 1 || data.payout === 2 ? data.payout : 0;
  const saved = record(data.assignments);
  const assignments: Record<string, BestTeam> = Object.fromEntries(ids.flatMap((id) => {
    const team = saved[id];
    return team === 0 || team === 1 || (team === 2 && count === 3) ? [[id, team]] : [];
  }));
  return {
    count, size, best, payout, assignments,
    method: data.method === "hole" ? "hole" as const : "person" as const,
    price: price(data.price),
    turbo: data.turbo === true,
    applyTeamBonus: data.applyTeamBonus === true,
  };
}

export function readCalculatorPreferences(key: string | null): unknown {
  if (!key) return null;
  try {
    const data = window.localStorage.getItem(key);
    return data && data.length <= 16_384 ? JSON.parse(data) : null;
  } catch {
    return null;
  }
}

export function writeCalculatorPreferences(key: string | null, data: unknown) {
  if (!key) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // Browser storage can be disabled or full. The live calculator still works.
  }
}
