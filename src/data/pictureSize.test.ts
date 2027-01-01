import assert from "node:assert/strict";
import { test } from "node:test";
import { heldWidth, neededWidth, noteHeld, noteSizedFailed, sizedAddress, widthFor } from "./pictureSize.ts";

const link = (name: string) => `https://app.test/api/stream/v1/pictures/${name}/poster/invented`;
const poster = 600 / 900;

test("the smallest offered width that covers the slot is asked for, and the original beyond the largest", () => {
  assert.equal(widthFor(200), 300);
  assert.equal(widthFor(300), 300);
  assert.equal(widthFor(301), 600);
  assert.equal(widthFor(601), 1920);
  assert.equal(widthFor(2880), Infinity);
});

test("a slot needs its width on screen at the screen's density", () => {
  assert.equal(neededWidth({ width: 200, height: 300 }, poster, false, 2), 400);
  // Shown whole in a wider box, the picture is only as wide as the box's height lets it be.
  assert.equal(neededWidth({ width: 800, height: 300 }, poster, false, 1), 200);
  // Cropped to fill a tall box, it is drawn wider than the box.
  assert.equal(neededWidth({ width: 400, height: 900 }, 16 / 9, true, 1), 1600);
});

test("a server's picture is asked for at a width; the original and the sample's pictures are asked for as they are", () => {
  assert.equal(sizedAddress(link("a"), 600), `${link("a")}?w=600`);
  assert.equal(sizedAddress(link("a"), Infinity), link("a"));
  assert.equal(sizedAddress("./assets/p-ironwood.webp", 600), "./assets/p-ironwood.webp");
});

test("a sized picture that fails gives way to the original, everywhere and once", () => {
  assert.equal(noteSizedFailed(link("b"), `${link("b")}?w=300`), true);
  assert.equal(sizedAddress(link("b"), 600), link("b"));
  assert.equal(noteSizedFailed(link("b"), link("b")), false);
});

test("the widest copy already loaded is remembered, so a picture is never swapped for a softer one", () => {
  assert.equal(heldWidth(link("c")), undefined);
  noteHeld(link("c"), 600);
  noteHeld(link("c"), 300);
  assert.equal(heldWidth(link("c")), 600);
});
