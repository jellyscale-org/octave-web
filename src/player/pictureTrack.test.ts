import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { mediaScope } from "./linkGuard.ts";
import { openPictureTrack, type Lateness, type PictureLimits, type PictureTrack } from "./pictureTrack.ts";

const folder = new URL("../../spec/contract/fixtures/subtitles/", import.meta.url);
const file = (name: string) => readFileSync(new URL(name, folder));

// Answers one address its own way, or nothing to serve it from the published set.
type Instead = (name: string, response: ServerResponse) => boolean;

// Short waits, so a test takes a moment rather than a minute.
const briefly: PictureLimits = { quietMs: 2_000, readingMs: 2_000, loadingAfterMs: 2_000, slowAfterMs: 10_000 };

async function play(context: TestContext, set: string, instead: Instead = () => false, limits: Partial<PictureLimits> = {}) {
  const asked: string[] = [];
  const server = createServer((request, response) => {
    const name = request.url?.split("/bitmap/")[1] ?? "";
    asked.push(name);
    if (instead(name, response)) return;
    response.end(file(`bitmap/${set}/${name}`));
  });
  await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const scope = mediaScope(`${origin}/api/stream/v1/playbacks/a/main.m3u8`);
  assert.ok(scope);
  const failures: string[] = [];
  const lateness: (Lateness | undefined)[] = [];
  const track = openPictureTrack(
    scope,
    `${origin}/api/stream/v1/playbacks/a/subtitles/t.4/bitmap/manifest.json`,
    { failed: (why) => failures.push(why), late: (how) => lateness.push(how) },
    { ...briefly, ...limits },
  );
  context.after(() => {
    track.close();
    server.close();
    server.closeAllConnections();
  });
  return { track, asked, failures, lateness };
}

// Plays on at one time, frame by frame, until the condition holds.
async function watch(track: PictureTrack, cueMs: number, done: () => boolean) {
  const began = Date.now();
  while (!done()) {
    assert.ok(Date.now() - began < 3_000, "the wait ran out");
    track.shows(cueMs);
    await sleep(5);
  }
}

const offsets = (track: PictureTrack, cueMs: number) => track.shows(cueMs).map((picture) => picture.png.byteOffset);

test("the pictures showing at a time are cut from their window's pack, at their place on the canvas", async (context) => {
  const { track, asked } = await play(context, "hd");
  await watch(track, 16_000, () => track.shows(16_000).length > 0);
  const [top, bottom] = track.shows(16_000);
  assert.deepEqual([top?.x, top?.y, top?.width, top?.height], [766, 60, 388, 68]);
  assert.deepEqual(Buffer.from(bottom?.png ?? []), file("bitmap/hd/windows/0.pack").subarray(2538, 2538 + 569));
  assert.deepEqual(track.canvas(), { width: 1920, height: 1038 });
  assert.deepEqual(asked, ["manifest.json", "windows/0.pack"]);
});

test("a cue that began in the window before is drawn after a jump", async (context) => {
  const { track } = await play(context, "hd");
  await watch(track, 300_500, () => track.shows(300_500).length === 2);
  assert.deepEqual(offsets(track, 300_500), [4740, 0]);
});

test("only the pictures near the playhead are kept, so a long way back they are asked for again", async (context) => {
  const { track, asked } = await play(context, "tv-small-memory");
  for (const cueMs of [1_000, 301_000, 601_000, 901_000]) await watch(track, cueMs, () => track.shows(cueMs).length > 0);
  await watch(track, 1_000, () => track.shows(1_000).length > 0);
  assert.equal(asked.filter((name) => name === "windows/0.pack").length, 2);
});

test("a window still being read is dropped once a jump no longer needs it", async (context) => {
  let dropped = false;
  const { track, asked, failures } = await play(context, "hd", (name, response) => {
    if (name !== "windows/1.pack") return false;
    response.on("close", () => (dropped = true));
    return true;
  });
  await watch(track, 450_000, () => asked.includes("windows/1.pack"));
  await watch(track, 1_000, () => dropped && track.shows(1_000).length > 0);
  assert.deepEqual(failures, []);
});

test("a window added to a partial list shows once its pictures have come", async (context) => {
  let ready = false;
  const { track } = await play(context, "hd", (name, response) => {
    if (name === "windows/1.pack") ready = true;
    if (name !== "manifest.json" || ready) return false;
    response.end(file("bitmap/hd/manifest-progressive.json"));
    return true;
  });
  await watch(track, 450_000, () => track.shows(450_000).length > 0);
});

