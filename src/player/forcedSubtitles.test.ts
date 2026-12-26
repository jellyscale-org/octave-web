import assert from "node:assert/strict";
import test from "node:test";
import type { Track } from "../contract/models.ts";
import { forcedSubtitle, subtitleForC } from "./forcedSubtitles.ts";

const track = (id: string, language: string | null, marks: Partial<Track> = {}): Track => ({
  id, language, kind: "subtitle", default: false, forced: true, hearingImpaired: false, commentary: false,
  audioDescription: false, beside: false, channels: null, codec: "subrip", image: false, text: true, title: null, ...marks,
});
const sound = (language: string | null) => track("sound", language, { kind: "audio", forced: false });
const picture: Partial<Track> = { image: true, text: false, codec: "hdmv_pgs_subtitle" };

test("shows the signs of the sound's language, whichever code names it", () => {
  assert.equal(forcedSubtitle(sound("eng"), [track("french", "fra"), track("english", "en")]), "english");
});

test("shows nothing without a sound whose language is known", () => {
  assert.equal(forcedSubtitle(sound(null), [track("english", "eng")]), undefined);
  assert.equal(forcedSubtitle(sound("und"), [track("unknown", "und")]), undefined);
  assert.equal(forcedSubtitle(undefined, [track("english", "eng")]), undefined);
});

test("never takes a track's title for the server's own mark", () => {
  const titled = [track("signs", "eng", { forced: false, title: "Signs & Songs" }), track("full", "eng", { forced: false, title: "Forced" })];
  assert.equal(forcedSubtitle(sound("eng"), titled), undefined);
});

test("leaves out what can't be shown, a text copy and a commentary", () => {
  const unfit = [
    track("beside-pictures", "eng", { ...picture, beside: true }),
    track("neither", "eng", { text: false }),
    track("copy", "eng", { derivedFrom: "pictures" }),
    track("talk", "eng", { commentary: true }),
  ];
  assert.equal(forcedSubtitle(sound("eng"), unfit), undefined);
});

test("takes text before pictures, then the sound's own code, then plain signs, then the first declared", () => {
  const pictures = track("pictures", "eng", picture);
  const otherCode = track("other-code", "en-GB");
  const forHearing = track("hearing", "eng", { hearingImpaired: true });
  const plain = track("plain", "eng");
  const pick = (tracks: Track[]) => forcedSubtitle(sound("eng"), tracks);
  assert.equal(pick([pictures, otherCode]), "other-code");
  assert.equal(pick([otherCode, forHearing]), "hearing");
  assert.equal(pick([forHearing, plain]), "plain");
  assert.equal(pick([plain, track("second", "eng")]), "plain");
  assert.equal(pick([pictures]), "pictures");
});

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
