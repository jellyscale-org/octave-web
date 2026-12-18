import { expect, test, type Locator, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { appAddress } from "./servers.ts";

const episode = `${appAddress}#/watch/saltmarsh-radio?season=2&episode=4`;
const nextEpisode = `${appAddress}#/watch/saltmarsh-radio@2.5`;
// The player gives up on playback that makes no progress for this long, so a test waits no longer than that.
const appPatienceMs = 15_000;

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const isPaused = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.paused);
const offer = (page: Page) => page.getByRole("group", { name: words["action.nextEpisode"]() });
const count = (page: Page) => offer(page).locator(".player-next__count").textContent();

const menus = [
  { button: words["action.subtitlesAndAudio"](), heading: words["heading.subtitlesAndAudio"]() },
  { button: words["action.howItPlays"](), heading: words["heading.howItPlays"]() },
];

async function playNearTheEnd(page: Page, secondsLeft: number) {
  await page.goto(episode);
  await filmOpened(page);
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState), { timeout: appPatienceMs }).toBeGreaterThan(0);
  if (await isPaused(page)) await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  await expect.poll(() => currentTime(page), { timeout: appPatienceMs }).toBeGreaterThan(0.5);
  await showTheBand(page);
  const timeline = page.getByRole("slider", { name: words["player.timeline"]() });
  const length = Number(await timeline.getAttribute("max"));
  await timeline.fill(String(length - secondsLeft));
  await expect(offer(page)).toBeVisible();
}

// Every point of the menu, away from its rounded corners, lands on the menu or something in it: nothing covers it.
function uncovered(menu: Locator) {
  return menu.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const fractions = [0.1, 0.5, 0.9];
    return fractions.every((across) => fractions.every((down) => {
      const hit = document.elementFromPoint(box.left + box.width * across, box.top + box.height * down);
      return hit !== null && element.contains(hit);
    }));
  });
}

for (const size of [{ width: 1280, height: 720 }, { width: 844, height: 390 }]) {
  for (const { button, heading } of menus) {
    test(`at ${size.width}×${size.height} the ${heading} menu sits above the next episode offer`, async ({ page }) => {
      await page.setViewportSize(size);
      await playNearTheEnd(page, 15);

      await page.getByRole("button", { name: button }).click();
      const menu = page.getByRole("dialog", { name: heading });
      await expect(menu).toBeVisible();
      expect(await uncovered(menu)).toBe(true);
    });
  }
}

test("with a menu open the countdown holds, the episode waits, and both go on from where they stopped when it closes", async ({ page }) => {
  test.setTimeout(60_000);
  await playNearTheEnd(page, 6);

  // The keyboard opens the menu and closes it.
  const opener = page.getByRole("button", { name: words["action.subtitlesAndAudio"]() });
  await opener.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
  await expect(menu).toBeVisible();
  await expect.poll(() => isPaused(page)).toBe(true);

  // Held well past the end the episode would have reached: nothing moves and the next episode does not start.
  const held = { count: await count(page), time: await currentTime(page) };
  await page.waitForTimeout(8000);
  expect(await count(page)).toBe(held.count);
  expect(await currentTime(page)).toBe(held.time);
  await expect(page).toHaveURL(episode);
  await expect(menu).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(opener).toBeFocused();
  await expect.poll(() => isPaused(page)).toBe(false);
  // It goes on from where it stopped: a moment on, not back at the start and not already at the end.
  const resumed = { count: Number(await count(page)), time: await currentTime(page) };
  expect(resumed.time).toBeGreaterThanOrEqual(held.time);
  expect(resumed.time).toBeLessThan(held.time + 1.5);
  expect(resumed.count).toBeLessThanOrEqual(Number(held.count));
  expect(resumed.count).toBeGreaterThanOrEqual(Number(held.count) - 1);

  await expect(page).toHaveURL(nextEpisode, { timeout: 20_000 });
});

