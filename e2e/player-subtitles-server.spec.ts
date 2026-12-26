import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { answerIn, answerShapes, emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale. 12 Rooms' 4K version has four subtitles: English, English
// for deaf and hard of hearing, a forced French one, and a Japanese one of pictures.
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

for (const shape of answerShapes) {
  test(`on a converted stream the viewer turns subtitles on and changes them from where the film is, and turns them off with no Play (${shape} answers)`, async ({ page }) => {
    await answerIn(page, shape);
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
    // The subtitle of pictures is a row like the others, described for a screen reader.
    await expect(row(page, pictures)).not.toHaveAttribute("aria-disabled", "true");
    await expect(row(page, pictures)).toHaveAccessibleDescription(words["tracks.subtitlesAsPictures"]());
    let plays = 0;
    page.on("request", (request) => {
      if (isPlay(request)) plays += 1;
    });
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
}

test("a reload keeps the subtitle chosen in the player, and Off too; a fresh play of this title starts with the kept one, another title with none", async ({ page }) => {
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

  // Chosen once more, then the viewer leaves for the title page and plays it from there: the film keeps it.
  expect((await choose(page, english)).subtitleTrackId).toBe("rooms-en-sub");
  await expect(row(page, english)).toHaveAttribute("aria-checked", "true");
  await page.goto(titleRooms);
  const fresh = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  expect(((await fresh).postDataJSON() as PlayBody).subtitleTrackId).toBe("rooms-en-sub");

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

test("a subtitle pick the server doesn't play for now, whatever the reason, keeps the film playing with subtitles off; choosing it again asks again", async ({ page }) => {
  const ends: Request[] = [];
  page.on("request", (request) => {
    if (isEnd(request)) ends.push(request);
  });
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await pausePlayer(page);

  for (const reason of ["failed", "too-busy", "unavailable", "a-reason-from-a-newer-server"]) {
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

// A refusal set for the sound alone leaves a subtitle pick as it was.
for (const refusal of ["audio-refused", "audio-too-slow", "audio-fails"]) {
  test(`a subtitle pick plays while the server refuses audio picks as ${refusal}`, async ({ page }) => {
    await cookie(page, "fake-pick", refusal);
    await seedSignIn(page, page.request);
    await page.goto(watchRooms);
    await startPlaying(page);

    expect((await choose(page, english)).subtitleTrackId).toBe("rooms-en-sub");
    await expect(row(page, english)).toHaveAttribute("aria-checked", "true");
    await expect(page.locator(".player-tracks__note")).toHaveText("");
  });
}

test("a subtitle the server can't deliver is shut for the rest of the play, said on its row", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await cookie(page, "fake-pick", "refused");
  await openTracks(page);
  await row(page, deaf).click();

  await expect(row(page, deaf)).toHaveAttribute("aria-disabled", "true");
  await expect(row(page, deaf)).toHaveAccessibleDescription(words["tracks.unavailable"]());
  await expect(row(page, off())).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".player-tracks__note")).toHaveText("");
  // The menu was open, so nothing more is said over the film.
  await page.keyboard.press("Escape");
  await expect(page.locator(".player-notice").getByRole("status")).toHaveText("");
});

test("a refusal's note goes once the viewer chooses Off", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await cookie(page, "fake-pick", "failed");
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
