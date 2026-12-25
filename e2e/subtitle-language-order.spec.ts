import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale. Tongues lists subtitles in Albanian, Arabic, English,
// English for deaf and hard of hearing, English that is forced and for deaf and hard of hearing, and French; an English
// interface puts the three English tracks first.
test.use({ storageState: emptyBrowser, locale: "en-US" });

const languages = "film-languages";
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const ordered = [
  "Off",
  "English",
  "English · Deaf & hard of hearing",
  "English · Signs & foreign, deaf & hard of hearing",
  "Albanian",
  "Arabic",
  "French",
];

async function expectNoSeriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
}

test("an English interface puts English first in the title page's Subtitles pill, with Off first", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${languages}`);
  await expect(page.getByRole("heading", { level: 1, name: "Tongues" })).toBeVisible();
  // The film's own sound is English, so Play would show its English signs, and the pill names them.
  await page.getByRole("button", { name: "Subtitles English · Signs & foreign, deaf & hard of hearing", exact: true }).click();
  await expect(page.getByRole("menuitemradio")).toHaveText(ordered);
  await expectNoSeriousViolations(page);
});

test("an English interface puts English first in the player's Subtitles panel, with Off first", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/${languages}`);
  await filmOpened(page);
  const video = page.locator("video");
  if (await video.evaluate((element: HTMLVideoElement) => element.paused)) {
    await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  }
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime), { timeout: 15_000 }).toBeGreaterThan(0.5);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  const column = page.getByRole("group", { name: words["heading.subtitles"]() });
  await expect(column.getByRole("menuitemradio")).toHaveText(ordered);
  await expectNoSeriousViolations(page);
});
