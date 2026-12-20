import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale. Reels lists English subtitles of pictures, which are the
// file's default, and French subtitles of text: the title page and the player offer the same rows, and the pictures are
// listed but never chosen, never shown as chosen, and never sent.
test.use({ storageState: emptyBrowser, locale: "en-US" });

const titleReels = `${fakeServerAddress}#/title/film-reels`;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const notSupported = "Not supported";
const english = "English";
const forced = "French (signs and foreign words only)";

const subtitlesPill = (page: Page, value: string) => page.getByRole("button", { name: `${words["heading.subtitles"]()} ${value}`, exact: true });
// The checked row's name ends in its mark.
const off = (page: Page) => page.getByRole("menuitemradio", { name: new RegExp(`^${words["tracks.off"]()}`) });
const pictures = (page: Page) => page.getByRole("menuitemradio", { name: english, exact: true });

function isPlay(request: Request): boolean {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

test("the title page lists subtitles of pictures as not supported, shows Off though the file defaults to them, and Play sends no pick", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleReels);
  await expect(page.getByRole("heading", { level: 1, name: "Reels" })).toBeVisible();

  // The file's default is pictures, so the pill says Off, not English.
  await subtitlesPill(page, words["tracks.off"]()).click();
  await expect(page.getByRole("menuitemradio")).toHaveText([words["tracks.off"](), `${english}${notSupported}`, "French", `${forced}${notSupported}`]);
  await expect(off(page)).toHaveAttribute("aria-checked", "true");
  await expect(pictures(page)).toHaveAttribute("aria-disabled", "true");
  await expect(pictures(page)).toHaveAttribute("aria-checked", "false");
  // The row's name stays the track's; the note describes it.
  await expect(pictures(page)).toHaveAccessibleDescription(notSupported);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  // The arrow keys reach it so it can be read, Enter on it chooses nothing, and the keys go on from where it is.
  await page.keyboard.press("ArrowDown");
  await expect(pictures(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(off(page)).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemradio", { name: "French", exact: true })).toBeFocused();

  // Choosing it with the mouse does nothing either, and the arrow keys go on from it.
  await page.getByRole("menuitemradio", { name: forced, exact: true }).click({ force: true });
  await expect(off(page)).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("menuitemradio", { name: "French", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");

  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^Reels, Play, .*ends at / }).click();
  const body = (await asked).postDataJSON() as Record<string, unknown>;
  expect(body.subtitleTrackId).toBeUndefined();
});

test("a text subtitle chosen on the title page still goes with the Play", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleReels);
  await subtitlesPill(page, words["tracks.off"]()).click();
  await page.getByRole("menuitemradio", { name: "French", exact: true }).click();
  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^Reels, Play, .*ends at / }).click();
  expect(((await asked).postDataJSON() as { subtitleTrackId?: string }).subtitleTrackId).toBe("reels-french");
});

test("the player lists the same rows and How it plays says why the pictures aren't shown, with Subtitles still Off", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/film-reels`);
  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  const column = page.getByRole("group", { name: words["heading.subtitles"]() });
  await expect(column.getByRole("menuitemradio", { name: english, exact: true })).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Escape");

  await showTheBand(page);
  await page.getByRole("button", { name: words["action.howItPlays"]() }).click();
  const panel = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
  const subtitles = panel.getByRole("row", { name: new RegExp(`^${words["heading.subtitles"]()}`) });
  await expect(subtitles.getByRole("cell").last()).toContainText(words["tracks.off"]());
  // Each picture track has a line of its own, by its own label.
  await expect(subtitles.locator(".player-how__why")).toHaveText([
    words["info.picturesNotShown"]({ name: english }),
    words["info.picturesNotShown"]({ name: forced }),
  ]);
});
