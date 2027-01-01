import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track } from "../contract/models.ts";
import type { Languages } from "../data/languagePreferences.ts";
import { foreseenSubtitle } from "./foreseenSubtitle.ts";

function track(id: string, kind: Track["kind"], language: string | null, marks: Partial<Track> = {}): Track {
  return {
    id, kind, language, audioDescription: false, beside: false, channels: 2, codec: "x", commentary: false, default: false,
    forced: false, hearingImpaired: false, image: false, text: kind === "subtitle", title: null, ...marks,
  };
}

const subtitle = (id: string, language: string | null, marks: Partial<Track> = {}) => track(id, "subtitle", language, marks);
const sound = (id: string, language: string | null, marks: Partial<Track> = {}) => track(id, "audio", language, marks);
const pictures: Partial<Track> = { text: false, image: true };
const english = sound("sound-en", "eng", { default: true });
const alwaysEnglish: Languages = { audio: null, subtitles: "always", subtitleLanguage: "eng" };
const none: Languages = { audio: null, subtitles: "off", subtitleLanguage: null };

// The sound is French here, so no English signs show by themselves.
const inEnglish = (...subtitles: Track[]) => foreseenSubtitle(alwaysEnglish, undefined, [sound("sound-fr", "fra"), ...subtitles]);
const signsOver = (heard: Track, ...subtitles: Track[]) => foreseenSubtitle(none, undefined, [heard, ...subtitles]);

test("a page names the subtitle in the server's order: the saved language before its base, a full track before the rest, the first on a tie", () => {
  const full = subtitle("full", "eng");
  const deaf = subtitle("deaf", "eng", { hearingImpaired: true });
  const signs = subtitle("signs", "eng", { title: "Signs & Songs" });
  const forced = subtitle("forced", "eng", { forced: true });
  const british = subtitle("british", "eng-GB");
  assert.equal(inEnglish(british, forced), "forced");
  assert.equal(inEnglish(british), "british");
  assert.equal(inEnglish(forced, signs, deaf, full), "full");
  assert.equal(inEnglish(signs, deaf), "deaf");
  assert.equal(inEnglish(forced, signs), "signs");
  assert.equal(inEnglish(full, subtitle("again", "eng")), "full");
  assert.equal(inEnglish(subtitle("fr", "fra")), undefined);
});

// The server's own cases of what a title says: https://github.com/jellyscale-org/jellyscale/blob/main/internal/media/media_test.go
const signsTitles = [
  "Signs & Songs", "signs and songs", "Signs/Songs", "Signs + Songs", "Signs-Songs", "Signs only", "English (Signs Only)", "Songs & Signs",
  "Songs/Signs", "Signs", "Songs", "Forced / Signs", "English (Forced) [Signs & Songs]", "English (Non-Forced) (Signs)", "Signs Only (No Dialogue)",
  "No Dialogue - Signs & Songs", "No Dialogue (Signs)", "Without Dialogue - Signs", "Non-Dialogue Signs", "Signs only (no full dialogue)",
  "Signs & Songs (without full dialogue)", "Signs & Songs (English Dialogue)", "Signs & Songs (for dubbed dialogue)", "Signs (Dialogue-free)",
  "Songs & Signs - Complete", "Full Signs & Songs", "Complete Signs/Songs", "Signs & Songs [Full]", "Karaoke + Signs", "Lyrics + Songs", "OP/ED + Signs",
  "Typeset + Signs", "Signs & Songs (Non-Forced)", "English - Signs", "English (Songs)", "Forced", "English (Forced)", "English (non-forced) (forced)",
];
const fullTitles = [
  "", "English", "English (SDH)", "English (Non-Forced)", "Non-Forced", "No Forced", "Without Forced", "Not Forced", "Unforced", "Enforced",
  "Sign Language", "Designs", "Assigns", "Ensigns", "Songbird", "SDH + Songs", "English SDH, Signs & Songs", "Dialogue & Signs", "Dialogues & Signs",
  "Signs & Dialogue", "Subtitles + Signs", "Subs + Signs", "English (all text, Signs)", "English + Signs", "English w/ Signs", "Signs included",
  "English plus Signs", "English (w/ Signs & Songs)", "Full + Signs", "Full & Signs", "Full (Signs & Songs)", "Full / Signs", "Full - Signs",
  "Signs & Full Subtitles", "Signs and Full", "Full (with Signs)", "Full (with Signs & Songs)", "Full Subtitles (Signs)", "Full dialogue + songs",
  "Complete + Signs", "English (with Signs)", "English (with Signs & Songs)", "English (with Signs and Songs)", "English (including Signs)",
  "English (incl. Songs)", "Non-Signs", "No Signs", "English (No Signs)", "Without Signs", "No Signs or Songs", "Without Signs & Songs", "Non-Songs",
];

test("a page reads a title as signs only where the server does, so a full track that adds signs comes before the one for the hard of hearing", () => {
  const named = (title: string) => inEnglish(subtitle("titled", "eng", { title }), subtitle("deaf", "eng", { hearingImpaired: true }));
  assert.deepEqual(signsTitles.filter((title) => named(title) !== "deaf"), []);
  assert.deepEqual(fullTitles.filter((title) => named(title) !== "titled"), []);
});

