import assert from "node:assert/strict";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import type { SubtitleLink } from "./engine.ts";
import { mediaScope } from "./linkGuard.ts";
import type { Lateness, WaitLimits } from "./patientFetch.ts";
import { openTextSubtitle } from "./textSubtitle.ts";

const path = "/api/stream/v1/playbacks/a/subtitles/selected.vtt";
const vtt = "WEBVTT\n\n00:01.000 --> 00:03.000\nA cue.\n";

// Short waits, so a test takes a moment rather than a minute.
const briefly: WaitLimits = { quietMs: 600, readingMs: 2_000, loadingAfterMs: 100, slowAfterMs: 500 };

// The server holds a request this long before it answers, as jellyscale does while it reads a track.
const heldMs = 150;

// What the server answers, by the request's number from 1.
type Answer = (response: ServerResponse, time: number) => void;

const ready: Answer = (response) => response.end(vtt);
const stillReading: Answer = (response) => void response.writeHead(503, { "Retry-After": "0.05" }).end();

function held(answer: Answer): Answer {
  return (response, time) => void setTimeout(() => answer(response, time), heldMs);
}

async function open(context: TestContext, answer: Answer, limits: Partial<WaitLimits> = {}, subtitle: Partial<SubtitleLink> = {}) {
  let asked = 0;
  const server = createServer((_, response) => answer(response, (asked += 1)));
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const scope = mediaScope(`${origin}/api/stream/v1/playbacks/a/main.m3u8`);
  assert.ok(scope);
  const texts: string[] = [];
  const failures: boolean[] = [];
  const lateness: (Lateness | undefined)[] = [];
  const track = openTextSubtitle(
    scope,
    { link: `${origin}${path}`, language: "en", ...subtitle },
    { text: (text) => texts.push(text), failed: (unavailable) => failures.push(unavailable), late: () => lateness.push(track.late()) },
    { ...briefly, ...limits },
  );
  context.after(() => {
    track.drop();
    server.close();
    server.closeAllConnections();
  });
  track.ask();
  return { track, texts, failures, lateness, asked: () => asked };
}

async function until(done: () => boolean) {
  const began = Date.now();
  while (!done()) {
    assert.ok(Date.now() - began < 5_000, "the wait ran out");
    await sleep(5);
  }
}

test("a track still being read is asked for until it is read, said to be loading and then slow", async (context) => {
  const { track, texts, failures, lateness, asked } = await open(context, held((response, time) => (time < 4 ? stillReading : ready)(response, time)));
  await until(() => texts.length > 0);
  assert.deepEqual(texts, [vtt]);
  assert.equal(asked(), 4);
  assert.deepEqual(lateness, ["loading", "slow"]);
  assert.equal(track.late(), undefined);
  assert.deepEqual(failures, []);
});

test("a server still reading after the limit fails the track, however many requests that took", async (context) => {
  const began = Date.now();
  const { failures, asked } = await open(context, held(stillReading), { readingMs: 700 });
  await until(() => failures.length > 0);
  assert.ok(Date.now() - began >= 650, "not before the limit");
  assert.ok(Date.now() - began < 1_200, "soon after it");
  assert.ok(asked() > 1);
  assert.deepEqual(failures, [false]);
});

test("a track the server can't deliver fails at once and is told apart", async (context) => {
  const refusal = JSON.stringify({ service: "jellyscale", reason: "track-unavailable", action: "choose-another" });
  const began = Date.now();
  const { failures, asked } = await open(context, (response) => response.writeHead(422).end(refusal));
  await until(() => failures.length > 0);
  assert.ok(Date.now() - began < 400);
  assert.deepEqual(failures, [true]);
  assert.equal(asked(), 1);
});

test("unavailable with no time to ask again fails at the shorter limit", async (context) => {
  const began = Date.now();
  const { failures } = await open(context, (response) => response.writeHead(503).end());
  await until(() => failures.length > 0);
  assert.ok(Date.now() - began >= 550, "not at once");
  assert.ok(Date.now() - began < 1_500, "well before the reading limit");
  assert.deepEqual(failures, [false]);
});

test("a request never answered fails at the shorter limit", async (context) => {
  const began = Date.now();
  const { failures } = await open(context, () => undefined);
  await until(() => failures.length > 0);
  assert.ok(Date.now() - began >= 550 && Date.now() - began < 1_500);
});

test("dropping it ends the wait, a late answer changes nothing, and it can be asked for again", async (context) => {
  const { track, texts, failures, lateness, asked } = await open(context, held(ready));
  await sleep(50);
  track.drop();
  await sleep(heldMs * 3);
  assert.deepEqual([texts, failures, lateness], [[], [], []]);
  assert.equal(track.late(), undefined);
  track.ask();
  await until(() => texts.length > 0);
  assert.equal(asked(), 2);
});

test("the wait counts from when the viewer's own began", async (context) => {
  const began = Date.now();
  const { failures, lateness } = await open(context, held(stillReading), {}, { waitedMs: 1_800 });
  await until(() => failures.length > 0);
  assert.ok(Date.now() - began < 900, "the reading limit counts the time before");
  assert.equal(lateness[0], "loading");
});

// Stops the whole thread, as a browser stops a page it puts to sleep: no timer runs and nothing arrives meanwhile.
const sleepFor = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

test("time the page slept is no part of the wait for a track being read", async (context) => {
  const { texts, failures } = await open(
    context,
    held((response, time) => {
      (time < 4 ? stillReading : ready)(response, time);
      if (time === 1) setTimeout(() => sleepFor(2_500), 20);
    }),
    { readingMs: 1_200 },
  );
  await until(() => texts.length > 0 || failures.length > 0);
  assert.deepEqual([texts, failures], [[vtt], []]);
});

// A tab long hidden has its timers run about once a minute, so the beat watching for sleep comes late every time.
test("with timers slowed, a server still reading is asked when it says and given up", async (context) => {
  context.mock.timers.enable({ apis: ["setInterval"] });
  const requests: number[] = [];
  const answers: number[] = [];
  const { failures } = await open(
    context,
    (response) => {
      requests.push(Date.now());
      // Held longer than a beat may be late, and well inside the quiet limit.
      setTimeout(() => {
        answers.push(Date.now());
        response.writeHead(503, { "Retry-After": "0.2" }).end();
      }, 600);
    },
    { quietMs: 1_000, readingMs: 1_500 },
  );
  await until(() => failures.length > 0);
  assert.ok(requests.length > 1);
  requests.slice(1).forEach((asked, index) => assert.ok(asked - Number(answers[index]) >= 190, "not before the server said"));
});

test("text already had is given without asking", async (context) => {
  const { texts, asked } = await open(context, ready, {}, { fetched: { text: vtt } });
  await until(() => texts.length > 0);
  assert.equal(asked(), 0);
});

test("a selected subtitle with nothing to ask for has failed", async (context) => {
  const { failures, asked } = await open(context, ready, {}, { link: "", fetched: { text: undefined } });
  await until(() => failures.length > 0);
  assert.equal(asked(), 0);
});
