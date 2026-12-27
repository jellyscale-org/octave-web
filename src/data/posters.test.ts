import assert from "node:assert/strict";
import { test } from "node:test";
import { currentPoster, letteredArt, posterArt, posterOutcome, retryWait, wideArt } from "./posters.ts";

const origin = "https://octave.example";
const stale = `${origin}/api/stream/v1/pictures/one/poster/old`;
const current = "/api/stream/v1/pictures/one/poster/new";

interface Asked {
  address: string;
  credentials: RequestCredentials | undefined;
}

const asked: Asked[] = [];
let replies: Array<{ status: number; body: unknown }> = [];
// While set, every answer waits until the test lets it go.
let held: Array<() => void> | undefined;

Object.assign(globalThis, { window: { location: { origin } } });
Object.assign(globalThis, {
  fetch: (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    asked.push({ address: String(input), credentials: init?.credentials });
    if (held) {
      const queue = held;
      return new Promise((resolve) => queue.push(() => resolve(new Response(JSON.stringify(refusal("too-busy", "retry")), { status: 429 }))));
    }
    const reply = replies.shift();
    if (!reply) return Promise.resolve(new Response("{}", { status: 500 }));
    return Promise.resolve(new Response(JSON.stringify(reply.body), { status: reply.status }));
  },
});

function answers(...given: Array<{ status: number; body: unknown }>): void {
  asked.length = 0;
  replies = given;
}

function refusal(reason: string, action: string) {
  return { service: "jellyscale", reason, action };
}

const wide = { link: "/api/stream/v1/pictures/one/wide/abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzab", width: 3840, height: 2160, lettering: false };

test("a server's wide picture is resolved on this origin, unless it carries the title's lettering", () => {
  assert.equal(wideArt(wide), `${origin}${wide.link}`);
  assert.equal(wideArt(null), undefined);
  assert.equal(wideArt({ ...wide, lettering: true }), undefined);
  assert.equal(wideArt({ ...wide, link: "https://elsewhere.example/wide" }), undefined);
  assert.equal(wideArt({ ...wide, width: 2000, height: 3000 }), undefined);
  assert.equal(wideArt({ ...wide, width: 1000, height: 1000 }), undefined);
});

test("a wide picture that carries the title's lettering is told apart, for a stage alone", () => {
  const lettered = { ...wide, lettering: true };
  assert.deepEqual(letteredArt(lettered), { address: `${origin}${wide.link}`, width: wide.width, height: wide.height });
  assert.equal(letteredArt(wide), undefined);
  assert.equal(letteredArt(null), undefined);
  assert.equal(letteredArt({ ...lettered, link: "https://elsewhere.example/wide" }), undefined);
  assert.equal(letteredArt({ ...lettered, width: 2000, height: 3000 }), undefined);
});

test("a poster's path is used as given against this origin, and a link anywhere else is no poster", () => {
  assert.deepEqual(posterArt(current), { poster: `${origin}${current}` });
  assert.equal(posterArt(null), undefined);
  assert.equal(posterArt("https://elsewhere.example/poster.webp"), undefined);
  assert.equal(posterArt("//elsewhere.example/poster.webp"), undefined);
  assert.equal(posterArt("data:image/png;base64,AAAA"), undefined);
});

test("a server too busy to send a poster is asked again later, never taken as no poster", async () => {
  answers({ status: 429, body: refusal("too-busy", "retry") });
  assert.deepEqual(await posterOutcome("one", stale), { kind: "retry" });
  assert.deepEqual(asked, [{ address: stale, credentials: "omit" }]);

  answers({ status: 503, body: refusal("unavailable", "retry") });
  assert.deepEqual(await posterOutcome("one", stale), { kind: "retry" });
});

test("a poster link gone stale is replaced by the one the title's details give now", async () => {
  answers(
    { status: 404, body: refusal("picture-not-found", "reload") },
    { status: 200, body: { kind: "film", id: "one", name: "One", label: null, poster: current, widePicture: null, ready: true, year: 2001, versions: [] } },
  );
  assert.deepEqual(await posterOutcome("one", stale), { kind: "moved", address: `${origin}${current}` });
  assert.equal(asked[1]?.address, `${origin}/api/v1/titles/one`);
});

