import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { untrusted } from "../src/data/untrusted.ts";
import { words } from "../src/words.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { watchPolicy } from "./violations.ts";
import { filmOpened, showTheBand } from "./ready.ts";

// A release build signed in to the local fake of jellyscale. With `fake-film=converted` its film has a sound no browser
// plays, so it plays only as the converted stream, sent to a browser that lists hls. The stream's position 0 is 2 s
// into the film.
test.use({ storageState: emptyBrowser });

const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const quietCoastVersion = "7d2a4f10-5c3e-4b9a-8f61-0e2d3c4b5a69";
const filmName = untrusted("The Quiet Coast") ?? "";
const filmBack = words["action.backToTitle"]({ title: filmName });
const streamStartMs = 2_000;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const lostConnection = words["reason.octave.lost-connection.title"]({ address: new URL(fakeServerAddress).host });

interface PlayBody {
  startMs?: number;
  device: { delivery: string[]; file?: { subtitlesByContainer?: object }; hls?: { audio?: { codec: string }[] }; cannotPlay?: { versionId: string; trackId: null }[] };
}

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const reportedAt = (request: Request) => (request.postDataJSON() as { positionMs: number }).positionMs;

function path(request: Request): string {
  return new URL(request.url()).pathname;
}

function isPlay(request: Request): boolean {
  return request.method() === "POST" && path(request) === "/api/v1/playbacks";
}

function isReport(request: Request, paused: boolean): boolean {
  if (request.method() !== "POST" || !/^\/api\/v1\/playbacks\/[^/]+\/reports$/.test(path(request))) return false;
  return (request.postDataJSON() as { paused?: boolean }).paused === paused;
}

async function expectReportsEvery(page: Page, paused: boolean, expectedMs: number) {
  await page.waitForRequest((request) => isReport(request, paused));
  const askedAt = Date.now();
  await page.waitForRequest((request) => isReport(request, paused));
  const gap = Date.now() - askedAt;
  expect(gap).toBeGreaterThan(expectedMs - 1_000);
  expect(gap).toBeLessThan(expectedMs + 3_000);
}

function isEnd(request: Request): boolean {
  return request.method() === "DELETE" && path(request).startsWith("/api/v1/playbacks/");
}

function playBodies(page: Page): PlayBody[] {
  const bodies: PlayBody[] = [];
  page.on("request", (request) => {
    if (isPlay(request)) bodies.push(request.postDataJSON() as PlayBody);
  });
  return bodies;
}

async function cookie(page: Page, name: string, value: string) {
  await page.context().addCookies([{ name, value, url: fakeServerAddress }]);
}

async function openSignedIn(page: Page, address: string) {
  await seedSignIn(page, page.request);
  await page.goto(address);
}

// Where the browser will not start a film with sound, the player waits on Play.
async function startPlaying(page: Page) {
  const play = page.getByRole("button", { name: words["action.play"](), exact: true });
  await filmOpened(page);
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThan(1);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await play.click();
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0.5);
}

async function expectNoSeriousFinding(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
}

// The browser takes this long over the next piece of film handed to it, as a slow device may.
async function holdNextAppend(page: Page, milliseconds: number) {
  await page.evaluate((wait) => {
    const append = SourceBuffer.prototype.appendBuffer;
    SourceBuffer.prototype.appendBuffer = function (data) {
      SourceBuffer.prototype.appendBuffer = append;
      Object.defineProperty(this, "updating", { configurable: true, get: () => true });
      window.setTimeout(() => {
        Reflect.deleteProperty(this, "updating");
        append.call(this, data);
      }, wait);
    };
  }, milliseconds);
}

// A click on the timeline at a place in the film, as a viewer makes it.
async function clickTimeline(page: Page, seconds: number, lengthSeconds: number) {
  const box = await page.getByRole("slider", { name: words["player.timeline"]() }).boundingBox();
  if (!box) throw new Error("The timeline has no box");
  await page.mouse.click(box.x + (box.width * seconds) / lengthSeconds, box.y + box.height / 2);
}

