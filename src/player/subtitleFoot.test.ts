import assert from "node:assert/strict";
import test from "node:test";
import { subtitleFoot } from "./subtitleFoot.ts";

const wide = { width: 1920, height: 1080 };

test("a picture that fills the window rests its subtitles 8% of its height above the foot", () => {
  assert.equal(subtitleFoot(wide, wide), 86.4);
});

test("black below a picture that fits the window's width adds to the lift", () => {
  const window = { width: 1440, height: 1000 };
  assert.equal(subtitleFoot(window, { width: 1920, height: 1080 }), 95 + 810 * 0.08);
});

test("black at the sides of a picture that fits the window's height adds nothing", () => {
  assert.equal(subtitleFoot({ width: 2400, height: 1000 }, { width: 1920, height: 1080 }), 80);
});

test("until the picture's size is known there is no lift", () => {
  assert.equal(subtitleFoot(wide, { width: 0, height: 0 }), 0);
});
