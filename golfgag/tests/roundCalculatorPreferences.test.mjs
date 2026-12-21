import assert from "node:assert/strict";
import test from "node:test";
import { calculatorPreferenceKey, readCalculatorPreferences, writeCalculatorPreferences, readMainPreferences, readBestPreferences } from "../src/lib/roundCalculatorPreferences.ts";

test("preferences are isolated by account, scorecard type, round and roster", () => {
  const ids = ["A","B"];
  const key = calculatorPreferenceKey("me","group","round1",ids);
  assert.equal(key,calculatorPreferenceKey("me","group","round1",["B","A"]));
  for (const other of [
    calculatorPreferenceKey("someone","group","round1",ids),
    calculatorPreferenceKey("me","casual","round1",ids),
    calculatorPreferenceKey("me","group","round2",ids),
    calculatorPreferenceKey("me","group","round1",["A","C"]),
  ]) assert.notEqual(key,other);
  assert.equal(calculatorPreferenceKey(null,"group","round1",ids),null);
});

test("restoring Dogfight keeps an empty selection and ignores malformed preferences", () => {
  const ids=["A","B"];
  assert.deepEqual(readMainPreferences({game:"best",rate:"20.50",birdieDouble:false,turbo:true,selectedIds:[]},ids),
    {game:"best",rate:"20.50",birdieDouble:false,turbo:true,selectedIds:[]});
  assert.deepEqual(readMainPreferences({game:"bad",rate:"1234567890",turbo:"true",selectedIds:["A","X",null,"A"]},ids),
    {game:"dogfight",rate:"",birdieDouble:true,turbo:false,selectedIds:["A"]});
});

test("restoring Best validates sizes, bonus flags and team assignments", () => {
  const ids=["A","B","C","D"];
  assert.deepEqual(readBestPreferences({count:2,size:2,best:2,method:"hole",payout:2,assignments:{A:0,B:1,C:2,D:3,X:0},price:"52",turbo:true,applyTeamBonus:true},ids),
    {count:2,size:2,best:2,method:"hole",payout:2,assignments:{A:0,B:1},price:"52",turbo:true,applyTeamBonus:true});
  const bad=readBestPreferences({size:10,best:2,payout:4,assignments:null,price:7,turbo:"true"},ids);
  assert.deepEqual(bad,{count:3,size:1,best:1,method:"person",payout:0,assignments:{},price:"",turbo:false,applyTeamBonus:false});
});

test("corrupt or denied storage falls back without breaking the calculator", () => {
  const memory=new Map();
  globalThis.window={localStorage:{getItem:(key)=>memory.get(key),setItem:(key,value)=>memory.set(key,value)}};
  try {
    const key=calculatorPreferenceKey("me","group","round1",["A","B"]);
    writeCalculatorPreferences(key,{rate:"20",turbo:true});
    assert.deepEqual(readCalculatorPreferences(key),{rate:"20",turbo:true});
    memory.set(key,"{not JSON");
    assert.equal(readCalculatorPreferences(key),null);
    Object.defineProperty(window,"localStorage",{get(){throw Error("blocked");}});
    assert.equal(readCalculatorPreferences(key),null);
    assert.doesNotThrow(()=>writeCalculatorPreferences(key,{rate:"20"}));
  } finally { delete globalThis.window; }
});

test("uneven team setting restores with the configured Best and roster", () => {
  const ids=["A","B","C","D","E"];
  const config={count:2,size:0,best:2,assignments:{A:0,B:0,C:0,D:1,E:1},price:"20",turbo:true};
  const restored=readBestPreferences(JSON.parse(JSON.stringify(config)),ids);
  for (const [key,value] of Object.entries(config)) assert.deepEqual(restored[key],value);
  assert.equal(readBestPreferences({...config,best:3},ids).best,1);
});
