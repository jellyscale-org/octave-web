import assert from "node:assert/strict";
import { test } from "node:test";
import type { Episode, Season } from "../contract/models.ts";
import { seasonWatched, showWatched, showWatchRows } from "./watched.ts";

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
    { scope: "season", id: "season-2", label: "Season 2", watched: true },
    { scope: "show", id: "show", label: "Whole show", watched: false },
  ]);
});

test("with the specials showing there is no season row, and an episode not ready has none", () => {
  const rows = showWatchRows("show", [season(1, [false]), specials], specials, episode("play", 1, { ready: false }));
  assert.deepEqual(rows.map((row) => row.scope), ["show"]);
});
