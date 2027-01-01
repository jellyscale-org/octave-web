import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track, Version } from "../contract/models.ts";
import { namedTracks } from "../data/titleDetails.ts";
import { chosenSubtitle, subtitleChoices, subtitlesOff } from "./subtitleChoices.ts";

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
      ["deaf", "English · Deaf & hard of hearing", false],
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

const withPictures: Version = {
  id: "version", state: "ready", lengthMs: null, picture: null, chapters: null,
  tracks: [
    subtitle("english", "eng"),
    subtitle("pictures", "fra", { codec: "hdmv_pgs_subtitle", image: true, text: false, default: true }),
    subtitle("beside", "deu", { codec: "dvd_subtitle", image: true, text: false, beside: true }),
  ],
};

test("a subtitle of pictures can be chosen; a picture file beside the film is listed with its note and can't be", () => {
  const tracks = namedTracks(withPictures, "subtitle", "en-US");
  const rows = subtitleChoices(tracks, subtitlesOff, "Off").map(({ id, detail, disabled }) => ({ id, detail, disabled }));
  assert.deepEqual(rows, [
    { id: "off", detail: undefined, disabled: undefined },
    { id: "english", detail: undefined, disabled: undefined },
    { id: "pictures", detail: undefined, disabled: undefined },
    { id: "beside", detail: "Not supported", disabled: true },
  ]);
});

test("a file's default subtitle of pictures is shown as chosen, and a pick that can't be chosen is not", () => {
  const tracks = namedTracks(withPictures, "subtitle", "en-US");
  assert.equal(chosenSubtitle(tracks, undefined), "pictures");
  assert.equal(chosenSubtitle(tracks, "beside"), "pictures");
  assert.equal(chosenSubtitle(tracks, "english"), "english");
});
