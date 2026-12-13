import assert from "node:assert/strict";
import test from "node:test";
import { dogfightTotals, parseBaht } from "../src/lib/roundGameTotals.ts";

const players = ["a", "b", "c", "d"].map((id) => ({ id, name: id }));
const options = { birdieDouble: true, turbo: false };
const scores = (n, ...strokes) => Object.fromEntries(strokes.map((stroke, i) => [players[i].id + "-" + n, String(stroke)]));

test("one birdie beats three players, including a tied pair", () => {
  const result = dogfightTotals(players, [{ number: 1, par: 4 }], scores(1, 3, 4, 5, 4), options);
  assert.deepEqual(result, { counted: 1, points: [6, -1, -4, -1] });
  assert.equal(result.points.reduce((a, b) => a + b, 0), 0);
});

test("the turbo and birdie settings multiply independently", () => {
  const played = [{ number: 9, par: 4 }];
  assert.deepEqual(dogfightTotals(players.slice(0, 2), played, scores(9, 3, 4), { ...options, turbo: true }).points, [4, -4]);
  assert.deepEqual(dogfightTotals(players.slice(0, 2), played, scores(9, 3, 4), { birdieDouble: false, turbo: false }).points, [1, -1]);
});

test("skip unfinished holes, invalid inputs, and solo rounds", () => {
  const played = [{ number: 1, par: 4 }, { number: 2, par: 3 }, { number: 3, par: 4 }, { number: 4, par: 4 }];
  const card = { ...scores(1, 4, 4), ...scores(2, 2), ...scores(3, 4, 0), ...scores(4, 4, "4.5") };
  assert.deepEqual(dogfightTotals(players.slice(0, 2), played, card, options), { points: [0, 0], counted: 1 });
  assert.deepEqual(dogfightTotals(players.slice(0, 1), played, card, options), { points: [0], counted: 0 });
});

test("rates parse to integer satang and reject invalid precision", () => {
  for (const [entered, result] of [["", null], ["0", 0], ["12.50", 1250], ["0.01", 1], ["1.005", null], ["-1", null], ["1e2", null], ["999999.99", 99999999]]) {
    assert.equal(parseBaht(entered), result);
  }
});

test("ace overrides under-par modifiers and ties pay nothing", () => {
  assert.deepEqual(dogfightTotals(players, [{ number: 1, par: 3 }], scores(1, 1, 1, 2, 3), options), { points: [100, 100, -98, -102], counted: 1 });
});

import { isRankSchedule, rankedHoleAmounts, rankCapAllows } from "../src/lib/roundGameTotals.ts";
test("rank game reorders all five players on every hole", () => {
  const five = [...players, { id: "e", name: "e" }];
  const scores = { "a-1": "3", "b-1": "4", "c-1": "5", "d-1": "6", "e-1": "7", "a-2": "7", "b-2": "6", "c-2": "5", "d-2": "4", "e-2": "3" };
  const result = rankedHoleAmounts(five, [{ number: 1, par: 4 }, { number: 2, par: 4 }], scores, [2, 1, 0, -1, -2]);
  assert.deepEqual(result.map((x) => x.amounts), [[2, 1, 0, -1, -2], [-2, -1, 0, 1, 2]]);
  assert(result.every((x) => x.status === "counted" && x.amounts.reduce((a, b) => a + b, 0) === 0));
});
test("four-player rules support both examples and flag payout-changing ties", () => {
  const holes = [{ number: 1, par: 4 }];
  assert.deepEqual(rankedHoleAmounts(players, holes, scores(1, 3, 4, 5, 6), [1, 0, 0, -1])[0].amounts, [1, 0, 0, -1]);
  assert.deepEqual(rankedHoleAmounts(players, holes, scores(1, 3, 3, 5, 6), [1, 1, -1, -1])[0].amounts, [1, 1, -1, -1]);
  assert.equal(rankedHoleAmounts(players, holes, scores(1, 3, 4, 4, 6), [1, 1, -1, -1])[0].status, "tie");
  assert.equal(rankedHoleAmounts(players, holes, scores(1, 3, 4, 5), [1, 0, 0, -1])[0].status, "incomplete");
});
test("40 baht per hole cap allows exactly 40 but rejects one satang over the rate limit", () => {
  assert.equal(rankCapAllows([2, 1, 0, -1, -2], 2000, 4000), true);
  assert.equal(rankCapAllows([2, 1, 0, -1, -2], 2001, 4000), false);
  assert.equal(isRankSchedule([2, 1, 0, -1, -1]), false);
  assert.equal(isRankSchedule([1, 2, 0, -1, -2]), false);
});

