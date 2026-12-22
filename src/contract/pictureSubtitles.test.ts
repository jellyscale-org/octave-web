import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { decodeIdentity, decodePlayback, decodeRefusal, nextAction } from "./answers.ts";
import { readAnswer, sourceOf } from "../player/playbackAnswer.ts";

const folder = new URL("../../spec/contract/fixtures/subtitles/", import.meta.url);
const origin = "https://films.example";
const start = { at: 0, paused: false };

interface Case {
  readonly name: string;
  readonly answer: string;
  readonly shippedFetch: readonly string[];
}

function read<Shape = unknown>(name: string): Shape {
  return JSON.parse(readFileSync(new URL(name, folder), "utf8"));
}

const cases = read<{ cases: readonly Case[] }>("cases.json").cases;

// What an app that sends no device.subtitles takes from an answer: the links its player would fetch.
function fetched(name: string): string[] {
  const playback = decodePlayback(read(name));
  const answer = readAnswer(playback, origin);
  assert.ok("kind" in answer, "the answer plays");
  const source = sourceOf(playback, answer.kind, answer.link, start, origin);
  return source.subtitles.map((entry) => new URL(entry.link).pathname);
}

test("every answer decodes as sent, with picture tracks delivered as cues and tracks that have no place in the file", () => {
  const names = readdirSync(folder).filter((name) => name.startsWith("playback-"));
  assert.equal(names.length, cases.length);
  for (const name of names) {
    assert.deepEqual(decodePlayback(read(name)), read(name), name);
  }
});

test("a picture track's cue delivery and a track with no place in the file change nothing the player fetches", () => {
  for (const { name, answer, shippedFetch } of cases) {
    assert.deepEqual(fetched(answer), shippedFetch, name);
  }
});

test("an identity that lists picture subtitles decodes, and says what a serving server adds", () => {
  const identity = decodeIdentity(read("identity-gate-open.json"));
  assert.ok(identity.versions[0]?.operations.includes("getPlaybackBitmapManifest"));
  assert.ok(identity.versions[0]?.optionalFields?.startPlayback?.includes("device.subtitles"));
});

test("every refusal about picture subtitles is read by its action", () => {
  for (const name of readdirSync(folder).filter((entry) => entry.startsWith("refusal-"))) {
    const { body } = read<{ body: { reason: string; action: string } }>(name);
    const refusal = decodeRefusal(body);
    assert.equal(refusal.reason, body.reason, name);
    assert.equal(nextAction(refusal), body.action, name);
  }
});