test("a wide card's stale link gives way only to the title's current wide picture, and a stage's still to its poster", async () => {
  const moved = `${origin}/api/stream/v1/pictures/five/poster/old`;
  const gone = { status: 404, body: refusal("picture-not-found", "reload") };
  const film = { kind: "film", id: "five", name: "Five", label: null, poster: current, ready: true, year: 2001, versions: [] };

  answers(gone, { status: 200, body: { ...film, widePicture: wide } });
  assert.deepEqual(await posterOutcome("five", moved, "wide"), { kind: "moved", address: `${origin}${wide.link}` });
  assert.equal(currentPoster(moved, "wide"), `${origin}${wide.link}`);

  answers(gone, { status: 200, body: { ...film, widePicture: wide } });
  assert.deepEqual(await posterOutcome("five", moved), { kind: "moved", address: `${origin}${current}` });
  assert.equal(currentPoster(moved), `${origin}${current}`);

  answers(gone, { status: 200, body: { ...film, widePicture: null } });
  assert.deepEqual(await posterOutcome("five", moved, "wide"), { kind: "none" });
  assert.equal(currentPoster(moved, "wide"), undefined);
});

test("a title whose details give no poster, or the same stale link, shows none", async () => {
  answers(
    { status: 404, body: refusal("picture-not-found", "reload") },
    { status: 200, body: { kind: "film", id: "one", name: "One", label: null, poster: null, widePicture: null, ready: true, year: 2001, versions: [] } },
  );
  assert.deepEqual(await posterOutcome("one", stale), { kind: "none" });

  answers(
    { status: 404, body: refusal("picture-not-found", "reload") },
    { status: 200, body: { kind: "film", id: "one", name: "One", label: null, poster: "/api/stream/v1/pictures/one/poster/old", widePicture: null, ready: true, year: 2001, versions: [] } },
  );
  assert.deepEqual(await posterOutcome("one", stale), { kind: "none" });
});

test("a server that doesn't offer posters, or answers as something else, shows none", async () => {
  answers({ status: 404, body: refusal("not-offered", "ask-operator") });
  assert.deepEqual(await posterOutcome("one", stale), { kind: "none" });

  answers({ status: 404, body: "<html>" });
  assert.deepEqual(await posterOutcome("one", stale), { kind: "none" });
});

test("each retry waits longer, spread at random so a grid turned away together comes back apart", () => {
  assert.equal(retryWait(0, () => 0), 500);
  assert.equal(retryWait(0, () => 1), 1_000);
  assert.equal(retryWait(3, () => 0.5), 6_000);
  assert.equal(retryWait(20, () => 0), 15_000);
  assert.equal(retryWait(20, () => 1), 30_000);
  const waits = new Set(Array.from({ length: 20 }, () => retryWait(4)));
  assert.ok(waits.size > 1);
});

test("a card drawn again starts from the new link or the missing picture learned before", async () => {
  const moving = `${origin}/api/stream/v1/pictures/two/poster/old`;
  answers(
    { status: 404, body: refusal("picture-not-found", "reload") },
    { status: 200, body: { kind: "show", id: "two", name: "Two", poster: "/api/stream/v1/pictures/two/poster/new", widePicture: null, year: 2001, seasons: [] } },
  );
  await posterOutcome("two", moving);
  assert.equal(currentPoster(moving), `${origin}/api/stream/v1/pictures/two/poster/new`);

  const missing = `${origin}/api/stream/v1/pictures/three/poster/old`;
  answers({ status: 404, body: refusal("not-offered", "ask-operator") });
  await posterOutcome("three", missing);
  assert.equal(currentPoster(missing), undefined);
  assert.equal(currentPoster(`${origin}/api/stream/v1/pictures/four/poster/new`), `${origin}/api/stream/v1/pictures/four/poster/new`);
});

test("a grid of failed pictures asks the server a few at a time, once for each link", async () => {
  asked.length = 0;
  held = [];
  const links = Array.from({ length: 10 }, (_, index) => `${origin}/api/stream/v1/pictures/busy-${index}/link`);
  const outcomes = [...links, links[0] ?? ""].map((link, index) => posterOutcome(`busy-${index}`, link));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(asked.length, 4);
  while (held.length > 0) {
    held.shift()?.();
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(held.length <= 4);
  }
  held = undefined;
  assert.deepEqual(await Promise.all(outcomes), Array.from({ length: 11 }, () => ({ kind: "retry" })));
  assert.equal(asked.length, 10);
});
