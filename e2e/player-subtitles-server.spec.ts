import AxeBuilder from "@axe-core/playwright";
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
const deaf = "English, for deaf and hard of hearing";
const english = "English";
const forced = "French (signs and foreign words only)";
const pictures = "Japanese";
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

interface PlayBody {
  titleId?: string;
  startMs?: number;
  audioTrackId?: string;
  subtitleTrackId?: string;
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

// A click on the timeline at a place in the film, as a viewer makes it.
async function clickTimeline(page: Page, seconds: number) {
  await page.keyboard.press("Escape");
  await showTheBand(page);
  const box = await page.getByRole("slider", { name: words["player.timeline"]() }).boundingBox();
  if (!box) throw new Error("The timeline has no box");
  await page.mouse.click(box.x + (box.width * seconds) / 30, box.y + box.height / 2);
}

// A choice in the menu, and the Play it starts.
async function choose(page: Page, name: string): Promise<PlayBody> {
  await openTracks(page);
  const asked = page.waitForRequest(isPlay);
  await row(page, name).click();
  return (await asked).postDataJSON() as PlayBody;
}

test("on a converted stream the viewer turns subtitles on and changes them from where the film is, and turns them off with no Play", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  const ends: Request[] = [];
  page.on("request", (request) => {
    if (isEnd(request)) ends.push(request);
  });
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1);
  await pausePlayer(page);
  const before = await currentTime(page);

  // Every subtitle the title offers is there, named as the title page names it, with Off marked.
  await openTracks(page);
  await expect(row(page, off())).toHaveAttribute("aria-checked", "true");
  await expect(row(page, english)).toHaveAttribute("aria-checked", "false");
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "false");
  await expect(row(page, forced)).toHaveAttribute("aria-checked", "false");
  // The subtitle of pictures is listed, with why it can't be chosen, and choosing it asks for nothing.
  await expect(row(page, pictures)).toHaveAttribute("aria-disabled", "true");
  await expect(row(page, pictures)).toHaveAccessibleDescription(words["tracks.cannotShowSubtitles"]());
  await expect(row(page, pictures).getByText(words["tracks.cannotShowSubtitles"]())).toBeVisible();
  let plays = 0;
  page.on("request", (request) => {
    if (isPlay(request)) plays += 1;
  });
  await row(page, pictures).focus();
  await page.keyboard.press("Enter");
  await expect(row(page, pictures)).toHaveAttribute("aria-checked", "false");
  await expect(row(page, off())).toHaveAttribute("aria-checked", "true");
  expect(plays).toBe(0);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  // On: a new Play from the place the film is, which replaces the one playing once it plays.
  const on = await choose(page, deaf);
  expect(on.subtitleTrackId).toBe("rooms-sdh");
  // The stream starts 2 s into the film, so the player's place is 2 s short of the film's.
  expect(Math.abs((on.startMs ?? 0) - (before + 2) * 1000)).toBeLessThan(300);
  await expect.poll(() => ends.length).toBe(1);
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");
  await expect(row(page, off())).toHaveAttribute("aria-checked", "false");
  // The cues sit at the film's place, not the stream's or the place the new Play started from.
  await clickTimeline(page, 7);
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle two");
  await clickTimeline(page, 11);
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle three");

  // Changed: another new Play, and its row is the one marked.
  const changed = await choose(page, english);
  expect(changed.subtitleTrackId).toBe("rooms-en-sub");
  await expect(row(page, english)).toHaveAttribute("aria-checked", "true");
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "false");
  await clickTimeline(page, 3);
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle one");

  // Off keeps the playback: no Play, no end, and no subtitle shows.
  const playsBeforeOff = plays;
  await openTracks(page);
  await row(page, off()).click();
  await expect(row(page, off())).toHaveAttribute("aria-checked", "true");
  await expect(row(page, english)).toHaveAttribute("aria-checked", "false");
  await clickTimeline(page, 7);
  await expect.poll(() => shownCue(page)).toBe("");
  expect(plays).toBe(playsBeforeOff);
  expect(ends).toHaveLength(2);
});

