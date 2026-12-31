import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { Track } from "../contract/models.ts";
import { keepPick, keptWaitMs, loadKeptPicks } from "./keptPicks.ts";
import { dropSwitch, selectProfile } from "../signIn/profiles.ts";
import { clearKeptTracks } from "./preferences.ts";

const stored = new Map<string, string>();
let pair: Record<string, unknown> = { audioTrackId: null, subtitleTrackId: null };
let failing = new Set<string>();
let onWrite = () => {};
let onRead = () => {};
// Requests the server never answers, each as its method and title.
let unanswered = new Set<string>();
let sent: string[] = [];

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// A server keeping one title's pair as the contract says: a write replaces both kinds, an omitted one with none.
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
  fetch: (address: URL, init: RequestInit) => send(address, init),
});

beforeEach(() => {
  stored.clear();
  pair = { audioTrackId: null, subtitleTrackId: null };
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

test("a choice is kept without first asking what the server offers", async () => {
  assert.equal(await keepPick("title", "audio", track("fra", "audio", "fr")), true);
  assert.deepEqual(sent, ["GET", "PUT"]);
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

test("a kept commentary's first line is read back, numbered by its place among the file's commentaries", async () => {
  const commentaries = ["one", "two"].map((id) => ({ ...track(id, "audio", "en"), commentary: true }));
  assert.equal(await keepPick("title", "audio", commentaries[1] as Track, commentaries), true);
  assert.equal((await load()).audio?.like?.line, "Commentary 2");
});

test("a text copy made of a picture subtitle is never kept: picking one keeps no subtitle", async () => {
  assert.equal(await keepPick("title", "subtitle", track("eng", "subtitle", "en")), true);
  assert.equal(await keepPick("title", "subtitle", { ...track("eng-text", "subtitle", "en"), derivedFrom: "eng-pictures" }), true);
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

// What the promise answers, unless it takes longer than this.
const within = <Result>(answered: Promise<Result>, ms: number) =>
  Promise.race([answered, new Promise<"late">((resolve) => setTimeout(resolve, ms, "late"))]);

test("a switch while the pair is being read sends no write", async () => {
  onRead = () => clearKeptTracks();
  assert.equal(await keepPick("title", "audio", track("fra", "audio", "fr")), false);
  assert.deepEqual(sent, ["GET"]);
});

test("a save already on its way is given up when this browser signs out or switches profile", async () => {
  unanswered = new Set(["PUT leaving"]);
  const written = keepPick("leaving", "audio", track("fra", "audio", "fr"));
  await within(written, 50);
  clearKeptTracks();
  assert.equal(await within(written, 50), false);
});

test("a save that never answers holds up no other title, and its own no longer than the wait allows", async () => {
  unanswered = new Set(["PUT stuck"]);
  void keepPick("stuck", "audio", track("fra", "audio", "fr"));
  pair = { audioTrackId: "spa", subtitleTrackId: null };
  const other = await within(loadKeptPicks("other", new AbortController().signal), keptWaitMs / 2);
  assert.deepEqual(other, { audio: { trackId: "spa" } });
  const stuck = await within(loadKeptPicks("stuck", new AbortController().signal), keptWaitMs * 2);
  assert.deepEqual(stuck, {});
});

test("a read that never answers is given up after the wait, and at once by whoever no longer wants it", async () => {
  unanswered = new Set(["GET mute"]);
  assert.deepEqual(await within(loadKeptPicks("mute", new AbortController().signal), keptWaitMs * 2), {});
  const leaving = new AbortController();
  const asked = loadKeptPicks("mute", leaving.signal);
  leaving.abort();
  assert.deepEqual(await within(asked, keptWaitMs / 2), {});
});

test("no save goes out while a switch of profile is on its way, which may already have been taken", async () => {
  unanswered = new Set(["PUT profiles"]);
  void selectProfile({ id: "sam" });
  assert.equal(await keepPick("title", "audio", track("fra", "audio", "fr")), false);
  assert.deepEqual(sent, ["PUT"]);
  dropSwitch();
});
