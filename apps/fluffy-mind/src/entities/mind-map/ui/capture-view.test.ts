import assert from "node:assert/strict";
import test from "node:test";
import { captureScale } from "./capture-view.ts";

test("captureScale keeps device resolution when the canvas already fits", () => {
  assert.equal(captureScale(800, 600, 2, 1600), 2);
});

test("captureScale shrinks the long side to maxSide", () => {
  assert.equal(captureScale(1200, 3200, 2, 1600), 0.5);
  assert.equal(captureScale(2400, 900, 1, 1600) * 2400, 1600);
});
