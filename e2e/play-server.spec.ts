import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { untrusted } from "../src/data/untrusted.ts";
import { clock } from "../src/player/time.ts";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { watchPolicy } from "./violations.ts";

// A release build signed in to the local fake of jellyscale, which plays the contract's example film as it is to a
// browser that says it plays VP9 and Opus in MP4.
test.use({ storageState: emptyBrowser });

const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const quietCoastVersion = "7d2a4f10-5c3e-4b9a-8f61-0e2d3c4b5a69";
const harbour = "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11";
const filmBack = words["action.backToTitle"]({ title: untrusted("The Quiet Coast") ?? "" });
const showBack = words["action.backToTitle"]({ title: untrusted("The Harbour") ?? "" });
const cannotPlayHere = words["reason.server.device-cannot-play.title"]({ kind: "film", titleNamed: "yes", title: untrusted("The Quiet Coast") ?? "" });
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
// The likely fix is the primary way forward; the other is secondary.
const primary = /\bbutton--primary\b/;
const secondary = /\bbutton--secondary\b/;

// The player gives up on playback that makes no progress for this long, so a test waits no longer than that.
const appPatienceMs = 15_000;

interface PlayBody {
  titleId: string;
  versionId?: string;
  startMs?: number;
  device: { delivery: string[]; file: { choosesAudio: boolean; containers: string[] }; cannotPlay?: { versionId: string; trackId: null }[] };
}

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);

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
  const seed = await seedSignIn(page, page.request);
  await page.goto(address);
  return seed;
}

// Where the browser will not start a film with sound, the player waits on Play.
async function startPlaying(page: Page) {
  const play = page.getByRole("button", { name: words["action.play"](), exact: true });
  await filmOpened(page);
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState), { timeout: appPatienceMs }).toBeGreaterThan(0);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await play.click();
  await expect.poll(() => currentTime(page), { timeout: appPatienceMs }).toBeGreaterThan(0.5);
}

test("a server film plays as it is from its page, reports while playing and paused, and ends when the viewer leaves", async ({ page }) => {
  const violations = await watchPolicy(page);
  const media: Request[] = [];
  page.on("request", (request) => {
    if (path(request).startsWith("/api/stream/")) media.push(request);
  });
  // Play asks for 4 s reports in both states; the silence limit is much longer.
  await cookie(page, "fake-report-every", "4000");
  await cookie(page, "fake-silence", "60000");
  await openSignedIn(page, `${fakeServerAddress}#/title/${quietCoast}`);

  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^The Quiet Coast, Play, Ends at \d/ }).click();
  const body = (await asked).postDataJSON() as PlayBody;
  expect(body.titleId).toBe(quietCoast);
  expect(body.versionId).toBeUndefined();
  expect(body.startMs).toBeUndefined();
  // Chromium and Firefox both play converted streams through Media Source Extensions.
  expect(body.device.delivery).toEqual(["file", "hls"]);
  expect(body.device.file.choosesAudio).toBe(false);
  expect(body.device.file.containers).toContain("mp4");
  // Chromium and Firefox both play WebM.
  expect(body.device.file.containers).toContain("webm");

  await startPlaying(page);
  await showTheBand(page);
  await expect(page.getByRole("heading", { level: 1, name: "The Quiet Coast" })).toBeVisible();
  await expectReportsEvery(page, false, 4_000);

  const pausedReport = page.waitForRequest((request) => isReport(request, true));
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.pause"](), exact: true }).click();
  await pausedReport;
  await expectReportsEvery(page, true, 4_000);

  // The link never reaches the address bar, and carries nothing of the account.
  expect(page.url()).not.toContain("/api/stream/");
  expect(media.length).toBeGreaterThan(0);
  for (const request of media) expect(request.headers()["jellyscale-page-key"]).toBeUndefined();

  const ended = page.waitForRequest((request) => request.method() === "DELETE" && path(request).startsWith("/api/v1/playbacks/"));
  await page.getByRole("link", { name: filmBack }).click();
  await ended;
  await expect(page.getByRole("heading", { level: 1, name: "The Quiet Coast" })).toBeVisible();
  expect(await violations()).toEqual([]);
});

test("the first playing report goes as the picture moves, once the O has opened onto the held first frame", async ({ page }) => {
  await cookie(page, "fake-report-every", "4000");
  await cookie(page, "fake-silence", "60000");
  // When the film is first played, as the page's own clock says.
  await page.addInitScript(() => {
    document.addEventListener("play", () => Object.assign(window, { playedAt: (window as { playedAt?: number }).playedAt ?? Date.now() }), true);
  });
  const reports: { at: number; paused: boolean; positionMs: number }[] = [];
  page.on("request", (request) => {
    if (!isReport(request, false) && !isReport(request, true)) return;
    reports.push({ at: Date.now(), ...(request.postDataJSON() as { paused: boolean; positionMs: number }) });
  });
  await openSignedIn(page, `${fakeServerAddress}#/title/${quietCoast}`);
  await page.getByRole("button", { name: /^The Quiet Coast, Play, Ends at \d/ }).click();
  await startPlaying(page);

  await expect.poll(() => reports.some((report) => !report.paused)).toBe(true);
  const playedAt = await page.evaluate(() => (window as { playedAt?: number }).playedAt ?? 0);
  const playing = reports.filter((report) => !report.paused);
  // Nothing says the film plays before it moves, and the first report that does goes at once, from its start.
  for (const report of playing) expect(report.at).toBeGreaterThanOrEqual(playedAt);
  expect((playing[0]?.at ?? 0) - playedAt).toBeLessThan(1_500);
  expect(playing[0]?.positionMs ?? Infinity).toBeLessThan(1_000);
});

