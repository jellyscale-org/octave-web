import assert from "node:assert/strict";
import test from "node:test";
import { signsHeldOff, subtitleForC } from "./forcedSubtitles.ts";

const row = (id: string, language: string, marks: { forced?: boolean; textCopy?: boolean; disabled?: boolean } = {}) => ({ id, label: id, language, ...marks });
const menu = [row("french", "fra"), row("signs", "eng", { forced: true }), row("copy", "eng", { textCopy: true }), row("broken", "eng", { disabled: true }), row("english", "eng")];

test("C brings back the track it turned off, signs the viewer picked included", () => {
  assert.equal(subtitleForC(menu, "french", new Set(["french"]), "eng"), "french");
  assert.equal(subtitleForC(menu, "signs", new Set(["signs"]), "eng"), "signs");
});

test("after signs that showed by themselves, C turns on the full track of the sound's language, else the first full one", () => {
  assert.equal(subtitleForC(menu, "signs", new Set(), "en"), "english");
  assert.equal(subtitleForC(menu, undefined, new Set(), "en"), "english");
  assert.equal(subtitleForC(menu, "signs", new Set(), "jpn"), "french");
  assert.equal(subtitleForC(menu, "signs", new Set(), undefined), "french");
});

test("with no full track C brings back the signs it turned off, never a text copy, and nothing where none showed", () => {
  const signsAndCopy = [row("signs", "eng", { forced: true }), row("copy", "eng", { textCopy: true })];
  assert.equal(subtitleForC(signsAndCopy, "signs", new Set(), "eng"), "signs");
  assert.equal(subtitleForC(signsAndCopy, undefined, new Set(), "eng"), undefined);
});

test("the signs a kept Off hides are those of the sound's language", () => {
  assert.equal(signsHeldOff(menu, "en"), "signs");
  assert.equal(signsHeldOff(menu, "jpn"), undefined);
  assert.equal(signsHeldOff(menu, undefined), undefined);
});
