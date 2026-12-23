import assert from "node:assert/strict";
import { test } from "node:test";
import type { RefusedSound } from "./audioChoices.ts";
import { soundToTell } from "./useNotice.ts";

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
