import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale. 12 Rooms' 4K version has three sounds and three
// subtitles, so the title page's Audio and Subtitles pills have something to choose, and any sound but the file's
// main one plays as a converted stream with that track as its sound.
test.use({ storageState: emptyBrowser });

const rooms = "film-rooms";
const titleRooms = `${fakeServerAddress}#/title/${rooms}`;

interface PlayBody {
  titleId?: string;
  versionId?: string;
  startMs?: number;
  audioTrackId?: string;
  subtitleTrackId?: string;
}

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const audioColumn = (page: Page) => page.getByRole("group", { name: words["heading.audio"]() });
const audioRow = (page: Page, name: string) => audioColumn(page).getByRole("menuitemradio", { name, exact: true });
const subtitleColumn = (page: Page) => page.getByRole("group", { name: words["heading.subtitles"]() });
const subtitleRow = (page: Page, name: string) => subtitleColumn(page).getByRole("menuitemradio", { name, exact: true });

function path(request: Request): string {
  return new URL(request.url()).pathname;
}

function isPlay(request: Request): boolean {
  return request.method() === "POST" && path(request) === "/api/v1/playbacks";
}

function playBodies(page: Page): PlayBody[] {
  const bodies: PlayBody[] = [];
  page.on("request", (request) => {
    if (isPlay(request)) bodies.push(request.postDataJSON() as PlayBody);
  });
  return bodies;
}

// A pill on the title page: its name is its heading and the value in use.
async function pick(page: Page, pill: string, value: string) {
  await page.getByRole("button", { name: pill, exact: true }).click();
  await page.getByRole("menuitemradio", { name: value, exact: true }).click();
}

async function playFromTitle(page: Page): Promise<PlayBody> {
  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  return (await asked).postDataJSON() as PlayBody;
}

// More's Version row, then the version to play.
async function chooseVersion(page: Page, name: string) {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Version / }).click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
}

async function openTracks(page: Page) {
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
}

// The only subtitle the converted stream carries, marked as its default.
const streamedSubtitle = "English";

// The converted stream's subtitle rendition, so a stream the player starts offers a subtitle it would turn on.
const streamedSubtitles = [
  { name: "fake-film", value: "converted" },
  { name: "fake-subs", value: "default" },
];

async function cookies(page: Page, pairs: readonly { name: string; value: string }[]) {
  await page.context().addCookies(pairs.map((pair) => ({ ...pair, url: fakeServerAddress })));
}

test("a sound chosen in the title page's Audio pill goes with the Play it starts, and the player marks it", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Audio English 5.1", "French 5.1");
  await expect(page.getByRole("button", { name: "Audio French 5.1", exact: true })).toBeVisible();

  const body = await playFromTitle(page);
  expect(body.audioTrackId).toBe("rooms-fr");

  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(audioRow(page, "French 5.1")).toHaveAttribute("aria-checked", "true");
  await expect(audioRow(page, "English 5.1, AAC, original")).toHaveAttribute("aria-checked", "false");
});

test("a subtitle chosen in the title page's Subtitles pill goes with the Play it starts", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", "English, for the deaf or hard of hearing");

  const body = await playFromTitle(page);
  expect(body.subtitleTrackId).toBe("rooms-sdh");
});

test("a title page's pick the server refuses keeps the film playing, its row saying the track isn't available", async ({ page }) => {
  await page.context().addCookies([{ name: "fake-pick", value: "refused", url: fakeServerAddress }]);
  const bodies = playBodies(page);
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Audio English 5.1", "French 5.1");
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  await filmOpened(page);
  // The refused pick gives way to the server's own choice, so the film still plays.
  await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
  expect(bodies.map((body) => body.audioTrackId)).toEqual(["rooms-fr", undefined]);

  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(audioRow(page, "French 5.1")).toHaveAccessibleDescription(words["tracks.unavailable"]());
  await expect(audioRow(page, "English 5.1, AAC, original")).toHaveAttribute("aria-checked", "true");
});

test("a reload of the player keeps the pick, and the next Play from the title page starts with none", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Audio English 5.1", "French 5.1");
  expect((await playFromTitle(page)).audioTrackId).toBe("rooms-fr");

  await filmOpened(page);
  const again = page.waitForRequest(isPlay);
  await page.reload();
  expect(((await again).postDataJSON() as PlayBody).audioTrackId).toBe("rooms-fr");

  // Opened afresh from the title page, the pills show what the version holds and Play sends no pick.
  await page.goto(titleRooms);
  expect((await playFromTitle(page)).audioTrackId).toBeUndefined();
});

test("an Off chosen in the title page's Subtitles pill starts the film with subtitles off, though the stream offers one", async ({ page }) => {
  // The converted stream carries a subtitle its manifest marks as the default, so the player would show it.
  await page.context().addCookies([
    { name: "fake-film", value: "converted", url: fakeServerAddress },
    { name: "fake-subs", value: "default", url: fakeServerAddress },
  ]);
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  const bodies = playBodies(page);
  await playFromTitle(page);
  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(subtitleRow(page, "English")).toHaveAttribute("aria-checked", "true");
  expect(bodies[0]?.subtitleTrackId).toBeUndefined();

  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", "English");
  await pick(page, "Subtitles English", words["tracks.off"]());
  await playFromTitle(page);
  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, "English")).toHaveAttribute("aria-checked", "false");
});

