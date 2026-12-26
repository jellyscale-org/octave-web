import assert from "node:assert/strict";
import { test } from "node:test";
import { expectFilmAt, filmTime, noteFilmStart, noteStreamStart, skipFilm } from "./filmClock.ts";

const resumesAt = 600;
const length = 5_400;

// A film that resumes ten minutes in and has no picture yet.
function loading() {
  const video = { currentTime: 0 };
  expectFilmAt(video, resumesAt);
  return video;
}

// Browsers count a file's time from its own clock or from 0, and a stream opens where the film is to start.
const films: [string, (video: { currentTime: number }) => void][] = [
  ["a file", noteFilmStart],
  ["a file whose own clock starts at 2 s", (video) => {
    video.currentTime = 2;
    noteFilmStart(video);
  }],
  ["a converted stream", (video) => {
    const streamStart = 590;
    video.currentTime = resumesAt - streamStart;
    noteStreamStart(video, streamStart);
  }],
];

for (const [name, open] of films) {
  test(`${name} opens where it resumes, or where the skips made while it loaded lead from there`, () => {
    for (const [skips, place] of [[[], 600], [[10], 610], [[-10], 590], [[10, 10, -30], 590]] as const) {
      for (const known of [length, 0]) {
        const video = loading();
        skips.forEach((seconds) => skipFilm(video, seconds, known));
        assert.equal(filmTime(video), place);
        open(video);
        assert.equal(filmTime(video), place);
      }
    }
  });
}

test("a skip stops at the film's start and at its end, where that is known", () => {
  const video = loading();
  skipFilm(video, -700, length);
  assert.equal(filmTime(video), 0);
  skipFilm(video, 6_000, length);
  assert.equal(filmTime(video), length);
  noteFilmStart(video);
  assert.equal(filmTime(video), length);
});
