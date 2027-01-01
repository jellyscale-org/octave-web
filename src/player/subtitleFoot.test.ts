import assert from "node:assert/strict";
import test from "node:test";
import { subtitleFoot, subtitleSize } from "./subtitleFoot.ts";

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

const film = { width: 1920, height: 1080 };

test("subtitles are a twentieth of the picture's height, not of the window around it", () => {
  assert.equal(subtitleSize({ width: 1440, height: 900 }, film), 40.5);
});

test("in a small window they are 4.4% of the picture's height", () => {
  assert.equal(subtitleSize({ width: 844, height: 390 }, film), 390 * 0.044);
  assert.equal(subtitleSize({ width: 599, height: 1200 }, { width: 1080, height: 1920 }), ((599 * 1920) / 1080) * 0.044);
});

test("in a small window they are never under 16 px", () => {
  assert.equal(subtitleSize({ width: 390, height: 844 }, film), 16);
});

test("until the picture's size is known they have no size of their own", () => {
  assert.equal(subtitleSize(film, { width: 0, height: 0 }), undefined);
});
