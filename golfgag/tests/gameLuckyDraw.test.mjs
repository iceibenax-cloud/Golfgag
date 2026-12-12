import assert from "node:assert/strict";
import test from "node:test";
import { drawOne, parseNames, randomIndex, splitTeams } from "../src/app/game-lucky-draw/draw.ts";

test("parses Thai names, trims whitespace, and rejects duplicate chances and invalid entries", () => {
  assert.deepEqual(parseNames(" ไอซ์ \r\n\r\n น้อย   หนึ่ง\rอาท "), ["ไอซ์", "น้อย หนึ่ง", "อาท"]);
  assert.throws(() => parseNames("ICE\nice"), /ชื่อซ้ำ/);
  assert.throws(() => parseNames("A\u030A\nÅ"), /ชื่อซ้ำ/);
  assert.throws(() => parseNames("ไอซ์"), /อย่างน้อย/);
  assert.throws(() => parseNames("ก".repeat(61) + "\nข"), /60/);
  assert.throws(() => parseNames(Array.from({ length: 201 }, (_, i) => `ผู้เล่น ${i}`).join("\n")), /200/);
});

test("draws every name once without modifying the source list", () => {
  const names = ["ไอซ์", "น้อย", "อาท"];
  let remaining = names;
  const winners = [];
  while (remaining.length) {
    const result = drawOne(remaining, (max) => max - 1);
    winners.push(result.winner);
    remaining = result.remaining;
  }
  assert.deepEqual(winners, ["อาท", "น้อย", "ไอซ์"]);
  assert.deepEqual(names, ["ไอซ์", "น้อย", "อาท"]);
  assert.equal(drawOne([]), null);
});

test("distributes all the players into balanced nonempty teams", () => {
  const names = Array.from({ length: 13 }, (_, index) => `ผู้เล่น ${index}`);
  for (let count = 2; count <= 12; count++) {
    const teams = splitTeams(names, count, () => 0);
    assert.equal(teams.length, count);
    assert.deepEqual(teams.flat().sort(), [...names].sort());
    assert.ok(teams.every((team) => team.length >= Math.floor(names.length / count) && team.length <= Math.ceil(names.length / count)));
  }
  assert.throws(() => splitTeams(names.slice(0, 2), 3), /จำนวนทีม/);
  assert.throws(() => splitTeams(names, 2.5), /จำนวนทีม/);
});

test("rejects a random value outside the unbiased interval", () => {
  const values = [0xffffffff, 5];
  const mockCrypto = { getRandomValues: (target) => { target[0] = values.shift(); } };
  assert.equal(randomIndex(3, mockCrypto), 2);
  assert.equal(values.length, 0);
});
