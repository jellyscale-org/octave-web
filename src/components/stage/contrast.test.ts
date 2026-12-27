import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { brightestUnder, emptyMap, foldStrip, type FootFade, type Placement } from "./brightMap.ts";
import { leastStrength, luminance, over, type Need, type Rgb } from "./contrast.ts";

const ground: Rgb = [16, 16, 16];
const white: Rgb = [255, 255, 255];
const secondary: Rgb = [170, 165, 157];
const ring: Rgb = [242, 154, 192];
const foot: FootFade = { share: 0.4, shareAt: 0.14, wholeAt: 0.34 };

interface Tone {
  $value: { hex: string };
}

// Every title's own ground and secondary text: one row per hue bin, and the neutral row.
const ambient: Record<string, Record<string, Tone>> = JSON.parse(
  readFileSync(new URL("../../../design/tokens/primitive/ambient.tokens.json", import.meta.url), "utf8"),
).ref.color.ambient;

function rgbOf(tone: Tone | undefined): Rgb {
  const hex = tone?.$value.hex ?? "#000000";
  return [Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16)];
}

function contrast(first: Rgb, second: Rgb): number {
  const [light, dark] = [luminance(first), luminance(second)].sort((one, other) => other - one);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

// One picture's map: `paint` gives each pixel's color.
function mapOf(width: number, height: number, paint: (column: number, row: number) => Rgb) {
  const map = emptyMap(width, height, 1);
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) pixels.set([...paint(column, row), 255], (row * width + column) * 4);
  }
  foldStrip(map, pixels, width, 0);
  return map;
}

test("over white, on every title's ground, the scrim is the least strength that keeps its secondary words 4.5:1 and rings 3:1, with 5% to spare", () => {
  for (const [bin, row] of Object.entries(ambient)) {
    const [own, words] = [rgbOf(row.ground), rgbOf(row.secondary)];
    const needs: Need[] = [{ under: white, color: words, ratio: 4.5 }, { under: white, color: ring, ratio: 3 }];
    const strength = leastStrength(needs, own, 0.4, 0.94);
    assert.ok(strength < 0.94, `bin ${bin} needs the safe ceiling`);
    assert.ok(contrast(words, over(own, white, strength)) >= 4.5 * 1.05, `bin ${bin}'s words`);
    assert.ok(contrast(ring, over(own, white, strength)) >= 3 * 1.05, `bin ${bin}'s ring`);
    const less = over(own, white, strength - 0.01);
    assert.ok(contrast(words, less) < 4.5 * 1.05 || contrast(ring, less) < 3 * 1.05, `bin ${bin} could be lighter`);
  }
});

test("over black the scrim rests at its floor, and what no strength can hold keeps the safe ceiling", () => {
  assert.equal(leastStrength([{ under: [0, 0, 0], color: secondary, ratio: 4.5 }], ground, 0.4, 0.94), 0.4);
  assert.equal(leastStrength([{ under: white, color: [60, 60, 60], ratio: 4.5 }], ground, 0.4, 0.94), 0.94);
});

test("a button's words are checked on its own see-through fill over what the scrim leaves", () => {
  const bare = leastStrength([{ under: white, color: [236, 232, 225], ratio: 4.5 }], ground, 0, 0.94);
  const filled = leastStrength([{ under: white, color: [236, 232, 225], ratio: 4.5, fill: { color: [36, 36, 36], share: 0.86 } }], ground, 0, 0.94);
  assert.ok(filled < bare);
});

test("the map keeps a lone bright pixel, and a box near it sees it, while a box far from it does not", () => {
  const map = mapOf(64, 64, (column, row) => (column === 13 && row === 9 ? white : [0, 0, 0]));
  const place: Placement = { width: 64, height: 64, naturalWidth: 64, naturalHeight: 64, across: 0.5, down: 0.5, foot };
  assert.deepEqual(brightestUnder(map, place, { left: 12, top: 4, right: 15, bottom: 7 }, [0, 0, 0]), white);
  assert.deepEqual(brightestUnder(map, place, { left: 40, top: 30, right: 50, bottom: 36 }, [0, 0, 0]), [0, 0, 0]);
});

test("at the stage's foot the picture is faded onto the ground, as the stage draws it", () => {
  const map = mapOf(64, 64, () => white);
  const place: Placement = { width: 64, height: 64, naturalWidth: 64, naturalHeight: 64, across: 0.5, down: 0.5, foot };
  const atFoot = brightestUnder(map, place, { left: 0, top: 62, right: 10, bottom: 64 }, ground);
  const nearTop = brightestUnder(map, place, { left: 0, top: 0, right: 10, bottom: 4 }, ground);
  assert.deepEqual(nearTop, white);
  assert.ok(luminance(atFoot) < luminance(nearTop));
  const aboveTheFade = brightestUnder(map, place, { left: 0, top: 40, right: 10, bottom: 46 }, ground);
  assert.deepEqual(aboveTheFade, white);
});
