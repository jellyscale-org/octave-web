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

test("on a converted stream the viewer turns subtitles on, changes them and turns them off, each from where the film is", async ({ page }) => {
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

  // Off: a new Play with no subtitle, and none shows.
  const none = await choose(page, off());
  expect(none.subtitleTrackId).toBeUndefined();
  await expect(row(page, off())).toHaveAttribute("aria-checked", "true");
  await expect(row(page, english)).toHaveAttribute("aria-checked", "false");
  await clickTimeline(page, 7);
  await expect.poll(() => shownCue(page)).toBe("");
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

  expect((await choose(page, off())).subtitleTrackId).toBeUndefined();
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

test("C turns the chosen subtitle off and back on, each by a new Play", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  expect((await choose(page, deaf)).subtitleTrackId).toBe("rooms-sdh");
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  const offPlay = page.waitForRequest(isPlay);
  await page.keyboard.press("c");
  expect(((await offPlay).postDataJSON() as PlayBody).subtitleTrackId).toBeUndefined();
  await openTracks(page);
  await expect(row(page, off())).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");

  const onPlay = page.waitForRequest(isPlay);
  await page.keyboard.press("c");
  expect(((await onPlay).postDataJSON() as PlayBody).subtitleTrackId).toBe("rooms-sdh");
  await openTracks(page);
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");
});

test("a subtitle the server can't send now leaves the film playing as it was, and the menu says so", async ({ page }) => {
  const ends: Request[] = [];
  page.on("request", (request) => {
    if (isEnd(request)) ends.push(request);
  });
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await cookie(page, "fake-pick", "refused");

  await openTracks(page);
  const refused = page.waitForResponse((response) => isPlay(response.request()));
  await row(page, deaf).click();
  expect((await refused).ok()).toBe(false);

  await expect(page.locator(".player-tracks__note")).toHaveText(words["tracks.unavailable"]());
  await expect(row(page, off())).toHaveAttribute("aria-checked", "true");
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "false");
  const before = await currentTime(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(before + 0.5);
  expect(ends).toHaveLength(0);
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
