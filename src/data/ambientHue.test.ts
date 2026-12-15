import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ambientBin, nameBin, type HueBin } from "./ambientHue.ts";

interface Cases {
  width: number;
  height: number;
  pictures: { name: string; expected: HueBin; pixels: string[] }[];
  names: { name: string; expected: number }[];
}

const cases: Cases = JSON.parse(readFileSync(new URL("../../spec/cases/ambient-hue.json", import.meta.url), "utf8"));

// As a canvas gives them: red, green, blue and an opaque alpha for each pixel.
function canvasPixels(hexes: readonly string[]): Uint8ClampedArray {
  return Uint8ClampedArray.from(hexes.flatMap((hex) => [1, 3, 5].map((start) => parseInt(hex.slice(start, start + 2), 16)).concat(255)));
}

test("each shared picture gives its hue bin, or neutral", () => {
  for (const picture of cases.pictures) {
    assert.equal(picture.pixels.length, cases.width * cases.height, picture.name);
    assert.equal(ambientBin(canvasPixels(picture.pixels)), picture.expected, picture.name);
  }
});

test("a title with no picture takes its bin from its name", () => {
  for (const { name, expected } of cases.names) assert.equal(nameBin(name), expected, name);
});

test("a fully transparent picture has no color", () => {
  assert.equal(ambientBin(new Uint8ClampedArray(cases.width * cases.height * 4)), "neutral");
});
