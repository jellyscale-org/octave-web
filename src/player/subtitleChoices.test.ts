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
  const choice = subtitleChoice(earlier, {}, async () => "playing", () => undefined, "en-US");
  assert.deepEqual(choice?.rows.map((track) => [track.id, track.label]), [
    ["english", "English"],
    ["albanian", "Albanian"],
    ["arabic", "Arabic"],
    ["french", "French"],
  ]);
  const fallback = subtitleChoice(earlier, {}, async () => "playing", () => undefined, "und");
  assert.deepEqual(fallback?.rows.map((track) => track.id), ["albanian", "arabic", "english", "french"]);
});

test("a subtitle of pictures can be chosen; a picture file beside the film is not supported and can't be", () => {
  const sidecar: Version = { ...version, tracks: (version.tracks ?? []).map((track) => (track.id === "beside" ? { ...track, beside: true, image: true, text: false } : track)) };
  const choice = subtitleChoice(sidecar, {}, async () => "playing", () => undefined);
  assert.deepEqual(choice?.rows.map(({ id, note, disabled }) => ({ id, note, disabled })), [
    { id: "english", note: undefined, disabled: undefined },
    { id: "beside", note: "Not supported", disabled: true },
    { id: "pictures", note: undefined, disabled: undefined },
  ]);
});

const twins: Version = {
  ...version,
  tracks: [subtitle("first", "eng"), subtitle("second", "eng"), subtitle("french", "fre")],
};

test("of two tracks alike the one showing, on its way or kept has the one row", () => {
  const ids = (subtitles: Parameters<typeof subtitleChoice>[1]) =>
    subtitleChoice(twins, subtitles, async () => "playing", () => undefined, "en-US")?.rows.map((row) => row.id);
  assert.deepEqual(ids({}), ["first", "french"]);
  for (const held of ["pickedId", "joinedId", "pendingId", "keptId"]) {
    assert.deepEqual(ids({ [held]: "second" }), ["second", "french"], held);
  }
  assert.deepEqual(ids({ pickedId: "second", keptId: "first" }), ["second", "french"]);
  // The menu checks the one joined to a pick of sound before the one showing, so that one has the row.
  assert.deepEqual(ids({ pickedId: "first", joinedId: "second" }), ["second", "french"]);
});

test("a track that shares another's row still plays when it is chosen again", () => {
  const played: string[] = [];
  const play = async (id: string) => {
    played.push(id);
    return "overtaken" as const;
  };
  const choice = subtitleChoice(twins, {}, play, () => assert.fail("the pick was cleared"), "en-US");
  assert.equal(choice?.choose("second", () => undefined), true);
  assert.deepEqual(played, ["second"]);
});

test("Off and a subtitle the stream carries both clear the pick, and only the second is no Off", (context) => {
  Object.assign(globalThis, { window: { history: { state: null, replaceState: () => undefined } } });
  context.after(() => Reflect.deleteProperty(globalThis, "window"));
  const cleared: (boolean | undefined)[] = [];
  const choice = subtitleChoice(version, {}, async () => "playing", (_thisPlayOnly, carried) => cleared.push(carried));
  choice?.choose(undefined, () => undefined);
  choice?.choose("in-the-stream", () => undefined);
  assert.deepEqual(cleared, [false, true]);
});
