import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { cardLetter, factLine, phoneFactLine, placeOf } from "./display.ts";

const cases: { cards: { name: string; expected: string }[] } = JSON.parse(
  readFileSync(new URL("../../spec/cases/card-letters.json", import.meta.url), "utf8"),
);

test("a card without a picture shows the shared letter: the one after a leading article, as written", () => {
  for (const { name, expected } of cases.cards) assert.equal(cardLetter(name), expected, name);
});

test("the fact line gives kind, year and length or seasons, skipping any not reported", () => {
  assert.equal(factLine({ kind: "film", year: 2022, extent: "1 h 43 min" }), "Film · 2022 · 1 h 43 min");
  assert.equal(factLine({ kind: "show", year: 2018, extent: "3 seasons" }), "Show · 2018 · 3 seasons");
  assert.equal(factLine({ kind: "film", year: null }), "Film");
});

test("the phone's fact line names genres and year, then seasons, with no kind or running time, skipping any not reported", () => {
  const isolated = (genre: string) => `\u2068${genre}\u2069`;
  assert.equal(
    phoneFactLine({ genres: ["Science Fiction", "Adventure"], year: 2021 }),
    `${isolated("Science Fiction")}, ${isolated("Adventure")} · 2021`,
  );
  assert.equal(phoneFactLine({ genres: ["Drama"], year: 2018, extent: "3 seasons" }), `${isolated("Drama")} · 2018 · 3 seasons`);
  assert.equal(phoneFactLine({ genres: [], year: 2018 }), "2018");
  assert.equal(phoneFactLine({ genres: [], year: null }), "");
});

test("a place is drawn only where the length is known and the title has begun", () => {
  assert.equal(placeOf({ positionMs: 600_000, lengthMs: null }), undefined);
  assert.equal(placeOf({ positionMs: 0, lengthMs: 2_520_000 }), undefined);
});

test("a title only just started shows its sliver, with the minutes left its whole length", () => {
  const place = placeOf({ positionMs: 12_000, lengthMs: 2_520_000 });
  assert.deepEqual([place?.durationMinutes, place?.leftMinutes], [42, 42]);
  assert.ok((place?.played ?? 0) > 0);
});

test("the minutes left never pass the length as rounded", () => {
  const place = placeOf({ positionMs: 1_000, lengthMs: 89_000 });
  assert.deepEqual([place?.durationMinutes, place?.leftMinutes], [1, 1]);
});
