import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track } from "../contract/models.ts";
import type { Languages } from "../data/languagePreferences.ts";
import { foreseenSubtitle, hintsFor, originalSound, savedSound, unmetNotes, type HintFacts } from "./languageHints.ts";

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
  assert.equal(unmet.subtitles, undefined);
  assert.equal(unmetNotes({ subtitles: "fra" }, [track("subs-copy", "subtitle", "fra", { derived: true, derivedFrom: "gone" })], "film").subtitles, "French subtitles here are a text copy.");
  assert.equal(unmetNotes({ subtitles: "jpn" }, [track("subs-pictures", "subtitle", "jpn", { text: false, image: true })], "film").subtitles, undefined);
  assert.equal(unmetNotes({ subtitles: "jpn" }, [track("subs-beside", "subtitle", "jpn", { text: false, image: true, beside: true })], "film").subtitles, "No Japanese subtitles this device can show.");

  const met = unmetNotes({ audio: "eng", subtitles: "en" }, tracks, "film");
  assert.deepEqual(met, {});
  assert.deepEqual(unmetNotes({}, tracks, "film"), {});
  // Another app may keep a language this browser has no name for: no note, never one about an unknown language.
  assert.deepEqual(unmetNotes({ audio: "qaa", subtitles: "qaa" }, tracks, "film"), {});
});

const tracksFrenchSecond = [track("sound-en", "audio", "eng", { default: true }), track("sound-fr", "audio", "fra")];

function facts(languages: Languages, marks: Partial<HintFacts> = {}): HintFacts {
  return {
    languages, fields: { audio: true, subtitles: true }, audioPick: undefined, subtitlePick: undefined,
    subtitlesChosen: false, audioTracks: [tracksFrenchSecond], ...marks,
  };
}

test("a when-needed subtitle hint is asked where a sound the film could start with is another language", () => {
  const needed: Languages = { audio: "fra", subtitles: "when-needed", subtitleLanguage: "eng" };
  assert.deepEqual(hintsFor(facts(needed)), { audio: "fra", subtitles: "eng" });
  const english = [track("sound-en", "audio", "eng", { default: true }), track("sound-commentary", "audio", "en", { commentary: true })];
  assert.deepEqual(hintsFor(facts(needed, { audioTracks: [english] })), { audio: "fra" });
  assert.deepEqual(hintsFor(facts({ ...needed, subtitleLanguage: "fra" }, { audioPick: "sound-fr" })), {});
});

