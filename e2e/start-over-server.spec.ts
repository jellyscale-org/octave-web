import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { button, currentTime, forgetStarts, isPaused, opened, resumedLine, signInWithPlace, video, watch } from "./filmStarts.ts";
import { showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { moreButton, moreRow } from "./titleMore.ts";

// Starting a film over: from the menus that offer it where the main button is Resume, and from the player's row. In the
// fake, The Harbour leads, stopped in its second episode; 12 Rooms and The Quiet Coast are films stopped part-way.
test.use({ storageState: emptyBrowser, viewport: { width: 1280, height: 800 } });

const harbour = "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11";

async function open(page: Page, path = "") {
  await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}${path}`);
}

// What each Play asks to start at.
function plays(page: Page): (number | undefined)[] {
  const asked: (number | undefined)[] = [];
  page.on("request", (request) => {
    if (request.method() !== "POST" || !request.url().endsWith("/api/v1/playbacks")) return;
    asked.push((request.postDataJSON() as { startMs?: number }).startMs);
  });
  return asked;
}

const startOver = (page: Page) => button(page, words["action.startOver"]());

test("a card's menu and the lead's end with Start over where they resume, naming a show's episode", async ({ page }) => {
  await open(page);
  const row = page.getByRole("region", { name: "Continue watching" });
  const rows = page.getByRole("menuitem");
  await row.getByRole("button", { name: "More for The Quiet Coast", exact: true }).click();
  await expect(rows).toHaveText(["Details", "Mark as watched", "Remove from Continue watching", "Open in new tab", "Resume", "Start over"]);
  await page.keyboard.press("Escape");

  // Atlas is yet to be played, so its button says Play.
  await row.getByRole("button", { name: "More for Atlas", exact: true }).click();
  await expect(rows.last()).toHaveText(/^Play /);
  await page.keyboard.press("Escape");

  await page.locator(".lead").getByRole("button", { name: "More for The Harbour", exact: true }).click();
  await expect(rows.last()).toHaveText("Start episode 2 over");
});

test("a show's More starts with Start over, which plays the named episode from its start", async ({ page }) => {
  const asked = plays(page);
  await open(page, `#/title/${harbour}`);
  await expect(page.locator("[data-focus-key='title/primary']")).toContainText("Resume");
  await moreButton(page).click();
  await expect(page.getByRole("menuitem").first()).toHaveText("Start episode 2 over");
  await moreRow(page, "Start episode 2 over").click();
  await expect.poll(() => asked).toEqual([0]);
});

test("a film started over plays from 0:00 with no Resumed at, and a reload resumes where the viewer is", async ({ page }) => {
  await signInWithPlace(page, "film-rooms", 12);
  await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
  const asked = plays(page);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  await moreButton(page).click();
  await expect(page.getByRole("menuitem").first()).toHaveText("Start over");
  await moreRow(page, "Start over").click();
  await opened(page);
  expect(asked).toEqual([0]);
  expect(await currentTime(page)).toBeLessThan(6);
  await showTheBand(page);
  await expect(resumedLine(page)).toHaveCount(0);
  await expect(page).not.toHaveURL(/start=/);

  await video(page).evaluate((element: HTMLVideoElement) => { element.currentTime = 9; });
  await forgetStarts(page);
  await page.reload();
  await opened(page);
  expect(asked).toEqual([0, undefined]);
  expect(await currentTime(page)).toBeGreaterThanOrEqual(8);
});

test("Start over leads the player's row, goes to 0:00 and leaves a paused film paused", async ({ page }) => {
  await signInWithPlace(page, "film-rooms", 12);
  await watch(page, "film-rooms");
  await opened(page);
  await showTheBand(page);
  await expect(page.locator(".player-row").getByRole("button").first()).toHaveAccessibleName(words["action.startOver"]());

  await startOver(page).click();
  await expect.poll(() => currentTime(page)).toBeLessThan(6);
  await expect.poll(() => isPaused(page)).toBe(false);

  await video(page).evaluate((element: HTMLVideoElement) => { element.currentTime = 9; });
  await button(page, words["action.pause"]()).click();
  await startOver(page).click();
  await expect.poll(() => currentTime(page)).toBeLessThan(0.5);
  expect(await isPaused(page)).toBe(true);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  // Firefox has no isMobile, and its pointer stays fine.
  test.skip(({ browserName }) => browserName !== "chromium", "only Chrome emulates a phone's coarse pointer");

  test("the player's row has no Start over", async ({ page }) => {
    await signInWithPlace(page, "film-rooms", 12);
    await watch(page, "film-rooms");
    await opened(page);
    await page.locator(".player").tap();
    await expect(button(page, words["action.pause"]())).toBeVisible();
    await expect(startOver(page)).toHaveCount(0);
  });
});