test("nothing the viewer or the page does under the open menu runs the episode on to the next", async ({ page }) => {
  test.setTimeout(60_000);
  await playNearTheEnd(page, 6);

  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  const menu = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
  await expect(menu.locator(":focus")).toHaveCount(1);
  await expect.poll(() => isPaused(page)).toBe(true);
  const held = await currentTime(page);

  // The transport's keys with the keyboard in the menu, a pick of another sound, and the page itself playing the picture
  // (as the system's media controls or a new source would).
  for (const key of ["k", " ", "l", "ArrowRight"]) await page.keyboard.press(key);
  await menu.getByRole("menuitemradio", { name: "French" }).last().click();
  await video(page).evaluate((element: HTMLVideoElement) => element.play().catch(() => undefined));

  await page.waitForTimeout(8000);
  expect(await isPaused(page)).toBe(true);
  // A play the page makes may run a frame or two before the hold stops it again; no more.
  expect(await currentTime(page)).toBeLessThan(held + 0.5);
  await expect(page).toHaveURL(episode);
  await expect(menu).toBeVisible();
});

test("a menu opened before the offer holds the picture once the offer shows, and goes on when it closes", async ({ page }) => {
  test.setTimeout(60_000);
  // The offer opens at 20 s left; the menu is opened at 23.
  await page.goto(episode);
  await filmOpened(page);
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState), { timeout: appPatienceMs }).toBeGreaterThan(0);
  if (await isPaused(page)) await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  await expect.poll(() => currentTime(page), { timeout: appPatienceMs }).toBeGreaterThan(0.5);
  await showTheBand(page);
  const timeline = page.getByRole("slider", { name: words["player.timeline"]() });
  await timeline.fill(String(Number(await timeline.getAttribute("max")) - 23));
  await expect(offer(page)).toBeHidden();

  await page.getByRole("button", { name: words["action.howItPlays"]() }).click();
  const menu = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
  await expect(menu).toBeVisible();

  // The offer shows behind the menu and the picture stops with it, ten seconds from the end.
  await expect(offer(page)).toBeVisible({ timeout: 10_000 });
  await expect.poll(() => isPaused(page)).toBe(true);
  expect(await uncovered(menu)).toBe(true);
  await page.waitForTimeout(12_000);
  await expect(page).toHaveURL(episode);
  await expect(menu).toBeVisible();

  await page.keyboard.press("Escape");
  await expect.poll(() => isPaused(page)).toBe(false);
  await expect(page).toHaveURL(nextEpisode, { timeout: 25_000 });
});

test("a viewer who paused keeps the pause when the menu closes", async ({ page }) => {
  await playNearTheEnd(page, 12);
  await page.getByRole("button", { name: words["action.pause"](), exact: true }).click();
  await expect.poll(() => isPaused(page)).toBe(true);

  await page.getByRole("button", { name: words["action.howItPlays"]() }).click();
  const menu = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();

  await page.waitForTimeout(1000);
  expect(await isPaused(page)).toBe(true);
});

const closings = [
  { route: "a click outside the menu", size: { width: 1280, height: 720 }, close: (page: Page) => page.mouse.click(300, 200) },
  { route: "the sheet's Close", size: { width: 390, height: 844 }, close: (page: Page) => page.getByRole("button", { name: words["action.close"]() }).click() },
];

for (const { route, size, close } of closings) {
  test(`the picture goes on when the menu is closed by ${route}`, async ({ page }) => {
    await page.setViewportSize(size);
    await playNearTheEnd(page, 12);
    await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
    const menu = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
    await expect(menu).toBeVisible();
    await expect.poll(() => isPaused(page)).toBe(true);

    await close(page);
    await expect(menu).toBeHidden();
    await expect.poll(() => isPaused(page)).toBe(false);
  });
}

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  test("a tap opens the menu above the offer, and a tap on the offer only closes the menu", async ({ page }) => {
    await playNearTheEnd(page, 12);

    await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).tap();
    const menu = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
    await expect(menu).toBeVisible();
    expect(await uncovered(menu)).toBe(true);
    await expect.poll(() => isPaused(page)).toBe(true);

    // The offer lies behind the menu's catcher: a tap on the strip of it that the menu leaves bare is a tap outside the
    // menu and presses nothing of the offer's.
    const card = await offer(page).boundingBox();
    const box = await menu.boundingBox();
    if (!card || !box) throw new Error("the offer and the menu are both showing");
    expect(box.y - card.y).toBeGreaterThan(4);
    await page.touchscreen.tap(card.x + card.width / 2, (card.y + box.y) / 2);
    await expect(menu).toBeHidden();
    await expect(page).toHaveURL(episode);
    await expect.poll(() => isPaused(page)).toBe(false);
  });
});
