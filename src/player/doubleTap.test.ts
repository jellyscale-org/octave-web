import assert from "node:assert/strict";
import { test } from "node:test";
import { pictureBox, tapSide } from "./doubleTap.ts";

// An upright phone: a wide film across the middle of a tall window, black above and below.
const upright = pictureBox({ width: 390, height: 844 }, { width: 1920, height: 1080 });
// The same phone sideways: black at both sides.
const sideways = pictureBox({ width: 844, height: 390 }, { width: 1920, height: 1080 });

test("the outer thirds of the picture skip, and its middle doesn't", () => {
  assert.equal(tapSide(upright, 20, 422), "back");
  assert.equal(tapSide(upright, 195, 422), undefined);
  assert.equal(tapSide(upright, 370, 422), "forward");
});

test("the black around the picture skips nothing", () => {
  assert.equal(tapSide(upright, 20, 100), undefined);
  assert.equal(tapSide(upright, 370, 800), undefined);
  assert.equal(tapSide(sideways, 20, 195), undefined);
  assert.equal(tapSide(sideways, 110, 195), "back");
});

test("before the picture's size is known the whole window is it", () => {
  assert.deepEqual(pictureBox({ width: 390, height: 844 }, { width: 0, height: 0 }), { left: 0, top: 0, width: 390, height: 844 });
});
