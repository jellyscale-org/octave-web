import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { shortName } from "./untrusted.ts";

interface Vector {
  case: string;
  input: string;
  usable: boolean;
  inSentence: string | null;
}

const vectors: Vector[] = JSON.parse(readFileSync(new URL("../../design/words/server-name-vectors.json", import.meta.url), "utf8")).vectors;

// jellyscale's own default is a server-name rule only; a device may be called anything.
const nameRuleVectors = vectors.filter((vector) => vector.input.toLowerCase() !== "jellyscale");

for (const vector of nameRuleVectors) {
  test(`a name another device sends is shown as every client shows a server's: ${vector.case}`, () => {
    assert.equal(shortName(vector.input), vector.inSentence);
  });
}

test("a missing name is no name", () => {
  assert.equal(shortName(null), null);
});
