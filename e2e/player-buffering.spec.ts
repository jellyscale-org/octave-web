import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { appAddress } from "./servers.ts";
import { filmOpened } from "./ready.ts";

// The player waiting for its stream: a held segment keeps it waiting until the test lets it go.
const stream = `${appAddress}#/watch/saltmarsh-radio`;
const heldSegment = "**/films/hls/video/seg3.m4s";
const loading = words["player.loading"]();

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const loader = (page: Page) => page.locator(".loader");
const said = (page: Page) => page.getByRole("status").filter({ hasText: loading });
// Whether the O's lights are turning now, as the browser runs them.
const turning = (page: Page) =>
  page.locator(".loader__turn").evaluate((lights) => lights.getAnimations().some((animation) => animation.playState === "running"));

async function holdSegment(page: Page, segment = heldSegment): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(segment, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

// Where the browser will not start a film with sound, the player waits on Play.
async function startPlaying(page: Page) {
  const play = page.getByRole("button", { name: words["action.play"](), exact: true });
  await filmOpened(page);
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThan(0);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await play.click();
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0.5);
}

for (const motion of ["no-preference", "reduce"] as const) {
  test(`waiting for the stream shows the O with its lights turning, said once, with the bar hidden (motion: ${motion})`, async ({ page }) => {
    test.setTimeout(45_000);
    await page.emulateMedia({ reducedMotion: motion });
    const release = await holdSegment(page);
    await page.goto(stream);
    await startPlaying(page);
    // The pointer rests on the timeline, as after a seek: the wait hides the bar all the same.
    const size = page.viewportSize() ?? { width: 1280, height: 720 };
    await page.mouse.move(size.width / 2, size.height / 3);
    await page.getByRole("slider", { name: words["player.timeline"]() }).hover();

    await expect(loader(page)).toBeVisible({ timeout: 20_000 });
    // They are the only sign the picture is coming, so they turn even with reduced motion.
    expect(await turning(page)).toBe(true);
    await expect(said(page)).toHaveCount(1);
    await expect(page.locator(".player__controls")).toBeHidden();
    await expect(page.getByRole("button", { name: words["action.pause"](), exact: true })).toBeHidden();

    // Any movement brings the bar back, so the viewer can always leave.
    await page.mouse.move(size.width / 2 + 40, size.height / 3 + 40);
    await expect(page.locator(".player-top").getByRole("link")).toBeVisible();

    release();
    await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(said(page)).toHaveCount(0);
    await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(7);
  });
}

// Each wait is its own: together they run past the bound the player gives one wait, yet each shows only the O, said as
// "Loading", with no bar, no message and no alert, and the film plays on after each. Both come before the next
// episode's offer, which brings the bar at 10 s into this short film.
test("waiting again and again shows only the O each time, and never a message", async ({ page }) => {
  test.setTimeout(60_000);
  const releaseFirst = await holdSegment(page, "**/films/hls/video/seg2.m4s");
  const releaseSecond = await holdSegment(page, "**/films/hls/video/seg4.m4s");
  await page.goto(stream);
  await startPlaying(page);
  for (const [release, after] of [[releaseFirst, 6.5], [releaseSecond, 10.5]] as const) {
    await expect(loader(page)).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(9_000);
    await expect(loader(page)).toBeVisible();
    await expect(said(page)).toHaveCount(1);
    await expect(page.locator(".player__controls")).toBeHidden();
    await expect(page.getByRole("alert")).toHaveCount(0);

    release();
    await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(said(page)).toHaveCount(0);
    await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(after);
  }
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a control the keyboard is on keeps focus and the bar while the stream waits, and works after", async ({ page }) => {
  test.setTimeout(45_000);
  const release = await holdSegment(page);
  await page.goto(stream);
  await startPlaying(page);
  const pause = page.getByRole("button", { name: words["action.pause"](), exact: true });
  // The bar hides by itself after a few seconds; movement over the picture brings it back to be reached.
  const size = page.viewportSize() ?? { width: 1280, height: 720 };
  await page.mouse.move(size.width / 2, size.height / 3);
  await expect(pause).toBeVisible();
  await pause.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(pause).toBeFocused();

  await expect(loader(page)).toBeVisible({ timeout: 20_000 });
  await expect(pause).toBeFocused();
  await expect(pause).toBeVisible();

  release();
  await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(pause).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: words["action.play"](), exact: true })).toBeFocused();
});

