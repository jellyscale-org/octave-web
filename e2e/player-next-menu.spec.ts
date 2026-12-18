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
  expect(await currentTime(page)).toBeGreaterThanOrEqual(held.time);
  expect(Number(await count(page))).toBeLessThanOrEqual(Number(held.count));

  await expect(page).toHaveURL(nextEpisode, { timeout: 20_000 });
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

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  test("a tap opens the menu above the offer, and a tap on the offer only closes the menu", async ({ page }) => {
    await playNearTheEnd(page, 12);

    await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).tap();
    const menu = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
    await expect(menu).toBeVisible();
    expect(await uncovered(menu)).toBe(true);
    await expect.poll(() => isPaused(page)).toBe(true);

    // The offer lies behind the menu's catcher: a tap on its own top edge, which the menu leaves bare, is a tap outside
    // the menu and presses nothing of the offer's.
    await offer(page).tap({ position: { x: 100, y: 4 }, force: true });
    await expect(menu).toBeHidden();
    await expect(page).toHaveURL(episode);
    await expect.poll(() => isPaused(page)).toBe(false);
  });
});