test("a film whose sound the browser can't play as a file plays converted, reports on the film's clock and says what was converted", async ({ page }) => {
  const violations = await watchPolicy(page);
  const media: Request[] = [];
  page.on("request", (request) => {
    if (path(request).startsWith("/api/stream/")) media.push(request);
  });
  await cookie(page, "fake-film", "converted");
  // Play asks for 4 s reports in both states; the silence limit is much longer.
  await cookie(page, "fake-report-every", "4000");
  await cookie(page, "fake-silence", "60000");
  const asked = page.waitForRequest(isPlay);
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  const { device } = (await asked).postDataJSON() as PlayBody;
  expect(device.delivery).toEqual(["file", "hls"]);
  expect(device.file?.subtitlesByContainer).toEqual({});
  expect(device.file).not.toHaveProperty("subtitles");

  await startPlaying(page);
  await expectReportsEvery(page, false, 4_000);

  // Paused, the place stays put: the report is the stream's time plus where the stream starts in the film.
  const pausedReport = page.waitForRequest((request) => isReport(request, true));
  await video(page).hover();
  await page.getByRole("button", { name: words["action.pause"](), exact: true }).click();
  const pausedAt = reportedAt(await pausedReport);
  expect(Math.abs(pausedAt - ((await currentTime(page)) * 1000 + streamStartMs))).toBeLessThan(300);
  await expectReportsEvery(page, true, 4_000);

  await page.getByRole("button", { name: words["action.howItPlays"]() }).click();
  const facts = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
  await expect(facts).toContainText(words["info.convertsSound"]());
  await expect(facts).toContainText(words["info.containerNotPlayed"]());
  const sound = facts.getByRole("row", { name: new RegExp(`^${words["info.sound"]()}`) });
  await expect(sound).toContainText("English stereo");
  await expect(sound).toContainText(words["info.soundNotPlayed"]({ format: words["tracks.formatTruehd"]() }));
  await page.keyboard.press("Escape");

  // Every playlist and segment is asked for inside the link, with nothing of the account, and never shows.
  expect(page.url()).not.toContain("/api/stream/");
  expect(media.map(path).some((name) => name.endsWith("/p/init.mp4"))).toBe(true);
  for (const request of media) {
    const headers = await request.allHeaders();
    expect(headers["jellyscale-page-key"]).toBeUndefined();
    expect(headers["cookie"]).toBeUndefined();
  }

  const ended = page.waitForRequest(isEnd);
  await page.getByRole("link", { name: filmBack }).click();
  await ended;
  expect(await violations()).toEqual([]);
});

// The player gives up on playback that makes no progress for 15 s, but hls.js asks for a segment for longer than that:
// while it still asks, the film waits. Segment 1 is 2 s to 4 s into the stream.
test("a segment the server answers unavailable for longer than 15 s keeps the film waiting until it comes, then plays on", async ({ page }) => {
  test.setTimeout(90_000);
  await cookie(page, "fake-film", "converted");
  const bodies = playBodies(page);
  let unavailable = true;
  await page.route(/\/api\/stream\/.+\/p\/1\.mp4$/, async (route) => {
    if (!unavailable) return route.continue();
    await route.fulfill({ status: 503, body: "" });
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1.5);
  await page.waitForTimeout(17_000);
  await expect(page.getByRole("alert")).toHaveCount(0);

  unavailable = false;
  await expect.poll(() => currentTime(page), { timeout: 20_000 }).toBeGreaterThan(4.5);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(bodies).toHaveLength(1);
});

test("a segment whose first byte takes longer than 15 s keeps the film waiting until it comes, then plays on", async ({ page }) => {
  test.setTimeout(90_000);
  await cookie(page, "fake-film", "converted");
  const bodies = playBodies(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(/\/api\/stream\/.+\/p\/1\.mp4$/, async (route) => {
    await held;
    // hls.js may have given up on this request and asked again.
    await route.continue().catch(() => undefined);
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1.5);
  await page.waitForTimeout(17_000);
  await expect(page.getByRole("alert")).toHaveCount(0);

  // The part has come but the film cannot move on it until it is added. That moment is held open past one of the
  // player's once-a-second checks.
  await holdNextAppend(page, 1_200);
  release();
  await expect.poll(() => currentTime(page), { timeout: 20_000 }).toBeGreaterThan(4.5);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(bodies).toHaveLength(1);
});

// Mid-film, the player waits a minute at most for what hls.js is still fetching, with only the O showing and no alert,
// then stops there and says so. Try again is the primary, with focus.
async function expectGivesUpAfterAMinute(page: Page, heading: string, line: string) {
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1.5);
  const stalledAt = Date.now();
  await expect(page.locator(".loader")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: words["player.loading"]() })).toHaveCount(1);
  const alert = page.getByRole("alert");
  await expect(alert).toHaveCount(0);
  await expect(alert.getByRole("heading")).toHaveText(heading, { timeout: 90_000 });
  const waited = Date.now() - stalledAt;
  expect(waited).toBeGreaterThan(50_000);
  expect(waited).toBeLessThan(80_000);
  await expect(alert).toContainText(line);
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeFocused();
  await expect(page.getByRole("link", { name: filmBack })).toBeVisible();
  await expectNoSeriousFinding(page);
}

