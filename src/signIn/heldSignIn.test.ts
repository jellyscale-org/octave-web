import assert from "node:assert/strict";
import { test } from "node:test";
import { stillHoldsSignIn } from "./heldSignIn.ts";

test("a sign-in that couldn't start puts back the one it began from, while that one is still held", () => {
  assert.equal(stillHoldsSignIn(true, "signed-in", "key"), true);
});

test("a sign-in the server ended while the trip waited is not put back, nor one whose key has gone", () => {
  assert.equal(stillHoldsSignIn(true, "signed-out", "key"), false);
  assert.equal(stillHoldsSignIn(true, "signed-in", null), false);
  assert.equal(stillHoldsSignIn(true, "signed-out", null), false);
});

test("a plain sign-in from signed out has nothing to put back", () => {
  assert.equal(stillHoldsSignIn(false, "signed-in", "key"), false);
  assert.equal(stillHoldsSignIn(false, "signed-out", null), false);
});
