import assert from "node:assert/strict";
import test from "node:test";
import { checkProgress, fetchingLimitMs, stallLimitMs, startWatching, stopCause, type Bound, type WatchSample, type Watched } from "./watchdog.ts";

const playing: Omit<WatchSample, "now" | "time"> = { hasSource: true, paused: false, ended: false, starting: false, fetching: false };
const starting = { ...playing, paused: true, starting: true };

// Checks once a second, as the player does, from one second to the last; says where the film was and whether a
// bound passed at each check.
function run(from: Watched, seconds: number, sample: (second: number) => Omit<WatchSample, "now">): { watched: Watched; passed?: Bound; at?: number } {
  let watched = from;
  for (let second = 1; second <= seconds; second += 1) {
    const checked = checkProgress(watched, { ...sample(second), now: second * 1000 });
    watched = checked.watched;
    if (checked.passed) return { watched, passed: checked.passed, at: second * 1000 };
  }
  return { watched };
}

test("a start whose first frame never comes passes the start bound, even while the engine still fetches", () => {
  const result = run(startWatching(0, 0), 60, () => ({ ...starting, time: 0, fetching: true }));
  assert.deepEqual({ passed: result.passed, at: result.at }, { passed: "start", at: stallLimitMs });
});

test("a start with no source yet passes the start bound", () => {
  const result = run(startWatching(0, 0), 60, () => ({ ...starting, hasSource: false, time: 0 }));
  assert.equal(result.passed, "start");
});

test("a start that waits paused for the viewer never passes a bound", () => {
  const result = run(startWatching(0, 0), 600, () => ({ ...playing, paused: true, time: 0 }));
  assert.equal(result.passed, undefined);
});

test("mid-film, playback that stops moving passes the stall bound", () => {
  const result = run(startWatching(10, 0), 60, () => ({ ...playing, time: 10 }));
  assert.deepEqual({ passed: result.passed, at: result.at }, { passed: "stall", at: stallLimitMs });
});

test("mid-film, the engine still fetching what the film waits for gets the longer bound", () => {
  const result = run(startWatching(10, 0), 120, () => ({ ...playing, time: 10, fetching: true }));
  assert.deepEqual({ passed: result.passed, at: result.at }, { passed: "stall", at: fetchingLimitMs });
});

test("mid-film, what the engine has just fetched gets a moment to move the film", () => {
  // Fetching for 30 s, then done: the film moves two checks later.
  const result = run(startWatching(10, 0), 60, (second) => ({ ...playing, time: second < 33 ? 10 : second, fetching: second <= 30 }));
  assert.equal(result.passed, undefined);
});

test("a film that stays stopped once the engine is done fetching still stalls within seconds, never past the longer bound", () => {
  const stopsFetching = (after: number) => run(startWatching(10, 0), 120, (second) => ({ ...playing, time: 10, fetching: second <= after })).at;
  assert.equal(stopsFetching(30), 33_000);
  assert.equal(stopsFetching(59), fetchingLimitMs);
});

test("waits that each end before the bound never add up to one that passes it", () => {
  // Ten seconds waiting, then a second of play, over and over for five minutes.
  const result = run(startWatching(0, 0), 300, (second) => ({ ...playing, time: Math.floor(second / 11) }));
  assert.equal(result.passed, undefined);
});

test("a pause by the viewer, or the end, is never a stall", () => {
  assert.equal(run(startWatching(10, 0), 600, () => ({ ...playing, paused: true, time: 10 })).passed, undefined);
  assert.equal(run(startWatching(10, 0), 600, () => ({ ...playing, ended: true, time: 10 })).passed, undefined);
});

test("the bound runs from the last progress: a wait after a pause is timed from where it began", () => {
  // Paused for a minute, then playing but stuck: the stall bound passes 15 s after play, not at once.
  const result = run(startWatching(10, 0), 120, (second) => ({ ...playing, paused: second <= 60, time: 10 }));
  assert.deepEqual({ passed: result.passed, at: result.at }, { passed: "stall", at: 60_000 + stallLimitMs });
});

test("the cause says only what the player knows: offline first, then the server's own not-ready answer", () => {
  assert.equal(stopCause(false, true), "offline");
  assert.equal(stopCause(true, true), "not-ready");
  assert.equal(stopCause(true, false), "unknown");
});
