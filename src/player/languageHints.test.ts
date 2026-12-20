import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track } from "../contract/models.ts";
import { unmetNotes } from "./languageHints.ts";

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
  const unmet = unmetNotes({ audio: "fra", subtitles: "fra" }, tracks);
  assert.equal(unmet.audio, "No French audio for this film.");
  assert.equal(unmet.subtitles, "French subtitles here are a text copy.");
  assert.equal(unmetNotes({ subtitles: "jpn" }, [track("subs-pictures", "subtitle", "jpn", { text: false, image: true })]).subtitles, "No Japanese subtitles this device can show.");

  const met = unmetNotes({ audio: "eng", subtitles: "en" }, tracks);
  assert.deepEqual(met, {});
  assert.deepEqual(unmetNotes({}, tracks), {});
});