test("a reload keeps the subtitle chosen in the player, and Off too; a fresh play of this title or another starts with none", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  const bodies = playBodies(page);
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  expect((await choose(page, deaf)).subtitleTrackId).toBe("rooms-sdh");
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");

  const again = page.waitForRequest(isPlay);
  await page.reload();
  expect(((await again).postDataJSON() as PlayBody).subtitleTrackId).toBe("rooms-sdh");
  await filmOpened(page);
  await openTracks(page);
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");

  await row(page, off()).click();
  await expect(row(page, off())).toHaveAttribute("aria-checked", "true");
  const afterOff = page.waitForRequest(isPlay);
  await page.reload();
  expect(((await afterOff).postDataJSON() as PlayBody).subtitleTrackId).toBeUndefined();
  await filmOpened(page);
  await openTracks(page);
  await expect(row(page, off())).toHaveAttribute("aria-checked", "true");

  // Chosen once more, then the viewer leaves for the title page and plays it from there: no pick goes with it.
  expect((await choose(page, english)).subtitleTrackId).toBe("rooms-en-sub");
  await expect(row(page, english)).toHaveAttribute("aria-checked", "true");
  await page.goto(titleRooms);
  const fresh = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  expect(((await fresh).postDataJSON() as PlayBody).subtitleTrackId).toBeUndefined();

  // Nor to another title.
  const other = page.waitForRequest((request) => isPlay(request) && (request.postDataJSON() as PlayBody).titleId === "film-229");
  await page.goto(`${fakeServerAddress}#/watch/film-229`);
  expect(((await other).postDataJSON() as PlayBody).subtitleTrackId).toBeUndefined();
  expect(bodies.length).toBeGreaterThanOrEqual(6);
});

test("on a file play a subtitle chosen from the keyboard comes as WebVTT beside the file, in place at the film's clock", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await pausePlayer(page);
  await openTracks(page);

  await row(page, off()).focus();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, english)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(row(page, deaf)).toBeFocused();
  const asked = page.waitForRequest(isPlay);
  await page.keyboard.press("Enter");
  expect(((await asked).postDataJSON() as PlayBody).subtitleTrackId).toBe("rooms-sdh");
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");
  // The menu stays open on the row chosen, so another choice is one key away.
  await expect(row(page, deaf)).toBeFocused();

  await clickTimeline(page, 1);
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle zero");
  await clickTimeline(page, 3);
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle one");
});

test("C turns the chosen subtitle off at once with no Play, and back on by a new Play", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  const bodies = playBodies(page);
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  expect((await choose(page, deaf)).subtitleTrackId).toBe("rooms-sdh");
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  const playsBeforeOff = bodies.length;
  await page.keyboard.press("c");
  await openTracks(page);
  await expect(row(page, off())).toHaveAttribute("aria-checked", "true");
  expect(bodies).toHaveLength(playsBeforeOff);
  await page.keyboard.press("Escape");

  const onPlay = page.waitForRequest(isPlay);
  await page.keyboard.press("c");
  expect(((await onPlay).postDataJSON() as PlayBody).subtitleTrackId).toBe("rooms-sdh");
  await openTracks(page);
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");
});

test("a subtitle pick the server doesn't play, for any reason, keeps the film playing with subtitles off; choosing it again asks again", async ({ page }) => {
  const ends: Request[] = [];
  page.on("request", (request) => {
    if (isEnd(request)) ends.push(request);
  });
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await pausePlayer(page);

  for (const reason of ["refused", "failed", "too-busy", "unavailable", "a-reason-from-a-newer-server"]) {
    // English shows at 7 s, where the film waits.
    await cookie(page, "fake-pick", "");
    expect((await choose(page, english)).subtitleTrackId).toBe("rooms-en-sub");
    await expect(row(page, english)).toHaveAttribute("aria-checked", "true");
    await clickTimeline(page, 7);
    await expect.poll(() => shownCue(page)).toBe("Chosen subtitle two");
    const endsBefore = ends.length;

    await cookie(page, "fake-pick", reason);
    await openTracks(page);
    const refused = page.waitForResponse((response) => isPlay(response.request()));
    await row(page, deaf).click();
    expect((await refused).ok(), reason).toBe(false);

    await expect(page.locator(".player-tracks__note")).toHaveText(words["tracks.unavailable"]());
    await expect(row(page, off())).toHaveAttribute("aria-checked", "true");
    await expect(row(page, deaf)).toHaveAttribute("aria-checked", "false");
    await expect(row(page, english)).toHaveAttribute("aria-checked", "false");
    await expect.poll(() => shownCue(page)).toBe("");
    // The playback goes on: nothing ended, and the picture is still there.
    expect(ends).toHaveLength(endsBefore);
    expect(await video(page).evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThanOrEqual(2);
    await expect(page.getByRole("button", { name: words["action.play"](), exact: true })).toBeAttached();
  }

  // Choosing it again asks again, and the note goes.
  await cookie(page, "fake-pick", "");
  expect((await choose(page, deaf)).subtitleTrackId).toBe("rooms-sdh");
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".player-tracks__note")).toHaveText("");
});

