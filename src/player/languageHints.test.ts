import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track } from "../contract/models.ts";
import type { Languages } from "../data/languagePreferences.ts";
import { hintsFor, hintsToTell, originalSound, unmetNotes, type HintFacts } from "./languageHints.ts";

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
    track("subs-copy", "subtitle", "fra", { derivedFrom: "subs-picture" }),
    track("subs-en", "subtitle", "eng"),
  ];
  const unmet = unmetNotes({ audio: "fra", subtitles: "fra" }, tracks, "film");
  assert.equal(unmet.audio, "No French audio for this film.");
  assert.equal(unmetNotes({ audio: "fra" }, tracks, "episode").audio, "No French audio for this episode.");
  assert.equal(unmet.subtitles, undefined);
  assert.equal(unmetNotes({ subtitles: "fra" }, [track("subs-copy", "subtitle", "fra", { derivedFrom: "gone" })], "film").subtitles, "French subtitles here are a text copy.");
  assert.equal(unmetNotes({ subtitles: "jpn" }, [track("subs-pictures", "subtitle", "jpn", { text: false, image: true })], "film").subtitles, undefined);
  assert.equal(unmetNotes({ subtitles: "jpn" }, [track("subs-beside", "subtitle", "jpn", { text: false, image: true, beside: true })], "film").subtitles, "No Japanese subtitles this device can show.");
  assert.equal(unmetNotes({ subtitles: "jpn" }, [track("subs-text-beside", "subtitle", "jpn", { text: true, beside: true })], "film").subtitles, undefined);

  const met = unmetNotes({ audio: "eng", subtitles: "en" }, tracks, "film");
  assert.deepEqual(met, {});
  assert.deepEqual(unmetNotes({}, tracks, "film"), {});
  // Another app may keep a language this browser has no name for: no note, never one about an unknown language.
  assert.deepEqual(unmetNotes({ audio: "qaa", subtitles: "qaa" }, tracks, "film"), {});
});

const tracksFrenchSecond = [track("sound-en", "audio", "eng", { default: true }), track("sound-fr", "audio", "fra")];

function facts(languages: Languages, marks: Partial<HintFacts> = {}): HintFacts {
  return { languages, audioPick: undefined, subtitlePick: undefined, subtitlesChosen: false, ...marks };
}

test("the saved subtitle language goes with when it is wanted, whatever the film's sounds, unless the viewer chose", () => {
  const needed: Languages = { audio: "fra", subtitles: "when-needed", subtitleLanguage: "eng" };
  assert.deepEqual(hintsFor(facts(needed)), { audio: "fra", subtitles: "eng", mode: "when-needed" });
  assert.deepEqual(hintsFor(facts(needed, { audioPick: "sound-fr" })), { subtitles: "eng", mode: "when-needed" });
  assert.deepEqual(hintsFor(facts(needed, { subtitlePick: "subs-fr" })), { audio: "fra" });
  assert.deepEqual(hintsFor(facts(needed, { subtitlesChosen: true })), { audio: "fra" });
});

test("a subtitle language the server says isn't needed, or that the viewer turned off, is not spoken of", () => {
  const hinted = { audio: "fra", subtitles: "eng" };
  assert.deepEqual(hintsToTell(hinted, { language: "no-track" }, false), hinted);
  assert.deepEqual(hintsToTell(hinted, { language: "not-needed" }, false), { audio: "fra" });
  assert.deepEqual(hintsToTell(hinted, { language: "no-track" }, true), { audio: "fra" });
});

test("a profile with no subtitle language hints none", () => {
  assert.deepEqual(hintsFor(facts({ audio: null, subtitles: "always", subtitleLanguage: null })), {});
});

test("with no sound asked for, the one marked original plays, unless the film has the saved language", () => {
  const dubbed = [
    track("dub-en", "audio", "eng", { default: true }),
    track("commentary-ja", "audio", "jpn", { original: true, commentary: true }),
    track("beside-ja", "audio", "jpn", { original: true, beside: true }),
    track("original-ja", "audio", "jpn", { original: true }),
  ];
  assert.equal(originalSound(null, dubbed), "original-ja");
  assert.equal(originalSound("fra", dubbed), "original-ja");
  assert.equal(originalSound("eng", dubbed), undefined);
  assert.equal(originalSound(null, tracksFrenchSecond), undefined);
  // Of two marked original, the default one.
  assert.equal(originalSound(null, [track("a", "audio", "eng", { original: true }), track("b", "audio", "fra", { original: true, default: true })]), "b");
});
