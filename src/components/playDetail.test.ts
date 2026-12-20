import assert from "node:assert/strict";
import { test } from "node:test";
import { playDetail } from "./playDetail.ts";

const now = Date.parse("2026-12-20T10:00:00");

test("a title played from the start says its running time and when it would end, in numbers and in words", () => {
  const detail = playDetail(now, undefined, 112);
  assert.match(detail?.shown ?? "", /^1 h 52 min, ends at /);
  assert.match(detail?.heard ?? "", /^1 hour, 52 minutes, ends at /);
});

test("a title with no known length has no second line", () => {
  assert.equal(playDetail(now, undefined, undefined), undefined);
});
