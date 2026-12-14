import assert from "node:assert/strict";
import test from "node:test";
import { groupRankRule, settleGroupRankedRound } from "../src/lib/roundGameTotals.ts";

function fixture(strokes, number = 9) {
  const players = strokes.map((_, i) => ({ id: String(i), name: String(i) }));
  const scores = Object.fromEntries(strokes.flatMap((s, i) => s === null ? [] : [[i + "-" + number, String(s)]]));
  return { players, scores };
}

function settle(strokes, options, par = 4, number = 9) {
  const { players, scores } = fixture(strokes, number);
  return settleGroupRankedRound(players, [{ number, par }], scores, options)[0];
}

test("three players: distinct, tied first, tied last, all tied", () => {
  assert.deepEqual(settle([4, 5, 6]).amounts, [2000, 0, -2000]);
  assert.deepEqual(settle([4, 4, 6]).amounts, [1000, 1000, -2000]);
  assert.deepEqual(settle([4, 6, 6]).amounts, [2000, -1000, -1000]);
  assert.equal(settle([4, 4, 4]).status, "void");
});

test("four players: paired, head tie, tail tie, double tie, neutral middle and three-way ties", () => {
  for (const card of [[4, 5, 6, 7], [4, 4, 6, 7], [4, 5, 6, 6], [4, 4, 6, 6]]) {
    assert.deepEqual(settle(card).amounts, [2000, 2000, -2000, -2000]);
  }
  assert.deepEqual(settle([4, 5, 5, 7]).amounts, [2000, 0, 0, -2000]);
  assert.deepEqual(settle([4, 4, 4, 7]).amounts, [666, 666, 666, -1998]);
  assert.deepEqual(settle([4, 7, 7, 7]).amounts, [1998, -666, -666, -666]);
  assert.equal(settle([4, 4, 4, 4]).status, "void");
});

test("five and six players: new schedules, signed tie averages, no playoff", () => {
  assert.deepEqual(groupRankRule(5), [2, 1, -1, -1, -1]);
  assert.deepEqual(groupRankRule(6), [2, 1, 0, -1, -1, -1]);
  assert.deepEqual(settle([4, 5, 6, 7, 8]).amounts, [4000, 2000, -2000, -2000, -2000]);
  assert.deepEqual(settle([4, 5, 5, 7, 8]).amounts, [4000, 0, 0, -2000, -2000]);
  const middle = settle([4, 5, 5, 5, 8]);
  assert.equal(middle.status, "counted");
  assert.deepEqual(middle.amounts, [3998, -666, -666, -666, -2000]);
  assert.deepEqual(settle([4, 5, 6, 7, 8, 9]).amounts, [4000, 2000, 0, -2000, -2000, -2000]);
  assert.deepEqual(settle([4, 5, 5, 7, 8, 9]).amounts, [4000, 1000, 1000, -2000, -2000, -2000]);
  assert.equal(settle([4, 4, 4, 4, 4, 4]).status, "void");
  assert.equal(settle([4, 5, 6, null, 8, 9]).status, "incomplete");
});

test("birdie is paid independently by every other non-bonus player including the safe ranks", () => {
  assert.deepEqual(settle([3, 4, 5, 6, 7, 8]).amounts, [14000, 0, -2000, -4000, -4000, -4000]);
  assert.deepEqual(settle([3, 3, 4, 5]).amounts, [6000, 6000, -6000, -6000]);
  assert.deepEqual(settle([3, 4, 5], {turbo:true}).amounts, [12000, -4000, -8000]);
  assert.deepEqual(settle([2, 4, 5], {turbo:true, capSatang:12000}).amounts, [20000, -8000, -12000]);
  assert.equal(settle([3, 3, 3], {turbo:true}).status, "void");
});

test("the organizer cap limits each gross outflow and keeps both sides equal", () => {
  assert.deepEqual(settle([3, 4, 5], {turbo:true, capSatang:5000}).amounts, [9000, -4000, -5000]);
  assert.deepEqual(settle([4, 5, 6, 7], {capSatang:1000}).amounts, [1000, 1000, -1000, -1000]);
  assert.deepEqual(settle([4, 4, 4, 7], {capSatang:1}).amounts, [0, 0, 0, 0]);
  assert.equal(settle([3, 4, 5], {capSatang:0}).capped, true);
});

test("all 3–6 player ordered score patterns: exact satang balance, cap, tie symmetry and order invariance", () => {
  for (let size = 3; size <= 6; size++) {
    for (let pattern = 0; pattern < 5 ** size; pattern++) {
      const strokes = Array.from({length:size}, (_, i) => 2 + Math.floor(pattern / (5 ** i)) % 5);
      const { players, scores } = fixture(strokes);
      const capSatang = [0, 1499, 8000][pattern % 3];
      const options = { capSatang, turbo: pattern % 2 === 0 };
      const hole = [{ number:9, par:4 }];
      const row = settleGroupRankedRound(players, hole, scores, options)[0];
      const reversed = settleGroupRankedRound([...players].reverse(), hole, scores, options)[0];
      assert.equal(row.amounts.reduce((a,b) => a+b, 0), 0);
      assert.ok(row.amounts.every((v) => Number.isInteger(v) && v >= -capSatang));
      assert.deepEqual([...reversed.amounts].reverse(), row.amounts);
      for (let i=0; i<size; i++) for (let j=i+1; j<size; j++) {
        if (strokes[i] === strokes[j]) assert.equal(row.amounts[i], row.amounts[j]);
      }
    }
  }
});