// The second size is a phone held sideways, where the controls take two thin bands.
for (const size of [{ width: 1280, height: 720 }, { width: 844, height: 390 }]) {
  test(`at ${size.width}×${size.height} Tab during the wait shows the bar with the O still turning and enters it, so the viewer can pause or go back`, async ({ page }) => {
    test.setTimeout(45_000);
    await page.setViewportSize(size);
    const release = await holdSegment(page);
    await page.goto(stream);
    await startPlaying(page);
    await page.mouse.move(size.width / 2, size.height / 3);
    await expect(loader(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".player__controls")).toBeHidden();

    await page.keyboard.press("Tab");
    const back = page.locator(".player-top").getByRole("link");
    await expect(back).toBeFocused();
    await expect(back).toBeVisible();
    await expect(loader(page)).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("slider", { name: words["player.timeline"]() })).toBeFocused();

    release();
    await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
  });
}

// Where the O, the bands and the title are drawn on the page.
async function places(page: Page) {
  const box = async (selector: string) => {
    const found = await page.locator(selector).boundingBox();
    if (!found) throw new Error(`Nothing to measure for ${selector}`);
    return { top: found.y, bottom: found.y + found.height, height: found.height };
  };
  return { mark: await box(".loader__o"), top: await box(".player-top"), title: await box(".player-top h1"), foot: await box(".player-panel") };
}

// The least size the O keeps under 320 px tall, and how far it stands from the bands, both within a rounding.
const leastMark = 40 - 0.5;
const clear = 8 - 0.5;

// A phone held sideways at 200% zoom, on its touch screen, where the row of buttons is the phone's: no Mute or volume.
test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });
  test.skip(({ browserName }) => browserName === "firefox", "Firefox switches no pointer media query for a touch screen, so its row keeps the mouse's Mute and volume");

  // A phone held sideways at 200% zoom: the O stands centered in the clear middle between the bands, 8 px or more
  // from each, shrunk to fit, and stays put as the bands show and hide.
  test("at 422×195 the O stands between the bands, and stays put as they show and hide", async ({ page }) => {
    test.setTimeout(45_000);
    const size = { width: 422, height: 195 };
    await page.setViewportSize(size);
    const release = await holdSegment(page);
    await page.goto(stream);
    await startPlaying(page);
    await page.mouse.move(size.width / 2, size.height / 3);
    await expect(loader(page)).toBeVisible({ timeout: 20_000 });
    await expect(page.locator(".player__controls")).toBeHidden();
    const hidden = await places(page);

    await page.keyboard.press("Tab");
    await expect(page.locator(".player-top").getByRole("link")).toBeFocused();
    const shown = await places(page);
    expect(shown.mark).toEqual(hidden.mark);
    expect(shown.mark.height).toBeGreaterThanOrEqual(leastMark);
    expect(shown.mark.top).toBeGreaterThanOrEqual(shown.top.bottom + clear);
    expect(shown.mark.bottom).toBeLessThanOrEqual(shown.foot.top - clear);
    expect(Math.abs((shown.mark.top + shown.mark.bottom) / 2 - (shown.top.bottom + shown.foot.top) / 2)).toBeLessThan(1);

    release();
    await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
  });

  // Too short for even the least O between the bands: the episode line gives way while the O shows, and the
  // O takes its place below the title; the title, Back and the buttons stay.
  test("at 422×170 the episode line gives way to the O while it shows, and the title, Back and buttons stay", async ({ page }) => {
    test.setTimeout(45_000);
    const size = { width: 422, height: 170 };
    await page.setViewportSize(size);
    const release = await holdSegment(page);
    await page.goto(stream);
    await startPlaying(page);
    await page.mouse.move(size.width / 2, size.height / 3);
    await expect(loader(page)).toBeVisible({ timeout: 20_000 });

    await page.keyboard.press("Tab");
    const episode = page.locator(".player-top .player-panel__episode");
    await expect(episode).toBeHidden();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator(".player-top").getByRole("link")).toBeVisible();
    await expect(page.getByRole("button", { name: words["action.pause"](), exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: words["action.subtitlesAndAudio"]() })).toBeVisible();
    const shown = await places(page);
    expect(shown.mark.height).toBeGreaterThanOrEqual(leastMark);
    expect(shown.mark.top).toBeGreaterThanOrEqual(shown.title.bottom + clear);
    expect(shown.mark.bottom).toBeLessThanOrEqual(shown.foot.top - clear);

    release();
    await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(episode).toBeVisible();
  });
});
