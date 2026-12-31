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

test("a show's rows name what each one marks: the episode Play names, the season showing and the whole show", () => {
  const second = season(2, [true, true]);
  const rows = showWatchRows("show", [season(1, [false]), second], second, episode("play", 4, { name: "Storm Signal" }));
  assert.deepEqual(rows, [
    { scope: "episode", id: "play", label: "Mark episode 4 as watched", watched: false },
    { scope: "season", id: "season-2", label: "Mark season 2 as not watched", watched: true, season: 2 },
    { scope: "show", id: "show", label: "Mark whole show as watched", watched: false },
  ]);
});

test("each row says which way it marks, for several episodes in one file, a season with its own name and the whole show", () => {
  const labels = (watched: boolean) => {
    const named = { ...season(2, [watched]), name: "The Last Winter" };
    return showWatchRows("show", [named], named, episode("play", 4, { lastNumber: 5, watched })).map((row) => row.label);
  };
  assert.deepEqual(labels(false), ["Mark episodes 4 and 5 as watched", "Mark \u2068The Last Winter\u2069 as watched", "Mark whole show as watched"]);
  assert.deepEqual(labels(true), ["Mark episodes 4 and 5 as not watched", "Mark \u2068The Last Winter\u2069 as not watched", "Mark whole show as not watched"]);
});

test("a watched special is unmarked by no name, as its number would read as a regular episode's", () => {
  const [row] = showWatchRows("show", [], undefined, episode("play", 4, { seasonSpecials: true, watched: true }));
  assert.equal(row?.label, "Mark as not watched");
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

test("a season asks before it is marked either way, in its own words", () => {
  const row = seasonRow(unwatched);
  assert.deepEqual(watchQuestion(row, [unwatched], partWay), {
    title: "Mark all of season 1 as watched?",
    body: "Octave will forget your place in Episode 2.",
    action: "Mark as watched",
  });
  const watched = season(2, [true]);
  assert.deepEqual(watchQuestion(seasonRow(watched), [watched], null), {
    title: "Mark all of season 2 as not watched?",
    body: "Octave will forget which episodes you have watched.",
    action: "Mark as not watched",
  });
});

test("a season with its own name is asked about by it, cleaned as its tab shows it", () => {
  const ask = (name: string, watched: boolean) => {
    const shown = { ...season(2, [watched]), name };
    return watchQuestion(seasonRow(shown), [shown], null).title;
  };
  assert.equal(ask("The Last Winter", false), "Mark all of \u2068The Last Winter\u2069 as watched?");
  assert.equal(ask("The Last\u202E Winter", true), "Mark all of \u2068The Last Winter\u2069 as not watched?");
  const hebrew = "\u05D4\u05D7\u05D5\u05E8\u05E3 \u05D4\u05D0\u05D7\u05E8\u05D5\u05DF";
  assert.equal(ask(hebrew, false), `Mark all of \u2068${hebrew}\u2069 as watched?`, "its direction stays inside the name");
  assert.equal(ask("\u202E", false), "Mark all of season 2 as watched?", "a name that cleans to nothing is no name");
});

const started = season(1, [true, false]);
const seenAll = season(1, [true, true]);
const placeInSecond = { episode: episode("season-1-2", 2), positionMs: 60_000 };
const elsewhere = { episode: episode("season-2-1", 1), positionMs: 60_000 };

test("the line under the question names only what will really be forgotten", () => {
  const body = (shown: Season, continued: Parameters<typeof watchQuestion>[2]) => watchQuestion(seasonRow(shown), [shown], continued).body;
  assert.equal(body(started, placeInSecond), "Octave will forget your place in Episode 2 and which episodes you had already watched.");
  assert.equal(body(unwatched, partWay), "Octave will forget your place in Episode 2.");
  for (const continued of [null, { ...partWay, positionMs: 0 }, elsewhere]) {
    assert.equal(body(started, continued), "Octave will forget which episodes you had already watched.");
    assert.equal(body(unwatched, continued), undefined);
    assert.equal(body(seenAll, continued), "Octave will forget which episodes you have watched.");
  }
  assert.equal(body(seenAll, placeInSecond), "Octave will forget your place in Episode 2 and which episodes you have watched.");
});

test("the whole show's question covers every regular season, and never the specials", () => {
  const seasons = [unwatched, season(2, [false]), specials];
  const row = showWatchRows("show", seasons, undefined, undefined).at(-1);
  assert.ok(row);
  assert.deepEqual(watchQuestion(row, seasons, elsewhere), {
    title: "Mark the whole show as watched?",
    body: "Octave will forget your place in Episode 1.",
    action: "Mark as watched",
  });
  assert.equal(watchQuestion(row, seasons, { episode: episode("specials-1", 1), positionMs: 60_000 }).body, undefined);
  assert.equal(watchQuestion({ ...row, watched: true }, seasons, null).title, "Mark the whole show as not watched?");
});

test("a show with nothing to mark has no rows", () => {
  assert.deepEqual(showWatchRows("show", [season(1, [])], season(1, []), undefined), []);
});