test("a dub the film would not start with asks for no subtitle hint", () => {
  const needed: Languages = { audio: null, subtitles: "when-needed", subtitleLanguage: "eng" };
  const hinted = (...audioTracks: Track[][]) => hintsFor(facts(needed, { audioTracks })).subtitles;
  const english = track("en", "audio", "eng", { default: true, original: true });
  const french = track("fr", "audio", "fra");
  assert.equal(hinted([english, french]), undefined);
  // The original plays where it can be sent, else the default: either being foreign is enough.
  assert.equal(hinted([track("en", "audio", "eng", { default: true }), track("ja", "audio", "jpn", { original: true })]), "eng");
  assert.equal(hinted([track("ja", "audio", "jpn", { default: true }), track("en", "audio", "eng", { original: true })]), "eng");
  // A track kept beside the film is never the one it starts with.
  assert.equal(hinted([track("beside", "audio", "jpn", { default: true, beside: true }), english]), undefined);
  // A version that lists no sound may start in any language.
  assert.equal(hinted([english], []), "eng");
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

test("a film that plays a commentary by default is not playing the saved language, whatever its first plain track is", () => {
  const commentaryFirst = [track("commentary", "audio", "eng", { default: true, commentary: true }), track("en", "audio", "eng"), track("fr", "audio", "fra")];
  assert.equal(savedSound("eng", [commentaryFirst]), "en");
  assert.equal(savedSound("fra", [commentaryFirst]), "fr");
  const describedFirst = [track("described", "audio", "eng", { default: true, audioDescription: true }), track("en", "audio", "eng")];
  assert.equal(savedSound("eng", [describedFirst]), "en");
});

test("with several versions the one the server is expected to play, the first, decides whether a pick is sent", () => {
  const dubbed = [track("en", "audio", "eng", { default: true }), track("fr", "audio", "fra")];
  const inFrench = [track("fr-only", "audio", "fra", { default: true })];
  const noFrench = [track("en-only", "audio", "eng", { default: true })];
  assert.equal(savedSound("fra", [inFrench, dubbed]), undefined);
  assert.equal(savedSound("fra", [dubbed, inFrench]), "fr");
  // Without the language in the first version, the version that plays it by default is asked for by its track.
  assert.equal(savedSound("fra", [noFrench, dubbed, inFrench]), "fr-only");
  assert.equal(savedSound("fra", [noFrench, dubbed]), "fr");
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

const english = track("sound-en", "audio", "eng", { default: true });
const alwaysEnglish: Languages = { audio: null, subtitles: "always", subtitleLanguage: "eng" };

test("a page names the subtitle in the server's order: the saved language before its base, a full track before the rest, the first on a tie", () => {
  const named = (...subtitles: Track[]) => foreseenSubtitle(facts(alwaysEnglish), [english, ...subtitles]);
  const full = track("full", "subtitle", "eng");
  const deaf = track("deaf", "subtitle", "eng", { hearingImpaired: true });
  const signs = track("signs", "subtitle", "eng", { title: "Signs & Songs" });
  const forced = track("forced", "subtitle", "eng", { forced: true });
  const british = track("british", "subtitle", "eng-GB");
  assert.equal(named(british, forced), "forced");
  assert.equal(named(british), "british");
  assert.equal(named(forced, signs, deaf, full), "full");
  assert.equal(named(signs, deaf), "deaf");
  assert.equal(named(signs, forced), "signs");
  assert.equal(named(full, track("again", "subtitle", "eng")), "full");
  assert.equal(named(track("fr", "subtitle", "fra")), undefined);
});

test("a page ranks a subtitle of pictures inside the file with the text ones, the first declared on a tie", () => {
  const named = (...subtitles: Track[]) => foreseenSubtitle(facts(alwaysEnglish), [english, ...subtitles]);
  const pictures = track("pictures", "subtitle", "eng", { text: false, image: true });
  const text = track("text", "subtitle", "eng");
  assert.equal(named(pictures), "pictures");
  assert.equal(named(pictures, text), "pictures");
  assert.equal(named(text, pictures), "text");
  assert.equal(named(track("signs", "subtitle", "eng", { forced: true }), pictures), "pictures");
  assert.equal(named(track("british", "subtitle", "eng-GB"), pictures), "pictures");
});

test("a page never names a text copy or a file beside the film for the saved language", () => {
  const unnamed = [
    track("copy", "subtitle", "eng", { derived: true, derivedFrom: "pictures" }),
    track("beside", "subtitle", "eng", { beside: true }),
    track("pictures-beside", "subtitle", "eng", { text: false, image: true, beside: true }),
  ];
  assert.equal(foreseenSubtitle(facts(alwaysEnglish), [english, ...unnamed]), undefined);
});

test("a page names no subtitle where the profile wants none or Play takes no subtitle hint", () => {
  const tracks = [english, track("full", "subtitle", "eng")];
  assert.equal(foreseenSubtitle(facts({ ...alwaysEnglish, subtitles: "off", subtitleLanguage: null }), tracks), undefined);
  assert.equal(foreseenSubtitle(facts(alwaysEnglish, { fields: { audio: true, subtitles: false } }), tracks), undefined);
  assert.equal(foreseenSubtitle(facts(alwaysEnglish, { languages: undefined }), tracks), undefined);
});

test("for when needed, a page names a subtitle only where the sound it expects to hear is another language", () => {
  const needed: Languages = { ...alwaysEnglish, subtitles: "when-needed" };
  const subtitle = track("full", "subtitle", "eng");
  const french = track("sound-fr", "audio", "fra");
  const japanese = track("sound-ja", "audio", "jpn", { original: true });
  const named = (sounds: Track[], audioPick?: string) =>
    foreseenSubtitle(facts(needed, { audioPick, audioTracks: [sounds] }), [...sounds, subtitle]);
  assert.equal(named([english]), undefined);
  assert.equal(named([english, japanese]), "full");
  assert.equal(named([english, french]), undefined);
  assert.equal(named([english, french], "sound-fr"), "full");
  assert.equal(named([english, french], "sound-en"), undefined);
});
