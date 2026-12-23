import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track, Version } from "../contract/models.ts";
import { choosablePick, pictureSubtitleLines, subtitleNote } from "./subtitleRule.ts";
import { everySubtitle, namedTracks } from "./titleDetails.ts";

function subtitle(id: string, language: string, marks: Partial<Track> = {}): Track {
  return {
    id, kind: "subtitle", codec: "subrip", channels: null, language, title: null, default: false, forced: false,
    hearingImpaired: false, audioDescription: false, commentary: false, beside: false, image: false, text: true, ...marks,
  };
}

const pictures = { codec: "hdmv_pgs_subtitle", image: true, text: false };

test("a subtitle of text can be chosen; pictures are not supported and a file beside the film is not available yet", () => {
  assert.equal(subtitleNote(subtitle("text", "eng")), undefined);
  assert.equal(subtitleNote(subtitle("pictures", "eng", pictures)), "Not supported");
  assert.equal(subtitleNote(subtitle("beside", "eng", { beside: true })), "Not available yet");
});

test("a kept pick of a track that can't be shown is dropped, and any other pick stands", () => {
  const version: Version = {
    id: "version", state: "ready", lengthMs: null, picture: null, chapters: null,
    tracks: [subtitle("text", "eng"), subtitle("pictures", "fra", pictures)],
  };
  assert.equal(choosablePick([version], "pictures"), undefined);
  assert.equal(choosablePick([version], "text"), "text");
  assert.equal(choosablePick([version], "elsewhere"), "elsewhere");
  assert.equal(choosablePick([version], undefined), undefined);
});

test("How it plays says why for each subtitle of pictures by its own label, and that a text copy is in the list", () => {
  const version: Version = {
    id: "version", state: "ready", lengthMs: null, picture: null, chapters: null,
    tracks: [
      subtitle("english", "eng", pictures),
      subtitle("forced", "eng", { ...pictures, forced: true }),
      subtitle("french", "fra", pictures),
      subtitle("french-copy", "fra", { derived: true, derivedFrom: "french" }),
      subtitle("german", "deu"),
    ],
  };
  assert.deepEqual(pictureSubtitleLines(namedTracks(version, "subtitle", "en-US")), [
    "English subtitles are pictures, which browsers can’t show.",
    "English · Signs & foreign subtitles are pictures, which browsers can’t show.",
    "French subtitles are pictures, which browsers can’t show. A text copy is in the list.",
  ]);
});

test("two tracks of pictures alike are said once, with a text copy read from either", () => {
  const version: Version = {
    id: "version", state: "ready", lengthMs: null, picture: null, chapters: null,
    tracks: [
      subtitle("first", "fra", pictures),
      subtitle("second", "fra", pictures),
      subtitle("copy", "fra", { derived: true, derivedFrom: "second" }),
    ],
  };
  assert.deepEqual(pictureSubtitleLines(everySubtitle(version, "en-US")), [
    "French subtitles are pictures, which browsers can’t show. A text copy is in the list.",
  ]);
});
