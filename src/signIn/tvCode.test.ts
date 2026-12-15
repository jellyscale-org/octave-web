import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeTvCode } from "./tvCode.ts";

test("a TV's code is read in any letter case, with or without its dash and spaces", () => {
  assert.equal(normalizeTvCode("BDFG-HJKL"), "BDFG-HJKL");
  assert.equal(normalizeTvCode("bdfghjkl"), "BDFG-HJKL");
  assert.equal(normalizeTvCode(" bdfg hjkl "), "BDFG-HJKL");
});

test("anything that isn't eight letters is no code", () => {
  assert.equal(normalizeTvCode("BDFG-HJK"), null);
  assert.equal(normalizeTvCode("BDFG-HJKLM"), null);
  assert.equal(normalizeTvCode("BDFG-HJK1"), null);
  assert.equal(normalizeTvCode("BDFG/HJKL"), null);
  assert.equal(normalizeTvCode(""), null);
});
