import assert from "node:assert/strict";
import test from "node:test";
import { countdownLeft } from "./useCountdown.ts";

// The offer opens 20 s before the end and the number is the episode's own seconds left, from 10, so zero is that end.
test("the number counts the last ten seconds of the episode", () => {
  assert.equal(countdownLeft(21, 51), undefined);
  assert.equal(countdownLeft(31, 51), 10);
  assert.equal(countdownLeft(41, 51), 10);
  assert.equal(countdownLeft(42.5, 51), 9);
  assert.equal(countdownLeft(41.2, 51), 10);
  assert.equal(countdownLeft(51, 51), 0);
});
