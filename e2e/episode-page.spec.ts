import AxeBuilder from "@axe-core/playwright";
import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { sizedLink } from "./pictures.ts";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { moreButton } from "./titleMore.ts";

// The page of one episode, signed in to the local fake of jellyscale. Tidewater's first episode has every fact, its
// second none, and its third a still the server no longer has; The Harbour's second was stopped part-way.
test.use({ storageState: emptyBrowser, viewport: { width: 1440, height: 900 } });

const harbour = "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11";
const showPicture = `/api/stream/v1/pictures/film-1/poster/${createHash("sha256").update("birch").digest("base64url")}`;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const isolated = (name: string) => `\u2068${name}\u2069`;
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
const details = (page: Page, name: string) => page.getByRole("link", { name: `Details, ${name}`, exact: true });
const footnote = (page: Page) => page.getByText(/^Facts and pictures come from /);

async function open(page: Page, route: string) {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${route}`);
}

async function giveTidewaterAPicture(page: Page) {
  await page.route("**/api/v1/titles/show-tidewater", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as object;
    await route.fulfill({ response, json: { ...body, widePicture: { link: showPicture, width: 1280, height: 720, lettering: false } } });
  });
}

test("Details opens an episode's page, which tells of it and lasts through a reload, and Back returns to that episode", async ({ page }) => {
  await open(page, "show-tidewater/season/1");
  await details(page, isolated("Slack Water")).click();
  await expect(page).toHaveURL(/#\/title\/tide-1-1$/);
  await expect(heading(page, isolated("Slack Water"))).toBeFocused();
  await expect(page.getByText("Season 1, episode 1 · 41 min", { exact: true })).toBeVisible();
  await expect(page.getByText(/^\u2068The ferry stops running.* sets in\.\u2069$/)).toBeVisible();
  await expect(page.getByRole("term")).toHaveText(["Directed by", "Cast"]);
  await expect(page.getByRole("definition")).toHaveText([isolated("Ines Falk"), `${isolated("Mara Lind")}, ${isolated("Tomas Reed")}`]);
  await expect(footnote(page)).toBeVisible();
  await expect(page.getByRole("button", { name: /Slack Water.*, Play, 41 minutes, ends at / })).toBeVisible();
  await screenReady(page);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  await page.reload();
  await expect(heading(page, isolated("Slack Water"))).toBeVisible();
  await page.goBack();
  const episode = page.getByRole("link", { name: /^Episode 1, .*Slack Water/ });
  await expect(episode).toBeFocused();

  // The dots' menu leads there too, and Back from it returns to the same episode.
  await page.getByRole("button", { name: /^More for .*Slack Water/ }).click();
  await page.getByRole("menuitem", { name: "Details", exact: true }).click();
  await expect(heading(page, isolated("Slack Water"))).toBeFocused();
  await page.goBack();
  await expect(episode).toBeFocused();

  // Pressing the episode itself still plays it.
  await episode.click();
  await expect(page).toHaveURL(/#\/watch\/tide-1-1$/);
});

test("an episode with few facts shows only those, on its show's picture, and its show's name leads to the show", async ({ page }) => {
  await giveTidewaterAPicture(page);
  await open(page, "tide-1-2");
  await expect(heading(page, isolated("Neap"))).toBeVisible();
  await expect(page.getByText("Season 1, episode 2 · 42 min", { exact: true })).toBeVisible();
  await expect(page.getByRole("term")).toHaveCount(0);
  await expect(footnote(page)).toHaveCount(0);
  const picture = page.locator(".title-card__picture");
  await expect(picture).toHaveAttribute("src", sizedLink(showPicture));

  await page.getByRole("link", { name: isolated("Tidewater"), exact: true }).click();
  await expect(heading(page, "Tidewater")).toBeFocused();

  // A still the server no longer has gives way to the show's picture as well.
  await details(page, isolated("Spring Tide")).click();
  await expect(heading(page, isolated("Spring Tide"))).toBeVisible();
  await expect(picture).toHaveAttribute("src", sizedLink(showPicture));
});

test("an episode stopped part-way resumes from its page, which marks it at once and has the player's Back", async ({ page }) => {
  await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
  await open(page, `${harbour}/season/1`);
  await details(page, isolated("Low Tide")).click();
  const resume = page.getByRole("button", { name: /Low Tide.*, Resume, 41 minutes, 48 seconds left, ends at |Low Tide.*, Resume, 42 minutes left, ends at / });
  await expect(resume).toBeVisible();

  await resume.click();
  await expect(page).toHaveURL(/#\/watch\/harbour-1-2$/);
  await expect(page.locator("video")).toBeAttached();
  await page.getByRole("link", { name: `Back to ${isolated("Low Tide")}`, exact: true }).click();
  await expect(page).toHaveURL(/#\/title\/harbour-1-2$/);
  await expect(heading(page, isolated("Low Tide"))).toBeVisible();

  await moreButton(page).click();
  await expect(page.getByRole("menuitem").first()).toHaveText("Start over");
  await page.getByRole("menuitem", { name: "Mark as watched", exact: true }).click();
  await expect(page.getByRole("button", { name: /Low Tide.*, Play, / })).toBeVisible();
  await moreButton(page).click();
  await expect(page.getByRole("menuitem", { name: "Mark as not watched", exact: true })).toBeVisible();
});

test("on a phone Play comes before the whole description, Back is named for the show, and nothing runs off a 320 px screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page, "show-tidewater/season/1");
  const link = details(page, isolated("Slack Water"));
  expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await link.click();
  await expect(heading(page, isolated("Slack Water"))).toBeFocused();
  const play = await page.getByRole("button", { name: /, Play, / }).boundingBox();
  const description = await page.getByText(/^\u2068The ferry stops running/).boundingBox();
  expect(play && description && play.y + play.height <= description.y).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole("link", { name: "Back to Tidewater", exact: true }).click();
  await expect(page.getByRole("link", { name: /^Episode 1, .*Slack Water/ })).toBeFocused();
});
