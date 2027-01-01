import assert from "node:assert/strict";
import test from "node:test";
import {autoSizes,average,divideTeams,parseHandicap,spread,swapPlayers,teamSummary} from "../src/app/game-lucky-draw/draw.ts";
const players=(hs)=>hs.map((handicap,i)=>({id:String(i),name:'ชื่อ '+i,handicap}));
const deterministic=(n)=>n-1;
test("balanced example is globally best among two teams of three, random does not use HCP",()=>{
 const p=players([16,18,22,24,28.4,30.4]),r=divideTeams(p,[3,3],"random",[],[],deterministic),b=divideTeams(p,[3,3],"balanced",[],[],deterministic);
 assert.ok(Math.abs(spread(r)-8.9333333333)<1e-6);
 assert.ok(Math.abs(spread(b)-2/3)<1e-6);
 assert.equal(new Set(b.flat().map(x=>x.id)).size,6);
});
test("odd counts, uneven explicit capacities, two or more teams and no duplicate participants",()=>{
 for(const size of [5,9,17,80,200]){
  const p=players(Array.from({length:size},(_,i)=>((i*71)%430)/10-5));
  for(const k of [2,Math.min(5,size)]){
   const sizes=autoSizes(size,k);
   const b=divideTeams(p,sizes,"balanced");
   assert.deepEqual(b.map(t=>t.length),sizes);
   assert.equal(new Set(b.flat().map(x=>x.id)).size,p.length);
   assert.ok(Number.isFinite(spread(b)));
  }
 }
 const p=players([10,15,20,22,24,30,32,40,44]);
 const t=divideTeams(p,[5,4],"balanced");
 assert.equal(t[0].length,5);assert.equal(t[1].length,4);
 assert.ok(spread(t)<2);
});
test("exact small uneven objective minimizes actual mean, not sum",()=>{
 const p=players([1,4,7,10,12]),t=divideTeams(p,[3,2],"balanced");
 let opt=Infinity;
 for(let i=0;i<p.length;i++)for(let j=i+1;j<p.length;j++){
   const right=[p[i],p[j]],left=p.filter((_,k)=>k!==i&&k!==j);
   opt=Math.min(opt,Math.abs(average(left)-average(right)));
 }
 assert.ok(Math.abs(spread(t)-opt)<1e-8);
});
test("locked teams stay unchanged and swaps cannot move a locked member",()=>{
 const p=players([1,2,3,4,5,6,7,8,9]),a=divideTeams(p,[3,3,3],"random");
 const b=divideTeams(p,[3,3,3],"balanced",a,[true,false,false]);
 assert.deepEqual(a[0],b[0]);assert.equal(new Set(b.flat().map(x=>x.id)).size,9);
 assert.throws(()=>swapPlayers(b,b[0][0].id,b[1][0].id,[true,false,false]),/ล็อก/);
 const c=swapPlayers(b,b[1][0].id,b[2][0].id,[true,false,false]);
 assert.deepEqual(c[0],b[0]);assert.equal(c[1][0].id,b[2][0].id);
 assert.equal(c[2][0].id,b[1][0].id);
});
test("missing HCP requires input only in balanced mode; zero, negative, duplicate names and decimals stay valid",()=>{
 const p=players([0,-2.5,null,32.4]);p[1].name=p[0].name;
 const r=divideTeams(p,[2,2],"random");
 assert.equal(spread(r),null);assert.throws(()=>divideTeams(p,[2,2],"balanced"),/Handicap/);
 const valid=p.map(x=>x.handicap===null?{...x,handicap:6}:x);assert.ok(Number.isFinite(spread(divideTeams(valid,[2,2],"balanced"))));
 assert.equal(parseHandicap("0"),0);assert.equal(parseHandicap(""),null);assert.equal(parseHandicap("-2.5"),-2.5);
 assert.throws(()=>parseHandicap("Infinity"));assert.throws(()=>divideTeams(p,[3,3],"random"));assert.throws(()=>divideTeams([p[0],p[0]],[1,1],"random"));
 assert.match(teamSummary(r,"random"),/HCP –/);
});
