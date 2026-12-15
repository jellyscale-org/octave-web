import assert from "node:assert/strict";
import { test } from "node:test";
import { afterOutcome, tries, type Loading } from "./usePictureSource.ts";

const first: Loading = { given: "/old", address: "/old", attempt: 0, phase: "asking" };

test("a stale link's first replacement is tried at once, and later ones wait like any retry", () => {
  const moved = afterOutcome(first, "/old", { kind: "moved", address: "/new" });
  assert.deepEqual(moved, { given: "/old", address: "/new", attempt: 1, phase: "loading" });
  const again = afterOutcome({ ...moved, phase: "asking" }, "/new", { kind: "moved", address: "/newer" });
  assert.deepEqual(again, { given: "/old", address: "/newer", attempt: 2, phase: "resting" });
});

test("a server that keeps giving new links is tried no more than the tries allowed", () => {
  let loading = first;
  for (let move = 0; move < tries + 3; move += 1) {
    const tried = loading.address ?? "";
    loading = afterOutcome({ ...loading, phase: "asking" }, tried, { kind: "moved", address: `/link-${move}` });
  }
  assert.ok(loading.attempt >= tries);
  assert.equal(loading.phase, "resting");
});

test("an answer about a link the slot has since left changes nothing", () => {
  const moved = { ...first, address: "/new" };
  assert.equal(afterOutcome(moved, "/old", { kind: "none" }), moved);
});
