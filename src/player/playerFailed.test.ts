import assert from "node:assert/strict";
import test from "node:test";
import { words } from "../words.ts";

// The approved copy, written out: the browser specs read the same words as the app, so they can't tell a wrong one.
test("a failure inside the player names the title, or its kind, and never blames the device", () => {
  const heading = words["reason.octave.player-failed.title"];
  assert.equal(heading({ kind: "film", titleNamed: "yes", title: "The Quiet Coast" }), "The Quiet Coast can’t play right now");
  assert.equal(heading({ kind: "episode", titleNamed: "other", title: "" }), "This episode can’t play right now");
  assert.equal(heading({ kind: "film", titleNamed: "other", title: "" }), "This film can’t play right now");
});
