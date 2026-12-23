import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { Track } from "../contract/models.ts";
import { keepPick, loadKeptPicks } from "./keptPicks.ts";
import { clearKeptTracks } from "./preferences.ts";

const stored = new Map<string, string>();
const bothOperations = ["getTrackPicks", "setTrackPicks"];

let operations = bothOperations;
let pair: Record<string, unknown> = { audioTrackId: null, subtitleTrackId: null };
let failing = new Set<string>();
let onWrite = () => {};
let sent: string[] = [];

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// A server keeping one title's pair as the contract says: a write replaces both kinds, an omitted one with none.
function answer(address: URL, init: RequestInit): Response {
  if (address.pathname === "/api") return json(200, { service: "jellyscale", release: "1.0.0", versions: [{ version: "v1", operations }] });
  const method = init.method ?? "GET";
  sent.push(method);
  if (failing.has(method)) return json(503, { service: "jellyscale", reason: "unavailable", action: "retry" });
  if (method === "PUT") {
    onWrite();
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    pair = { audioTrackId: body["audioTrackId"] ?? null, subtitleTrackId: body["subtitleTrackId"] ?? null };
  }
  return json(200, pair);
}

Object.assign(globalThis, {
  window: { location: { origin: "https://octave.example" } },
  localStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  },
  fetch: (address: URL, init: RequestInit) => Promise.resolve(answer(address, init)),
});

beforeEach(() => {
  stored.clear();
  operations = bothOperations;
  pair = { audioTrackId: null, subtitleTrackId: null };
  failing = new Set();
  sent = [];
  onWrite = () => {};
});

function track(id: string, kind: "audio" | "subtitle", language: string): Track {
  const marks = { default: false, forced: false, hearingImpaired: false, commentary: false, audioDescription: false };
  return { id, kind, language, codec: kind === "audio" ? "aac" : "subrip", channels: null, text: kind === "subtitle", image: false, beside: false, title: null, ...marks };
}

const traits = (language: string) => ({ language, default: false, commentary: false, audioDescription: false, forced: false, hearingImpaired: false });
const load = () => loadKeptPicks("title", new AbortController().signal);

test("keeping one kind leaves the other as it was, and what each kept track is stays known", async () => {
  assert.equal(await keepPick("title", "audio", track("fra", "audio", "fr")), true);
  assert.equal(await keepPick("title", "subtitle", track("eng", "subtitle", "en")), true);
  assert.deepEqual(await load(), { audio: { trackId: "fra", like: traits("fr") }, subtitles: { trackId: "eng", like: traits("en") } });
  assert.equal(await keepPick("title", "subtitle", null), true);
  assert.deepEqual(await load(), { audio: { trackId: "fra", like: traits("fr") } });
});

test("a choice another device kept comes back as its id alone", async () => {
  pair = { audioTrackId: "spa", subtitleTrackId: null };
  assert.deepEqual(await load(), { audio: { trackId: "spa" } });
});

test("two picks made one after the other are both kept, and a read waits for them", async () => {
  const audio = keepPick("title", "audio", track("fra", "audio", "fr"));
  const subtitles = keepPick("title", "subtitle", track("eng", "subtitle", "en"));
  const kept = await load();
  assert.equal(kept.audio?.trackId, "fra");
  assert.equal(kept.subtitles?.trackId, "eng");
  assert.deepEqual(await Promise.all([audio, subtitles]), [true, true]);
});

test("a server that doesn't name both operations is asked neither", async () => {
  operations = ["getTrackPicks"];
  assert.equal(await keepPick("title", "audio", track("fra", "audio", "fr")), false);
  assert.deepEqual(sent, []);
});

test("a pair that can't be read is not written over, and nothing is remembered", async () => {
  failing = new Set(["GET"]);
  assert.equal(await keepPick("title", "audio", track("fra", "audio", "fr")), false);
  assert.deepEqual(sent, ["GET"]);
  assert.equal(stored.size, 0);
});

test("a write the server doesn't take remembers nothing, and the next one is still sent", async () => {
  failing = new Set(["PUT"]);
  assert.equal(await keepPick("title", "audio", track("fra", "audio", "fr")), false);
  assert.equal(stored.size, 0);
  failing = new Set();
  assert.equal(await keepPick("title", "audio", track("fra", "audio", "fr")), true);
});

test("a text copy made of a picture subtitle is never kept: picking one keeps no subtitle", async () => {
  assert.equal(await keepPick("title", "subtitle", track("eng", "subtitle", "en")), true);
  assert.equal(await keepPick("title", "subtitle", { ...track("eng-text", "subtitle", "en"), derived: true }), true);
  assert.deepEqual(await load(), {});
});

test("a write answered after this browser signed out or switched profile remembers nothing", async () => {
  onWrite = () => clearKeptTracks();
  assert.equal(await keepPick("title", "audio", track("fra", "audio", "fr")), true);
  assert.equal(stored.size, 0);
});

test("a pick still waiting its turn when the profile switches is sent for no one", async () => {
  const written = keepPick("title", "audio", track("fra", "audio", "fr"));
  clearKeptTracks();
  assert.equal(await written, false);
  assert.deepEqual(sent, []);
});