test("pictures that never come fail the track once, after the whole wait", async (context) => {
  const { track, failures } = await play(context, "hd", (name, response) => {
    if (name !== "windows/0.pack") return false;
    response.writeHead(503, { "Retry-After": "60" }).end();
    return true;
  }, { quietMs: 300, readingMs: 300 });
  const began = Date.now();
  await watch(track, 1_000, () => failures.length > 0);
  assert.ok(Date.now() - began >= 250);
  await sleep(50);
  track.shows(1_000);
  assert.deepEqual(failures, ["failed"]);
});

test("one lost window followed by a working one is not a failure", async (context) => {
  const { track, asked, failures } = await play(context, "hd", (name, response) => {
    if (name !== "windows/1.pack") return false;
    response.writeHead(500).end();
    return true;
  }, { quietMs: 300, readingMs: 300 });
  await watch(track, 1_000, () => track.shows(1_000).length > 0);
  await watch(track, 450_000, () => asked.includes("windows/2.pack"));
  await watch(track, 650_000, () => track.shows(650_000).length > 0);
  assert.deepEqual(failures, []);
});

test("two windows lost in a row fail the track", async (context) => {
  const { track, failures } = await play(context, "hd", (name, response) => {
    if (name !== "windows/1.pack" && name !== "windows/2.pack") return false;
    response.writeHead(500).end();
    return true;
  }, { quietMs: 300, readingMs: 300 });
  await watch(track, 1_000, () => track.shows(1_000).length > 0);
  await watch(track, 450_000, () => failures.length > 0);
});

test("a last window lost while fetched ahead fails the track once the film reaches it and nothing from before still shows", async (context) => {
  const manifest = JSON.parse(file("bitmap/hd/manifest.json").toString());
  Object.assign(manifest, { windowCount: 2, readyWindows: [0, 1], cues: manifest.cues.filter((cue: { window: number }) => cue.window < 2) });
  const { track, failures } = await play(context, "hd", (name, response) => {
    if (name === "windows/1.pack") response.writeHead(500).end();
    else if (name === "manifest.json") response.end(JSON.stringify(manifest));
    else return false;
    return true;
  }, { quietMs: 300, readingMs: 300 });
  await watch(track, 1_000, () => track.shows(1_000).length > 0);
  const lost = Date.now() + 500;
  await watch(track, 299_500, () => Date.now() > lost);
  assert.deepEqual(failures, []);
  // The film is in the lost window, and a cue from the one before is still up.
  await watch(track, 300_500, () => track.shows(300_500).length === 1);
  assert.deepEqual(failures, []);
  await watch(track, 302_000, () => failures.length > 0);
  assert.deepEqual(failures, ["failed"]);
});

test("a track the server can't deliver fails at once and says so", async (context) => {
  const { track, failures } = await play(context, "hd", (_, response) => {
    response.writeHead(422).end(JSON.stringify(JSON.parse(file("refusal-bitmap-track-unavailable.json").toString()).body));
    return true;
  });
  await watch(track, 1_000, () => failures.length > 0);
  assert.deepEqual(failures, ["unavailable"]);
});

test("a picture that lies outside its pack is left out, and the rest draw", async (context) => {
  const manifest = JSON.parse(file("bitmap/hd/manifest.json").toString());
  manifest.cues[4].objects[0].off = 1_000_000;
  const { track, failures } = await play(context, "hd", (name, response) => {
    if (name !== "manifest.json") return false;
    response.end(JSON.stringify(manifest));
    return true;
  });
  await watch(track, 16_000, () => track.shows(16_000).length > 0);
  assert.deepEqual(offsets(track, 16_000), [2538]);
  assert.deepEqual(failures, []);
});

test("an empty list of cues, or a film with no length, shows nothing and fails nothing", async (context) => {
  const empty = { canvas: { width: 1920, height: 1080 }, windowMs: 300_000, windowCount: 0, complete: true, readyWindows: [], forced: false, cues: [] };
  const { track, asked, failures } = await play(context, "hd", (name, response) => {
    if (name === "manifest.json") response.end(JSON.stringify(empty));
    else response.writeHead(400).end();
    return true;
  });
  await watch(track, 1_000, () => track.canvas() !== undefined);
  await sleep(50);
  assert.deepEqual(track.shows(1_000), []);
  // The viewer's window is asked for at most once, before the list says the film has none.
  assert.deepEqual([asked.filter((name) => name !== "windows/0.pack"), failures], [["manifest.json"], []]);
  assert.ok(asked.length <= 2, asked.join(", "));
});

