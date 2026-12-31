import test from "node:test";
import assert from "node:assert/strict";
import { bangkokToday,collectRoundShortcuts,groupStartPath } from "../src/lib/homeRoundShortcuts.ts";
const row=(id,play_date,created_at,overrides={})=>({id,play_date,created_at,round_name:id,course_name:"สนาม",closed_at:null,...overrides});
test("Bangkok day boundary and encoded group shortcut",()=>{
  assert.equal(bangkokToday(new Date("2026-12-30T16:59:59Z")),"2026-12-30");
  assert.equal(bangkokToday(new Date("2026-12-30T17:00:00Z")),"2026-12-31");
  assert.equal(groupStartPath("g/unsafe"),"/group/g%2Funsafe?start=group");
});
test("resume includes only open current-day or older personal/member rounds, newest first, dedupes",()=>{
  const personal=[row("old","2026-12-30","2026-12-30T15:00:00Z"),row("closed","2026-12-31","2026-12-31T00:00:00Z",{closed_at:"2026-12-31T01:00:00Z"}),row("future","2027-01-01","2026-12-31T01:00:00Z")];
  const current=row("group-current","2026-12-31","2026-12-31T00:00:00Z",{group_id:"g1"});
  const group=[current,current,row("unrelated","2026-12-31","2026-12-31T02:00:00Z",{group_id:"g2"})];
  const results=collectRoundShortcuts(personal,group,[{id:"g1",group_name:"ก๊วน A"}],"2026-12-31");
  assert.deepEqual(results.map(r=>r.path),["/group/g1/round/group-current","/start-round/old"]);
  assert.equal(results[0].groupName,"ก๊วน A");
});

test("round picker keeps all eligible rounds, not just the first six",()=>{
 const personal=Array.from({length:72},(_,i)=>row("round"+i,"2026-12-30","2026-12-30T15:00:00Z"));
 const results=collectRoundShortcuts(personal,[],[],"2026-12-31");
 assert.equal(results.length,72);
});
