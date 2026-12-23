import assert from "node:assert/strict";
import test from "node:test";
import {thresholds,experienceLevel} from "../src/lib/golfExperience.ts";
test("35 levels use agreed minimum EXP, from mint Rookie to ruby Legend",()=>{
  assert.equal(thresholds.length,35);
  assert.equal(thresholds.at(-1),800);
  thresholds.forEach((x,i)=>{
    assert.equal(experienceLevel(x).level,i+1);
    if(i)assert.equal(experienceLevel(x-.5).level,i);
  });
  assert.equal(experienceLevel(0).stage,"Rookie");
  assert.equal(experienceLevel(0).color,"Mint");
  assert.equal(experienceLevel(800).stage,"Legend");
  assert.equal(experienceLevel(800).color,"Ruby");
});
test("half-point progression, zero floor and level cap preserve actual XP",()=>{
  assert.equal(experienceLevel(31.5).remaining,.5);
  assert.equal(experienceLevel(-5).level,1);
  assert.equal(experienceLevel(1000).level,35);
  assert.equal(experienceLevel(1000).percent,100);
  assert.equal(experienceLevel(1000).exp,1000);
  assert.equal(experienceLevel(1000).next,null);
});
