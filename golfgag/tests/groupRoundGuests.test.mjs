import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
// Node strip-types doesn't infer the .ts extension used by Next's resolver.
registerHooks({resolve(specifier, context, nextResolve) {
  if (specifier === "./sharedPlayerName" && context.parentURL?.endsWith("/groupRoundGuests.ts")) {
    return nextResolve(specifier+".ts", context);
  }
  return nextResolve(specifier, context);
}});
const { validateGuestName, groupRoundPlayerName, MAX_GUESTS } = await import("../src/lib/groupRoundGuests.ts");

test("guest nickname trims and rejects duplicate names, control text and overflow", () => {
  assert.equal(validateGuestName("  เพื่อนใหม่  ", []), "เพื่อนใหม่");
  assert.throws(() => validateGuestName(" GUEST ", ["guest"]), /มีชื่อ/);
  assert.throws(() => validateGuestName("  ", []), /กรุณากรอก/);
  assert.throws(() => validateGuestName("a".repeat(41), []), /กรุณากรอก/);
  assert.throws(() => validateGuestName("bad\nname", []), /กรุณากรอก/);
  assert.throws(() => validateGuestName("new", Array.from({length:MAX_GUESTS}, (_,i)=>String(i))), /สูงสุด/);
});
test("guest labels remain distinguishable without member profile or stored full-name fallback", () => {
  assert.equal(groupRoundPlayerName({user_id:null,guest_name:"เพื่อน"}), "เพื่อน (Guest)");
  assert.equal(groupRoundPlayerName({user_id:"real",nickname:"ไอซ์",full_name:"ชื่อจริง",guest_name:"ignored"}), "ไอซ์ (ชื่อจริง)");
  assert.equal(groupRoundPlayerName({user_id:"real"}), "ไม่ระบุชื่อ");
});
