import { expect, test, type Page, type Request } from "@playwright/test";
import { untrusted } from "../src/data/untrusted.ts";
import { words } from "../src/words.ts";
import { button, currentTime, rooms, video } from "./filmStarts.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A film the local fake of jellyscale sends as separate streams, as its contract has it: the picture in v and each
// sound in a<n> of its own, English in a0, French in a1 and the commentary in a2. The streams start 2 s into the film.
test.use({ storageState: emptyBrowser });

// Every request the page sends from here on whose path matches.
function sent(page: Page, path: RegExp): Request[] {
  const requests: Request[] = [];
  page.on("request", (request) => {
    if (path.test(new URL(request.url()).pathname)) requests.push(request);
  });
  return requests;
}

const reportsSent = (page: Page) => sent(page, /\/reports$/);
const renditions = (reports: readonly Request[]) => reports.map((report) => (report.postDataJSON() as { hlsRenditionId?: string }).hlsRenditionId);
// The streams whose segments or playlists were asked for.
const streams = (requests: readonly Request[]) => [...new Set(requests.map((request) => new URL(request.url()).pathname.split("/").at(-2)))].sort();
const streamParts = (page: Page) => sent(page, /\/(p1?|v|a\d)\/[^/]+$/);

async function openSeparate(page: Page, steer: Record<string, string> = {}) {
  const cookies = { "fake-film": "separate", "fake-report-every": "1000", ...steer };
  await page.context().addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/${rooms}`);
}

// Where the browser will not start a film with sound, the player waits on Play.
async function startOpened(page: Page) {
  await filmOpened(page);
  const play = button(page, words["action.play"]());
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await play.click();
}

async function playSeparate(page: Page, steer: Record<string, string> = {}) {
  await openSeparate(page, steer);
  await startOpened(page);
}

async function openTracks(page: Page) {
  await showTheBand(page);
  await button(page, words["action.subtitlesAndAudio"]()).click();
}

const soundRows = (page: Page) => page.getByRole("group", { name: words["heading.audio"]() }).getByRole("menuitemradio");
const soundRow = (page: Page, name: RegExp) => soundRows(page).filter({ hasText: name });
const english = /^English 5\.1/;
const french = /^French/;

// What is asked for from the newest playback's link, where an earlier one's player may still be asking.
function sinceNewest(playlists: readonly Request[], parts: readonly Request[]) {
  const link = playlists.at(-1)?.url().replace(/main\.m3u8$/, "") ?? "";
  return parts.filter((part) => part.url().startsWith(link));
}

const lastRendition = (reports: readonly Request[]) => () => renditions(reports).at(-1);
const videoWidth = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.videoWidth);
const bufferedPast = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.buffered.end(element.buffered.length - 1));

test("a film sent as separate streams plays with the server's sound, checked in the menu and named in every report", async ({ page }) => {
  const reports = reportsSent(page);
  const parts = streamParts(page);
  await playSeparate(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(3);

  await openTracks(page);
  // The film's own five sounds, and none of the stream's.
  await expect(soundRows(page)).toHaveCount(5);
  await expect(soundRows(page).filter({ hasText: /^English 5\.1/ })).toHaveAttribute("aria-checked", "true");
  await expect(soundRows(page).and(page.locator("[aria-checked=true]"))).toHaveCount(1);
  expect(streams(parts)).toEqual(["a0", "v"]);
  await expect.poll(() => reports.length).toBeGreaterThan(1);
  expect(renditions(reports)).toEqual(reports.map(() => "rooms-en"));
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// The contract lets a playlist mark no sound as its default, where hls.js would take the first.
test("a new pick starts a new Play, whose selected sound is found by its id and is the only one asked for", async ({ page }) => {
  await page.route(/\/main\.m3u8$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll("DEFAULT=YES", "DEFAULT=NO") });
  });
  const plays = sent(page, /\/api\/v1\/playbacks$/);
  const playlists = sent(page, /\/main\.m3u8$/);
  const reports = reportsSent(page);
  const parts = streamParts(page);
  await playSeparate(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(3);

  await openTracks(page);
  await soundRow(page, french).click();

  await expect.poll(() => plays.length).toBe(2);
  await expect.poll(lastRendition(reports)).toBe("rooms-fr");
  await expect.poll(() => currentTime(page)).toBeGreaterThan(6);
  await expect(soundRow(page, french)).toHaveAttribute("aria-checked", "true");
  expect(streams(sinceNewest(playlists, parts))).toEqual(["a1", "v"]);
});

test("the reports of a paused, a hidden and a left film name the sound playing", async ({ page }) => {
  const reports = reportsSent(page);
  await playSeparate(page, { "fake-report-every": "60000" });
  await expect.poll(() => currentTime(page)).toBeGreaterThan(3);
  const nextReport = async (act: () => Promise<unknown>) => {
    const before = reports.length;
    await act();
    await expect.poll(() => reports.length).toBeGreaterThan(before);
    expect(renditions(reports.slice(before))).toEqual(reports.slice(before).map(() => "rooms-en"));
  };

  await nextReport(() => video(page).evaluate((element: HTMLVideoElement) => element.pause()));
  await nextReport(() => page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  }));
  await showTheBand(page);
  await nextReport(() => page.getByRole("link", { name: words["action.backToTitle"]({ title: untrusted("12 Rooms") ?? "" }) }).click());
});

// The server moves a film only to a stream with its sound carried in it.
test("a film moved to a combined stream drops the sound's name, and a later pick starts a new Play", async ({ page }) => {
  const plays = sent(page, /\/api\/v1\/playbacks$/);
  const reports = reportsSent(page);
  // The moved stream's playlist takes 4 s to come, while what is buffered of the old one plays on.
  let links = 0;
  await page.route(/\/main\.m3u8$/, async (route) => {
    links += 1;
    if (links > 1) await new Promise((done) => setTimeout(done, 4_000));
    await route.fallback();
  });
  await playSeparate(page, { "fake-move-after": "3", "fake-move-wait": "2000" });
  await expect.poll(() => links, { timeout: 20_000 }).toBe(2);
  const moved = reports.length;
  await expect.poll(() => videoWidth(page), { timeout: 20_000 }).toBe(160);
  await expect.poll(() => reports.length).toBeGreaterThan(moved + 4);

  expect(renditions(reports.slice(moved))).toEqual(reports.slice(moved).map(() => undefined));
  expect(plays).toHaveLength(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await openTracks(page);
  await expect(soundRow(page, english)).toHaveAttribute("aria-checked", "true");
  await soundRow(page, french).click();
  await expect.poll(() => plays.length).toBe(2);
});

const shownCue = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => {
  const cue = [...element.textTracks].find((track) => track.mode === "showing")?.activeCues?.[0];
  return cue instanceof VTTCue ? cue.text : "";
});

test("a film sent as separate streams shows its picked subtitle, seeks and ends once, at its end", async ({ page }) => {
  await playSeparate(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1);
  await openTracks(page);
  await page.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name: "English", exact: true }).click();
  // The pick's own Play is the one showing a subtitle.
  await expect.poll(() => shownCue(page)).toMatch(/^Chosen subtitle/);
  await page.keyboard.press("Escape");

  // 10 s into the streams is 12 s into the film.
  await video(page).evaluate((element: HTMLVideoElement) => { element.currentTime = 10; });
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle three");

  await video(page).evaluate((element: HTMLVideoElement) => {
    element.addEventListener("ended", () => {
      const film = window as unknown as { ends: number[] };
      film.ends = [...(film.ends ?? []), element.currentTime];
    });
    element.currentTime = 22;
  });
  const ends = () => page.evaluate(() => (window as unknown as { ends?: number[] }).ends ?? []);

  await expect.poll(async () => (await ends()).length, { timeout: 15_000 }).toBe(1);
  // The picture is 28 s long; its sound stops a little earlier.
  expect((await ends())[0]).toBeGreaterThan(27.5);
  await page.waitForTimeout(1_000);
  expect(await ends()).toHaveLength(1);
});

test("a film sent as separate streams resumes where it was left, with its sound", async ({ page }) => {
  const reports = reportsSent(page);
  const parts = streamParts(page);
  await playSeparate(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1);
  await video(page).evaluate((element: HTMLVideoElement) => {
    element.currentTime = 12;
    element.pause();
  });
  await expect.poll(() => (reports.at(-1)?.postDataJSON() as { positionMs: number }).positionMs).toBeGreaterThanOrEqual(14_000);

  await page.reload();
  await startOpened(page);

  await expect.poll(() => currentTime(page)).toBeGreaterThan(13);
  expect(await currentTime(page)).toBeLessThan(16);
  expect(streams(parts)).toEqual(["a0", "v"]);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a sound whose segment isn't made yet is waited for, and the film plays on", async ({ page }) => {
  let refusals = 0;
  await page.route(/\/a0\/2\.mp4$/, async (route) => {
    refusals += 1;
    if (refusals > 3) return route.fallback();
    await route.fulfill({ status: 503, headers: { "Retry-After": "1" }, json: { service: "jellyscale", reason: "unavailable", action: "retry" } });
  });
  await playSeparate(page);

  await expect.poll(() => currentTime(page), { timeout: 30_000 }).toBeGreaterThan(7);
  expect(refusals).toBe(4);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a sound whose playlist isn't ready yet is waited for, and the film plays on", async ({ page }) => {
  let refusals = 0;
  await page.route(/\/a0\/index\.m3u8$/, async (route) => {
    refusals += 1;
    if (refusals > 1) return route.fallback();
    await route.fulfill({ status: 503, headers: { "Retry-After": "1" }, json: { service: "jellyscale", reason: "unavailable", action: "retry" } });
  });
  await playSeparate(page);

  await expect.poll(() => currentTime(page), { timeout: 30_000 }).toBeGreaterThan(5);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

const finals = [
  { what: "sound with its playlist gone with its playback", path: /\/a0\/index\.m3u8$/, status: 410, reason: "playback-ended", action: "play-again" },
  { what: "sound with its playlist not offered", path: /\/a0\/index\.m3u8$/, status: 404, reason: "not-offered", action: "ask-operator" },
  { what: "sound with its segment not offered", path: /\/a0\/2\.mp4$/, status: 404, reason: "not-offered", action: "ask-operator" },
  { what: "picture with its segment not offered", path: /\/v\/2\.mp4$/, status: 404, reason: "not-offered", action: "ask-operator" },
];
for (const { what, path, status, reason, action } of finals) {
  test(`a ${what} is asked for no further, and the film says it failed`, async ({ page }) => {
    const parts = streamParts(page);
    const asked = sent(page, path);
    await page.route(path, (route) => route.fulfill({ status, json: { service: "jellyscale", reason, action } }));
    await openSeparate(page);

    await expect(page.getByRole("alert")).toBeVisible({ timeout: 30_000 });
    const count = asked.length;
    await page.waitForTimeout(3_000);
    expect(asked.length).toBe(count);
    expect(count).toBe(1);
    expect(streams(parts)).not.toContain("a1");
  });
}

// At the account's limit the app ends the playback itself to make room for the new pick's Play, and its link refuses
// from then on.
test("a film whose playback was ended to make room for a new pick plays on until that pick's takes over", async ({ page }) => {
  let asks = 0;
  let ended = false;
  let answerPick = () => {};
  const picking = new Promise<void>((resolve) => { answerPick = resolve; });
  page.on("request", (request) => {
    if (request.method() === "DELETE") ended = true;
  });
  await page.route("**/api/v1/playbacks", async (route) => {
    asks += 1;
    if (asks === 2) return route.fulfill({ status: 409, json: { service: "jellyscale", reason: "account-stream-limit", action: "retry" } });
    if (asks === 3) await picking;
    await route.fallback();
  });
  // The old sound's later segments are still being made until the playback ends, so they are still asked for then.
  await page.route(/\/a0\/([4-9]|1\d)\.mp4$/, async (route) => {
    if (ended) return route.fallback();
    await route.fulfill({ status: 503, headers: { "Retry-After": "1" }, json: { service: "jellyscale", reason: "unavailable", action: "retry" } });
  });
  const reports = reportsSent(page);
  await playSeparate(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1);
  const refused = page.waitForResponse((response) => response.status() === 410);
  await openTracks(page);
  await soundRow(page, french).click();
  await refused;

  const at = await currentTime(page);
  await expect.poll(() => currentTime(page), { timeout: 3_000 }).toBeGreaterThan(at + 1);
  await expect(page.getByRole("alert")).toHaveCount(0);
  answerPick();
  await expect.poll(lastRendition(reports)).toBe("rooms-fr");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a film whose sound never arrives says it failed, and never starts silent", async ({ page }) => {
  await page.route(/\/a0\//, () => undefined);
  await openSeparate(page);

  // Ten seconds on, the picture has its own segments and has not run without the sound.
  await page.waitForTimeout(10_000);
  expect(await video(page).evaluate((element: HTMLVideoElement) => element.played.length)).toBe(0);
  await expect(page.getByRole("alert")).toBeVisible({ timeout: 15_000 });
});

test("a film whose sound stops arriving stops there, and in a minute says it failed", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route(/\/a0\/[4-9]\.mp4$|\/a0\/1\d\.mp4$/, () => undefined);
  await playSeparate(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(5);

  // Four two-second segments of sound arrived: the picture runs on past them, and the film does not.
  await expect.poll(() => bufferedPast(page), { timeout: 15_000 }).toBeLessThan(9);
  const stopped = await expect.poll(async () => {
    const before = await currentTime(page);
    await page.waitForTimeout(1_500);
    return await currentTime(page) - before;
  }, { timeout: 15_000 }).toBe(0).then(() => currentTime(page));
  expect(stopped).toBeLessThan(9);
  await expect(page.getByRole("alert")).toBeVisible({ timeout: 80_000 });
});
