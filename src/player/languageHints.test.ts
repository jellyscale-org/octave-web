import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track } from "../contract/models.ts";
import type { Languages } from "../data/languagePreferences.ts";
import { hintsFor, savedSound, unmetNotes, type HintFacts } from "./languageHints.ts";

function track(id: string, kind: string, language: string, marks: Partial<Track> = {}): Track {
  const text = kind === "subtitle";
  return {
    id, kind, language, audioDescription: false, beside: false, channels: 2, codec: "x", commentary: false, default: false,
    forced: false, hearingImpaired: false, image: false, text, title: null, ...marks,
  };
}

test("a hint is unmet only where the film has no sound or no subtitle in that language that this device can show", () => {
  const tracks = [
    track("sound-en", "audio", "eng"),
    track("sound-commentary", "audio", "fra", { commentary: true }),
    track("subs-picture", "subtitle", "fra", { text: false, image: true }),
    track("subs-copy", "subtitle", "fra", { derived: true, derivedFrom: "subs-picture" }),
    track("subs-en", "subtitle", "eng"),
  ];
  const unmet = unmetNotes({ audio: "fra", subtitles: "fra" }, tracks, "film");
  assert.equal(unmet.audio, "No French audio for this film.");
  assert.equal(unmetNotes({ audio: "fra" }, tracks, "episode").audio, "No French audio for this episode.");
  assert.equal(unmet.subtitles, "French subtitles here are a text copy.");
  assert.equal(unmetNotes({ subtitles: "jpn" }, [track("subs-pictures", "subtitle", "jpn", { text: false, image: true })], "film").subtitles, "No Japanese subtitles this device can show.");

  const met = unmetNotes({ audio: "eng", subtitles: "en" }, tracks, "film");
  assert.deepEqual(met, {});
  assert.deepEqual(unmetNotes({}, tracks, "film"), {});
});

const tracksFrenchSecond = [track("sound-en", "audio", "eng", { default: true }), track("sound-fr", "audio", "fra")];

function facts(languages: Languages, marks: Partial<HintFacts> = {}): HintFacts {
  return {
    languages, fields: { audio: true, subtitles: true }, audioPick: undefined, subtitlePick: undefined,
    subtitlesChosen: false, audioHintTakesEffect: false, audioTracks: [tracksFrenchSecond], ...marks,
  };
}

test("a when-needed subtitle hint follows the sound this device will play, which the audio hint does not change here", () => {
  const needed: Languages = { audio: "fra", subtitles: "when-needed", subtitleLanguage: "eng" };
  assert.deepEqual(hintsFor(facts(needed)), { audio: "fra" });
  assert.deepEqual(hintsFor(facts({ ...needed, subtitleLanguage: "fra" })), { audio: "fra", subtitles: "fra" });
  assert.deepEqual(hintsFor(facts({ ...needed, subtitleLanguage: "fra" }, { audioHintTakesEffect: true })), { audio: "fra" });
  assert.deepEqual(hintsFor(facts({ ...needed, subtitleLanguage: "fra" }, { audioPick: "sound-fr" })), {});
});

test("a when-needed subtitle hint weighs only the versions that have the picked sound", () => {
  const needed: Languages = { audio: null, subtitles: "when-needed", subtitleLanguage: "eng" };
  const dubbedOnly = [track("sound-fr", "audio", "fra", { default: true })];
  const both = facts(needed, { audioPick: "sound-fr", audioTracks: [tracksFrenchSecond, dubbedOnly] });
  assert.deepEqual(hintsFor(both), { subtitles: "eng" });
  const englishToo = facts(needed, { audioPick: "sound-en", audioTracks: [tracksFrenchSecond, dubbedOnly] });
  assert.deepEqual(hintsFor(englishToo), {});
});

test("a profile with no subtitle language hints none", () => {
  assert.deepEqual(hintsFor(facts({ audio: null, subtitles: "always", subtitleLanguage: null })), {});
});

test("a saved language picks the track the film doesn't already play by default: an exact language before a shared base, never a commentary", () => {
  const dubbed = [track("en", "audio", "eng", { default: true }), track("fr-commentary", "audio", "fra", { commentary: true }), track("fr-ca", "audio", "fra-CA"), track("fr-fr", "audio", "fra-FR")];
  assert.equal(savedSound("fra-FR", [dubbed]), "fr-fr");
  assert.equal(savedSound("fra", [dubbed]), "fr-ca");
  assert.equal(savedSound("eng", [dubbed]), undefined);
  assert.equal(savedSound("jpn", [dubbed]), undefined);
  assert.equal(savedSound(null, [dubbed]), undefined);
  assert.equal(savedSound("fra", []), undefined);
  // A film whose default is the first track when none says so.
  assert.equal(savedSound("fra", [[track("a", "audio", "eng"), track("b", "audio", "fra")]]), "b");
  assert.equal(savedSound("eng", [[track("a", "audio", "eng"), track("b", "audio", "fra")]]), undefined);
});

test("with several versions the first that has the language decides, and one that already plays it by default asks for no pick", () => {
  const dubbed = [track("en", "audio", "eng", { default: true }), track("fr", "audio", "fra")];
  const inFrench = [track("fr-only", "audio", "fra", { default: true })];
  const noFrench = [track("en-only", "audio", "eng", { default: true })];
  assert.equal(savedSound("fra", [noFrench, dubbed, inFrench]), "fr");
  assert.equal(savedSound("fra", [inFrench, dubbed]), undefined);
});