// The player knows nothing of why and the server answers, so it says the film isn't arriving. Try again is the primary, with focus, and asks again from the place
// the first Play started at, with only the O showing while it does.
test("a start whose first frame never comes says it isn't starting, ends its playback, reports no more, and Try again asks from the same place", async ({ page }) => {
  test.setTimeout(60_000);
  await cookie(page, "fake-report-every", "1000");
  await cookie(page, "fake-silence", "60000");
  await page.route("**/api/stream/**", () => undefined);
  // The server's calls for this playback in the order the page made them.
  const calls: string[] = [];
  page.on("request", (request) => {
    if (isReport(request, true) || isReport(request, false)) calls.push("report");
    if (request.method() === "DELETE" && path(request).startsWith("/api/v1/playbacks/")) calls.push("end");
  });
  const bodies = playBodies(page);
  const answered = page.waitForResponse((response) => isPlay(response.request()));
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  const { startMs } = (await (await answered).json()) as { startMs: number };
  const alert = page.getByRole("alert");
  await expect(alert.getByRole("heading")).toHaveText(
    words["reason.octave.not-starting.title"]({ kind: "film", titleNamed: "yes", title: untrusted("The Quiet Coast") ?? "" }),
    { timeout: appPatienceMs + 10_000 },
  );
  await expect(alert).toContainText(words["reason.octave.not-arriving.body"]({ address: new URL(fakeServerAddress).host, addressKnown: "yes" }));
  const tryAgain = page.getByRole("button", { name: words["action.tryAgain"]() });
  await expect(tryAgain).toBeFocused();
  await expect(tryAgain).toHaveClass(primary);
  await expect(page.getByRole("link", { name: filmBack })).toHaveClass(secondary);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);
  await expect.poll(() => calls.includes("end")).toBe(true);
  await page.waitForTimeout(3_000);
  expect(calls.slice(calls.indexOf("end") + 1)).toEqual([]);

  await tryAgain.click();
  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies[1]?.startMs).toBe(startMs);
  await expect(page.locator(".loader")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: words["player.loading"]() })).toHaveCount(1);
  await expect(alert).toHaveCount(0);
});

test("a version chosen on the page is the one asked for", async ({ page }) => {
  await openSignedIn(page, `${fakeServerAddress}#/title/film-rooms`);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Version 4K" }).click();
  await page.getByRole("menuitemradio", { name: "1080p" }).click();
  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^12 Rooms, Play(,|$)/ }).click();
  expect(((await asked).postDataJSON() as PlayBody).versionId).toBe("rooms-1080");
  await startPlaying(page);
});

test("a version chosen in a show's More is the one its episode plays", async ({ page }) => {
  // Each of the fake's episodes has one ready version: a second, smaller one stands in for a server that has two.
  const episode = "9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12";
  await page.route(`**/api/v1/titles/${episode}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const [version] = body.versions;
    const smaller = { ...version, id: `${version.id}-small`, picture: { ...version.picture, width: 1280, height: 720 } };
    await route.fulfill({ status: 200, json: { ...body, versions: [version, smaller] } });
  });
  await openSignedIn(page, `${fakeServerAddress}#/title/${harbour}`);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Version 1080p" }).click();
  await page.getByRole("menuitemradio", { name: "720p" }).click();
  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^The Harbour, Play episode 1/ }).click();
  expect(((await asked).postDataJSON() as PlayBody).versionId).toBe(`${episode}-version-small`);
  // The server knows no such version, so the player says so: the page settles before it goes.
  await expect(page.getByRole("heading", { level: 1, name: /can’t play/ })).toBeVisible();
});

test("after the server ends a playback, the film plays again from where the viewer was without a word", async ({ page }) => {
  // Reports every second, so the end is found at once.
  await cookie(page, "fake-report-every", "1000");
  const bodies = playBodies(page);
  const seed = await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(2);

  const again = page.waitForRequest(isPlay);
  await page.request.post(`${fakeServerAddress}fake/end-playbacks?session=${seed.session}`);
  const body = (await again).postDataJSON() as PlayBody;
  expect(body.startMs).toBeGreaterThanOrEqual(2000);
  expect(body.versionId).toBe(quietCoastVersion);
  expect(bodies).toHaveLength(2);

  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect.poll(() => currentTime(page)).toBeGreaterThan((body.startMs ?? 0) / 1000);
});

