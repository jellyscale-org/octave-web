import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale. 12 Rooms' 4K version has four subtitles: English, English
// for deaf and hard of hearing, a forced French one, and a Japanese one of pictures, which the server sends no browser.
// The fake sends a picked subtitle as WebVTT at its own link, beside a file or a converted stream, and its cues are on
// the film's own clock.
test.use({ storageState: emptyBrowser });

const rooms = "film-rooms";
const watchRooms = `${fakeServerAddress}#/watch/${rooms}`;
const titleRooms = `${fakeServerAddress}#/title/${rooms}`;
const deaf = "English · Deaf & hard of hearing";
const english = "English";
const forced = "French · Signs & foreign";
const pictures = "Japanese";

interface PlayBody {
  titleId?: string;
  startMs?: number;
  audioTrackId?: string;
  subtitleTrackId?: string;
  subtitlesOff?: boolean;
}

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const shownCue = (page: Page) =>
  video(page).evaluate((element: HTMLVideoElement) => {
    const showing = [...element.textTracks].find((track) => track.mode === "showing");
    const cue = showing?.activeCues?.[0];
    return cue instanceof VTTCue ? cue.text : "";
  });
const subtitleColumn = (page: Page) => page.getByRole("group", { name: words["heading.subtitles"]() });
const row = (page: Page, name: string) => subtitleColumn(page).getByRole("menuitemradio", { name, exact: true });
const off = () => words["tracks.off"]();

function path(request: Request): string {
  return new URL(request.url()).pathname;
}

function isPlay(request: Request): boolean {
  return request.method() === "POST" && path(request) === "/api/v1/playbacks";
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

// Where the browser will not start a film with sound, the player waits on Play.
async function startPlaying(page: Page) {
  await filmOpened(page);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) {
    await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  }
  await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
}

async function pausePlayer(page: Page) {
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.pause"](), exact: true }).click();
}

async function openTracks(page: Page) {
  await showTheBand(page);
  const menu = page.getByRole("menu", { name: words["heading.subtitlesAndAudio"]() });
  if (await menu.isVisible()) return;
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(subtitleColumn(page)).toBeVisible();
}

// A choice in the menu, and the Play it starts.
async function choose(page: Page, name: string): Promise<PlayBody> {
  await openTracks(page);
  const asked = page.waitForRequest(isPlay);
  await row(page, name).click();
  return (await asked).postDataJSON() as PlayBody;
}

test("closing the player while a picked subtitle's WebVTT is held cancels the fetch within a short timeout", async ({ page }) => {
  let vttRequests = 0;
  let aborted = false;
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  page.on("requestfailed", (request) => {
    if (new URL(request.url()).pathname.endsWith("/subtitles/selected.vtt")) aborted = true;
  });
  await page.route("**/selected.vtt", async (route) => {
    vttRequests += 1;
    if (vttRequests === 2) await held;
    await route.continue().catch(() => undefined);
  });
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await pausePlayer(page);
  expect((await choose(page, deaf)).subtitleTrackId).toBe("rooms-sdh");
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");

  expect((await choose(page, english)).subtitleTrackId).toBe("rooms-en-sub");
  await expect.poll(() => vttRequests).toBe(2);
  await page.goto(titleRooms);
  await expect.poll(() => aborted, { timeout: 2_000 }).toBe(true);
  release();
});