test("head chops the amount evenly; tail uses only their next-hole strokes", () => {
  const five = [...players, { id: "e", name: "e" }];
  const holes = [{ number: 1, par: 4 }, { number: 2, par: 4 }];
  const first = { "a-1": "3", "b-1": "3", "c-1": "4", "d-1": "5", "e-1": "5" };
  const rule = [2, 1, 0, -1, -2];
  assert.equal(rankedHoleAmounts(five, holes, first, rule, 2000)[0].status, "tie");
  const next = { "d-2": "6", "e-2": "4" };
  assert.deepEqual(rankedHoleAmounts(five, holes, { ...first, ...next }, rule, 2000), [
    { hole: 1, status: "counted", amounts: [3000, 3000, 0, -4000, -2000] },
    { hole: 2, status: "incomplete", amounts: [0, 0, 0, 0, 0] },
  ]);
});

test("a tail tie can carry multiple holes but cannot jump over a missing score", () => {
  const five = [...players, { id: "e", name: "e" }];
  const holes = [1, 2, 3].map((number) => ({ number, par: 4 }));
  const first = { "a-1": "3", "b-1": "4", "c-1": "5", "d-1": "6", "e-1": "6", "e-2": "4", "d-3": "4", "e-3": "6" };
  const rule = [2, 1, 0, -1, -2];
  assert.equal(rankedHoleAmounts(five, holes, first, rule)[0].status, "tie");
  assert.deepEqual(rankedHoleAmounts(five, holes, { ...first, "d-2": "4" }, rule)[0].amounts, [2, 1, 0, -1, -2]);
});

test("do not invent a cent when a winning tie cannot split exactly", () => {
  const holes = [{ number: 1, par: 4 }];
  assert.equal(rankedHoleAmounts(players, holes, scores(1, 3, 3, 4, 5), [1, 0, 0, -1], 1)[0].status, "rounding");
});

test("ranked turbo doubles only holes 9 and 18 and leaves the default off", () => {
  const two = players.slice(0, 2);
  const holes = [8, 9, 10, 18].map((number) => ({ number, par: 4 }));
  const card = Object.assign({}, ...holes.map((hole) => scores(hole.number, 4, 5)));
  assert.deepEqual(rankedHoleAmounts(two, holes, card, [1,-1]).map((row) => row.amounts), [[1,-1],[1,-1],[1,-1],[1,-1]]);
  assert.deepEqual(rankedHoleAmounts(two, holes, card, [1,-1], undefined, true).map((row) => row.amounts), [[1,-1],[2,-2],[1,-1],[2,-2]]);
});

test("a turbo head split and tail playoff remain attributed to the originating hole", () => {
  const five = [...players, { id: "e", name: "e" }];
  const holes = [9, 10].map((number) => ({ number, par: 4 }));
  const card = { "a-9":"3", "b-9":"3", "c-9":"4", "d-9":"5", "e-9":"5", "d-10":"6", "e-10":"4" };
  assert.deepEqual(rankedHoleAmounts(five, holes, card, [2,1,0,-1,-2], 1000, true), [
    { hole:9, status:"counted", amounts:[3000,3000,0,-4000,-2000] },
    { hole:10, status:"incomplete", amounts:[0,0,0,0,0] },
  ]);
});

test("turbo respects the same cap, including the exact limit in satang", () => {
  const config = [2,1,0,-1,-2];
  assert(rankCapAllows(config, 1000, 4000, true));
  assert(!rankCapAllows(config, 1001, 4000, true));
  assert(!rankCapAllows(config, 2000, 4000, true));
  assert(rankCapAllows(config, 2000, 4000, false));
});