test("a place picked while the film loads shows on the timeline at once, and the film goes to the last one", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(/\/p\/\d+\.mp4$/, async (route) => {
    await held;
    await route.continue();
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  const timeline = page.locator(".timeline__slider");
  const time = page.locator(".timeline__time");
  await expect(timeline).toHaveAttribute("max", "30");
  await showTheBand(page);

  // The middle of the 30 s film, then ten seconds on by the keyboard, with no picture yet.
  await timeline.click();
  await expect(time).toHaveText("0:15");
  await page.keyboard.press("ArrowRight");
  await expect(time).toHaveText("0:25");

  release();
  // The converted stream starts 2 s into the film.
  await expect.poll(() => currentTime(page), { timeout: appPatienceMs }).toBeGreaterThanOrEqual(23);
});

test("a place picked while a new stream is asked shows at once, and the new stream starts at the last one", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  let refuseRest = () => {};
  const held = new Promise<void>((resolve) => { refuseRest = resolve; });
  // The stream's first 6 s arrive; the rest waits, and is refused once the server has ended the playback.
  await page.route(/\/p\/([3-9]|1\d)\.mp4$/, async (route) => {
    await held;
    await route.continue();
  });
  const seed = await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);

  let answer = () => {};
  const answered = new Promise<void>((resolve) => { answer = resolve; });
  await page.route("**/api/v1/playbacks", async (route) => {
    await answered;
    await route.continue();
  });
  await page.request.post(`${fakeServerAddress}fake/end-playbacks?session=${seed.session}`);
  const again = page.waitForRequest(isPlay);
  await showTheBand(page);
  const time = page.locator(".timeline__time");
  await page.getByRole("slider", { name: words["player.timeline"]() }).click();
  await expect(time).toHaveText("0:15");
  refuseRest();
  await again;
  await expect(time).toHaveText("0:15");
  await page.keyboard.press("ArrowRight");
  await expect(time).toHaveText("0:25");

  answer();
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState), { timeout: appPatienceMs }).toBeGreaterThan(2);
  // The converted stream starts 2 s into the film.
  expect(await currentTime(page)).toBeGreaterThanOrEqual(23);
});

// The tab put away: another tab chosen, or the window minimized.
async function putTabAway(page: Page) {
  return page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    const video = document.querySelector("video");
    // Where the film was as the tab went away: once the page is cleared, the element has no film and reads 0.
    const time = video?.currentTime;
    document.dispatchEvent(new Event("visibilitychange"));
    // Read before anything else runs: what the browser would keep a picture of.
    const seen = {
      videos: document.querySelectorAll("video").length,
      paused: video?.paused,
      time,
      heading: document.querySelector("h1")?.textContent,
      address: window.location.hash,
      text: document.body.innerText,
    };
    Reflect.deleteProperty(document, "visibilityState");
    return seen;
  });
}

const isPaused = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.paused);

test("a server film keeps playing while the tab is hidden", async ({ page }) => {
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  const away = await putTabAway(page);
  expect(away).toMatchObject({ videos: 1, paused: false });
  const time = away.time ?? 0;
  await expect.poll(() => currentTime(page)).toBeGreaterThan(time + 0.5);
  expect(await isPaused(page)).toBe(false);
});

test("a server film keeps reporting at Play's interval while the tab is hidden", async ({ page }) => {
  const reportTimes: number[] = [];
  page.on("request", (request) => {
    if (isReport(request, false)) reportTimes.push(Date.now());
  });
  // Play asks for 4 s reports, not the default 10 s; the hidden state must follow the same answer.
  await cookie(page, "fake-report-every", "4000");
  await cookie(page, "fake-silence", "60000");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);

  // Playwright does not throttle timers in hidden tabs, so this checks the code path, not browser throttling.
  reportTimes.length = 0;
  const away = await putTabAway(page);
  expect(away).toMatchObject({ videos: 1, paused: false });
  await expect.poll(() => reportTimes.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(3);
  const gaps = reportTimes.slice(1).map((at, index) => at - (reportTimes[index] ?? 0));
  expect(gaps.every((gap) => gap >= 3_000 && gap <= 7_000)).toBe(true);
});

// A hidden tab's timers may run only once a minute, so the report does not wait for them.
test("a paused server film is reported at once as the tab hides and again as it comes back", async ({ page }) => {
  await cookie(page, "fake-report-every", "30000");
  await cookie(page, "fake-silence", "120000");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  const pausedReport = page.waitForRequest((request) => isReport(request, true));
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
  await pausedReport;

  const hiding = page.waitForRequest((request) => isReport(request, true), { timeout: 2_000 });
  const away = await putTabAway(page);
  expect(away).toMatchObject({ videos: 1, paused: true });
  await hiding;

  const back = page.waitForRequest((request) => isReport(request, true), { timeout: 2_000 });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await back;
});