test("a subtitle Play answer that arrives after the player closes ends its playback and plays nothing", async ({ page }) => {
  let plays = 0;
  let answered: { id: string; link: string } | undefined;
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  let sawSecond: () => void = () => undefined;
  const secondAsked = new Promise<void>((resolve) => (sawSecond = resolve));
  await page.route("**/api/v1/playbacks", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    plays += 1;
    if (plays !== 2) return route.continue();
    const response = await route.fetch();
    const body = await response.text();
    answered = JSON.parse(body) as { id: string; link: string };
    sawSecond();
    await held;
    await route.fulfill({ status: response.status(), headers: response.headers(), body }).catch(() => undefined);
  });
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);

  await openTracks(page);
  await row(page, deaf).click();
  await secondAsked;
  const play = answered;
  if (play === undefined) throw new Error("The second Play had no answer");
  const filmPath = new URL(play.link, fakeServerAddress).pathname;

  let closed = false;
  const ends: string[] = [];
  const reports: string[] = [];
  const films: string[] = [];
  page.on("request", (request) => {
    if (!closed) return;
    if (isEnd(request)) ends.push(path(request));
    if (request.method() === "POST" && path(request) === `/api/v1/playbacks/${play.id}/reports`) reports.push(path(request));
    if (path(request) === filmPath) films.push(path(request));
  });
  await page.goto(titleRooms);
  closed = true;
  release();
  await expect.poll(() => ends.some((ending) => ending.endsWith(`/${play.id}`))).toBe(true);
  // Another screen's load is a controlled point after the late answer, with no wall-clock wait.
  await page.goto(`${fakeServerAddress}#/`);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  expect(reports).toEqual([]);
  expect(films).toEqual([]);
});

test("closing the player while a picked subtitle's WebVTT is held ends its applying Play at once and starts no later Play", async ({ page }) => {
  let vttRequests = 0;
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  let finished: () => void = () => undefined;
  const routeFinished = new Promise<void>((resolve) => (finished = resolve));
  await page.route("**/selected.vtt", async (route) => {
    vttRequests += 1;
    const second = vttRequests === 2;
    if (second) await held;
    // A close aborts the fetch, so continuing a released request afterwards can fail harmlessly.
    await route.continue().catch(() => undefined);
    if (second) finished();
  });
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await pausePlayer(page);
  // Freeze page time so only the close can settle the held WebVTT, not its own timeout fallback.
  await page.clock.install();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  expect((await choose(page, deaf)).subtitleTrackId).toBe("rooms-sdh");
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");

  await openTracks(page);
  const answered = page.waitForResponse(
    (response) => isPlay(response.request()) && (response.request().postDataJSON() as PlayBody).subtitleTrackId === "rooms-en-sub",
  );
  await row(page, english).click();
  const applyingId = ((await (await answered).json()) as { id: string }).id;
  await expect.poll(() => vttRequests).toBe(2);

  let closed = false;
  const ends: string[] = [];
  const plays: string[] = [];
  page.on("request", (request) => {
    if (!closed) return;
    if (isEnd(request)) ends.push(path(request));
    if (isPlay(request)) plays.push(path(request));
  });
  closed = true;
  await page.goto(titleRooms);
  await expect(page.getByRole("button", { name: /^12 Rooms, Play, Ends at / })).toBeVisible();
  // The applying Play ends on close while its WebVTT is still held.
  expect(ends).toContain(`/api/v1/playbacks/${applyingId}`);
  expect(plays).toEqual([]);

  release();
  await routeFinished;
  // Another screen's load is a controlled point after the released WebVTT, with no wall-clock wait.
  await page.goto(`${fakeServerAddress}#/`);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  expect(plays).toEqual([]);
});

test("a subtitle chosen in the player whose WebVTT doesn't load leaves the film playing with subtitles off, and its row says so", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await cookie(page, "fake-vtt", "failed");

  expect((await choose(page, deaf)).subtitleTrackId).toBe("rooms-sdh");
  // A failure that may pass is asked about again for ten seconds before the subtitle is given up.
  await expect(row(page, deaf)).toHaveAccessibleDescription(words["tracks.subtitlesNotLoaded"](), { timeout: 20_000 });
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "false");
  await expect(row(page, off())).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("alert")).toHaveCount(0);
  const before = await currentTime(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(before + 0.5);

  // The browser can't decode the stream after all, so the film plays again by itself, with subtitles still off.
  const restart = page.waitForRequest(isPlay);
  await video(page).evaluate((element: HTMLVideoElement) => {
    Object.defineProperty(element, "error", { value: { code: 4 }, configurable: true });
    element.dispatchEvent(new Event("error"));
  });
  const again = (await restart).postDataJSON() as PlayBody;
  expect([again.subtitlesOff, again.subtitleTrackId]).toEqual([true, undefined]);
});

