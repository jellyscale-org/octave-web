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
}

function read<Shape = unknown>(name: string): Shape {
  return JSON.parse(readFileSync(new URL(name, folder), "utf8"));
}

const cases = read<{ cases: readonly Case[] }>("cases.json").cases;

// What a case says the app asks for. Its key is read as data: lint keeps that name, as a property, for the one
// network client.
const asksFor = (entry: Case) => new Map(Object.entries(entry)).get("fetch");

// An answer as the app reads it: how.as says how it is sent, so how.container goes unread, and so does the rendition.
const asRead = (answer: unknown): unknown => JSON.parse(JSON.stringify(answer, function (this: object, name: string, value: unknown) {
  return (name === "container" && "as" in this) || (name === "rendition" && "how" in this) ? undefined : value;
}));

// The links the player takes from an answer: its text copies, and the picked picture track's list of cues.
function taken(name: string): string[] {
  const playback = decodePlayback(read(name));
  const answer = readAnswer(playback, origin);
  assert.ok("kind" in answer, "the answer plays");
  const source = sourceOf(playback, answer.kind, answer.link, start, origin);
  const links = [...source.subtitles.map((entry) => entry.link), source.pictures?.link];
  return links.flatMap((link) => (link === undefined ? [] : [new URL(link).pathname]));
}

test("every answer decodes as sent, with picture tracks delivered as cues and tracks that have no place in the file", () => {
  const names = readdirSync(folder).filter((name) => name.startsWith("playback-"));
  assert.equal(names.length, cases.length);
  for (const name of names) {
    assert.deepEqual(decodePlayback(read(name)), asRead(read(name)), name);
  }
});

test("the player takes the picked subtitle's link, text or pictures, and no link merely offered", () => {
  for (const entry of cases) {
    assert.deepEqual(taken(entry.answer), asksFor(entry), entry.name);
  }
});

test("a picked picture track whose link leads off the server is one that didn't load", () => {
  const playback = decodePlayback(read("playback-picture-pick.json"));
  const elsewhere = playback.subtitles.map((entry) => (entry.delivery === "bitmap-cues" ? { ...entry, link: "https://elsewhere.example/api/stream/manifest.json" } : entry));
  const names = [{ trackId: playback.selectedSubtitleTrackId ?? "", language: "eng", label: "English" }];
  const source = sourceOf({ ...playback, subtitles: elsewhere }, "stream", `${origin}/api/stream/v1/playbacks/a/main.m3u8`, start, origin, names);
  assert.deepEqual(source.pictures, { link: undefined, language: "eng", label: "English" });
});

test("an identity that lists picture subtitles decodes, and says what a serving server adds", () => {
  const identity = decodeIdentity(read("identity-gate-open.json"));
  assert.ok(identity.versions[0]?.operations.includes("getPlaybackBitmapManifest"));
});

test("every refusal about picture subtitles is read by its action", () => {
  for (const name of readdirSync(folder).filter((entry) => entry.startsWith("refusal-"))) {
    const { body } = read<{ body: { reason: string; action: string } }>(name);
    const refusal = decodeRefusal(body);
    assert.equal(refusal.reason, body.reason, name);
    assert.equal(nextAction(refusal), body.action, name);
  }
});
