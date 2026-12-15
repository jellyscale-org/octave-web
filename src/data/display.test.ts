import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cardLetter, factLine } from "./display.ts";

const cases: { cards: { name: string; expected: string }[] } = JSON.parse(
  readFileSync(new URL("../../spec/cases/card-letters.json", import.meta.url), "utf8"),
);

test("a card without a picture shows the shared letter: the one after a leading article, as written", () => {
  for (const { name, expected } of cases.cards) assert.equal(cardLetter(name), expected, name);
});

test("the fact line gives kind, genre, year and length or seasons, skipping any not reported", () => {
  assert.equal(factLine({ kind: "film", genre: "Drama", year: 2022, extent: "1 h 43 min" }), "Film · Drama · 2022 · 1 h 43 min");
  assert.equal(factLine({ kind: "show", genre: "Drama", year: 2018, extent: "3 seasons" }), "Show · Drama · 2018 · 3 seasons");
  assert.equal(factLine({ kind: "film", year: null }), "Film");
});
