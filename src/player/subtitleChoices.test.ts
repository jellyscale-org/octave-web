import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track, Version } from "../contract/models.ts";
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
    { id: "beside", note: "Not available yet", disabled: true },
    { id: "pictures", note: "Not supported", disabled: true },
  ]);
});

const twins: Version = {
  ...version,
  tracks: [subtitle("first", "eng"), subtitle("second", "eng"), subtitle("french", "fre")],
};

test("of two tracks alike the one showing, on its way or kept has the one row", () => {
  const ids = (subtitles: Parameters<typeof subtitleChoice>[1]) =>
    subtitleChoice(twins, subtitles, async () => "playing", () => undefined, "en-US")?.rows.map((row) => row.id);
  assert.deepEqual(ids({ picks: true }), ["first", "french"]);
  for (const held of ["pickedId", "joinedId", "pendingId", "keptId"]) {
    assert.deepEqual(ids({ picks: true, [held]: "second" }), ["second", "french"], held);
  }
  assert.deepEqual(ids({ picks: true, pickedId: "second", keptId: "first" }), ["second", "french"]);
  // The menu checks the one joined to a pick of sound before the one showing, so that one has the row.
  assert.deepEqual(ids({ picks: true, pickedId: "first", joinedId: "second" }), ["second", "french"]);
});

test("a track that shares another's row still plays when it is chosen again", () => {
  const played: string[] = [];
  const play = async (id: string) => {
    played.push(id);
    return "overtaken" as const;
  };
  const choice = subtitleChoice(twins, { picks: true }, play, () => assert.fail("the pick was cleared"), "en-US");
  assert.equal(choice?.choose("second", () => undefined), true);
  assert.deepEqual(played, ["second"]);
});
