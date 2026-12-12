import assert from "node:assert/strict";
import test from "node:test";
import { wheelColors, wheelStopAngle } from "../src/app/game-lucky-draw/wheel.ts";

test("the pointer lands in the middle of every possible winning sector", () => {
  for (let count = 1; count <= 200; count++) {
    for (let index = 0; index < count; index++) {
      const angle = wheelStopAngle(count, index);
      assert.ok(angle >= 5 * 360 && angle < 6 * 360);
      const pointerRelative = (360 - angle % 360) % 360;
      assert.equal(Math.floor(pointerRelative / (360 / count)), index);
      assert.ok(Math.abs(pointerRelative - (index + 0.5) * 360 / count) < 1e-8);
    }
  }
});

test("works with one eligible participant and renders tightly packed wheels without changing odds", () => {
  assert.equal(wheelColors(1), "conic-gradient(#236248 0% 100%)");
  assert.equal(wheelColors(200).split(",").length, 200);
  assert.equal(wheelColors(0).split(",").length, 6);
});