test("a refusal's note goes once the viewer chooses Off", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await cookie(page, "fake-pick", "refused");
  await openTracks(page);
  const refused = page.waitForResponse((response) => isPlay(response.request()));
  await row(page, deaf).click();
  expect((await refused).ok()).toBe(false);
  await expect(page.locator(".player-tracks__note")).toHaveText(words["tracks.unavailable"]());

  await row(page, off()).click();
  await expect(page.locator(".player-tracks__note")).toHaveText("");
  await page.keyboard.press("Escape");
  await openTracks(page);
  await expect(page.locator(".player-tracks__note")).toHaveText("");
});

for (const film of ["file", "converted"] as const) {
  test(`on a ${film === "file" ? "file play" : "converted stream"}, a changed subtitle keeps the picture and the subtitle before it until its WebVTT is in, then shows at the same place`, async ({ page }) => {
    if (film === "converted") await cookie(page, "fake-film", "converted");
    let vttRequests = 0;
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/selected.vtt", async (route) => {
      vttRequests += 1;
      if (vttRequests === 2) await held;
      await route.continue();
    });
    await seedSignIn(page, page.request);
    await page.goto(watchRooms);
    await startPlaying(page);
    await pausePlayer(page);
    expect((await choose(page, deaf)).subtitleTrackId).toBe("rooms-sdh");
    await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");
    await clickTimeline(page, 7);
    await expect.poll(() => shownCue(page)).toBe("Chosen subtitle two");
    const place = await currentTime(page);

    expect((await choose(page, english)).subtitleTrackId).toBe("rooms-en-sub");
    await expect.poll(() => vttRequests).toBe(2);
    for (let sample = 0; sample < 6; sample += 1) {
      expect(await shownCue(page)).toBe("Chosen subtitle two");
      expect(await video(page).evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThanOrEqual(2);
      await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");
      await page.waitForTimeout(250);
    }

    release();
    await expect(row(page, english)).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => shownCue(page)).toBe("Chosen subtitle two");
    expect(Math.abs((await currentTime(page)) - place)).toBeLessThan(0.5);
    // The WebVTT loaded once, while the film before it showed.
    expect(vttRequests).toBe(2);
  });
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
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await cookie(page, "fake-vtt", "failed");

  expect((await choose(page, deaf)).subtitleTrackId).toBe("rooms-sdh");
  await expect(row(page, deaf)).toHaveAccessibleDescription(words["tracks.subtitlesNotLoaded"]());
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "false");
  await expect(row(page, off())).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("alert")).toHaveCount(0);
  const before = await currentTime(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(before + 0.5);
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

test("at 320 wide a subtitle with a long unbroken name wraps inside the sheet", async ({ page }) => {
  const longName = "AVeryLongSubtitleNameWithoutAnySpacesOrBreaksAndMoreWordsToFillTheWholeRowAndMore";
  await page.setViewportSize({ width: 320, height: 700 });
  await page.route("**/api/v1/titles/film-rooms", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { versions: { tracks: { id: string; title: string | null; hearingImpaired: boolean }[] | null }[] };
    const tracks = body.versions.flatMap((version) => version.tracks ?? []);
    const track = tracks.find((candidate) => candidate.id === "rooms-en-sub");
    const alike = tracks.find((candidate) => candidate.id === "rooms-sdh");
    if (!track || !alike) throw new Error("12 Rooms has no English subtitles");
    // A name of its own shows only beside another track of the same language and purpose.
    alike.hearingImpaired = false;
    track.title = longName;
    await route.fulfill({ response, body: JSON.stringify(body) });
  });
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await openTracks(page);
  const longRow = subtitleColumn(page).getByRole("menuitemradio", { name: new RegExp(longName) });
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
