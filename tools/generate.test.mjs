import assert from "node:assert/strict";
import test from "node:test";

import { buildAmbientTable, findAmbientFailures } from "./ambient.mjs";
import { findContrastFailures, findStale } from "./generate.mjs";
import { readJson } from "./token-source.mjs";
import { words } from "../src/words.ts";

test("a hand edit makes the generated file stale", () => {
  const outputs = [{ path: "src/tokens.css", content: "from the generator" }];
  assert.deepEqual(findStale(outputs, () => "from the generator"), []);
  assert.deepEqual(findStale(outputs, () => "hand edited"), ["src/tokens.css"]);
});

test("the contrast gate passes every declared pair and refuses one below its threshold", () => {
  assert.deepEqual(findContrastFailures(), []);
  const failing = {
    thresholds: { text: 4.5 },
    pairs: [{ kind: "text", foreground: "sys.color.place.track", background: "sys.color.ground", where: "track color used as text" }],
  };
  const failures = findContrastFailures(failing);
  assert.equal(failures.length, 8);
  assert.match(failures[0], /below 4\.5:1/);
});

test("every ambient row holds the gates, and a bright red row is refused", () => {
  const table = buildAmbientTable();
  assert.deepEqual(findAmbientFailures(table), []);
  const red = { colorSpace: "oklch", components: [0.6, 0.2, 25], hex: "#e0302a" };
  const [first, ...rest] = table.rows;
  const brightRow = { ...first, tones: { ...first.tones, ground: red, stage: { ...red, alpha: 0.94 } } };
  const failures = findAmbientFailures({ ...table, rows: [brightRow, ...rest] });
  assert.ok(failures.some((failure) => failure.startsWith("red: ambient 0 ground")));
  assert.ok(failures.some((failure) => failure.startsWith("flash: ambient ground")));
  assert.ok(failures.some((failure) => /sys\.color\.text\.secondary on sys\.color\.ground \(phone, ambient 0\)/.test(failure)));
  assert.ok(failures.some((failure) => /on sys\.color\.stage\.scrim \(tv, ambient 0\)/.test(failure)));
});

test("web words say time left and running time as the cases require", () => {
  for (const entry of readJson("design/words/time-left.en.json").cases) {
    const left = entry.hours === 0 ? words["format.minutesLeft"]({ minutes: entry.minutes }) : words["format.hoursMinutesLeft"]({ hours: entry.hours, minutes: entry.minutes });
    const running = words["format.duration"]({ hours: entry.hours, minutes: entry.minutes });
    assert.equal(left, entry.timeLeft);
    assert.equal(running, entry.duration);
  }
});

test("web words say episode labels as the cases require", () => {
  for (const entry of readJson("design/words/episode-labels.en.json").cases) {
    const labels = { season: entry.season, episode: entry.episode, title: entry.title };
    assert.equal(words["format.episodeShort"](labels), entry.short);
    assert.equal(words["format.episodeShortWithName"](labels), `${entry.short}, ${entry.title}`);
    assert.equal(words["format.episodeLong"](labels), entry.long);
    assert.equal(words["format.episodeUntitled"]({ episode: entry.episode }), entry.untitled);
    assert.equal(words["action.resumeEpisode"](labels), entry.resume);
    assert.equal(words["action.playEpisode"](labels), entry.play);
  }
});

test("web words name exactly one filter, whatever the locale calls one", () => {
  assert.equal(words["action.filtersCount"]({ count: 1 }), "Filter and sort, 1 filter on");
  assert.equal(words["action.filtersCount"]({ count: 21 }), "Filter and sort, 21 filters on");
  assert.equal(words["action.filtersCountShort"]({ count: 1 }), "Filter and sort (1)");
});

test("web words choose plural, exact and select forms", () => {
  assert.equal(words["format.filmCount"]({ count: 1204 }), "1,204 films");
  assert.equal(words["format.filmCount"]({ count: 1 }), "1 film");
  assert.equal(words["format.duration"]({ hours: 0, minutes: 52 }), "52 min");
  assert.equal(words["format.episodeList"]({ count: 1, first: "E4", middle: "", last: "E4" }), "E4");
  assert.equal(words["format.episodeList"]({ count: 2, first: "E4", middle: "", last: "E5" }), "E4 and E5");
  assert.equal(words["format.episodeList"]({ count: 3, first: "E4", middle: "E5", last: "E6" }), "E4, E5 and E6");
  assert.equal(words["tonight.finishedBy"]({ episodes: "E4 and E5", time: "23:50" }), "E4 and E5, finished by 23:50");
  assert.equal(words["signIn.failedBody"]({ serverNamed: "yes", serverName: "Fernhill" }), "Try again. If it keeps happening, tell whoever runs Fernhill.");
  assert.equal(words["signIn.failedBody"]({ serverNamed: "other" }), "Try again. If it keeps happening, tell whoever runs the server.");
  assert.equal(words["reason.octave.unknown-reason.title"]({ serverNamed: "yes", serverName: "Fernhill" }), "Fernhill couldn’t do that.");
});