// A hidden page can't keep Play's cadence, so the server may end the playback for the silence; coming back recovers it.
test("a paused server film whose playback the server ended while the tab was hidden plays again from the same place on return, without a word", async ({ page }) => {
  await cookie(page, "fake-report-every", "30000");
  await cookie(page, "fake-silence", "120000");
  const bodies = playBodies(page);
  const seed = await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(2);
  const pausedReport = page.waitForRequest((request) => isReport(request, true));
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
  const pausedAt = ((await pausedReport).postDataJSON() as { positionMs: number }).positionMs;

  await putTabAway(page);
  await page.request.post(`${fakeServerAddress}fake/end-playbacks?session=${seed.session}`);
  const again = page.waitForRequest(isPlay);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  const body = (await again).postDataJSON() as PlayBody;
  expect(Math.abs((body.startMs ?? 0) - pausedAt)).toBeLessThan(1_000);
  expect(bodies).toHaveLength(2);

  await expect.poll(async () => Math.abs((await currentTime(page)) * 1000 - pausedAt)).toBeLessThan(1_000);
  expect(await isPaused(page)).toBe(true);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a server film keeps its place when the page is left, and the page drawn again waits there", async ({ page }) => {
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1);

  const ended = page.waitForRequest((request) => request.method() === "DELETE" && path(request).startsWith("/api/v1/playbacks/"));
  const leftAt = await page.evaluate(() => {
    const time = document.querySelector("video")?.currentTime ?? 0;
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    return time;
  });
  await ended;

  const again = page.waitForRequest(isPlay);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await again;
  await expect.poll(async () => Math.abs((await currentTime(page)) - leftAt)).toBeLessThan(1);
  expect(await isPaused(page)).toBe(true);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// The page drawn again starts paused: it keeps its Play as long as the viewer does, where a start waiting to play gives
// up on a first frame that never comes.
test("a page drawn again waits paused with its Play, and never gives up on a first frame that doesn't come", async ({ page }) => {
  test.setTimeout(60_000);
  let holding = false;
  // Routed from the start, so the browser's cache can't answer the second load.
  await page.route("**/api/stream/**", (route) => (holding ? undefined : route.continue()));
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);

  const ended = page.waitForRequest((request) => request.method() === "DELETE" && path(request).startsWith("/api/v1/playbacks/"));
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await ended;
  holding = true;
  const again = page.waitForRequest(isPlay);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await again;

  const play = page.getByRole("button", { name: words["action.play"](), exact: true });
  await expect(play).toBeVisible();
  await page.waitForTimeout(17_000);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(play).toBeVisible();
  expect(await isPaused(page)).toBe(true);
});

// Red or blue: the late film is red until 12 s on its own clock, then blue.
const colorShown = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => {
  const canvas = document.createElement("canvas");
  canvas.width = 8;
  canvas.height = 8;
  const context = canvas.getContext("2d");
  context?.drawImage(element, 0, 0, 8, 8);
  const [red = 0, , blue = 0] = context?.getImageData(4, 4, 1, 1).data ?? [];
  if (red > 128 && blue < 128) return "red";
  if (blue > 128 && red < 128) return "blue";
  return "other";
});

const reportedAt = (request: Request) => (request.postDataJSON() as { positionMs: number }).positionMs;

// A click on the timeline at a place in the film, as a viewer makes it.
async function clickTimeline(page: Page, seconds: number, lengthSeconds: number) {
  const box = await page.getByRole("slider", { name: words["player.timeline"]() }).boundingBox();
  if (!box) throw new Error("The timeline has no box");
  await page.mouse.click(box.x + (box.width * seconds) / lengthSeconds, box.y + box.height / 2);
}

test("a film whose own clock starts at 2 s runs for Play's length, and its timeline, picture and reports agree", async ({ page }) => {
  await cookie(page, "fake-film", "late");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());

  // The browser says 32 s for this film; Play says 30.
  const timeline = page.getByRole("slider", { name: words["player.timeline"]() });
  await expect(timeline).toHaveAttribute("max", "30");

  // 11 s into the film is 13 s on its own clock: blue.
  const later = page.waitForRequest((request) => isReport(request, true) && reportedAt(request) > 12_000);
  await clickTimeline(page, 11, 30);
  const laterAt = reportedAt(await later);
  expect(Math.abs(laterAt - 13_000)).toBeLessThan(700);
  const shownAt = Number(await timeline.inputValue());
  expect(Math.abs(laterAt - 2_000 - shownAt * 1000)).toBeLessThan(50);
  await expect.poll(() => colorShown(page)).toBe("blue");
  await expect(page.getByText(words["player.remaining"]({ time: clock(30 - shownAt) }))).toBeVisible();

  // 9 s into the film is 11 s on its own clock: red.
  const earlier = page.waitForRequest((request) => isReport(request, true) && reportedAt(request) < 12_000);
  await clickTimeline(page, 9, 30);
  expect(Math.abs(reportedAt(await earlier) - 11_000)).toBeLessThan(700);
  await expect.poll(() => colorShown(page)).toBe("red");
});

