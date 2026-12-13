import assert from "node:assert/strict";
import test from "node:test";
import { formatRoundGameShare } from "../src/lib/roundGameShare.ts";

test("LINE round summary has the selected players, signs, amount, and hole count", () => {
  const text = formatRoundGameShare({
    mode:"หมากัด", counted:9, holes:18, unit:"แต้ม",
    totals:[{name:"ไอซ์",value:4,satang:8000},{name:"วอร์ม",value:-4,satang:-8000}],
  });
  assert.equal(text, "⛳ สรุปยอด หมากัด\nนับ 9/18 หลุม\n\nไอซ์: +4 แต้ม (+80 บาท)\nวอร์ม: -4 แต้ม (-80 บาท)");
});
test("omits money when unavailable, keeps true zero, and lists excluded holes", () => {
  const text = formatRoundGameShare({
    mode:"ได้–รอด–เสียรายหลุม", counted:1, holes:9, unit:"หน่วย",
    totals:[{name:"เอ\nบี",value:-0,satang:0},{name:"ซี",value:1.5}],
    notes:["ไม่นับหลุมที่รอตัดสิน: 9"],
  });
  assert.match(text,/เอ บี: 0 หน่วย \(0 บาท\)/);
  assert.match(text,/ซี: \+1\.5 หน่วย\n\nไม่นับหลุมที่รอตัดสิน: 9/);
});
