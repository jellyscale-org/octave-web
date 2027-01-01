import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { isolate } from "../src/data/untrusted.ts";
import { words } from "../src/words.ts";
import { fadesEnded, filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { moreButton } from "./titleMore.ts";

// A release build signed in to the local fake of jellyscale. "12 Rooms" has a 4K and a 1080p version.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const upTo = (lines: string) => words["limit.upTo"]({ size: words["limit.size"]({ lines }) });

interface PlayBody {
  maxPicture?: { width: number; height: number };
  maxBitrate?: number;
  versionId?: string;
  startMs?: number;
}

async function expectNoSeriousFinding(page: Page) {
  await fadesEnded(page);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
}

function playsSent(page: Page): PlayBody[] {
  const bodies: PlayBody[] = [];
  page.on("request", (request: Request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks") bodies.push(request.postDataJSON() as PlayBody);
  });
  return bodies;
}

async function setLimit(page: Page, lines: string) {
  await page.goto(`${fakeServerAddress}#/settings`);
  await page.getByRole("button", { name: new RegExp(`^${words["limit.name"]()}`) }).click();
  await page.getByRole("menuitemradio", { name: upTo(lines) }).click();
}

async function openFilm(page: Page) {
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  return page.getByRole("button", { name: new RegExp(`^12 Rooms, ${words["action.play"]()}`) });
}

test("a limit set in Settings stays, holds every Play, and can be changed while the film plays", async ({ page }) => {
  const sent = playsSent(page);
  await seedSignIn(page, page.request);
  await setLimit(page, "720");
  await expectNoSeriousFinding(page);
  await page.reload();
  await expect(page.getByRole("button", { name: new RegExp(`^${words["limit.name"]()}`) })).toContainText(upTo("720"));

  const play = await openFilm(page);
  await expect(play).toContainText(upTo("720"));
  await play.click();
  await filmOpened(page);
  expect(sent.at(-1)?.maxPicture).toEqual({ width: 1280, height: 720 });
  expect(sent.at(-1)?.maxBitrate).toBeUndefined();
  expect(sent.at(-1)?.versionId).toBeUndefined();

  await expect.poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(1);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.howItPlays"]() }).click();
  const panel = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
  const row = panel.getByRole("button", { name: new RegExp(`^${words["limit.name"]()}`) });
  await expect(row).toContainText(upTo("720"));
  await row.press("Enter");
  await expect(page.getByText(words["limit.kept"]())).toBeVisible();
  // Escape closes the choices alone.
  await page.keyboard.press("Escape");
  await expect(panel).toBeVisible();
  await expect(row).toBeFocused();

  await row.press("Enter");
  // One line a choice: no speed beneath it.
  await expect(page.getByRole("menuitemradio")).toHaveText([words["limit.best"](), ...["1080", "720", "540", "360", "240"].map(upTo)]);
  await expectNoSeriousFinding(page);
  // The answer is held, so the film is still starting again while the panel is looked at.
  let answer = () => {};
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route("**/api/v1/playbacks", async (route) => {
    await held;
    await route.continue();
  });
  const summary = panel.locator(".player-how__summary");
  const here = panel.locator(".player-how__value").first();
  await expect(here).toBeVisible();
  const height = (await panel.boundingBox())?.height;
  await page.getByRole("menuitemradio", { name: upTo("360") }).click();
  await expect(row).toContainText(upTo("360"));
  await expect(row).toBeFocused();
  await expect(here).toBeHidden();
  await expect(summary).toBeHidden();
  await expect(panel.getByRole("columnheader", { name: words["info.theFilm"]() })).toBeVisible();
  await expect(page.locator(".loader")).toBeVisible();
  expect((await panel.boundingBox())?.height).toBe(height);
  answer();
  await expect(here).toBeVisible();
  await expect(row).toBeFocused();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]?.maxPicture).toEqual({ width: 640, height: 360 });
  expect(sent[1]?.startMs).toBeGreaterThan(0);
});

const inMore = (page: Page) => page.getByRole("menuitem", { name: new RegExp(`^${words["limit.name"]()}, .*, every film and show$`) });

async function chooseInMore(page: Page, name: string) {
  await moreButton(page).click();
  await inMore(page).click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(moreButton(page)).toBeFocused();
}

