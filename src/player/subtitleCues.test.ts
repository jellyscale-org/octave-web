import assert from "node:assert/strict";
import test from "node:test";

import { parseCues } from "./subtitleCues.ts";

test("WebVTT cues keep their times and text, including a line after the timing", () => {
  const text = "WEBVTT\n\n00:00:02.000 --> 00:00:06.000\nChosen subtitle one\n\n01:02.500 --> 01:04.000 align:start\nSecond\nline\n";
  assert.deepEqual(parseCues(text), [
    { startTime: 2, endTime: 6, body: "Chosen subtitle one" },
    { startTime: 62.5, endTime: 64, body: "Second\nline" },
  ]);
});

test("blocks with no timing, no text, or no span carry no cue", () => {
  const text = "WEBVTT\n\nA note\n\n00:00:01.000 --> 00:00:01.000\nEmpty span\n\n00:00:01.000 --> 00:00:02.000\n\nnoon --> 1 pm\nNot a timing\n";
  assert.deepEqual(parseCues(text), []);
});
