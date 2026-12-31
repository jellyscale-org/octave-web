import assert from "node:assert/strict";
import { test } from "node:test";
import { clearTitleFilters, filterQuery, filtersOn, noFilters, offeredGenres, setTitleFilters, titleFilters } from "./titleFilters.ts";

test("Films and Shows keep their choices apart, until who is watching changes", () => {
  setTitleFilters("films", { genre: "Comedy", notWatched: true });
  assert.deepEqual(titleFilters("films"), { genre: "Comedy", notWatched: true });
  assert.deepEqual(titleFilters("shows"), noFilters);

  setTitleFilters("shows", { notWatched: true });
  clearTitleFilters();
  assert.deepEqual(titleFilters("films"), noFilters);
  assert.deepEqual(titleFilters("shows"), noFilters);
});

test("the server is asked only for what is chosen, and each choice counts once", () => {
  assert.deepEqual(filterQuery(noFilters), {});
  assert.equal(filtersOn(noFilters), 0);
  assert.deepEqual(filterQuery({ genre: "Comedy", notWatched: true }), { genre: "Comedy", watched: false });
  assert.equal(filtersOn({ genre: "Comedy", notWatched: true }), 2);
  assert.deepEqual(filterQuery({ notWatched: true }), { watched: false });
  assert.equal(filtersOn({ genre: "Comedy", notWatched: false }), 1);
});

test("a chosen genre stays offered when the library no longer lists it, or the list never came", () => {
  assert.deepEqual(offeredGenres(["Comedy", "Drama"], "Drama"), ["Comedy", "Drama"]);
  assert.deepEqual(offeredGenres(["Comedy", "Drama"], undefined), ["Comedy", "Drama"]);
  assert.deepEqual(offeredGenres(["Comedy", "Drama"], "Western"), ["Western", "Comedy", "Drama"]);
  assert.deepEqual(offeredGenres([], "Western"), ["Western"]);
});