test("a version chosen after a pick starts the Play with no pick, since the new version's tracks are its own", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Audio English 5.1", "French 5.1");
  await chooseVersion(page, "1080p");
  // The 1080p version has one sound and no subtitle to choose, so the pills are words rather than menus.
  await expect(page.getByText("Audio English 5.1", { exact: true })).toBeVisible();
  await expect(page.locator(".card-choices")).toContainText(words["details.noSubtitlesInFile"]());

  const body = await playFromTitle(page);
  expect(body.versionId).toBe("rooms-1080");
  expect(body.audioTrackId).toBeUndefined();
});

test("a refused subtitle pick from a pill says so in the subtitles and audio menu, and the film plays on", async ({ page }) => {
  await cookies(page, [...streamedSubtitles, { name: "fake-pick", value: "refused" }]);
  const bodies = playBodies(page);
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", "English, for the deaf or hard of hearing");
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  await filmOpened(page);
  await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
  expect(bodies.map((body) => body.subtitleTrackId)).toEqual(["rooms-sdh", undefined]);

  await openTracks(page);
  await expect(page.locator(".player-tracks__note")).toHaveText(words["tracks.unavailable"]());
});

test("an Off chosen on the title page still holds after another sound starts a stream that offers a subtitle", async ({ page }) => {
  await cookies(page, streamedSubtitles);
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", "English");
  await pick(page, "Subtitles English", words["tracks.off"]());
  await playFromTitle(page);
  await filmOpened(page);
  await openTracks(page);
  await expect(subtitleRow(page, streamedSubtitle)).toHaveAttribute("aria-checked", "false");

  // Another sound plays a stream of its own, whose subtitle the manifest marks as its default. The stream it replaces
  // leaves its own subtitle rows behind until this one reports, so the German one tells the new stream's rows apart.
  await cookies(page, [{ name: "fake-subs", value: "german" }]);
  await audioRow(page, "French 5.1").click();
  await expect(subtitleRow(page, "German")).toBeVisible();
  await expect(subtitleRow(page, "German")).toHaveAttribute("aria-checked", "false");
  await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");

  // The viewer's own choice wins over the title page's Off, from then on.
  await subtitleRow(page, "German").click();
  await expect(subtitleRow(page, "German")).toHaveAttribute("aria-checked", "true");
});

test("the next episode starts with none of the picks the one before carried", async ({ page }) => {
  const bodies = playBodies(page);
  await seedSignIn(page, page.request);
  // An episode's entry as the show's Play writes it, carrying a pick of its own.
  await page.goto(`${fakeServerAddress}#/watch/harbour-1-2`);
  await expect.poll(() => bodies.length).toBe(1);
  await page.evaluate(() => {
    window.history.replaceState({ ...window.history.state, usr: { audioTrackId: "plain-audio" } }, "");
  });
  await page.reload();
  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies[1]?.audioTrackId).toBe("plain-audio");

  await filmOpened(page);
  await showTheBand(page);
  // The episode that follows is known once the bar offers it.
  await expect(page.getByRole("button", { name: words["action.nextEpisode"](), exact: true })).toBeVisible();
  const after = page.waitForRequest((request) => isPlay(request) && (request.postDataJSON() as PlayBody).titleId === "harbour-1-4");
  await page.keyboard.press("Shift+N");
  expect(((await after).postDataJSON() as PlayBody).audioTrackId).toBeUndefined();
});

test("a player address opened on its own carries no pick from another visit", async ({ page, context }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Audio English 5.1", "French 5.1");
  expect((await playFromTitle(page)).audioTrackId).toBe("rooms-fr");

  // A copied address, or one typed into a fresh tab: the same screen, without what the title page handed the player.
  const copied = await context.newPage();
  const bodies = playBodies(copied);
  await copied.goto(`${fakeServerAddress}#/watch/${rooms}`);
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies[0]?.audioTrackId).toBeUndefined();
  expect(bodies[0]?.subtitleTrackId).toBeUndefined();
  await copied.close();
});

test("Back leaves the player and Forward opens the title page rather than playing the film again", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Audio English 5.1", "French 5.1");
  expect((await playFromTitle(page)).audioTrackId).toBe("rooms-fr");
  await filmOpened(page);

  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
  // Forward onto a player that is no longer live opens its title's page ready to play, and starts nothing.
  const bodies = playBodies(page);
  await page.goForward();
  await expect(page).toHaveURL(/\/title\/film-rooms$/);
  await expect(page.getByRole("button", { name: /^12 Rooms, Play, Ends at / })).toBeVisible();
  expect(bodies).toHaveLength(0);
});
