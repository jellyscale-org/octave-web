// The next episode's offer on a phone: it has no box, stands at the foot in the bar's place, and the bar comes and goes
// over the picture beside it.
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { untrusted } from "../src/data/untrusted.ts";
import { words } from "../src/words.ts";
import { captionBox } from "./captionBoxes.ts";
import { fadesEnded, filmOpened } from "./ready.ts";
import { appAddress } from "./servers.ts";

const episode = `${appAddress}#/watch/saltmarsh-radio?season=2&episode=4`;
const nextEpisode = `${appAddress}#/watch/saltmarsh-radio@2.5`;
const upright = { width: 390, height: 844 };
const sideways = { width: 844, height: 390 };
const smallestTarget = 48;
// Longer than the 5 s the bar waits before it hides.
const pastHidingMs = 6_000;

test.use({ hasTouch: true });
test.skip(({ browserName }) => browserName === "firefox", "Firefox switches no pointer media query for a touch screen, so it is never a phone");

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const offer = (page: Page) => page.getByRole("group", { name: words["action.nextEpisode"]() });
const playNow = (page: Page) => offer(page).getByRole("button", { name: words["action.playNow"]() });
const watchCredits = (page: Page) => offer(page).getByRole("button", { name: words["action.watchCredits"]() });
const pause = (page: Page) => page.getByRole("button", { name: words["action.pause"](), exact: true });
const barIs = (page: Page, state: "shown" | "hidden") => expect(page.locator(".player")).toHaveAttribute("data-band", state);

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error("Nothing to measure");
  return found;
}

// The offer opens with the bar hidden. The film then runs at a tenth of its pace, so its end never comes mid-test.
async function openOffer(page: Page, size: { width: number; height: number }, secondsLeft = 18) {
  await page.setViewportSize(size);
  await page.goto(episode);
  await filmOpened(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0.5);
  await video(page).evaluate((element: HTMLVideoElement, left) => {
    element.playbackRate = 0.1;
    element.currentTime = element.duration - left;
  }, secondsLeft);
  await expect(offer(page)).toBeVisible();
}

test("upright the offer stands under the picture, steps aside for the bar and comes back, and Watch the credits ends it", async ({ page }) => {
  await page.clock.install();
  await openOffer(page, upright);
  await barIs(page, "hidden");
  await expect(offer(page)).toContainText(words["format.episodeLong"]({ season: 2, episode: 5, title: untrusted("The Listener") ?? "" }));
  await expect(offer(page)).toContainText(words["player.nextIn"]({ seconds: 10 }));
  await fadesEnded(page);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  const pictureFoot = await video(page).evaluate((element: HTMLVideoElement) =>
    (element.clientHeight + (element.clientWidth * element.videoHeight) / element.videoWidth) / 2);
  const [line, credits, play] = [await box(offer(page)), await box(watchCredits(page)), await box(playNow(page))];
  expect(line.y).toBeGreaterThanOrEqual(pictureFoot);
  for (const target of [credits, play]) expect(target.height).toBeGreaterThanOrEqual(smallestTarget);
  // Side by side at equal widths, Play now nearer the thumb.
  expect(play.y).toBe(credits.y);
  expect(play.width).toBeCloseTo(credits.width, 0);
  expect(play.x).toBeGreaterThan(credits.x + credits.width);

  // A tap on the picture brings the bar in the offer's place; once the bar hides itself the offer is back.
  const readOut = page.getByRole("status").filter({ hasText: words["player.nextIn"]({ seconds: 10 }) });
  await expect(readOut).toHaveCount(1);
  await readOut.evaluate((element) => {
    element.dataset.read = "";
  });
  await page.touchscreen.tap(upright.width / 2, upright.height / 2);
  await barIs(page, "shown");
  await expect(offer(page)).toBeHidden();
  await page.clock.runFor(pastHidingMs);
  await barIs(page, "hidden");
  await expect(offer(page)).toBeVisible();
  // The same words stand where they were read out, so coming back says nothing again.
  await expect(readOut).toHaveAttribute("data-read", "");

  await watchCredits(page).tap();
  await expect(offer(page)).toBeHidden();
  await barIs(page, "hidden");
  await expect(page).toHaveURL(episode);
});

test("sideways the offer is one line at the foot under the subtitles, its taps are its own, and the picture beside it still takes them", async ({ page }) => {
  await openOffer(page, sideways);
  await page.keyboard.press("c");
  await page.touchscreen.tap(sideways.width / 2, 150);
  await barIs(page, "hidden");
  await expect(offer(page)).toBeVisible();
  // The bar's controls take taps until they have faded.
  await fadesEnded(page);

  const [line, credits, play] = [await box(offer(page)), await box(watchCredits(page)), await box(playNow(page))];
  expect(line.height).toBeLessThan(sideways.height / 4);
  expect(line.y + line.height).toBeCloseTo(sideways.height, 0);
  for (const target of [credits, play]) expect(target.height).toBeGreaterThanOrEqual(smallestTarget);
  expect(play.y).toBe(credits.y);
  await expect.poll(async () => (await captionBox(page))?.bottom ?? Number.POSITIVE_INFINITY).toBeLessThanOrEqual(line.y);

  // Two taps on the offer's words, over the picture's left third, neither skip nor bring the bar.
  const from = await currentTime(page);
  const wordsAt = [sideways.width / 5, credits.y + credits.height / 2] as const;
  await page.touchscreen.tap(...wordsAt);
  await page.touchscreen.tap(...wordsAt);
  await expect(page.locator(".skip-arrow")).toHaveCount(0);
  expect(await currentTime(page)).toBeGreaterThanOrEqual(from);

  // Just above it the same two taps skip back, and the offer stays.
  const pictureAt = [sideways.width / 5, line.y - 20] as const;
  await page.touchscreen.tap(...pictureAt);
  await page.touchscreen.tap(...pictureAt);
  await expect(page.locator(".skip-arrow")).toHaveAttribute("data-side", "back");
  await expect.poll(() => currentTime(page)).toBeLessThan(from - 8);
  await barIs(page, "hidden");

  await video(page).evaluate((element: HTMLVideoElement) => {
    element.currentTime = element.duration - 15;
  });
  await playNow(page).tap();
  await expect(page).toHaveURL(nextEpisode);
});

test("with a keyboard on a phone, Tab keeps to the offer's two buttons and Escape leaves the keyboard on the bar", async ({ page }) => {
  await openOffer(page, upright);
  await expect(playNow(page)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(watchCredits(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(playNow(page)).toBeFocused();

  // Any other key brings the bar, with the keyboard on it.
  await page.keyboard.press("ArrowUp");
  await barIs(page, "shown");
  await expect(offer(page)).toBeHidden();
  await expect(pause(page)).toBeFocused();

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.touchscreen.tap(upright.width / 2, upright.height / 2);
  await expect(playNow(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(offer(page)).toBeHidden();
  await expect(pause(page)).toBeFocused();
  await expect(page).toHaveURL(episode);
});