test("a size chosen in a film's More applies at once, to the next Play and in Settings", async ({ page }) => {
  const sent = playsSent(page);
  await seedSignIn(page, page.request);
  const play = await openFilm(page);
  await moreButton(page).press("Enter");
  await expect(page.getByRole("menuitem").last()).toHaveAccessibleName(`${words["limit.name"]()}, ${words["limit.best"]()}, every film and show`);
  await expect(page.getByText("Every film and show", { exact: true })).toBeVisible();
  await expectNoSeriousFinding(page);
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");

  await expect(page.getByRole("menu", { name: words["limit.name"]() })).toHaveAccessibleDescription("Kept on this device for every film and show.");
  const choices = page.getByRole("menuitemradio");
  await expect(choices).toHaveText([words["limit.best"](), ...["1080", "720", "540", "360", "240"].map(upTo)]);
  await expect(choices.first()).toBeChecked();
  await expect(choices.first()).toBeFocused();
  await expectNoSeriousFinding(page);
  await page.keyboard.press("Escape");
  await expect(inMore(page)).toBeFocused();

  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(moreButton(page)).toBeFocused();
  await expect(play).toHaveAccessibleName(new RegExp(`^12 Rooms, ${words["action.play"]()}, ${upTo("720")}`));
  await chooseInMore(page, words["limit.best"]());
  await expect(play).not.toContainText("Up to");
  await chooseInMore(page, upTo("360"));

  await page.goto(`${fakeServerAddress}#/settings`);
  await expect(page.getByRole("button", { name: new RegExp(`^${words["limit.name"]()}`) })).toContainText(upTo("360"));
  await (await openFilm(page)).click();
  await filmOpened(page);
  expect(sent.at(-1)?.maxPicture).toEqual({ width: 640, height: 360 });
});

test("a size the browser can't keep is refused in More in the words Settings uses, and Play is as it was", async ({ page }) => {
  await seedSignIn(page, page.request);
  const play = await openFilm(page);
  await moreButton(page).click();
  await inMore(page).click();
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("Storage is full", "QuotaExceededError"); };
  });
  await page.getByRole("menuitemradio", { name: upTo("720") }).click();
  await expect(page.getByRole("alert")).toHaveText(`${words["reason.octave.octave-failed.title"]()} ${words["reason.octave.octave-failed.body"]()}`);
  await expect(page.getByRole("menuitemradio", { name: words["limit.best"]() })).toBeChecked();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(moreButton(page)).toBeFocused();
  await expect(play).not.toContainText("Up to");
});

test("in a narrow window the choices are a list in the facts' place", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedSignIn(page, page.request);
  const sent = playsSent(page);
  await (await openFilm(page)).click();
  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.howItPlays"]() }).click();
  const sheet = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
  const row = sheet.getByRole("button", { name: new RegExp(`^${words["limit.name"]()}`) });
  await row.click();
  await expect(sheet.getByRole("term")).toHaveCount(0);
  await expect(sheet.getByRole("menuitemradio", { name: new RegExp(`^${words["limit.best"]()}`) })).toBeFocused();
  await expectNoSeriousFinding(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(row).toBeFocused();
  await expect(row).toContainText(upTo("1080"));
  await expect.poll(() => sent.at(-1)?.maxPicture).toEqual({ width: 1920, height: 1080 });
});

test("a limit that can't be met is said, and the film can play without it this once", async ({ page }) => {
  const sent = playsSent(page);
  await page.context().addCookies([{ name: "fake-limit", value: "cannot", url: fakeServerAddress }]);
  await seedSignIn(page, page.request);
  await setLimit(page, "720");
  await (await openFilm(page)).click();
  await expect(page.getByRole("heading", { name: words["reason.server.picture-limit-not-met.title"]({ kind: "film", titleNamed: "yes", title: isolate("12 Rooms") }) })).toBeVisible();
  await expectNoSeriousFinding(page);
  const without = page.getByRole("button", { name: words["limit.playWithout"]() });
  await expect(without).toBeFocused();
  expect(sent).toHaveLength(1);

  await without.press("Enter");
  await filmOpened(page);
  expect(sent.at(-1)?.maxPicture).toBeUndefined();
  await (await openFilm(page)).getByText(upTo("720")).waitFor();
});
