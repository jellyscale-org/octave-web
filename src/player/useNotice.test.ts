import assert from "node:assert/strict";
import { test } from "node:test";
import type { RefusedSound } from "./audioChoices.ts";
import { slowToTell, soundToTell } from "./useNotice.ts";

const french: RefusedSound = { id: "fr", picked: "French", previous: "English", asking: false };
const waiting: RefusedSound = { ...french, previous: undefined, asking: true };

test("a sound that failed is told only once the new Play has answered", () => {
  assert.equal(soundToTell(undefined, waiting), undefined);
  assert.equal(soundToTell(undefined, french), french);
});

test("words already up stay as they are while the film starts again, and go once told or another sound fails", () => {
  assert.equal(soundToTell(french, waiting), french);
  assert.equal(soundToTell(french, { ...french, previous: "German" }), french);
  assert.equal(soundToTell(french, undefined), undefined);
  const spanish: RefusedSound = { ...french, id: "es", picked: "Spanish" };
  assert.equal(soundToTell(french, spanish), spanish);
  assert.equal(soundToTell(french, { ...spanish, asking: true }), undefined);
});

test("subtitles long on their way are told of, but not while a new Play is on its way, nor forced ones shown by themselves", () => {
  const rows = [{ id: "full", label: "English" }, { id: "signs", label: "Signs", forced: true }];
  const tracks = { audio: [], subtitles: rows, late: { id: "full", slow: true } };
  assert.equal(slowToTell(tracks, undefined)?.label, "English");
  assert.equal(slowToTell({ ...tracks, pendingSubtitleId: "signs" }, undefined), undefined);
  assert.equal(slowToTell({ ...tracks, late: { id: "full", slow: false } }, undefined), undefined);
  assert.equal(slowToTell({ ...tracks, late: { id: "signs", slow: true } }, undefined), undefined);
  assert.equal(slowToTell({ ...tracks, late: { id: "signs", slow: true } }, "signs")?.label, "Signs");
});
