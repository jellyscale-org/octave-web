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
  await expect(audioRow(page, "English 5.1, AAC")).toHaveAttribute("aria-checked", "false");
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
  await expect(audioRow(page, "English 5.1, AAC")).toHaveAttribute("aria-checked", "true");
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