test("after closing, an answer on its way changes nothing and nothing more is asked", async (context) => {
  let answer: (() => void) | undefined;
  const { track, asked, failures } = await play(context, "hd", (name, response) => {
    if (name !== "windows/0.pack") return false;
    answer = () => response.writeHead(422).end();
    return true;
  });
  await watch(track, 1_000, () => answer !== undefined && asked.includes("manifest.json"));
  track.close();
  answer?.();
  await sleep(50);
  assert.deepEqual(track.shows(1_000), []);
  // The list and the viewer's window are asked for side by side, so either may arrive first.
  assert.deepEqual([asked.toSorted(), failures], [["manifest.json", "windows/0.pack"], []]);
});

test("a picture whose own header is not the listed size is left out before anything decodes it", async (context) => {
  const pack = Buffer.from(file("bitmap/hd/windows/0.pack"));
  // The first object of the two-picture cue: claim a huge width in the PNG's header.
  pack.writeUInt32BE(100_000, 1981 + 16);
  const { track } = await play(context, "hd", (name, response) => {
    if (name !== "windows/0.pack") return false;
    response.end(pack);
    return true;
  });
  await watch(track, 16_000, () => track.shows(16_000).length > 0);
  assert.deepEqual(offsets(track, 16_000), [2538]);
});

// The server's answer while it is still reading; the fraction of a second keeps the tests short.
const stillReading = (response: ServerResponse) => void response.writeHead(503, { "Retry-After": "0.05" }).end();

// The published list as it is while only some windows have been read.
function listOf(ready: number[]): string {
  const manifest = JSON.parse(file("bitmap/hd/manifest.json").toString());
  const cues = manifest.cues.filter((cue: { window: number }) => ready.includes(cue.window));
  return JSON.stringify({ ...manifest, complete: false, readyWindows: ready, cues });
}

test("a server still reading is waited for past the limit for no answer", async (context) => {
  const ready = Date.now() + 800;
  const { track, failures } = await play(context, "hd", (name, response) => {
    if (Date.now() >= ready) return false;
    stillReading(response);
    return name !== "";
  }, { quietMs: 300 });
  await watch(track, 1_000, () => track.shows(1_000).length > 0);
  assert.deepEqual(failures, []);
});

test("each window newly listed starts the wait again, though none is the viewer's", async (context) => {
  const began = Date.now();
  // Window 0, then window 1 after 500 ms, then the viewer's after 1000 ms.
  const readyNow = () => [0, 1, 2].slice(0, 1 + Math.floor((Date.now() - began) / 500));
  const { track, failures } = await play(context, "hd", (name, response) => {
    if (name === "manifest.json") response.end(listOf(readyNow()));
    else if (name === "windows/2.pack" && !readyNow().includes(2)) stillReading(response);
    else return false;
    return true;
  }, { quietMs: 300, readingMs: 800 });
  await watch(track, 650_000, () => track.shows(650_000).length > 0);
  assert.deepEqual(failures, []);
});

test("a list that never gains a window fails the track once the reading limit passes", async (context) => {
  const { track, failures } = await play(context, "hd", (name, response) => {
    if (name === "manifest.json") response.end(listOf([0]));
    else stillReading(response);
    return true;
  }, { quietMs: 200, readingMs: 800 });
  const began = Date.now();
  await watch(track, 450_000, () => failures.length > 0);
  assert.ok(Date.now() - began >= 700, "not at the limit for no answer");
  assert.deepEqual(failures, ["failed"]);
});

test("a part not read yet, sought to after pictures have shown, has the same limit and fails the track", async (context) => {
  const { track, failures } = await play(context, "hd", (name, response) => {
    if (name === "manifest.json") response.end(listOf([0]));
    else if (name !== "windows/0.pack") stillReading(response);
    else return false;
    return true;
  }, { quietMs: 200, readingMs: 800 });
  await watch(track, 1_000, () => track.shows(1_000).length > 0);
  const began = Date.now();
  await watch(track, 450_000, () => failures.length > 0);
  assert.ok(Date.now() - began >= 700 && Date.now() - began < 1_500, "at the limit for a server still reading");
});