// Segment 1 is 2 s to 4 s into the stream, so the film stopped between 4 s and 6 s into the film: Try again asks
// from there.
test("a segment that stops coming after its first bytes keeps the film waiting a minute at most, then says it stopped because it isn't arriving, and Try again resumes there", async ({ page }) => {
  test.setTimeout(150_000);
  await cookie(page, "fake-film", "converted");
  await cookie(page, "fake-stalled-segment", "1.mp4");
  const bodies = playBodies(page);
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  await expectGivesUpAfterAMinute(
    page,
    words["reason.octave.not-arriving.title"]({ kind: "film", titleNamed: "yes", title: filmName }),
    words["reason.octave.not-arriving.body"]({ address: new URL(fakeServerAddress).host, addressKnown: "yes" }),
  );

  await page.getByRole("button", { name: words["action.tryAgain"]() }).click();
  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies[1]?.startMs).toBeGreaterThanOrEqual(streamStartMs + 1_500);
  expect(bodies[1]?.startMs).toBeLessThanOrEqual(streamStartMs + 4_000);
});

// Lost the connection names the signed-in server, with the film's name above, and never blames the device.
test("the connection lost mid-film keeps the film waiting a minute at most, then says the connection was lost", async ({ page }) => {
  test.setTimeout(150_000);
  await cookie(page, "fake-film", "converted");
  await page.route(/\/api\/stream\/.+\/p\/1\.mp4$/, async (route) => {
    await page.context().setOffline(true);
    await route.abort("internetdisconnected");
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await expectGivesUpAfterAMinute(page, lostConnection, words["reason.octave.lost-connection.body"]({ address: new URL(fakeServerAddress).host }));
  await expect(page.getByRole("alert")).toContainText(filmName);
});

// The server answers the first segment unavailable with Retry-After, as it does for one still being made: past the
// start bound the player says the server is still getting it ready.
test("a start the server keeps answering not ready says it isn't starting because the server is still getting it ready", async ({ page }) => {
  test.setTimeout(60_000);
  await cookie(page, "fake-film", "converted");
  await page.route(/\/api\/stream\/.+\/p\/0\.mp4$/, (route) =>
    route.fulfill({
      status: 503,
      headers: { "Retry-After": "1" },
      contentType: "application/json",
      body: JSON.stringify({ reason: "unavailable", action: "retry", service: "jellyscale" }),
    }),
  );
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await expect(page.locator(".loader")).toBeVisible();
  const alert = page.getByRole("alert");
  await expect(alert.getByRole("heading")).toHaveText(
    words["reason.octave.not-starting.title"]({ kind: "film", titleNamed: "yes", title: filmName }),
    { timeout: 30_000 },
  );
  await expect(alert).toContainText(words["player.cause.notReady"]());
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeFocused();
  await expectNoSeriousFinding(page);
});

// hls.js gives up on a playlist it can't fetch long before any bound. With the device offline that is a lost connection,
// never the device's fault, and Try again while still offline says the same.
test("a stream's playlist that can't be fetched with the device offline says the connection was lost, and so does Try again while still offline", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  await page.route(/\/api\/stream\/.+\/main\.m3u8$/, async (route) => {
    await page.context().setOffline(true);
    await route.abort("internetdisconnected");
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  const alert = page.getByRole("alert");
  await expect(alert.getByRole("heading")).toHaveText(lostConnection);
  await expect(alert).toContainText(words["reason.octave.lost-connection.body"]({ address: new URL(fakeServerAddress).host }));
  await expect(alert).toContainText(filmName);
  await expect(alert).not.toContainText(words["reason.octave.player-failed.title"]({ kind: "film", titleNamed: "yes", title: filmName }));
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);

  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: words["action.tryAgain"]() }).click();
  await asked;
  await expect(alert.getByRole("heading")).toHaveText(lostConnection);
  await expect(alert).toContainText(words["reason.octave.lost-connection.body"]({ address: new URL(fakeServerAddress).host }));
  await expect(alert).not.toContainText(words["reason.octave.player-failed.title"]({ kind: "film", titleNamed: "yes", title: filmName }));
});

