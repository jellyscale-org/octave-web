import assert from "node:assert/strict";
import test from "node:test";
import { keptLanguages, keptOf, languagesOf, withAudio, withSubtitleLanguage, withSubtitles, type Languages } from "./languagePreferences.ts";

const none: Languages = { audio: null, subtitles: "off", subtitleLanguage: null };

test("a profile that set nothing reads as the film's default with subtitles off", () => {
  assert.deepEqual(languagesOf({ audioMode: "original", subtitleMode: "off" }, "eng"), none);
});

test("a mode this release does not know reads as the default", () => {
  const kept = { audioMode: "dubbed", preferredAudioLanguage: "fra", subtitleMode: "sometimes" };
  assert.deepEqual(languagesOf(kept, "eng"), none);
});

test("subtitles that show with no language show the one they start on", () => {
  const kept = { audioMode: "original", subtitleMode: "always", preferredSubtitleLanguage: null };
  assert.deepEqual(languagesOf(kept, "deu"), { audio: null, subtitles: "always", subtitleLanguage: "deu" });
});

test("a subtitle language kept while subtitles are off stays", () => {
  const kept = { audioMode: "preferred", preferredAudioLanguage: "jpn", subtitleMode: "off", preferredSubtitleLanguage: "eng" };
  assert.deepEqual(languagesOf(kept, "deu"), { audio: "jpn", subtitles: "off", subtitleLanguage: "eng" });
});

test("a save sends the whole set, with an audio language only when audio is preferred", () => {
  assert.deepEqual(keptOf(none), { audioMode: "original", preferredAudioLanguage: null, subtitleMode: "off", preferredSubtitleLanguage: null });
  const chosen = withSubtitles(withAudio(none, "jpn"), "when-needed", "eng");
  assert.deepEqual(keptOf(chosen), { audioMode: "preferred", preferredAudioLanguage: "jpn", subtitleMode: "when-needed", preferredSubtitleLanguage: "eng" });
});

test("turning subtitles on starts on the interface language, and keeps a language already chosen", () => {
  assert.equal(withSubtitles(none, "always", "fra").subtitleLanguage, "fra");
  const chosen = withSubtitleLanguage(withSubtitles(none, "always", "fra"), "spa");
  assert.equal(withSubtitles(withSubtitles(chosen, "off", "fra"), "when-needed", "fra").subtitleLanguage, "spa");
});

test("turning subtitles off keeps their language and changing the audio keeps the subtitles", () => {
  const chosen = withSubtitleLanguage(withSubtitles(none, "always", "fra"), "spa");
  assert.deepEqual(withSubtitles(chosen, "off", "fra"), { audio: null, subtitles: "off", subtitleLanguage: "spa" });
  assert.deepEqual(withAudio(chosen, "jpn"), { audio: "jpn", subtitles: "always", subtitleLanguage: "spa" });
});

test("what Play hints is what the server kept, with no subtitle language made up", () => {
  const kept = { audioMode: "original", subtitleMode: "always" } as const;
  assert.deepEqual(keptLanguages(kept), { audio: null, subtitles: "always", subtitleLanguage: null });
  assert.deepEqual(languagesOf(kept, "deu"), { audio: null, subtitles: "always", subtitleLanguage: "deu" });
});
