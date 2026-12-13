import assert from "node:assert/strict";
import test from "node:test";
import { filmStartOf, openingFor } from "./opening.ts";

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
