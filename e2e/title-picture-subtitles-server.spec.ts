import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { openList } from "./titleMore.ts";

// A release build signed in to the local fake of jellyscale. Reels lists English subtitles of pictures, which are the
// file's default, French subtitles of pictures that are forced, and French subtitles of text.
test.use({ storageState: emptyBrowser, locale: "en-US" });

const titleReels = `${fakeServerAddress}#/title/film-reels`;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const english = "English";
const off = words["tracks.off"]();
const forced = "French · Signs & foreign";

const openSubtitles = (page: Page, value: string) => openList(page, `${words["heading.subtitles"]()} ${value}`);
const choice = (page: Page, name: string) => page.getByRole("menuitemradio", { name, exact: true });

function isPlay(request: Request): boolean {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

test("the title page offers subtitles of pictures like any other, described for a screen reader, and Play sends the pick", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleReels);
  await expect(page.getByRole("heading", { level: 1, name: "Reels" })).toBeVisible();

  await openSubtitles(page, off);
  await expect(page.getByRole("menuitemradio")).toHaveText([words["tracks.off"](), english, "French", forced]);
  // The profile wants no subtitles, so Off is checked whatever the file marks.
  await expect(page.getByRole("menuitemradio", { name: new RegExp(`^${off}`) })).toHaveAttribute("aria-checked", "true");
  for (const row of [choice(page, english), choice(page, forced)]) {
    await expect(row).not.toHaveAttribute("aria-disabled", "true");
    await expect(row).toHaveAccessibleDescription(words["tracks.subtitlesAsPictures"]());
  }
  await expect(choice(page, "French")).toHaveAccessibleDescription("");
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  await choice(page, forced).click();
  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^Reels, Play, Ends at / }).click();
  expect(((await asked).postDataJSON() as { subtitleTrackId?: string }).subtitleTrackId).toBe("reels-forced-pictures");
});

test("a text subtitle chosen on the title page still goes with the Play", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleReels);
  await openSubtitles(page, off);
  await page.getByRole("menuitemradio", { name: "French", exact: true }).click();
  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^Reels, Play, Ends at / }).click();
  expect(((await asked).postDataJSON() as { subtitleTrackId?: string }).subtitleTrackId).toBe("reels-french");
});

test("the player lists the same rows and How it plays says nothing against the pictures", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/film-reels`);
  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  const column = page.getByRole("group", { name: words["heading.subtitles"]() });
  await expect(column.getByRole("menuitemradio", { name: english, exact: true })).not.toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");

  await showTheBand(page);
  await page.getByRole("button", { name: words["action.howItPlays"]() }).click();
  const panel = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
  const subtitles = panel.getByRole("row", { name: new RegExp(`^${words["heading.subtitles"]()}`) });
  await expect(subtitles.getByRole("cell").last()).toContainText(words["tracks.off"]());
  await expect(subtitles.locator(".player-how__why")).toHaveCount(0);
});

test("How it plays names the picture subtitles this browser can’t show, or counts them where the names run long", async ({ page }) => {
  await seedSignIn(page, page.request);
  const panel = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
  const open = async (film: string, textSize = "100%") => {
    await page.goto(`${fakeServerAddress}#/watch/${film}`);
    await filmOpened(page);
    // A larger text size, as a viewer may set; the release build allows no injected style sheet.
    await page.evaluate((size) => { document.documentElement.style.fontSize = size; }, textSize);
    await showTheBand(page);
    await page.getByRole("button", { name: words["action.howItPlays"]() }).click();
  };
  await open("film-atlases");
  await expect(panel).toContainText(words["info.pictureSubtitlesSentence"]({ names: "French, German and Japanese" }));
  // In a narrow window with large text the three long names would take more than two lines.
  await page.setViewportSize({ width: 320, height: 700 });
  await open("film-highlands", "200%");
  await expect(panel).toContainText(words["info.pictureSubtitlesCounted"]({ count: "3" }));
  await expect(panel).not.toContainText("Western Frisian");
});
