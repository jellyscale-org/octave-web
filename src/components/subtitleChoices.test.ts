import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track, Version } from "../contract/models.ts";
import { namedTracks } from "../data/titleDetails.ts";
import { subtitleChoices, subtitlesOff } from "./subtitleChoices.ts";

function subtitle(id: string, language: string, marks: Partial<Track> = {}): Track {
  return {
    id, kind: "subtitle", codec: "subrip", channels: null, language, title: null, default: false, forced: false,
    hearingImpaired: false, audioDescription: false, commentary: false, beside: false, image: false, text: true, ...marks,
  };
}

const version: Version = {
  id: "version", state: "ready", lengthMs: null, picture: null, chapters: null,
  tracks: [
    subtitle("albanian", "sqi", { title: "English" }),
    subtitle("arabic", "ara"),
    subtitle("english", "eng"),
    subtitle("deaf", "eng", { hearingImpaired: true }),
    subtitle("french", "fra"),
  ],
};

test("the Subtitles choices put Off first, then English tracks, then the rest in their order", () => {
  const tracks = namedTracks(version, "subtitle", "en-US");
  assert.deepEqual(
    subtitleChoices(tracks, subtitlesOff, "Off").map((choice) => [choice.id, choice.label, choice.selected]),
    [
      ["off", "Off", true],
      ["english", "English", false],
      ["deaf", "English, for deaf and hard of hearing", false],
      ["albanian", "Albanian", false],
      ["arabic", "Arabic", false],
      ["french", "French", false],
    ],
  );
  assert.deepEqual(subtitleChoices([], subtitlesOff, "Off"), []);
});

test("Off alone stays at the top of the Subtitles choices while the tracks scroll", () => {
  const tracks = namedTracks(version, "subtitle", "en-US");
  const pinned = subtitleChoices(tracks, "french", "Off").filter((choice) => choice.pinned).map((choice) => choice.id);
  assert.deepEqual(pinned, [subtitlesOff]);
});