test("a film Play gives no length runs for as long as the browser says", async ({ page }) => {
  await cookie(page, "fake-length", "0");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  const length = await video(page).evaluate((element: HTMLVideoElement) => element.duration);
  expect(length).toBeGreaterThan(29);
  await showTheBand(page);
  await expect(page.getByRole("slider", { name: words["player.timeline"]() })).toHaveAttribute("max", String(length));
});

// The browser's media error comes long before any bound. With the device offline it is a lost connection, never the
// device's fault.
test("a film whose file can't be fetched with the device offline says the connection was lost, never that this device couldn't play it", async ({ page }) => {
  await page.route(/\/api\/stream\/.+\/film\.mp4$/, async (route) => {
    await page.context().setOffline(true);
    await route.abort("internetdisconnected");
  });
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  const alert = page.getByRole("alert");
  await expect(alert.getByRole("heading")).toHaveText(words["reason.octave.lost-connection.title"]({ address: new URL(fakeServerAddress).host }));
  await expect(alert).toContainText(words["reason.octave.lost-connection.body"]({ address: new URL(fakeServerAddress).host }));
  await expect(alert).not.toContainText(words["reason.octave.player-failed.title"]({ kind: "film", titleNamed: "yes", title: untrusted("The Quiet Coast") ?? "" }));
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeFocused();
});

test("a film the browser fails on is named in cannotPlay, and the refusal that follows says this device can't play it", async ({ page }) => {
  await cookie(page, "fake-film", "broken");
  const bodies = playBodies(page);
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);

  const alert = page.getByRole("alert");
  await expect(alert).toContainText(cannotPlayHere);
  await expect(alert).toContainText(words["reason.server.device-cannot-play.body"]());
  await expect(page.getByRole("link", { name: filmBack })).toBeFocused();
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeVisible();
  expect(bodies).toHaveLength(2);
  expect(bodies[0]?.device.cannotPlay).toEqual([]);
  expect(bodies[1]?.device.cannotPlay).toEqual([{ versionId: quietCoastVersion, trackId: null }]);
});

test("only a refusal saying this device can't play the title names the device; any other keeps its reason's words", async ({ page }) => {
  const film = { kind: "film", titleNamed: "yes", title: untrusted("The Quiet Coast") ?? "" };
  const tryAgain = page.getByRole("button", { name: words["action.tryAgain"]() });
  const back = page.getByRole("link", { name: filmBack });

  // Lasting: this device can't play it, so the way back is the primary and has focus, with Try again beside it.
  await cookie(page, "fake-play", "device-cannot-play");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(cannotPlayHere);
  await expect(back).toBeFocused();
  await expect(back).toHaveClass(primary);
  await expect(tryAgain).toHaveClass(secondary);

  // A title whose name can't be read is named by its kind.
  await openSignedIn(page, `${fakeServerAddress}#/watch/film-nameless`);
  await expect(alert).toContainText(words["reason.server.device-cannot-play.title"]({ kind: "film", titleNamed: "other", title: "" }));

  // A kind of film the server can't play yet is no fault of this device: its own words, then Back alone.
  await cookie(page, "fake-play", "cannot-play-yet");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await expect(alert).toContainText(words["reason.octave.play-cannot-play-yet.title"](film));
  await expect(alert).toContainText(words["reason.octave.play-cannot-play-yet.body"]());
  await expect(alert).not.toContainText(words["reason.server.device-cannot-play.body"]());
  await expect(alert).not.toContainText(words["reason.octave.player-failed.title"]({ kind: "film", titleNamed: "yes", title: untrusted("The Quiet Coast") ?? "" }));
  await expect(tryAgain).toHaveCount(0);
  await expect(back).toBeFocused();
  await expect(back).toHaveClass(primary);

  // A film not ready yet says so; trying again is the likely fix, so it is the primary.
  await cookie(page, "fake-play", "not-ready");
  await page.reload();
  await expect(alert).toContainText(words["reason.octave.play-not-ready.title"](film));
  await expect(alert).not.toContainText(words["reason.server.device-cannot-play.body"]());
  await expect(tryAgain).toBeFocused();
  await expect(tryAgain).toHaveClass(primary);
  await expect(back).toHaveClass(secondary);

  // Something that failed on the server passes too: Try again is the primary, Back the secondary.
  await cookie(page, "fake-play", "failed");
  await page.reload();
  await expect(alert).toContainText(words["reason.octave.play-failed.title"](film));
  await expect(tryAgain).toBeFocused();
  await expect(tryAgain).toHaveClass(primary);
  await expect(back).toHaveClass(secondary);
});

