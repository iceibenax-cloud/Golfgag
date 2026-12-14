import assert from "node:assert/strict";
import test from "node:test";
import { settleRankedRound } from "../src/lib/roundGameTotals.ts";

const players = ["ice", "nong", "art", "warm", "think"].map(id => ({id, name:id}));
const config = [2, 1, 0, -1, -2];
const hole = (number, par = 4) => ({number, par});
const score = (n, strokes) => Object.fromEntries(strokes.flatMap((v, i) => v === null ? [] : [[players[i].id + "-" + n, String(v)]]));
const settle = (holes, card, options, ranks = config, people = players) => settleRankedRound(people, holes, card, ranks, options);
const baht = row => row.amounts.map(x => x / 100);

test("four-way head split keeps the 60-baht winner pool, subject to the round cap", () => {
  const card = score(3,[7,5,5,5,5]);
  assert.deepEqual(baht(settle([hole(3)],card)[0]),[-60,15,15,15,15]);
  assert.deepEqual(baht(settle([hole(3)],card,{capSatang:4000})[0]),[-40,10,10,10,10]);
  assert.deepEqual(baht(settle([hole(3)],card,{},[3,2,0,-2,-3])[0]),[-80,20,20,20,20]);
});
test("two-way head and three-way tail use the specified split, with or without turbo", () => {
  const card = score(9,[5,6,5,6,6]);
  assert.deepEqual(baht(settle([hole(9)],card)[0]),[30,-20,30,-20,-20]);
  assert.deepEqual(baht(settle([hole(9)],card,{turbo:true})[0]),[60,-40,60,-40,-40]);
});
test("middle three wait together and outer birdie settles immediately", () => {
  const holes = [hole(6,3),hole(7,5),hole(8,3),hole(9)];
  const first = score(6,[2,3,3,3,4]);
  const stillTied = score(7,[null,6,5,6,null]);
  const distinct = score(8,[null,4,3,5,null]);
  const partial = settle(holes,{...first,...stillTied})[0];
  assert.equal(partial.status,"partial");
  assert.deepEqual(baht(partial),[80,0,0,0,-80]);
  const rows = settle(holes,{...first,...stillTied,...distinct},{turbo:true});
  assert.equal(rows[0].status,"counted");
  assert.deepEqual(baht(rows[0]),[80,0,40,-40,-80]);
  assert.equal(rows[2].status,"incomplete");
  assert.equal(settle(holes,{...first,...distinct})[0].status,"partial", "must not skip missing next-hole scores");
});
test("five equal scores void immediately independent of future scores or turbo", () => {
  const rows = settle([hole(9),hole(10)],{...score(9,[3,3,3,3,3]),...score(10,[4,5,6,7,8])},{turbo:true});
  assert.equal(rows[0].status,"void");
  assert.deepEqual(baht(rows[0]),[0,0,0,0,0]);
  assert.equal(rows[1].status,"counted");
});
test("birdie ×2, eagle ×3, turbo ×2, and birdie plus turbo ×4", () => {
  const headsUp = players.slice(0,2);
  for (const [winner,turbo,value] of [[4,false,20],[3,false,40],[2,false,60],[4,true,40],[3,true,80],[2,true,80]]) {
    const [row] = settle([hole(9)],score(9,[winner,6]),{turbo},[1,-1],headsUp);
    assert.deepEqual(baht(row),[value,-value]);
    assert.equal(row.capped,winner===2&&turbo);
  }
});
test("the higher multiplier funds proportional losses and always respects the per-person origin cap", () => {
  const [row] = settle([hole(9)],score(9,[3,4,5,6,7]),{turbo:true});
  assert(row.capped);
  assert.deepEqual(baht(row),[96,24,0,-40,-80]);
  const card = {...score(9,[2,3,3,3,4]),...score(10,[null,7,6,8,null])};
  assert.deepEqual(baht(settle([hole(9,3),hole(10)],card,{turbo:true})[0]),[80,0,80,-80,-80]);
  assert.deepEqual(baht(settle([hole(9)],score(9,[2,6]),{turbo:true,capSatang:12000},[1,-1],players.slice(0,2))[0]),[120,-120]);
  assert.deepEqual(settle([hole(9)],card,{capSatang:100000000}),[]);
});
test("winner amounts are preserved when loss ranks tie, without waiting on another hole", () => {
  const card = {...score(8,[4,5,6,7,7]),...score(9,[null,null,null,5,6])};
  const [result] = settle([hole(8),hole(9)],card,{turbo:true});
  assert.equal(result.status,"counted");
  assert.deepEqual(baht(result),[40,20,0,-30,-30]);
  assert.deepEqual(baht(settle([hole(8)],score(8,[4,5,6,6,6]))[0]),[40,20,-20,-20,-20]);
});

