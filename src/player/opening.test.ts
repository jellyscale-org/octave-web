import assert from "node:assert/strict";
import test from "node:test";
import { filmStartOf, openingFor, openingSteps } from "./opening.ts";

test("a film opens through the O unless the build asks for the light drawing Play", () => {
  assert.equal(filmStartOf(undefined), "s3");
  assert.equal(filmStartOf("s3"), "s3");
  assert.equal(filmStartOf("anything else"), "s3");
  assert.equal(filmStartOf("s2"), "s2");
});

test("through the O, the first frame holds while Play lands, and the film plays as the O grows", () => {
  assert.deepEqual(openingFor("s3", false, true), { name: "s3", holdMs: 400, totalMs: 800 });
});

test("with the light drawing Play, the film plays once Play fills, as the O fades into it", () => {
  assert.deepEqual(openingFor("s2", false, true), { name: "s2", holdMs: 400, totalMs: 650 });
});

test("with reduced motion either start is a 200 ms crossfade, and the film plays at once", () => {
  assert.deepEqual(openingFor("s3", true, true), { name: "crossfade", holdMs: 0, totalMs: 200 });
  assert.deepEqual(openingFor("s2", true, true), { name: "crossfade", holdMs: 0, totalMs: 200 });
});

test("mid-film the lights only fade out, with no Play, whatever the start or motion", () => {
  for (const start of ["s3", "s2"] as const) {
    for (const reduced of [false, true]) {
      assert.deepEqual(openingFor(start, reduced, false), { name: "resume", holdMs: 0, totalMs: 150 });
    }
  }
});

test("the S2 start holds its first frame, plays as Play has filled at 400 ms, and has opened onto the film at 650 ms", () => {
  assert.deepEqual(openingSteps(openingFor("s2", false, true), false), [
    { atMs: 400, does: "play" },
    { atMs: 650, does: "opened" },
  ]);
});

test("the S3 start plays as the O begins to grow at 400 ms, and has opened at 800 ms", () => {
  assert.deepEqual(openingSteps(openingFor("s3", false, true), false), [
    { atMs: 400, does: "play" },
    { atMs: 800, does: "opened" },
  ]);
});

test("a start that waits paused only fades the lights out, and never plays by itself", () => {
  assert.deepEqual(openingSteps(openingFor("s2", false, false), true), [{ atMs: 150, does: "opened" }]);
});
