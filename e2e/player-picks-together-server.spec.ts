import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale. A pick of sound and a pick of subtitles made before the
// first lands go in one Play, whichever came first. The fake plays a picked sound converted and a picked subtitle as
// WebVTT beside it.
test.use({ storageState: emptyBrowser });

const watchRooms = `${fakeServerAddress}#/watch/film-rooms`;
const french = "French 5.1, Opus";
const english = "English 5.1, AAC";
const plain = "English";
const deaf = "English · Deaf & hard of hearing";

interface PlayBody {
  audioTrackId?: string;
  subtitleTrackId?: string;
}

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const audioRow = (page: Page, name: string) =>
  page.getByRole("group", { name: words["heading.audio"]() }).getByRole("menuitemradio", { name, exact: true });
const subtitleRow = (page: Page, name: string) =>
  page.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name, exact: true });

function isPlay(request: Request): boolean {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

function playBodies(page: Page): PlayBody[] {
  const bodies: PlayBody[] = [];
  page.on("request", (request) => {
    if (isPlay(request)) bodies.push(request.postDataJSON() as PlayBody);
  });
  return bodies;
}

// Holds the answer to the Play asked after the given number of others, a pick's, until the test lets it go.
async function holdPlay(page: Page, others: number): Promise<() => void> {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  let asked = 0;
  await page.route("**/api/v1/playbacks", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    asked += 1;
    if (asked === others + 1) await held;
    await route.continue();
  });
  return () => release();
}

// Where the browser will not start a film with sound, the player waits on Play.
async function startPlaying(page: Page) {
  await filmOpened(page);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) {
    await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  }
  await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
}

async function openTracks(page: Page) {
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(audioRow(page, english)).toBeVisible();
}

// The most rows either column has checked at once, from now on: never more than one.
async function watchChecked(page: Page) {
  await page.evaluate(() => {
    const most = { audio: 0, subtitles: 0 };
    const count = () => {
      for (const list of ["audio", "subtitles"] as const) {
        const checked = document.querySelectorAll(`[data-list=${list}] [aria-checked=true]`).length;
        most[list] = Math.max(most[list], checked);
      }
    };
    new MutationObserver(count).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-checked"] });
    Reflect.set(window, "mostChecked", most);
    count();
  });
}

async function mostChecked(page: Page): Promise<{ audio: number; subtitles: number }> {
  return page.evaluate(() => Reflect.get(window, "mostChecked") as { audio: number; subtitles: number });
}

async function stillPlays(page: Page) {
  const before = await currentTime(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(before + 0.5);
}

// Picks made before the held one land as they are made.
async function setUp(page: Page, others = 0) {
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  const release = await holdPlay(page, others);
  await openTracks(page);
  await watchChecked(page);
  return release;
}

test("an audio pick then a subtitle pick before the first lands play once with both, and both rows end checked", async ({ page }) => {
  const bodies = playBodies(page);
  const release = await setUp(page);
  await audioRow(page, french).click();
  await expect.poll(() => bodies.length).toBe(2);
  await subtitleRow(page, deaf).click();
  // The subtitle's check moves at once; the audio's stays on the sound playing until the new Play lands.
  await expect(subtitleRow(page, deaf)).toHaveAttribute("aria-checked", "true");
  await expect(audioRow(page, english)).toHaveAttribute("aria-checked", "true");
  release();

  await expect(audioRow(page, french)).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, deaf)).toHaveAttribute("aria-checked", "true");
  expect(bodies).toHaveLength(3);
  expect(bodies[2]).toMatchObject({ audioTrackId: "rooms-fr", subtitleTrackId: "rooms-sdh" });
  expect((await mostChecked(page))).toEqual({ audio: 1, subtitles: 1 });
  await stillPlays(page);
});

