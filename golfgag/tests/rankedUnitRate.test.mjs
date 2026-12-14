import assert from "node:assert/strict";
import test from "node:test";
import { settleGroupRankedRound, settleRankedRound } from "../src/lib/roundGameTotals.ts";

const fixture = (strokes) => ({
  players: strokes.map((_, i) => ({ id: String(i), name: String(i) })),
  scores: Object.fromEntries(strokes.map((value, i) => [i + "-9", String(value)])),
});
const hole = { number: 9, par: 4 };
function rated(strokes, options) {
  const { players, scores } = fixture(strokes);
  return settleGroupRankedRound(players, [hole], scores, options);
}

test("rate scales placements, shared rank ties and birdie payments", () => {
  assert.deepEqual(rated([4,5,6,7,8], {unitSatang:3000})[0].amounts, [6000,3000,-3000,-3000,-3000]);
  assert.deepEqual(rated([4,4,5], {unitSatang:2550})[0].amounts, [1275,1275,-2550]);
  assert.deepEqual(rated([3,4,5], {unitSatang:3000,capSatang:12000,turbo:true})[0].amounts, [18000,-6000,-12000]);
});
test("rate changes do not change the cap in baht", () => {
  const [row] = rated([3,4,5], {unitSatang:3000,capSatang:8000,turbo:true});
  assert.deepEqual(row.amounts, [14000,-6000,-8000]);
  assert.equal(row.capped, true);
});
test("old rounds use 20 units by default and larger rounds use the same custom rate", () => {
  assert.deepEqual(rated([4,5,6]), rated([4,5,6], {unitSatang:2000}));
  const { players, scores } = fixture([4,5]);
  assert.deepEqual(settleRankedRound(players, [hole], scores, [1,-1], {unitSatang:2999})[0].amounts, [2999,-2999]);
});
test("both rule paths reject non-integer or invalid rate input", () => {
  const { players, scores } = fixture([4,5,6]);
  for (const unitSatang of [0, -1, 1.1, NaN, 100001]) {
    assert.deepEqual(rated([4,5,6], {unitSatang}), []);
    assert.deepEqual(settleRankedRound(players, [hole], scores, [1,0,-1], {unitSatang}), []);
  }
  assert.deepEqual(rated([4,5,6], {unitSatang:1})[0].amounts, [1,0,-1]);
  assert.deepEqual(rated([4,5,6], {unitSatang:100000,capSatang:100000})[0].amounts, [100000,0,-100000]);
});
