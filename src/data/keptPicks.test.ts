import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { Track } from "../contract/models.ts";
import { keepPick, keptWaitMs, savedPicks } from "./keptPicks.ts";
import { dropSwitch, selectProfile } from "../signIn/profiles.ts";
import { clearKeptTracks } from "./preferences.ts";

const stored = new Map<string, string>();
const nothingKept = { audioTrackId: null, subtitleTrackId: null, subtitlesOff: false };
let pair: Record<string, unknown> = nothingKept;
let failing = new Set<string>();
let onWrite = () => {};
let onRead = () => {};
// Requests the server never answers, each as its method and title.
let unanswered = new Set<string>();
let sent: string[] = [];

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// A server keeping one title's choice as the contract says: a write replaces all of it, an omitted part with none, and a
// film's sound is left as it was where the one sent is a commentary.
function answer(address: URL, init: RequestInit): Response {
  // Identity names no operation at all: nothing here may depend on what it says.
  const method = address.pathname === "/api" ? "identity" : init.method ?? "GET";
  sent.push(method);
  if (method === "identity") return json(200, { service: "jellyscale", release: "1.0.0", versions: [{ version: "v1", operations: [] }] });
  if (failing.has(method)) return json(503, { service: "jellyscale", reason: "unavailable", action: "retry" });
  if (method === "GET") onRead();
  if (method === "PUT") {
    onWrite();
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    const audio = body["audioTrackId"] === "commentary" ? pair["audioTrackId"] : body["audioTrackId"];
    pair = { audioTrackId: audio ?? null, subtitleTrackId: body["subtitleTrackId"] ?? null, subtitlesOff: body["subtitlesOff"] ?? false };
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
  fetch: (address: URL, init: RequestInit) => send(address, init),
});

beforeEach(() => {
  stored.clear();
  pair = nothingKept;
  failing = new Set();
  sent = [];
  onWrite = () => {};
  onRead = () => {};
  unanswered = new Set();
});

// A request left unanswered ends only when whoever sent it gives it up.
function send(address: URL, init: RequestInit): Promise<Response> {
  const title = address.pathname.split("/").at(-2) ?? "";
  if (!unanswered.has(`${init.method ?? "GET"} ${title}`)) return Promise.resolve(answer(address, init));
  sent.push(init.method ?? "GET");
  return new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new Error("given up"))));
}

function track(id: string, kind: "audio" | "subtitle", language: string): Track {
  const marks = { default: false, forced: false, hearingImpaired: false, commentary: false, audioDescription: false };
  return { id, kind, language, codec: kind === "audio" ? "aac" : "subrip", channels: null, text: kind === "subtitle", image: false, beside: false, title: null, ...marks };
}

const french = track("fra", "audio", "fr");
const english = track("eng", "subtitle", "en");
const saved = (titleId = "title") => savedPicks(titleId, new AbortController().signal);

test("keeping one kind leaves the other as it was, a kept Off included", async () => {
  await keepPick("title", "subtitle", "off");
  assert.deepEqual(await keepPick("title", "audio", french), { audioTrackId: "fra", subtitleTrackId: null, subtitlesOff: true });
  assert.deepEqual(pair, { audioTrackId: "fra", subtitleTrackId: null, subtitlesOff: true });

  await keepPick("title", "subtitle", english);
  assert.deepEqual(pair, { audioTrackId: "fra", subtitleTrackId: "eng", subtitlesOff: false });
  await keepPick("title", "subtitle", "off");
  assert.deepEqual(pair, { audioTrackId: "fra", subtitleTrackId: null, subtitlesOff: true });
});

test("a text copy made of a picture subtitle is never kept: picking one keeps neither a subtitle nor Off", async () => {
  for (const before of [english, "off"] as const) {
    await keepPick("title", "subtitle", before);
    await keepPick("title", "subtitle", { ...track("eng-text", "subtitle", "en"), derivedFrom: "eng-pictures" });
    assert.deepEqual(pair, nothingKept);
  }
});

test("what the server kept is answered, not what was sent: a film keeps its sound where a commentary is chosen", async () => {
  await keepPick("title", "audio", french);
  const kept = await keepPick("title", "audio", { ...track("commentary", "audio", "en"), commentary: true });
  assert.equal(kept?.audioTrackId, "fra");
});

test("two picks made one after the other are both kept, and whoever asks what was saved waits for them", async () => {
  void keepPick("title", "audio", french);
  void keepPick("title", "subtitle", english);
  assert.deepEqual(await saved(), { audioTrackId: "fra", subtitleTrackId: "eng", subtitlesOff: false });
});

test("a choice is kept without first asking what the server offers", async () => {
  await keepPick("title", "audio", french);
  assert.deepEqual(sent, ["GET", "PUT"]);
});

test("a choice that can't be read is not written over, and nothing is said to be saved", async () => {
  failing = new Set(["GET"]);
  assert.equal(await keepPick("unread", "audio", french), undefined);
  assert.deepEqual(sent, ["GET"]);
  assert.equal(await saved("unread"), undefined);
});

test("a write the server doesn't take saves nothing, and the next one is still sent", async () => {
  failing = new Set(["PUT"]);
  assert.equal(await keepPick("refused", "audio", french), undefined);
  assert.equal(await saved("refused"), undefined);
  failing = new Set();
  assert.equal((await keepPick("refused", "audio", french))?.audioTrackId, "fra");
});

test("what was saved is forgotten as this browser signs out or switches profile, even by a write answered after", async () => {
  await keepPick("title", "audio", french);
  clearKeptTracks();
  assert.equal(await saved(), undefined);

  onWrite = () => clearKeptTracks();
  await keepPick("title", "audio", french);
  assert.equal(await saved(), undefined);
});

test("a pick still waiting its turn when the profile switches is sent for no one", async () => {
  const written = keepPick("title", "audio", french);
  clearKeptTracks();
  assert.equal(await written, undefined);
  assert.deepEqual(sent, []);
});

// What the promise answers, unless it takes longer than this.
const within = <Result>(answered: Promise<Result>, ms: number) =>
  Promise.race([answered, new Promise<"late">((resolve) => setTimeout(resolve, ms, "late"))]);

test("a switch while the choice is being read sends no write", async () => {
  onRead = () => clearKeptTracks();
  assert.equal(await keepPick("title", "audio", french), undefined);
  assert.deepEqual(sent, ["GET"]);
});

test("a save already on its way is given up when this browser signs out or switches profile", async () => {
  unanswered = new Set(["PUT leaving"]);
  const written = keepPick("leaving", "audio", french);
  await within(written, 50);
  clearKeptTracks();
  assert.equal(await within(written, 50), undefined);
});

test("a save that never answers holds up no other title, its own no longer than the wait, and no one who has left", async () => {
  unanswered = new Set(["PUT stuck"]);
  void keepPick("stuck", "audio", french);
  assert.equal(await within(saved("other"), keptWaitMs / 2), undefined);
  assert.equal(await within(saved("stuck"), keptWaitMs * 2), undefined);

  const leaving = new AbortController();
  const asked = savedPicks("stuck", leaving.signal);
  leaving.abort();
  assert.equal(await within(asked, keptWaitMs / 2), undefined);
});

test("no save goes out while a switch of profile is on its way, which may already have been taken", async () => {
  unanswered = new Set(["PUT profiles"]);
  void selectProfile({ id: "sam" });
  assert.equal(await keepPick("title", "audio", french), undefined);
  assert.deepEqual(sent, ["PUT"]);
  dropSwitch();
});
