import test from "node:test";
import assert from "node:assert/strict";
import { readRecoveryLink, recoveryDestination, resetRequestMessage } from "../src/lib/passwordRecovery.ts";

test("recognizes only a complete recovery callback", () => {
  assert.deepEqual(readRecoveryLink("", "#type=recovery&access_token=fixture-access&refresh_token=fixture-refresh"), {
    state: "ready", access_token: "fixture-access", refresh_token: "fixture-refresh",
  });
  assert.deepEqual(readRecoveryLink("", ""), { state: "invalid" });
  assert.deepEqual(readRecoveryLink("", "#type=signup&access_token=fixture&refresh_token=fixture"), { state: "invalid" });
  assert.deepEqual(readRecoveryLink("", "#type=recovery&access_token=fixture"), { state: "invalid" });
});

test("handles expired callbacks and forwards only recognized recovery links from the home page", () => {
  assert.deepEqual(readRecoveryLink("", "#error_code=otp_expired"), { state: "expired" });
  assert.deepEqual(readRecoveryLink("?error_code=flow_state_expired", ""), { state: "expired" });
  assert.equal(recoveryDestination("#type=signup&access_token=fixture&refresh_token=fixture"), null);
  const callback = "#type=recovery&access_token=fixture&refresh_token=fixture";
  assert.equal(recoveryDestination(callback), "/reset-password" + callback);
});

test("shows the same receipt message for an accepted request or unknown email", () => {
  assert.deepEqual(resetRequestMessage(), resetRequestMessage({ code: "user_not_found" }));
  assert.deepEqual(resetRequestMessage(), resetRequestMessage({ code: "email_not_confirmed" }));
  assert.match(resetRequestMessage({ status: 429 }).text, /ถี่เกินไป/);
  assert.equal(resetRequestMessage({ status: 500 }).success, false);
});