test("a page names text before pictures of the same language and kind only", () => {
  const drawn = subtitle("pictures", "eng", pictures);
  assert.equal(inEnglish(drawn), "pictures");
  assert.equal(inEnglish(drawn, subtitle("text", "eng")), "text");
  assert.equal(inEnglish(subtitle("deaf", "eng", { hearingImpaired: true }), drawn), "pictures");
  assert.equal(inEnglish(subtitle("british", "eng-GB"), drawn), "pictures");
});

test("a page never names a text copy, a commentary or pictures beside the film for the saved language", () => {
  const unnamed = [
    subtitle("copy", "eng", { derivedFrom: "pictures" }),
    subtitle("talk", "eng", { commentary: true }),
    subtitle("titled-talk", "eng", { title: "Director's Commentary" }),
    subtitle("pictures-beside", "eng", { ...pictures, beside: true }),
  ];
  assert.equal(inEnglish(...unnamed), undefined);
});

test("a page names a text file beside the film where the film has no full track inside, ahead of its signs", () => {
  const beside = subtitle("beside", "eng", { beside: true });
  const deafBeside = subtitle("deaf-beside", "eng", { beside: true, hearingImpaired: true });
  const britishBeside = subtitle("british-beside", "eng-GB", { beside: true });
  assert.equal(inEnglish(beside), "beside");
  assert.equal(inEnglish(subtitle("forced", "eng", { forced: true }), britishBeside), "british-beside");
  assert.equal(inEnglish(britishBeside, deafBeside, beside), "beside");
  assert.equal(inEnglish(britishBeside, deafBeside), "deaf-beside");
  assert.equal(inEnglish(beside, subtitle("british-deaf", "eng-GB", { hearingImpaired: true })), "british-deaf");
  assert.equal(inEnglish(subtitle("named", "eng", { beside: true, title: "Forced" })), undefined);
});

test("for when needed, a page names a subtitle only where the sound it expects to hear is another language", () => {
  const needed: Languages = { ...alwaysEnglish, subtitles: "when-needed" };
  const full = subtitle("full", "eng");
  const french = sound("sound-fr", "fra");
  const japanese = sound("sound-ja", "jpn", { original: true });
  const named = (sounds: Track[], audioPick?: string) => foreseenSubtitle(needed, audioPick, [...sounds, full]);
  assert.equal(named([english]), undefined);
  assert.equal(named([english, japanese]), "full");
  assert.equal(named([english, french]), undefined);
  assert.equal(named([english, french], "sound-fr"), "full");
  assert.equal(named([english, french], "sound-en"), undefined);
  // The server plays the saved language where the film has it, so that is the sound to expect.
  assert.equal(foreseenSubtitle({ ...needed, audio: "fra" }, undefined, [english, french, full]), "full");
});

test("where no subtitle is wanted, or none is there, a page names the signs of the sound's language", () => {
  const signs = subtitle("signs", "en", { forced: true });
  const tracks = [english, subtitle("french", "fra", { forced: true }), signs, subtitle("full", "eng")];
  assert.equal(foreseenSubtitle(none, undefined, tracks), "signs");
  assert.equal(foreseenSubtitle(undefined, undefined, tracks), "signs");
  assert.equal(foreseenSubtitle({ ...alwaysEnglish, subtitleLanguage: "jpn" }, undefined, tracks), "signs");
});

test("a page names no signs over a commentary or a sound whose language isn't known, but does over a description", () => {
  const signs = subtitle("signs", "eng", { forced: true });
  const unknown = subtitle("unknown", "und", { forced: true });
  assert.equal(signsOver(sound("sound", null), signs), undefined);
  assert.equal(signsOver(sound("sound", "und"), unknown), undefined);
  assert.equal(signsOver(sound("talk", "eng", { commentary: true }), signs), undefined);
  assert.equal(signsOver(sound("talk", "eng", { title: "Commentary by the director" }), signs), undefined);
  assert.equal(signsOver(sound("described", "eng", { audioDescription: true }), signs), "signs");
});

test("a page takes only the server's own mark for signs, and leaves out what never shows by itself", () => {
  const unfit = [
    subtitle("titled", "eng", { title: "Forced" }),
    subtitle("beside", "eng", { forced: true, beside: true }),
    subtitle("neither", "eng", { forced: true, text: false }),
    subtitle("copy", "eng", { forced: true, derivedFrom: "pictures" }),
    subtitle("talk", "eng", { forced: true, commentary: true }),
  ];
  assert.equal(signsOver(english, ...unfit), undefined);
});

test("a page takes signs of text before pictures, then the sound's own code, then plain signs, then the first declared", () => {
  const drawn = subtitle("pictures", "eng", { ...pictures, forced: true });
  const otherCode = subtitle("other-code", "en-GB", { forced: true });
  const forHearing = subtitle("hearing", "eng", { forced: true, hearingImpaired: true });
  const plain = subtitle("plain", "eng", { forced: true });
  assert.equal(signsOver(english, drawn, otherCode), "other-code");
  assert.equal(signsOver(english, otherCode, forHearing), "hearing");
  assert.equal(signsOver(english, forHearing, plain), "plain");
  assert.equal(signsOver(english, plain, subtitle("second", "eng", { forced: true })), "plain");
  assert.equal(signsOver(english, drawn), "pictures");
});
