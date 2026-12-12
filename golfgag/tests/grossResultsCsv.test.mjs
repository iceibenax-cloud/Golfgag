import assert from "node:assert/strict";
import test from "node:test";
import { grossResultsCsv } from "../src/app/tournament/[id]/grossResultsCsv.ts";

const report = { name: "ทดสอบ", tournament_date: "2026-12-12", published: true, holes: 18 };
const rows = (mode, entries) =>
  grossResultsCsv({ ...report, mode, rows: entries }).slice(1).trimEnd().split("\r\n").map(line => line.split(","));

test("Net exports both score columns without shifting subsequent values", () => {
  const [head, leader, zero, plus, incomplete] = rows("net", [
    { place: 1, nickname: "เอ", gross: 92, playing_handicap: 18, net: 74, to_par: 2, holes_played: 18 },
    { place: 2, nickname: "บี", gross: 76, playing_handicap: 0, net: 76, to_par: 4, holes_played: 18 },
    { place: 3, nickname: "ซี", gross: 76, playing_handicap: -2, net: 78, to_par: 6, holes_played: 18 },
    { place: null, nickname: "ดี", gross: null, playing_handicap: 7, net: null, to_par: null, holes_played: 14 },
  ]);
  assert.deepEqual(head.slice(5), ['"Gross"', '"แต้มต่อ"', '"Net"', '"เทียบพาร์"', '"หลุมที่กรอก"', '"จำนวนหลุม"', '"สถานะสกอร์"']);
  assert.deepEqual(leader.slice(5), ['"92"', '"18"', '"74"', '"2"', '"18"', '"18"', '"กรอกครบ"']);
  assert.deepEqual(zero.slice(5, 8), ['"76"', '"0"', '"76"']);
  assert.deepEqual(plus.slice(5, 8), ['"76"', '"-2"', '"78"']);
  assert.deepEqual(incomplete.slice(5), ['""', '"7"', '""', '""', '"14"', '"18"', '"กรอกไม่ครบ"']);
  for (const row of [leader, zero, plus, incomplete]) assert.equal(row.length, head.length);
});

test("Gross and legacy reports keep the original columns and Excel safeguards", () => {
  const row = { place: 1, nickname: "=สูตร", gross: 70, net: 61, playing_handicap: 9, to_par: -2, holes_played: 18 };
  for (const mode of ["gross", undefined]) {
    const csv = grossResultsCsv({ ...report, mode, rows: [row] });
    assert.equal(csv.charCodeAt(0), 0xFEFF);
    const [head, result] = rows(mode, [row]);
    assert.deepEqual(head.slice(5), ['"Gross"', '"เทียบพาร์"', '"หลุมที่กรอก"', '"จำนวนหลุม"', '"สถานะสกอร์"']);
    assert.deepEqual(result.slice(4), ['"\'=สูตร"', '"70"', '"-2"', '"18"', '"18"', '"กรอกครบ"']);
    assert.equal(result.length, head.length);
  }
});

test("Stableford exports points even without an all-holed gross score", () => {
  const [head, pickupCard, zeroPoints] = rows("stableford", [
    { place: 1, nickname: "เอ", gross: null, points: 34, to_par: null, holes_played: 18 },
    { place: 2, nickname: "บี", gross: null, points: 0, to_par: null, holes_played: 18 },
  ]);
  assert.deepEqual(head.slice(5, 8), ['"Gross"', '"แต้ม Stableford"', '"เทียบพาร์"']);
  assert.deepEqual(pickupCard.slice(5, 8), ['""', '"34"', '""']);
  assert.deepEqual(zeroPoints.slice(5, 8), ['""', '"0"', '""']);
  assert.equal(pickupCard.length, head.length);
});

test("Double Peoria preserves signed handicap, gross and Net on export", () => {
  const [head, row] = rows("double_peoria", [
    { place: 1, nickname: "บี", gross: 90, points: null, playing_handicap: 16, net: 74, to_par: 2, holes_played: 18 },
  ]);
  assert.deepEqual(head.slice(5, 9), ['"Gross"', '"แต้มต่อ"', '"Net"', '"เทียบพาร์"']);
  assert.deepEqual(row.slice(5, 9), ['"90"', '"16"', '"74"', '"2"']);
  assert.equal(row.length, head.length);
});
