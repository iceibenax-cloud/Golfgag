export const MAX_PLAYERS = 200;
export const MAX_TEAMS = 12;
export const MAX_INPUT_LENGTH = 12000;

export function parseNames(value: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  if (value.length > MAX_INPUT_LENGTH) throw new Error("รายชื่อยาวเกินไป");
  for (const line of value.split(/\r\n|\n|\r/)) {
    const name = line.trim().replace(/\s+/g, " ").normalize("NFC");
    if (!name) continue;
    if (name.length > 60) throw new Error("แต่ละชื่อใส่ได้ไม่เกิน 60 ตัวอักษร");
    const key = name.toLowerCase();
    if (seen.has(key)) {
      throw new Error(`มีชื่อซ้ำ: ${name} ถ้าเป็นคนละคน ให้ใส่นามสกุลหรือหมายเลขต่อท้าย`);
    }
    seen.add(key);
    names.push(name);
    if (names.length > MAX_PLAYERS) throw new Error(`ใส่รายชื่อได้ไม่เกิน ${MAX_PLAYERS} คน`);
  }
  if (names.length < 2) throw new Error("ใส่รายชื่ออย่างน้อย 2 คน");
  return names;
}

// Rejection sampling avoids giving some entries a higher chance.
export function randomIndex(max: number, random = globalThis.crypto): number {
  if (!Number.isInteger(max) || max < 1 || max > 2 ** 32) throw new RangeError("Invalid draw size");
  const value = new Uint32Array(1);
  const limit = 2 ** 32 - (2 ** 32 % max);
  do {
    random.getRandomValues(value);
  } while (value[0] >= limit);
  return value[0] % max;
}

export function drawOne(names: readonly string[], pick = randomIndex) {
  if (!names.length) return null;
  const index = pick(names.length);
  return {
    winner: names[index],
    remaining: [...names.slice(0, index), ...names.slice(index + 1)],
  };
}

export type GrandPrizeEligibility = "everyone" | "not-yet-won";

export function grandPrizePool(
  remaining: readonly string[],
  regularWinners: readonly string[],
  eligibility: GrandPrizeEligibility,
): readonly string[] {
  // These lists are a partition of the original, validated roster.
  return eligibility === "everyone" ? [...regularWinners, ...remaining] : remaining;
}

export function splitTeams(names: readonly string[], count: number, pick = randomIndex): string[][] {
  if (!Number.isInteger(count) || count < 2 || count > Math.min(names.length, MAX_TEAMS)) {
    throw new Error(`เลือกจำนวนทีมตั้งแต่ 2 ถึง ${Math.min(names.length, MAX_TEAMS)} ทีม`);
  }
  const shuffled = [...names];
  for (let last = shuffled.length - 1; last > 0; last--) {
    const index = pick(last + 1);
    [shuffled[last], shuffled[index]] = [shuffled[index], shuffled[last]];
  }
  const teams: string[][] = Array.from({ length: count }, () => []);
  shuffled.forEach((name, index) => teams[index % count].push(name));
  return teams;
}
