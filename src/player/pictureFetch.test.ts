import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { mediaScope, type MediaScope } from "./linkGuard.ts";
import { SubtitlesFailed, type Patience } from "./patientFetch.ts";
import { fetchManifest, fetchPack } from "./pictureFetch.ts";

const folder = new URL("../../spec/contract/fixtures/subtitles/", import.meta.url);
const file = (name: string) => readFileSync(new URL(name, folder));
const listPath = "/api/stream/v1/playbacks/a/subtitles/t.4/bitmap/manifest.json";

async function serve(context: TestContext, answer: RequestListener): Promise<{ scope: MediaScope; link: string; asked: string[] }> {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    asked.push(request.url ?? "");
    answer(request, response);
  });
  context.after(() => server.close());
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const scope = mediaScope(`${origin}/api/stream/v1/playbacks/a/main.m3u8`);
  assert.ok(scope);
  return { scope, link: `${origin}${listPath}`, asked };
}

// Waits the same time however the server answers.
function within(ms = 5_000): Patience {
  const until = Date.now() + ms;
  return { signal: new AbortController().signal, quietMs: ms, stillReading: () => until };
}
const saysWhy = (why: SubtitlesFailed["why"]) => (error: unknown) => error instanceof SubtitlesFailed && error.why === why;

test("the list of cues is read at its link, and a window's pictures beside it", async (context) => {
  const { scope, link, asked } = await serve(context, (request, response) => {
    response.end(file(request.url?.endsWith(".pack") ? "bitmap/hd/windows/1.pack" : "bitmap/hd/manifest.json"));
  });
  assert.equal((await fetchManifest(scope, link, within())).cues.length, 13);
  assert.deepEqual(Buffer.from(await fetchPack(scope, link, 1, within())), file("bitmap/hd/windows/1.pack"));
  assert.deepEqual(asked, [listPath, listPath.replace("manifest.json", "windows/1.pack")]);
});

test("a window with no picture is an empty answer, not a failure", async (context) => {
  const { scope, link } = await serve(context, (_, response) => response.end());
  assert.equal((await fetchPack(scope, link, 1, within())).length, 0);
});

test("a server still reading is asked again after the time it says", async (context) => {
  let times = 0;
  const { scope, link, asked } = await serve(context, (_, response) => {
    times += 1;
    if (times === 1) return void response.writeHead(503, { "Retry-After": "1" }).end(file("refusal-window-not-ready.json"));
    response.end("pictures");
  });
  const began = Date.now();
  assert.equal(Buffer.from(await fetchPack(scope, link, 0, within())).toString(), "pictures");
  assert.ok(Date.now() - began >= 950, "not before the time the server gave");
  assert.equal(asked.length, 2);
});

test("a time to wait longer than the whole limit ends at the limit, without asking again", async (context) => {
  const { scope, link, asked } = await serve(context, (_, response) => response.writeHead(503, { "Retry-After": "60" }).end());
  await assert.rejects(fetchPack(scope, link, 0, within(300)));
  assert.equal(asked.length, 1);
});

test("a time to wait too long for a timer to hold still waits to the limit", async (context) => {
  for (const after of ["3000000", "Infinity"]) {
    const { scope, link, asked } = await serve(context, (_, response) => response.writeHead(503, { "Retry-After": after }).end());
    await assert.rejects(fetchPack(scope, link, 0, within(300)));
    assert.equal(asked.length, 1, after);
  }
});

test("a refusal that will not pass is not asked again, and says whether the track can be had", async (context) => {
  let status = 422;
  const { scope, link, asked } = await serve(context, (_, response) => {
    const body = status === 422 ? "refusal-bitmap-track-unavailable.json" : "refusal-playback-ended.json";
    response.writeHead(status).end(JSON.stringify(JSON.parse(file(body).toString()).body));
  });
  await assert.rejects(fetchManifest(scope, link, within()), saysWhy("unavailable"));
  status = 410;
  await assert.rejects(fetchManifest(scope, link, within()), saysWhy("failed"));
  assert.equal(asked.length, 2);
});

test("a redirect is not followed", async (context) => {
  const { scope, link, asked } = await serve(context, (_, response) => response.writeHead(302, { Location: "/api/stream/v1/playbacks/a/elsewhere" }).end());
  await assert.rejects(fetchManifest(scope, link, within(500)));
  assert.ok(asked.every((path) => path === listPath));
});

