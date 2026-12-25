import assert from "node:assert/strict";
import test from "node:test";
import { openingFor, openingSteps } from "./opening.ts";

test("as a film starts the O turns rose and opens onto the film in 1.8 s, holding the first frame throughout", () => {
  assert.deepEqual(openingFor(false, true), { name: "rose", holdMs: 1800, totalMs: 1800 });
});

test("with reduced motion the start is a 200 ms crossfade, and the film plays at once", () => {
  assert.deepEqual(openingFor(true, true), { name: "crossfade", holdMs: 0, totalMs: 200 });
});

test("a film that is not starting only has its lights fade out, with no fill, whatever the motion", () => {
  for (const reduced of [false, true]) {
    assert.deepEqual(openingFor(reduced, false), { name: "fade", holdMs: 0, totalMs: 150 });
  }
});

test("the rose start plays the film only as the O has opened, at 1.8 s", () => {
  assert.deepEqual(openingSteps(openingFor(false, true), false), [{ atMs: 1800, does: "play and open" }]);
});

test("the crossfade plays the film as it begins, and has faded onto it at 200 ms", () => {
  assert.deepEqual(openingSteps(openingFor(true, true), false), [
    { atMs: 0, does: "play" },
    { atMs: 200, does: "opened" },
  ]);
});

test("a start that waits paused only fades the lights out, and never plays by itself", () => {
  assert.deepEqual(openingSteps(openingFor(false, false), true), [{ atMs: 150, does: "opened" }]);
});
