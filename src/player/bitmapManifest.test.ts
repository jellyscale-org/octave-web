import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cuesAt, readManifest, wantedWindows } from "./bitmapManifest.ts";

const folder = new URL("../../spec/contract/fixtures/subtitles/bitmap/", import.meta.url);
const sets = ["hd", "sd", "gap", "tv-small-memory"];

function read<Shape = unknown>(name: string): Shape {
  return JSON.parse(readFileSync(new URL(name, folder), "utf8"));
}

const manifestOf = (set: string) => readManifest(read(`${set}/manifest.json`));

test("every published list of cues is read as sent, a partial one included", () => {
  for (const name of [...sets.map((set) => `${set}/manifest.json`), "hd/manifest-progressive.json", "sd/manifest-progressive.json"]) {
    assert.deepEqual(readManifest(read(name)), read(name), name);
  }
});

test("a list with a size no picture could have is not read", () => {
  const manifest = read<{ canvas: object; cues: { objects: object[] }[] }>("hd/manifest.json");
  const object = manifest.cues[0]?.objects[0];
  const withObject = (change: object) => ({ ...manifest, cues: [{ ...manifest.cues[0], objects: [{ ...object, ...change }] }] });
  const refused = [
    { ...manifest, canvas: { width: 100_000, height: 1038 } },
    { ...manifest, windowMs: 0 },
    { ...manifest, cues: "none" },
    withObject({ width: 100_000 }),
    withObject({ height: 0 }),
    withObject({ off: -1 }),
    withObject({ len: 2 ** 31 }),
    withObject({ x: 0.5 }),
  ];
  for (const body of refused) assert.throws(() => readManifest(body));
});

test("the cues drawn at a time are the ones the published probes show", () => {
  for (const set of sets) {
    const manifest = manifestOf(set);
    for (const probe of read<{ probes: { cueClockMs: number; shows: number[]; why: string }[] }>(`${set}/expected-cues.json`).probes) {
      const shown = cuesAt(manifest, probe.cueClockMs).map((cue) => manifest.cues.indexOf(cue));
      assert.deepEqual(shown, probe.shows, `${set}: ${probe.why}`);
    }
  }
});

test("the pictures asked for are the current window's, with the next one near its end", () => {
  const manifest = manifestOf("hd");
  assert.deepEqual(wantedWindows(manifest, 1_000), [0]);
  assert.deepEqual(wantedWindows(manifest, 270_000), [0, 1]);
  assert.deepEqual(wantedWindows(manifest, 899_000), [2], "no window past the last");
  assert.deepEqual(wantedWindows(manifest, 900_000), []);
});

test("after a jump into a window, the one before is asked for while a cue from it still shows", () => {
  const manifest = manifestOf("hd");
  assert.deepEqual(wantedWindows(manifest, 300_500), [1, 0]);
  assert.deepEqual(wantedWindows(manifest, 301_500), [1]);
  const partial = readManifest(read("hd/manifest-progressive.json"));
  assert.deepEqual(wantedWindows(partial, 600_500), [2, 1], "a window not yet listed may hold such a cue");
  assert.deepEqual(wantedWindows(partial, 620_000), [2]);
});