test("an episode that can't play is named by its own name under its show and place, and leads back to the show", async ({ page }) => {
  await cookie(page, "fake-play", "device-cannot-play");
  await openSignedIn(page, `${fakeServerAddress}#/watch/harbour-1-2`);
  const alert = page.getByRole("alert");
  const place = words["format.factPair"]({ first: untrusted("The Harbour") ?? "", rest: words["format.seasonEpisode"]({ season: 1, episode: 2 }) });
  await expect(alert).toContainText(place);
  await expect(page.getByRole("heading", { level: 1, name: words["reason.server.device-cannot-play.title"]({ kind: "episode", titleNamed: "yes", title: untrusted("Low Tide") ?? "" }) })).toBeVisible();
  await expect(page.getByRole("link", { name: showBack })).toBeFocused();

  // An episode with no name of its own goes by its number.
  await openSignedIn(page, `${fakeServerAddress}#/watch/nameless-episode`);
  await expect(page.getByRole("heading", { level: 1, name: words["reason.server.device-cannot-play.title"]({ kind: "episode", titleNamed: "yes", title: words["format.episodeUntitled"]({ episode: 1 }) }) })).toBeVisible();
});

test("a Play refused at the account's stream limit says so with the server's address, and Try again asks again from the same place", async ({ page }) => {
  const host = new URL(fakeServerAddress).host;
  // The approved copy, written out so a change to the app's wording fails here unless the expectation changes too.
  const cause = `Your account is already playing on as many screens as ${host} allows. Paused ones count too, until they’re stopped or left for a while.`;
  // Leave the viewer a place in the film first, so the refused Play and its retry can be shown to start there.
  const bodies = playBodies(page);
  await openSignedIn(page, `${fakeServerAddress}#/title/${quietCoast}`);
  await page.locator("[data-focus-key='title/primary']").click();
  await startPlaying(page);
  await showTheBand(page);
  const pausedReport = page.waitForRequest((request) => isReport(request, true));
  await page.getByRole("button", { name: words["action.pause"](), exact: true }).click();
  const placeInFilm = ((await pausedReport).postDataJSON() as { positionMs: number }).positionMs;
  expect(placeInFilm).toBeGreaterThan(0);
  const ended = page.waitForRequest((request) => request.method() === "DELETE" && path(request).startsWith("/api/v1/playbacks/"));
  await page.goBack();
  await ended;

  await cookie(page, "fake-play", "account-stream-limit");
  await page.locator("[data-focus-key='title/primary']").click();
  const alert = page.getByRole("alert");
  await expect(page.getByRole("heading", { level: 1, name: words["reason.server.account-stream-limit.title"]({ kind: "film", titleNamed: "yes", title: untrusted("The Quiet Coast") ?? "" }) })).toBeVisible();
  await expect(alert).toContainText(cause);
  await expect(alert).not.toContainText(words["reason.octave.unknown-reason.title"]());
  await expect(alert).not.toContainText("on this device");
  const tryAgain = page.getByRole("button", { name: words["action.tryAgain"]() });
  const back = page.getByRole("link", { name: filmBack });
  await expect(tryAgain).toBeFocused();
  await expect(tryAgain).toHaveClass(primary);
  await expect(back).toHaveClass(secondary);

  // The refused Play is the film asked for again, with no start of its own: the server starts it at the viewer's place.
  expect(bodies).toHaveLength(2);
  expect(bodies[1]?.titleId).toBe(quietCoast);
  expect(bodies[1]?.startMs).toBeUndefined();

  // Try again asks again from that same place; the same refusal puts focus back on Try again.
  const asked = page.waitForRequest(isPlay);
  await page.keyboard.press("Enter");
  await asked;
  await expect(page.getByRole("heading", { level: 1, name: words["reason.server.account-stream-limit.title"]({ kind: "film", titleNamed: "yes", title: untrusted("The Quiet Coast") ?? "" }) })).toBeVisible();
  await expect(tryAgain).toBeFocused();
  expect(bodies).toHaveLength(3);
  expect(bodies[2]).toEqual(bodies[1]);

  // Once the limit clears, that same Try again starts the film at the viewer's place.
  await cookie(page, "fake-play", "");
  const playing = page.waitForResponse((response) => isPlay(response.request()));
  await tryAgain.click();
  const answer = await playing;
  expect(((await answer.json()) as { startMs: number }).startMs).toBeGreaterThanOrEqual(placeInFilm - 1_000);
  await startPlaying(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThanOrEqual((placeInFilm - 1_000) / 1_000);
  const leftBehind = page.waitForRequest((request) => request.method() === "DELETE" && path(request).startsWith("/api/v1/playbacks/"));
  await page.goBack();
  await leftBehind;
  // Let the way back finish before another page is opened over it.
  await expect(page.locator("[data-focus-key='title/primary']")).toBeVisible();
  await cookie(page, "fake-play", "account-stream-limit");

  // An episode is named under its show and place, and leads back to the show.
  await openSignedIn(page, `${fakeServerAddress}#/watch/harbour-1-2`);
  const place = words["format.factPair"]({ first: untrusted("The Harbour") ?? "", rest: words["format.seasonEpisode"]({ season: 1, episode: 2 }) });
  await expect(alert).toContainText(place);
  const episodeHeading = page.getByRole("heading", { level: 1, name: words["reason.server.account-stream-limit.title"]({ kind: "episode", titleNamed: "yes", title: untrusted("Low Tide") ?? "" }) });
  await expect(episodeHeading).toBeVisible();
  // The show and place line sits above the heading.
  const contextLine = alert.locator(".sign-in__context");
  await expect(contextLine).toHaveText(place);
  const contextBox = await contextLine.boundingBox();
  const headingBox = await episodeHeading.boundingBox();
  expect((contextBox?.y ?? Infinity) + (contextBox?.height ?? Infinity)).toBeLessThanOrEqual(headingBox?.y ?? -Infinity);
  await expect(alert).toContainText(cause);
  await expect(page.getByRole("link", { name: showBack })).toBeVisible();
});

test("a Play refused because the sign-in ended says so, with Sign in as the way forward and no Try again", async ({ page }) => {
  await cookie(page, "fake-play", "sign-in-ended");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(words["reason.server.sign-in-ended.title"]());
  await expect(alert).not.toContainText(words["reason.server.failed.body"]({ address: new URL(fakeServerAddress).host, repeated: "no" }));
  const signIn = page.getByRole("button", { name: words["action.signIn"]() });
  await expect(signIn).toBeFocused();
  await expect(signIn).toHaveClass(primary);
  await expect(page.getByRole("link", { name: filmBack })).toHaveClass(secondary);
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toHaveCount(0);
});

test("can't play works with the keyboard alone at 320 wide, with no serious accessibility finding", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await cookie(page, "fake-play", "device-cannot-play");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await expect(page.getByRole("heading", { level: 1, name: cannotPlayHere })).toBeVisible();
  const tryAgain = page.getByRole("button", { name: words["action.tryAgain"]() });
  const back = page.getByRole("link", { name: filmBack });
  await expect(back).toBeFocused();
  await expect(tryAgain).toBeInViewport();
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
  // The screen scrolls by itself, never sideways, even with the way back's long name.
  const screen = page.locator(".player__cant-play");
  expect(await screen.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

  // Shift+Tab reaches Try again, which asks again from the keyboard; the same answer puts focus back on the way back.
  await page.keyboard.press("Shift+Tab");
  await expect(tryAgain).toBeFocused();
  const asked = page.waitForRequest(isPlay);
  await page.keyboard.press("Enter");
  await asked;
  await expect(back).toBeFocused();

  // The way back leaves for the title.
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`#/title/${quietCoast}$`));
});

