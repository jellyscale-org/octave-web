import assert from "node:assert/strict";
import { test } from "node:test";
import { shareByTime } from "./shardByTime.mjs";

const specRuns = ["chrome", "firefox"].flatMap((project) =>
  ["player.spec.ts", "player-next.spec.ts", "not-timed-yet.spec.ts", "account.spec.ts"].map((spec) => ({ project, spec, tests: 3 })),
);

test("each spec run, one with no timing included, goes to exactly one shard", () => {
  const shared = shareByTime(specRuns, 3).flatMap((shard) => shard.specRuns);
  assert.equal(shared.length, specRuns.length);
  assert.deepEqual(new Set(shared), new Set(specRuns));
});

test("the two longest spec runs go to different shards", () => {
  const shards = shareByTime(specRuns, 2);
  for (const shard of shards) {
    assert.equal(shard.specRuns.filter((run) => run.spec === "player.spec.ts").length, 1);
  }
});
