import test from "node:test";
import assert from "node:assert/strict";
import {sharedPlayerName} from "../src/lib/sharedPlayerName.ts";
test("nickname followed by first name only, no redundant suffix",()=>{
  assert.equal(sharedPlayerName(" ไอซ์ "," ธนา "),"ไอซ์ (ธนา)");
  assert.equal(sharedPlayerName("ICE","ice"),"ICE");
  assert.equal(sharedPlayerName(null,"ธนา"),"ธนา");
  assert.equal(sharedPlayerName("ไอซ์",null),"ไอซ์");
  assert.equal(sharedPlayerName(" "," "),"ไม่ระบุชื่อ");
  assert.equal(sharedPlayerName(null,null,"ฉัน"),"ฉัน");
});