test("a page opened before a new release still plays a converted film: it asks for the playlist", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  // The release now served has no stream player by the name the open page knows, so the server answers its page
  // instead, as release/octave.conf does for any missing file. The page loaded afresh knows the new names.
  let replaced = false;
  await page.route(/\/assets\/streamEngine-[^/]+\.js$/, async (route) => {
    if (replaced) return route.continue();
    replaced = true;
    await route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Octave</title>" });
  });
  const playlist = page.waitForRequest((request) => path(request).startsWith("/api/stream/") && path(request).endsWith(".m3u8"));
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await playlist;
  expect(replaced).toBe(true);
  await startPlaying(page);
});

test("a stream player missing from the release itself says the film can't play, after loading the page once more", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  // Missing, as release/octave.conf now answers a code file it lacks.
  await page.route(/\/assets\/streamEngine-[^/]+\.js$/, (route) => route.fulfill({ status: 404, contentType: "text/html", body: "" }));
  let appLoads = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && path(request) === "/") appLoads += 1;
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  // The page loads once more, then settles on the failure.
  await expect.poll(() => appLoads).toBe(2);
  await expect(page.getByRole("alert")).toContainText(words["reason.octave.player-failed.title"]({ kind: "film", titleNamed: "yes", title: filmName }));
  await page.waitForTimeout(2_000);
  expect(appLoads).toBe(2);
});

test("a page the viewer reloaded earlier still plays a converted film after a new release", async ({ page }) => {
  test.setTimeout(60_000);
  await cookie(page, "fake-film", "converted");
  await openSignedIn(page, `${fakeServerAddress}#/title/${quietCoast}`);
  await page.reload();
  const play = page.getByRole("button", { name: /^The Quiet Coast, Play/ });
  await expect(play).toBeVisible();
  // The viewer stays a while on the reloaded page before the release changes under it.
  await expect.poll(() => page.evaluate(() => performance.now()), { timeout: 20_000 }).toBeGreaterThan(10_000);
  let replaced = false;
  await page.route(/\/assets\/streamEngine-[^/]+\.js$/, async (route) => {
    if (replaced) return route.continue();
    replaced = true;
    await route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Octave</title>" });
  });
  const playlist = page.waitForRequest((request) => path(request).startsWith("/api/stream/") && path(request).endsWith(".m3u8"));
  await play.click();
  await playlist;
  expect(replaced).toBe(true);
});

test("the connection lost as the stream player loads keeps the app and its Try again, without loading the page again", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  let appLoads = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest() && path(request) === "/") appLoads += 1;
  });
  await page.route(/\/assets\/streamEngine-[^/]+\.js$/, async (route) => {
    await page.context().setOffline(true);
    await route.abort("internetdisconnected");
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeVisible();
  await page.waitForTimeout(1_000);
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeVisible();
  expect(appLoads).toBe(1);
});