test("a refused Play says its reason with its action, and an unknown action becomes retry with the reason's words", async ({ page }) => {
  await cookie(page, "fake-play", "not-ready");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  const alert = page.getByRole("alert");
  await expect(alert).toBeVisible();
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeFocused();
  await expect(video(page)).toHaveCount(0);

  await cookie(page, "fake-play", "unknown-action");
  await page.getByRole("button", { name: words["action.tryAgain"]() }).click();
  // A known reason with an action the app doesn't know becomes retry, with the reason's own words.
  await expect(alert).toContainText(words["reason.octave.play-failed.title"]({ kind: "film", titleNamed: "yes", title: untrusted("The Quiet Coast") ?? "" }));
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeFocused();
});

test("the return link after a failed Play names the show, or a destination when the server's name is unreadable", async ({ page }) => {
  await cookie(page, "fake-play", "not-ready");
  await openSignedIn(page, `${fakeServerAddress}#/watch/harbour-1-2`);
  await expect(page.getByRole("link", { name: showBack })).toBeVisible();

  await openSignedIn(page, `${fakeServerAddress}#/watch/film-nameless`);
  await expect(page.getByRole("link", { name: words["action.backToDetails"]() })).toBeVisible();

  await openSignedIn(page, `${fakeServerAddress}#/watch/nameless-episode`);
  await expect(page.getByRole("link", { name: words["action.backToShow"]() })).toBeVisible();
});

test("a refused Play with a reason the app doesn't know says the film failed to play, with Try again", async ({ page }) => {
  await cookie(page, "fake-play", "unknown-reason");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(words["reason.octave.play-failed.title"]({ kind: "film", titleNamed: "yes", title: untrusted("The Quiet Coast") ?? "" }));
  await expect(alert).not.toContainText(words["player.cause.unknown"]());
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeFocused();
  await expect(video(page)).toHaveCount(0);
});

test("a refused Play with a reason and an action the app doesn't know says the film failed to play, as retry", async ({ page }) => {
  await cookie(page, "fake-play", "unknown-both");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(words["reason.octave.play-failed.title"]({ kind: "film", titleNamed: "yes", title: untrusted("The Quiet Coast") ?? "" }));
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeFocused();
  await expect(video(page)).toHaveCount(0);
});