test("an address outside the play's own folder is never asked for", async (context) => {
  const { scope, asked } = await serve(context, (_, response) => response.end());
  await assert.rejects(fetchManifest(scope, "/api/stream/v1/playbacks/another/manifest.json", within()), saysWhy("failed"));
  await assert.rejects(fetchPack(scope, "https://elsewhere.example/api/stream/v1/playbacks/a/manifest.json", 0, within()), saysWhy("failed"));
  assert.deepEqual(asked, []);
});

test("an answer too large, or not a list of cues, is refused", async (context) => {
  let body: Buffer = Buffer.alloc(9 * 1024 * 1024, " ");
  const { scope, link } = await serve(context, (_, response) => response.end(body));
  await assert.rejects(fetchManifest(scope, link, within()), saysWhy("failed"));
  body = Buffer.from("{}");
  await assert.rejects(fetchManifest(scope, link, within()), saysWhy("failed"));
});

// Stops the whole thread, as a browser stops a page it puts to sleep: no timer runs and nothing arrives meanwhile.
const sleepFor = (ms: number) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

test("a request dropped while the page slept is asked again, however long the sleep", async (context) => {
  // Longer than the whole limit, and shorter than it.
  for (const asleep of [1_500, 800]) {
    let times = 0;
    const { scope, link } = await serve(context, (request, response) => {
      times += 1;
      if (times > 1) return void response.end("pictures");
      request.socket.destroy();
      sleepFor(asleep);
    });
    assert.equal(Buffer.from(await fetchPack(scope, link, 0, within(1_000))).toString(), "pictures", `${asleep} ms`);
  }
});

test("a sleep between two tries does not count, so one more failure after it is borne", async (context) => {
  let times = 0;
  const { scope, link } = await serve(context, (_, response) => {
    times += 1;
    if (times === 3) return void response.end("pictures");
    // A failure that may pass, with its own short pause, which is where the first one is slept through.
    response.writeHead(500, { "Retry-After": "0.05" }).end();
    if (times === 1) setTimeout(() => sleepFor(1_500), 20);
  });
  assert.equal(Buffer.from(await fetchPack(scope, link, 0, within(1_000))).toString(), "pictures");
});

test("pictures cut off halfway by a sleep are asked for again", async (context) => {
  let times = 0;
  const { scope, link } = await serve(context, (_, response) => {
    times += 1;
    if (times > 1) return void response.end("pictures");
    response.writeHead(200, { "Content-Length": "8" }).write("pict");
    setTimeout(() => {
      response.socket?.destroy();
      sleepFor(1_500);
    }, 50);
  });
  assert.equal(Buffer.from(await fetchPack(scope, link, 0, within(1_000))).toString(), "pictures");
});

test("after a sleep a server still reading is asked once more before giving up", async (context) => {
  let times = 0;
  const { scope, link, asked } = await serve(context, (_, response) => {
    times += 1;
    response.writeHead(503, { "Retry-After": "0.05" }).end();
    if (times === 1) setTimeout(() => sleepFor(1_500), 20);
  });
  await assert.rejects(fetchPack(scope, link, 0, within(1_000)), saysWhy("stalled"));
  assert.equal(asked.length, 2);
});

// A tab long hidden has its timers run about once a minute, so the beat watching for sleep comes late every time.
test("with timers slowed, a server that keeps failing is given up", { timeout: 10_000 }, async (context) => {
  context.mock.timers.enable({ apis: ["setInterval"] });
  const aborted = new AbortController();
  context.after(() => aborted.abort());
  // Its pause between tries is longer than a beat may be late.
  const { scope, link } = await serve(context, (_, response) => void response.writeHead(500, { "Retry-After": "0.6" }).end());
  await assert.rejects(fetchPack(scope, link, 0, { ...within(1_000), signal: aborted.signal }), saysWhy("failed"));
});

test("a request that only hangs fails at the limit, not after a second one", async (context) => {
  const { scope, link, asked } = await serve(context, () => undefined);
  const began = Date.now();
  await assert.rejects(fetchPack(scope, link, 0, within(1_000)), saysWhy("failed"));
  assert.ok(Date.now() - began >= 950 && Date.now() - began < 1_700);
  assert.equal(asked.length, 1);
});
