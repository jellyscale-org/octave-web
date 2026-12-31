import assert from "node:assert/strict";
import { test } from "node:test";
import { picksOf } from "./picks.ts";

test("a player entry holds the tracks the title page's pills chose, and an Off", () => {
  assert.deepEqual(picksOf({ audioTrackId: "french", subtitleTrackId: "sdh" }), { audioTrackId: "french", subtitleTrackId: "sdh" });
  assert.deepEqual(picksOf({ subtitlesOff: true }), { subtitlesOff: true });
  assert.deepEqual(picksOf({ versionPicked: true }), { versionPicked: true });
});

test("an entry with no picks, or one it cannot read, is no pick at all", () => {
  const nothing = [undefined, null, "french", 7, [], {}, { audioTrackId: 3, subtitleTrackId: null, subtitlesOff: "yes" }];
  for (const state of nothing) assert.deepEqual(picksOf(state), {});
});

test("a player entry carries the versions this play tried, and drops a list it cannot read", () => {
  assert.deepEqual(picksOf({ tried: ["full"] }), { tried: ["full"] });
  assert.deepEqual(picksOf({ tried: ["full", 3] }), {});
  assert.deepEqual(picksOf({ tried: "full" }), {});
});