test("a refused Play carrying a field the app doesn't read says its reason as usual", async ({ page }) => {
  await cookie(page, "fake-play", "extra-field");
  await openSignedIn(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(words["reason.octave.play-failed.title"]({ kind: "film", titleNamed: "yes", title: untrusted("The Quiet Coast") ?? "" }));
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeFocused();
  await expect(video(page)).toHaveCount(0);
});

test("a show's Play plays its episode, named on the band under the show", async ({ page }) => {
  await openSignedIn(page, `${fakeServerAddress}#/title/${harbour}`);
  const asked = page.waitForRequest(isPlay);
  await page.locator("[data-focus-key='title/primary']").click();
  const body = (await asked).postDataJSON() as PlayBody;
  expect(body.titleId).not.toBe(harbour);
  await startPlaying(page);
  await showTheBand(page);
  await expect(page.getByRole("heading", { level: 1, name: "The Harbour" })).toBeVisible();
  await expect(page.getByRole("link", { name: showBack })).toBeVisible();
});

test.describe("choosing an episode in a narrow window", () => {
  test.use({ viewport: { width: 599, height: 800 } });

  test("a row plays its own episode, from the start the first time and from the viewer's place once part-watched, and Back returns to it", async ({ page }) => {
    await openSignedIn(page, `${fakeServerAddress}#/title/${harbour}`);
    const lowTide = page.getByRole("link", { name: /^Episode 2, .*Low Tide/ });
    const firstPlay = page.waitForResponse((response) => isPlay(response.request()));
    await lowTide.click();
    const first = await firstPlay;
    expect((first.request().postDataJSON() as PlayBody).titleId).toBe("harbour-1-2");
    // No start is asked, so the server picks: an episode never watched starts at its beginning.
    expect((first.request().postDataJSON() as PlayBody).startMs).toBeUndefined();
    expect(((await first.json()) as { startMs: number }).startMs).toBe(0);
    await startPlaying(page);
    await showTheBand(page);
    await expect(page.getByText("Season 1, episode 2: ⁨Low Tide⁩")).toBeVisible();
    const pausedReport = page.waitForRequest((request) => isReport(request, true));
    await page.getByRole("button", { name: words["action.pause"](), exact: true }).click();
    const place = ((await pausedReport).postDataJSON() as { positionMs: number }).positionMs;
    expect(place).toBeGreaterThan(0);
    const ended = page.waitForRequest((request) => request.method() === "DELETE" && path(request).startsWith("/api/v1/playbacks/"));
    await page.goBack();
    await ended;
    await expect(lowTide).toBeFocused();

    // Chosen again, it carries on from the viewer's place, never over from the start.
    const againPlay = page.waitForResponse((response) => isPlay(response.request()));
    await lowTide.click();
    const again = await againPlay;
    expect((again.request().postDataJSON() as PlayBody).startMs).toBeUndefined();
    expect(((await again.json()) as { startMs: number }).startMs).toBeGreaterThanOrEqual(place);
  });

  test("an episode not ready is no link, and the keyboard passes over it to play the next", async ({ page }) => {
    await openSignedIn(page, `${fakeServerAddress}#/title/${harbour}`);
    await expect(page.locator(".episode-row").filter({ hasText: "Unfinished" }).getByRole("link")).toHaveCount(0);
    await page.getByRole("link", { name: /^Episode 1, / }).focus();
    for (const name of [/^Episode 2, .*Low Tide/, /^Episodes 4 and 5, /, /^Episodes 6 and 7, /, /^.?Pilot/]) {
      await page.keyboard.press("ArrowDown");
      await expect(page.getByRole("link", { name })).toBeFocused();
    }
    const asked = page.waitForRequest(isPlay);
    await page.keyboard.press("Enter");
    const body = (await asked).postDataJSON() as PlayBody;
    expect(body.titleId).toBe("harbour-pilot");
    expect(body.startMs).toBeUndefined();
  });

  test("an episode of another season goes back to that season", async ({ page }) => {
    await openSignedIn(page, `${fakeServerAddress}#/title/${harbour}`);
    await page.getByRole("tab", { name: "⁨The Last Winter⁩" }).click();
    await page.getByRole("link", { name: /^Episode 1, .*First Frost/ }).click();
    await startPlaying(page);
    await showTheBand(page);
    await page.getByRole("link", { name: showBack }).click();
    await expect(page).toHaveURL(new RegExp(`#/title/${harbour}/season/2$`));
    await expect(page.getByRole("tab", { name: "⁨The Last Winter⁩" })).toHaveAttribute("aria-selected", "true");
  });
});

test.describe("choosing an episode in a wide window", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("an episode row plays its own episode, and a middle click opens it as a link", async ({ page, context }) => {
    await openSignedIn(page, `${fakeServerAddress}#/title/${harbour}`);
    const longNight = page.getByRole("link", { name: /^Episodes 4 and 5, / });
    await expect(longNight).toHaveAttribute("href", /#\/watch\/harbour-1-4$/);
    const opened = context.waitForEvent("page");
    await longNight.click({ button: "middle" });
    await (await opened).close();
    await expect(page).toHaveURL(new RegExp(`#/title/${harbour}$`));

    const asked = page.waitForRequest(isPlay);
    await longNight.click();
    const body = (await asked).postDataJSON() as PlayBody;
    expect(body.titleId).toBe("harbour-1-4");
    expect(body.startMs).toBeUndefined();
    await page.goBack();
    await expect(longNight).toBeFocused();
  });
});