test("a server that says it is still reading and then stops answering fails soon after it stopped", async (context) => {
  const stops = Date.now() + 500;
  const { track, failures } = await play(context, "hd", (_, response) => {
    if (Date.now() < stops) stillReading(response);
    return true;
  }, { quietMs: 300, readingMs: 30_000 });
  await watch(track, 1_000, () => failures.length > 0);
  assert.ok(Date.now() >= stops + 250);
  assert.ok(Date.now() < stops + 1_500);
  assert.deepEqual(failures, ["failed"]);
});

test("an answer that doesn't say when to ask again has the limit for no answer", async (context) => {
  const { track, failures } = await play(context, "hd", (_, response) => {
    response.writeHead(503).end();
    return true;
  }, { quietMs: 300, readingMs: 30_000 });
  const began = Date.now();
  await watch(track, 1_000, () => failures.length > 0);
  assert.ok(Date.now() - began < 1_500);
});

test("the viewer's window is asked for before the list is there, and dropped by a seek to another", async (context) => {
  let dropped = false;
  const { track, asked, failures } = await play(context, "hd", (name, response) => {
    if (name === "windows/2.pack") response.on("close", () => (dropped = true));
    else stillReading(response);
    return true;
  });
  await watch(track, 650_000, () => asked.includes("windows/2.pack"));
  await watch(track, 450_000, () => asked.includes("windows/1.pack") && dropped);
  assert.deepEqual(failures, []);
});

test("a window refused before the list is there is left for the list to judge", async (context) => {
  const listed = Date.now() + 300;
  const { track, failures } = await play(context, "hd", (name, response) => {
    if (Date.now() >= listed) return false;
    if (name === "manifest.json") stillReading(response);
    else response.writeHead(400).end();
    return true;
  });
  await watch(track, 1_000, () => track.shows(1_000).length > 0);
  assert.deepEqual(failures, []);
});

test("pictures that are late say so, then that it has been long, and nothing once they come", async (context) => {
  let ready = false;
  const { track, lateness } = await play(context, "hd", (_, response) => {
    if (ready) return false;
    stillReading(response);
    return true;
  }, { loadingAfterMs: 100, slowAfterMs: 300 });
  await watch(track, 1_000, () => lateness.length === 2);
  assert.deepEqual(lateness, ["loading", "slow"]);
  ready = true;
  await watch(track, 1_000, () => lateness.length === 3);
  assert.deepEqual(lateness, ["loading", "slow", undefined]);
});

test("a part that has been read and has no lines now is not late", async (context) => {
  const { track, lateness } = await play(context, "hd", (name, response) => {
    if (name !== "windows/0.pack") return false;
    stillReading(response);
    return true;
  }, { loadingAfterMs: 50 });
  await watch(track, 9_000, () => track.canvas() !== undefined);
  const until = Date.now() + 300;
  await watch(track, 9_000, () => Date.now() > until);
  assert.deepEqual(lateness, []);
  // A line is up here, and its pictures aren't.
  await watch(track, 4_000, () => lateness.length > 0);
  assert.deepEqual(lateness, ["loading"]);
});

test("seeking back and forth across parts not read yet fails nothing, and the one stayed at shows once read", async (context) => {
  let ready = false;
  const { track, failures } = await play(context, "hd", (name, response) => {
    if (ready) return false;
    if (name === "manifest.json") response.end(listOf([0]));
    else if (name === "windows/0.pack") return false;
    else stillReading(response);
    return true;
  }, { quietMs: 200, readingMs: 600 });
  await watch(track, 1_000, () => track.shows(1_000).length > 0);
  for (const cueMs of [450_000, 650_000, 450_000, 650_000, 450_000]) {
    const until = Date.now() + 200;
    await watch(track, cueMs, () => Date.now() > until);
  }
  ready = true;
  await watch(track, 450_000, () => track.shows(450_000).length > 0);
  assert.ok(track.shows(450_000).length > 0);
  assert.deepEqual(failures, []);
});

test("windows newly listed that are never the viewer's end the wait once they stop coming", async (context) => {
  const began = Date.now();
  const { track, failures } = await play(context, "hd", (name, response) => {
    if (name === "manifest.json") response.end(listOf(Date.now() - began < 500 ? [0] : [0, 1]));
    else stillReading(response);
    return true;
  }, { quietMs: 200, readingMs: 800 });
  await watch(track, 650_000, () => failures.length > 0);
  assert.ok(Date.now() - began >= 1_200, "counted from the last window listed");
  assert.deepEqual(failures, ["failed"]);
});
