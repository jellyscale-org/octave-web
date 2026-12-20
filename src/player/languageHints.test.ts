import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track } from "../contract/models.ts";
import type { Languages } from "../data/languagePreferences.ts";
import { hintsFor, unmetNotes, type HintFacts } from "./languageHints.ts";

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