test("leaving while the stream player is still loading goes where it was going, without loading the page again", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  const held = new Promise<void>((resolve) => {
    // Never answered: the browser stops this load as the page goes.
    void page.route(/\/assets\/streamEngine-[^/]+\.js$/, () => resolve());
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await held;
  await page.goto(`${fakeServerAddress}fake/blank`);
  await expect(page.getByRole("heading", { name: "Elsewhere" })).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(new URL(page.url()).pathname).toBe("/fake/blank");
  await expect(page.getByRole("heading", { name: "Elsewhere" })).toBeVisible();
});

test("a converted film seeks on the film's clock, and played again starts at the viewer's place", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());

  // 20 s into the film is 18 s into the stream.
  const later = page.waitForRequest((request) => isReport(request, true) && reportedAt(request) > 15_000);
  await clickTimeline(page, 20, 30);
  const laterAt = reportedAt(await later);
  expect(Math.abs(laterAt - 20_000)).toBeLessThan(700);
  expect(Math.abs((await currentTime(page)) * 1000 + streamStartMs - laterAt)).toBeLessThan(300);

  const ended = page.waitForRequest(isEnd);
  await page.getByRole("link", { name: filmBack }).click();
  await ended;

  // Play asks for no place, so the server starts at the one the reports left.
  const again = page.waitForResponse((response) => isPlay(response.request()));
  await page.getByRole("button", { name: /^The Quiet Coast, Play/ }).click();
  expect((await again).request().postDataJSON()).not.toHaveProperty("startMs");
  const startMs = ((await (await again).json()) as { startMs: number }).startMs;
  expect(Math.abs(startMs - laterAt)).toBeLessThan(1_000);
  await expect.poll(async () => Math.abs((await currentTime(page)) * 1000 + streamStartMs - startMs)).toBeLessThan(1_500);
});

test("a segment whose connection is refused while the browser still says it is online is asked for again, and the film plays on", async ({ page }) => {
  test.setTimeout(60_000);
  await cookie(page, "fake-film", "converted");
  const bodies = playBodies(page);
  let playlists = 0;
  page.on("request", (request) => {
    if (path(request).startsWith("/api/stream/") && path(request).endsWith(".m3u8")) playlists += 1;
  });
  let refusals = 0;
  // Segment 4 is 8 s to 10 s into the stream.
  await page.route(/\/api\/stream\/.+\/p\/4\.mp4$/, async (route) => {
    if (refusals >= 2) return route.continue();
    refusals += 1;
    await route.abort("connectionrefused");
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  expect(await page.evaluate(() => navigator.onLine)).toBe(true);

  await expect.poll(() => currentTime(page), { timeout: 30_000 }).toBeGreaterThan(11);
  expect(refusals).toBe(2);
  // A stream that is not live is never asked for its playlists again mid-film.
  expect(playlists).toBe(2);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(bodies).toHaveLength(1);
});

// Before the first segment, the stream's own playlist and then the playlist of its one rendition, p.
for (const playlist of [{ name: "the stream's playlist", link: /\/api\/stream\/.+\/main\.m3u8$/ }, { name: "its rendition's playlist", link: /\/api\/stream\/.+\/p\/index\.m3u8$/ }]) {
  test(`${playlist.name}, its connection refused once while the browser still says it is online, is asked for again, and the film plays`, async ({ page }) => {
    await cookie(page, "fake-film", "converted");
    const bodies = playBodies(page);
    let refusals = 0;
    await page.route(playlist.link, async (route) => {
      if (refusals >= 1) return route.continue();
      refusals += 1;
      await route.abort("connectionrefused");
    });
    await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
    await startPlaying(page);

    expect(refusals).toBe(1);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(bodies).toHaveLength(1);
  });
}

test("the stream's playlist, its connection refused every time, is asked for once more, then the player says the film can't play", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  let refusals = 0;
  await page.route(/\/api\/stream\/.+\/main\.m3u8$/, async (route) => {
    refusals += 1;
    await route.abort("connectionrefused");
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);

  await expect(page.getByRole("alert")).toContainText(words["reason.octave.player-failed.title"]({ kind: "film", titleNamed: "yes", title: filmName }));
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeVisible();
  expect(refusals).toBe(2);
  // Nothing more is asked by itself.
  await page.waitForTimeout(3_000);
  expect(refusals).toBe(2);
});

// A browser that plays FLAC from a file but whose Media Source Extensions don't decode it, as Safari's may decode less.
async function streamsDecodeNoFlac(page: Page) {
  await page.addInitScript(() => {
    const capabilities = navigator.mediaCapabilities;
    const decodingInfo = capabilities.decodingInfo.bind(capabilities);
    capabilities.decodingInfo = (configuration) => {
      if (!configuration.audio?.contentType.includes("flac")) return decodingInfo(configuration);
      const supported = configuration.type === "file";
      return Promise.resolve({ supported, smooth: supported, powerEfficient: supported, keySystemAccess: null });
    };
  });
}

test("a browser whose streams decode less than its files plays a converted film, sending the stream's own lists", async ({ page }) => {
  await streamsDecodeNoFlac(page);
  await cookie(page, "fake-film", "converted");
  const asked = page.waitForRequest(isPlay);
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  const device = ((await asked).postDataJSON() as PlayBody).device;
  expect(device.delivery).toEqual(["file", "hls"]);
  expect(device.hls?.audio?.map((sound) => sound.codec)).toContain("aac");
  expect(device.hls?.audio?.map((sound) => sound.codec)).not.toContain("flac");

  await startPlaying(page);
});

// An iPhone has only the managed kind, where hls.js gives the video its address in a <source> child and leaves src
// empty. Chrome's own MediaSource stands in for it.
test("with only ManagedMediaSource, as on an iPhone, Pause and Play work from the bar and the keyboard", async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { ManagedMediaSource: window.MediaSource });
    Reflect.deleteProperty(window, "MediaSource");
  });
  await cookie(page, "fake-film", "converted");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  await expect(video(page).locator("source")).toBeAttached();
  await expect(video(page)).not.toHaveAttribute("src");
  const paused = () => video(page).evaluate((element: HTMLVideoElement) => element.paused);

  await showTheBand(page);
  await page.getByRole("button", { name: words["action.pause"](), exact: true }).click();
  await expect.poll(paused).toBe(true);
  await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  await expect.poll(paused).toBe(false);
  await page.keyboard.press("k");
  await expect.poll(paused).toBe(true);
  await page.keyboard.press("k");
  await expect.poll(paused).toBe(false);
});

