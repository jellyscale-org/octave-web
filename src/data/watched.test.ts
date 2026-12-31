import assert from "node:assert/strict";
import { test } from "node:test";
import type { Episode, Season } from "../contract/models.ts";
import { seasonWatched, showWatched, showWatchRows, watchQuestion } from "./watched.ts";

function episode(id: string, number: number, extra: Partial<Episode> = {}): Episode {
  return { id, number, lastNumber: null, name: null, ready: true, seasonName: null, seasonNumber: 1, seasonSpecials: false, showName: "Saltmarsh Radio", ...extra };
}

function season(number: number, watched: boolean[], specials = false): Season {
  const id = specials ? "specials" : `season-${number}`;
  return { id, number, specials, name: null, episodes: watched.map((seen, index) => episode(`${id}-${index + 1}`, index + 1, { watched: seen })) };
}

const specials = season(0, [false], true);

test("a season is watched only when every one of its episodes is, and a show when every regular one is", () => {
  assert.equal(seasonWatched(season(1, [true, true])), true);
  assert.equal(seasonWatched(season(1, [true, false])), false);
  assert.equal(showWatched([season(1, [true]), season(2, [true]), specials]), true, "specials never count");
  assert.equal(showWatched([season(1, [true]), season(2, [false])]), false);
});

test("a season or show with no regular episodes is not watched", () => {
  assert.equal(seasonWatched(season(1, [])), false);
  assert.equal(seasonWatched(season(0, [true], true)), false);
  assert.equal(showWatched([season(0, [true], true)]), false);
  assert.equal(showWatched([]), false);
});

test("a show's menu names the episode Play names, the season showing and the whole show", () => {
  const second = season(2, [true, true]);
  const rows = showWatchRows("show", [season(1, [false]), second], second, episode("play", 4, { name: "Storm Signal" }));
  assert.deepEqual(rows, [
    { scope: "episode", id: "play", label: "4 · \u2068Storm Signal\u2069", watched: false },
    { scope: "season", id: "season-2", label: "Season 2", watched: true, season: 2 },
    { scope: "show", id: "show", label: "Whole show", watched: false },
  ]);
});

test("with the specials showing there is no season row, and an episode not ready has none", () => {
  const rows = showWatchRows("show", [season(1, [false]), specials], specials, episode("play", 1, { ready: false }));
  assert.deepEqual(rows.map((row) => row.scope), ["show"]);
});

const unwatched = season(1, [false, false]);
const partWay = { episode: episode("season-1-2", 2), positionMs: 60_000 };

// The row for the season showing, which follows no episode row.
function seasonRow(shown: Season) {
  const [row] = showWatchRows("show", [shown], shown, undefined);
  assert.ok(row);
  return row;
}

test("a season asks before it is marked, naming the place Octave will forget", () => {
  const row = seasonRow(unwatched);
  assert.deepEqual(watchQuestion(row, [unwatched], partWay), {
    title: "Mark all of season 1 as watched?",
    body: "Octave will forget your place in Episode 2 and which episodes you had already watched.",
    action: "Mark as watched",
  });
});

test("the question leaves the place out where the season has none", () => {
  const row = seasonRow(unwatched);
  const elsewhere = { episode: episode("other", 1), positionMs: 60_000 };
  for (const continued of [null, { ...partWay, positionMs: 0 }, elsewhere]) {
    assert.equal(watchQuestion(row, [unwatched], continued).body, "Octave will forget which episodes you had already watched.");
  }
});

test("unmarking a season asks in its own words", () => {
  const watched = season(2, [true]);
  const row = seasonRow(watched);
  assert.deepEqual(watchQuestion(row, [watched], partWay), {
    title: "Mark all of season 2 as not watched?",
    body: "Octave will forget which episodes you have watched.",
    action: "Mark as not watched",
  });
});

test("a show with nothing to mark has no rows", () => {
  assert.deepEqual(showWatchRows("show", [season(1, [])], season(1, []), undefined), []);
});
