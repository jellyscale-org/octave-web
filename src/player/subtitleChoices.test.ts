import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track, Version } from "../contract/models.ts";
import { words } from "../words.ts";
import { subtitleChoice } from "./subtitleChoices.ts";

function subtitle(id: string, language: string, marks: Partial<Track> = {}): Track {
  return {
    id, kind: "subtitle", codec: "subrip", channels: null, language, title: null, default: false, forced: false,
    hearingImpaired: false, audioDescription: false, commentary: false, beside: false, image: false, text: true, ...marks,
  };
}

const version: Version = {
  id: "version", state: "ready", lengthMs: null, picture: null, chapters: null,
  tracks: [
    subtitle("english", "eng"),
    subtitle("beside", "fre"),
    subtitle("pictures", "jpn", { codec: "hdmv_pgs_subtitle", image: true, text: false }),
  ],
};

test("the player's subtitle rows put English first by language code, never by file title", () => {
  const earlier: Version = {
    ...version,
    tracks: [
      subtitle("albanian", "sqi", { title: "English" }),
      subtitle("arabic", "ara"),
      subtitle("english", "eng"),
      subtitle("french", "fre"),
    ],
  };
  const choice = subtitleChoice(earlier, { picks: true }, async () => "playing", () => undefined, "en-US");
  assert.deepEqual(choice?.rows.map((track) => [track.id, track.label]), [
    ["english", "English"],
    ["albanian", "Albanian"],
    ["arabic", "Arabic"],
    ["french", "French"],
  ]);
  const fallback = subtitleChoice(earlier, { picks: true }, async () => "playing", () => undefined, "und");
  assert.deepEqual(fallback?.rows.map((track) => track.id), ["albanian", "arabic", "english", "french"]);
});

test("a subtitle of pictures can't be shown here, and one from a file beside the film isn't available yet; neither can be chosen", () => {
  const sidecar: Version = { ...version, tracks: (version.tracks ?? []).map((track) => (track.id === "beside" ? { ...track, beside: true } : track)) };
  const choice = subtitleChoice(sidecar, { picks: true }, async () => "playing", () => undefined);
  assert.deepEqual(choice?.rows.map(({ id, note, disabled }) => ({ id, note, disabled })), [
    { id: "english", note: undefined, disabled: undefined },
    { id: "beside", note: words["tracks.subtitlesNotAvailableYet"](), disabled: true },
    { id: "pictures", note: words["tracks.cannotShowSubtitles"](), disabled: true },
  ]);
});