test("a subtitle pick then an audio pick before the first lands play once with both, and both rows end checked", async ({ page }) => {
  const bodies = playBodies(page);
  const release = await setUp(page);
  await subtitleRow(page, deaf).click();
  await expect.poll(() => bodies.length).toBe(2);
  await audioRow(page, french).click();
  await expect(subtitleRow(page, deaf)).toHaveAttribute("aria-checked", "true");
  await expect(audioRow(page, english)).toHaveAttribute("aria-checked", "true");
  release();

  await expect(audioRow(page, french)).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, deaf)).toHaveAttribute("aria-checked", "true");
  expect(bodies).toHaveLength(3);
  expect(bodies[2]).toMatchObject({ audioTrackId: "rooms-fr", subtitleTrackId: "rooms-sdh" });
  expect((await mostChecked(page))).toEqual({ audio: 1, subtitles: 1 });
  await stillPlays(page);
});

test("an audio pick the server refuses, made before a subtitle pick lands, says so and leaves the subtitle in force", async ({ page }) => {
  const bodies = playBodies(page);
  const release = await setUp(page);
  await page.context().addCookies([{ name: "fake-pick", value: "audio-refused", url: fakeServerAddress }]);
  await audioRow(page, french).click();
  await expect.poll(() => bodies.length).toBe(2);
  await subtitleRow(page, deaf).click();
  release();

  await expect(audioRow(page, french)).toHaveAccessibleDescription(words["tracks.soundNotPlayed"]());
  await expect(audioRow(page, english)).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, deaf)).toHaveAttribute("aria-checked", "true");
  // Both together, the audio with its forced words, the audio alone, then the subtitle alone, which plays.
  await expect.poll(() => bodies.length).toBe(6);
  expect(bodies[5]).toEqual({ ...bodies[5], subtitleTrackId: "rooms-sdh", audioTrackId: undefined });
  expect((await mostChecked(page))).toEqual({ audio: 1, subtitles: 1 });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await stillPlays(page);
});

test("a subtitle pick the server refuses, made before an audio pick lands, says so and leaves the audio in force", async ({ page }) => {
  const bodies = playBodies(page);
  const release = await setUp(page);
  await page.context().addCookies([{ name: "fake-pick", value: "track-unavailable", url: fakeServerAddress }]);
  await subtitleRow(page, deaf).click();
  await expect.poll(() => bodies.length).toBe(2);
  await audioRow(page, french).click();
  release();

  await expect(audioRow(page, french)).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, deaf)).toHaveAttribute("aria-checked", "false");
  await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, deaf)).toHaveAccessibleDescription(words["tracks.unavailable"]());
  // Both together, the subtitle alone, then the audio alone, which plays.
  await expect.poll(() => bodies.length).toBe(5);
  expect(bodies[4]).toEqual({ ...bodies[4], audioTrackId: "rooms-fr", subtitleTrackId: undefined });
  expect((await mostChecked(page))).toEqual({ audio: 1, subtitles: 1 });
  await expect(page.getByRole("alert")).toHaveCount(0);
  await stillPlays(page);
});

test("clicking the subtitle row that is showing, while another is on its way with a pick of sound, takes the pick back", async ({ page }) => {
  const bodies = playBodies(page);
  const release = await setUp(page, 1);
  await subtitleRow(page, plain).click();
  await expect(subtitleRow(page, plain)).toHaveAttribute("aria-checked", "true");
  await audioRow(page, french).click();
  await expect.poll(() => bodies.length).toBe(3);
  await subtitleRow(page, deaf).click();
  await expect(subtitleRow(page, deaf)).toHaveAttribute("aria-checked", "true");
  await subtitleRow(page, plain).click();
  await expect(subtitleRow(page, plain)).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, deaf)).toHaveAttribute("aria-checked", "false");
  release();

  await expect(audioRow(page, french)).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, plain)).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => bodies.length).toBe(4);
  expect(bodies[3]).toMatchObject({ audioTrackId: "rooms-fr", subtitleTrackId: "rooms-en-sub" });
  expect((await mostChecked(page))).toEqual({ audio: 1, subtitles: 1 });
  await stillPlays(page);
});
