import assert from "node:assert/strict";
import { test } from "node:test";
import { answersEra, clearAfterMark, clearKeptAnswers, keptAnswers } from "./keptAnswers.ts";

test("holds at most its number of answers, letting the least recently used go first", () => {
  const kept = keptAnswers<string>(2);
  const era = answersEra();
  kept.keep("first", "one", era);
  kept.keep("second", "two", era);
  assert.equal(kept.kept("first"), "one");
  kept.keep("third", "three", era);
  assert.equal(kept.kept("second"), undefined);
  assert.equal(kept.kept("first"), "one");
  assert.equal(kept.kept("third"), "three");
});

test("a clear drops every answer, and an answer asked for before it is never kept after it", () => {
  const titles = keptAnswers<string>(5);
  const lists = keptAnswers<number>(5);
  const before = answersEra();
  titles.keep("film", "details", before);
  lists.keep("films", 100, before);

  clearKeptAnswers();
  assert.equal(titles.kept("film"), undefined);
  assert.equal(lists.kept("films"), undefined);

  titles.keep("film", "late answer", before);
  assert.equal(titles.kept("film"), undefined);
  titles.keep("film", "new answer", answersEra());
  assert.equal(titles.kept("film"), "new answer");
});

test("a mark drops the answers it may have changed, and leaves those kept through marks until everything is cleared", () => {
  const titles = keptAnswers<string>(5);
  const unwatched = keptAnswers<string>(5, { throughMarks: true });
  titles.keep("film", "details", answersEra());
  unwatched.keep("films", "a list", answersEra());

  const before = answersEra();
  clearAfterMark();
  assert.equal(titles.kept("film"), undefined);
  assert.equal(unwatched.kept("films"), "a list");
  titles.keep("film", "late answer", before);
  assert.equal(titles.kept("film"), undefined);

  clearKeptAnswers();
  assert.equal(unwatched.kept("films"), undefined);
});
