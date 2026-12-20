import assert from "node:assert/strict";
import { test } from "node:test";
import { playDetail, startDetail } from "./playDetail.ts";

const now = Date.parse("2026-12-20T10:00:00");

test("a title started afresh with its running time says it and when it would end, in numbers and in words", () => {
  const detail = startDetail(now, 112);
  assert.match(detail?.shown ?? "", /^1 h 52 min, ends at /);
  assert.match(detail?.heard ?? "", /^1 hour, 52 minutes, ends at /);
});

test("a title with no known length has no second line", () => {
  assert.equal(startDetail(now, undefined), undefined);
  assert.equal(playDetail(now, undefined, undefined), undefined);
});