test("a browser without Media Source Extensions lists no hls, and the converted film is refused as one this device can't play", async ({ page }) => {
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "MediaSource");
    Reflect.deleteProperty(window, "ManagedMediaSource");
  });
  await cookie(page, "fake-film", "converted");
  const asked = page.waitForRequest(isPlay);
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  expect(((await asked).postDataJSON() as PlayBody).device.delivery).toEqual(["file"]);
  await expect(page.getByRole("alert")).toContainText(words["reason.server.device-cannot-play.body"]());
  await expect(page.getByRole("link", { name: filmBack })).toBeFocused();
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeVisible();
});

test("a converted stream the browser can't decode is named in cannotPlay once; failing again, the player stops and offers Try again", async ({ page }) => {
  // This fake sends the named version again, so only the app can stop asking.
  await cookie(page, "fake-film", "converted-broken");
  const bodies = playBodies(page);
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);

  const alert = page.getByRole("alert");
  await expect(alert).toContainText(words["reason.octave.player-failed.title"]({ kind: "film", titleNamed: "yes", title: filmName }));
  await expect(alert).toContainText(words["player.cause.unknown"]());
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeFocused();
  expect(bodies).toHaveLength(2);
  expect(bodies[0]?.device.cannotPlay).toEqual([]);
  expect(bodies[1]?.device.cannotPlay).toEqual([{ versionId: quietCoastVersion, trackId: null }]);
  // Nothing more is asked by itself.
  await page.waitForTimeout(2_000);
  expect(bodies).toHaveLength(2);
});

// A segment whose boxes hls.js reads but whose pictures and sound no decoder takes.
function undecodable(segment: Buffer): Buffer {
  const copy = Buffer.from(segment);
  copy.fill(0xff, copy.indexOf("mdat") + 4);
  return copy;
}

