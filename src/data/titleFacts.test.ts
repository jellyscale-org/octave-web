import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanedFact, initials, showsFacts, titleFacts } from "./titleFacts.ts";

test("a title's enriched facts show cleaned, as plain text", () => {
  const facts = titleFacts({
    description: "  A keeper returns\nto a coast \u202elashed\u202c by storms. ",
    genres: ["Drama", "Mystery"],
    director: "Director\u200f A",
    cast: ["Performer A", "Performer B"],
    rating: 7.84,
    studio: "Studio One",
  });
  assert.deepEqual(facts, {
    rating: "7.8",
    genres: ["Drama", "Mystery"],
    description: "A keeper returns to a coast lashed by storms.",
    director: "Director A",
    cast: ["Performer A", "Performer B"],
    studio: "Studio One",
  });
  assert.equal(showsFacts(facts), true);
});

test("absent, empty and malformed facts are left out, never shown as a placeholder", () => {
  for (const rating of [-0.1, 10.1, Number.NaN, Number.POSITIVE_INFINITY, null, undefined]) {
    assert.equal(titleFacts({ rating }).rating, undefined, String(rating));
  }
  const facts = titleFacts({ description: " \n\t", genres: ["", "  ", "\u2066", "\u200b", "\u00ad"], director: "\ufeff", cast: null, studio: "\u202e" });
  assert.deepEqual(facts, { rating: undefined, genres: [], description: undefined, director: undefined, cast: [], studio: undefined });
  assert.equal(showsFacts(facts), false);
  assert.equal(showsFacts(titleFacts({})), false);
});

test("invisible spaces and soft hyphens are taken out, so nothing breaks a word or stands for a blank", () => {
  assert.deepEqual(titleFacts({ cast: ["Per\u00adformer\u200b A", "\u2060"] }).cast, ["Performer A"]);
});

test("an episode's synopsis is cleaned as a title's facts are, and none is left when nothing readable remains", () => {
  assert.equal(cleanedFact("A ferry\u00ad brings a stran\u200bger into town."), "A ferry brings a stranger into town.");
  assert.equal(cleanedFact("\u200b"), undefined);
  assert.equal(cleanedFact("\u00ad \u2060"), undefined);
});

test("a rating at either end of TMDB's scale is shown", () => {
  assert.equal(titleFacts({ rating: 0 }).rating, "0.0");
  assert.equal(titleFacts({ rating: 10 }).rating, "10.0");
});

test("the cast stops at the ten names the contract allows, leaving out blank ones", () => {
  const names = ["", ...Array.from({ length: 12 }, (_, index) => `Performer ${index + 1}`)];
  assert.deepEqual(titleFacts({ cast: names }).cast, names.slice(1, 11));
});

test("a person's initials are the first letters of their first and last names", () => {
  assert.equal(initials("Mara Lindqvist"), "ML");
  assert.equal(initials("Ruth Anne Calloway"), "RC");
  assert.equal(initials("Prince"), "P");
  assert.equal(initials("(Jr.) ève"), "JÈ");
  assert.equal(initials("42"), "");
});