test("tied heads and tails follow edited rank amounts, not fixed values", () => {
  const [row] = settle([hole(1)],score(1,[4,4,5,5,5]),{},[3,3,0,-2,-4]);
  assert.deepEqual(baht(row),[60,60,-40,-40,-40]);
});

test("exhaustive five-player score combinations are zero-sum and Never exceed the cap", () => {
  for (let code = 0; code < 5**5; code++) {
    const scores = players.map((_, i) => 2 + (Math.floor(code / (5**i)) % 5));
    for (const capSatang of [1,3999,8000]) {
      const [row] = settle([hole(9)],score(9,scores),{turbo:true,capSatang});
      assert(row.amounts.every(x => Number.isInteger(x) && x >= -capSatang));
      assert.equal(row.amounts.reduce((a,b) => a+b,0),0);
    }
  }
});

test("all equal voids the hole for three through six players", () => {
  for (const size of [3,4,5,6]) {
    const people = Array.from({length:size},(_, i) => ({ id: String(i), name: String(i) }));
    const ranks = people.map((_,i) => i===0 ? 1 : i===size-1 ? -1 : 0);
    const card = Object.fromEntries(people.map(({id}) => [id+"-1","4"]));
    const [result] = settle([hole(1)],card,{},ranks,people);
    assert.equal(result.status,"void");
    assert.deepEqual(baht(result),people.map(()=>0));
  }
});

test("four-player tie across the paid and receiving ranks nets to zero", () => {
  const [result] = settle([hole(1)],score(1,[4,5,5,6]),{},[1,1,-1,-1],players.slice(0,4));
  assert.deepEqual(baht(result),[20,0,0,-20]);
});

test("a sole five-player winner receives their 40; four tied trailers split the loss", () => {
  assert.deepEqual(baht(settle([hole(1)],score(1,[4,5,5,5,5]))[0]),[40,-10,-10,-10,-10]);
});

test("six-player tied winners share the greatest divisible pot without favoritism", () => {
  const six = [...players,{id:"f",name:"f"}];
  const cards = {...score(1,[4,4,4,5,6]),"f-1":"7"};
  const [row] = settle([hole(1)],cards,{},[1,0,0,0,0,-1],six);
  assert.equal(row.rounded,true);
  assert.deepEqual(row.amounts,[666,666,666,0,0,-1998]);
});

test("six-player combinations always balance after multipliers and caps regardless of roster order", () => {
  const six = [...players,{id:"f",name:"f"}];
  const config = [2,1,0,0,-1,-2];
  for(let code=0;code<4096;code++) {
    const card=Object.fromEntries(six.map(({id},i)=>[id+"-9",String(2+(code>>(i*2)&3))]));
    const options={turbo:true,capSatang:code%2===0?8000:3901};
    const [row]=settle([hole(9)],card,options,config,six);
    assert(row.amounts.every(x=>Number.isInteger(x)&&x>=-options.capSatang));
    assert.equal(row.amounts.reduce((a,b)=>a+b,0),0);
    assert.equal(row.status==="incomplete",false);
    const [other]=settle([hole(9)],card,options,config,[...six].reverse());
    assert.deepEqual(other.amounts,[...row.amounts].reverse());
  }
});