test("a segment the browser fails to decode once is asked for again and the film plays on, naming nothing", async ({ page }) => {
  test.setTimeout(60_000);
  await cookie(page, "fake-film", "converted");
  const bodies = playBodies(page);
  let asked = 0;
  // Segment 4 is 8 s to 10 s into the stream.
  await page.route(/\/api\/stream\/.+\/p\/4\.mp4$/, async (route) => {
    asked += 1;
    if (asked > 1) return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, body: undecodable(await response.body()) });
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);

  await expect.poll(() => currentTime(page), { timeout: 30_000 }).toBeGreaterThan(11);
  expect(asked).toBe(2);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(bodies).toHaveLength(1);
});

test("a segment the browser fails to decode again just after it was asked for again names the version, as any decode failure does", async ({ page }) => {
  test.setTimeout(60_000);
  await cookie(page, "fake-film", "converted");
  const bodies = playBodies(page);
  let asked = 0;
  await page.route(/\/api\/stream\/.+\/p\/4\.mp4$/, async (route) => {
    asked += 1;
    const response = await route.fetch();
    await route.fulfill({ response, body: undecodable(await response.body()) });
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);

  await expect.poll(() => bodies.length, { timeout: 30_000 }).toBe(2);
  expect(asked).toBeGreaterThan(1);
  expect(bodies[1]?.device.cannotPlay).toEqual([{ versionId: quietCoastVersion, trackId: null }]);
});

test("a second segment the browser fails to decode, long after the first was recovered, names the version", async ({ page }) => {
  test.setTimeout(60_000);
  await cookie(page, "fake-film", "converted");
  const bodies = playBodies(page);
  // Segment 4, 8 s into the stream, decodes wrong the first time. Segment 10, 20 s in, decodes wrong the first time it
  // is asked for after that recovery, which drops what hls.js had fetched ahead.
  let earlierAsked = 0;
  let laterSpoiled = false;
  await page.route(/\/api\/stream\/.+\/p\/(4|10)\.mp4$/, async (route) => {
    const spoil = async () => {
      const response = await route.fetch();
      await route.fulfill({ response, body: undecodable(await response.body()) });
    };
    if (path(route.request()).endsWith("/4.mp4")) {
      earlierAsked += 1;
      return earlierAsked === 1 ? spoil() : route.continue();
    }
    if (earlierAsked < 2 || laterSpoiled) return route.continue();
    laterSpoiled = true;
    await spoil();
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);

  await expect.poll(() => bodies.length, { timeout: 40_000 }).toBe(2);
  expect(earlierAsked).toBe(2);
  expect(laterSpoiled).toBe(true);
  expect(bodies[1]?.device.cannotPlay).toEqual([{ versionId: quietCoastVersion, trackId: null }]);
});

test("a converted film Play gives no length runs to the film's end: the stream's own length and where it starts", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  await cookie(page, "fake-length", "0");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  const streamLength = await video(page).evaluate((element: HTMLVideoElement) => element.duration);
  expect(streamLength).toBeGreaterThan(27);
  await showTheBand(page);
  await expect(page.getByRole("slider", { name: words["player.timeline"]() })).toHaveAttribute("max", String(streamLength + streamStartMs / 1000));
});

test("a delivery from a newer server that this app never stated says Octave can't play it, offers only Back, and ends the playback", async ({ page }) => {
  await cookie(page, "fake-delivery", "teleport");
  const ended = page.waitForRequest(isEnd);
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);

  const alert = page.getByRole("alert");
  await expect(page.getByRole("heading", { level: 1, name: words["reason.octave.unknown-answer.title"]({ kind: "film", titleNamed: "yes", title: untrusted("The Quiet Coast") ?? "" }) })).toBeVisible();
  await expect(alert).toContainText(words["reason.octave.unknown-answer.body"]({ address: new URL(fakeServerAddress).host }));
  // No claim about this device, and Back is the only way on: trying again would get the same answer.
  await expect(alert).not.toContainText(words["reason.server.device-cannot-play.body"]());
  await expect(alert).not.toContainText(words["reason.octave.player-failed.title"]({ kind: "film", titleNamed: "yes", title: filmName }));
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toHaveCount(0);
  await expect(page.getByRole("link", { name: filmBack })).toBeFocused();
  await expect(page.getByRole("link", { name: filmBack })).toHaveClass(/\bbutton--primary\b/);
  await expect(video(page)).toHaveCount(0);
  await ended;
});