test("a stream's own subtitle chosen after the title's leaves no pick for a later restart", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  await cookie(page, "fake-subs", "default");
  const bodies = playBodies(page);
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  expect((await choose(page, english)).subtitleTrackId).toBe("rooms-en-sub");
  await expect(row(page, english)).toHaveAttribute("aria-checked", "true");

  await row(page, "Italian").click();
  await expect(row(page, "Italian")).toHaveAttribute("aria-checked", "true");
  await expect(row(page, english)).toHaveAttribute("aria-checked", "false");
  expect(bodies).toHaveLength(2);

  // The browser can't decode the stream after all, so the film plays again by itself, with no subtitle pick.
  const restart = page.waitForRequest(isPlay);
  await video(page).evaluate((element: HTMLVideoElement) => {
    Object.defineProperty(element, "error", { value: { code: 4 }, configurable: true });
    element.dispatchEvent(new Event("error"));
  });
  expect(((await restart).postDataJSON() as PlayBody).subtitleTrackId).toBeUndefined();
});

test("a second C while a subtitle's Play is on its way turns subtitles off, and asks for no second Play", async ({ page }) => {
  const bodies = playBodies(page);
  const ends: Request[] = [];
  page.on("request", (request) => {
    if (isEnd(request)) ends.push(request);
  });
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/playbacks", async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });

  await showTheBand(page);
  await page.keyboard.press("c");
  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies[1]?.subtitleTrackId).toBe("rooms-en-sub");
  await page.keyboard.press("c");
  release();
  // The Play the second C overtook ends as soon as the server answers it.
  await expect.poll(() => ends.length).toBe(1);
  expect(bodies).toHaveLength(2);
  await openTracks(page);
  await expect(row(page, off())).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => shownCue(page)).toBe("");
});

test("at 320 wide a sound with a long unbroken name wraps inside the sheet", async ({ page }) => {
  const longName = "AVeryLongSoundNameWithoutAnySpacesOrBreaksAndMoreWordsToFillTheWholeRowAndMore";
  await page.setViewportSize({ width: 320, height: 700 });
  await page.route("**/api/v1/titles/film-rooms", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { versions: { tracks: { id: string; title: string | null }[] | null }[] };
    const tracks = body.versions.flatMap((version) => version.tracks ?? []);
    // Only a commentary's row shows the file's own words.
    const track = tracks.find((candidate) => candidate.id === "rooms-commentary");
    if (!track) throw new Error("12 Rooms has no commentary");
    track.title = longName;
    await route.fulfill({ response, body: JSON.stringify(body) });
  });
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await openTracks(page);
  const longRow = page.getByRole("group", { name: words["heading.audio"]() }).getByRole("menuitemradio", { name: new RegExp(longName) });
  await longRow.focus();
  await expect(longRow).toBeFocused();
  await expect(longRow).toBeInViewport();

  for (const container of [page.locator(".player-tracks"), ...(await page.locator(".player-choices").all())]) {
    expect(await container.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  }
});

test("at 390 wide the sheet lists every subtitle, each reachable from the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await openTracks(page);
  const sheet = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
  await expect(sheet).toBeVisible();

  await row(page, off()).focus();
  for (const name of [english, deaf, forced, pictures]) {
    await page.keyboard.press("ArrowDown");
    await expect(row(page, name)).toBeFocused();
    await expect(row(page, name)).toBeInViewport();
  }
  expect(await sheet.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test("a subtitle turned on with the key whose WebVTT doesn't load is said over the film, as no menu is there to say it", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await cookie(page, "fake-vtt", "failed");

  await page.keyboard.press("c");
  const said = `${words["player.lostSubtitles.title"]({ track: "English" })}${words["player.lostSubtitles.body"]()}`;
  await expect(page.locator(".player-notice").getByRole("status")).toHaveText(said, { timeout: 20_000 });
});
