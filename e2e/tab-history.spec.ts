import { expect, test, type Locator, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress } from "./servers.ts";

const home = appAddress;
const films = `${appAddress}#/films`;
const shows = `${appAddress}#/shows`;

function mainLink(page: Page, name: string) {
  return page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true });
}

// A press that leaves the control the viewer was on focused, as a mouse press does in Firefox.
async function switchTo(page: Page, name: string) {
  await mainLink(page, name).evaluate((link) => (link as HTMLElement).click());
  await screenReady(page, name);
}

function scrollY(page: Page) {
  return page.evaluate(() => Math.round(window.scrollY));
}

function rowOffset(track: Locator) {
  return track.evaluate((element) => Math.round(element.scrollLeft));
}

test("returning to Films by its link brings back the card and the place it was left at", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  await page.goto(films);
  const card = page.getByRole("link", { name: /^The Paper Orchard/ });
  await card.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  const scrolled = await scrollY(page);
  expect(scrolled).toBeGreaterThan(0);
  await card.focus();

  await switchTo(page, "Shows");
  await switchTo(page, "Films");

  await expect(card).toBeFocused();
  await expect.poll(() => scrollY(page)).toBe(scrolled);
});

test("returning to Home by its link brings back the card and the row's place it was left at", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  await page.goto(home);
  await screenReady(page, "Home");
  const recent = page.getByRole("region", { name: "Recently added" });
  const track = recent.getByRole("list");
  const card = recent.getByRole("link", { name: /^Signal Fires/ });
  await card.evaluate((element) => element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }));
  await card.focus();
  await expect.poll(() => rowOffset(track)).toBeGreaterThan(0);
  const left = await rowOffset(track);

  await switchTo(page, "Films");
  await switchTo(page, "Home");

  await expect(card).toBeFocused();
  await expect.poll(() => rowOffset(track)).toBe(left);
});
test("a tab left by its own link comes back with focus on that link, and no new entry", async ({ page }) => {
  await page.goto(films);
  await screenReady(page, "Films");
  const opened = await page.evaluate(() => window.history.length);
  await page.getByRole("link", { name: /^The Paper Orchard/ }).focus();

  await mainLink(page, "Shows").click();
  await screenReady(page, "Shows");
  await page.goBack();

  await expect(page).toHaveURL(films);
  await expect(mainLink(page, "Shows")).toBeFocused();
  expect(await page.evaluate(() => window.history.length)).toBe(opened + 1);
});

test("switching back and forth adds one entry a visit, and never more", async ({ page }) => {
  await page.goto(shows);
  await screenReady(page, "Shows");
  const opened = await page.evaluate(() => window.history.length);

  await switchTo(page, "Home");
  await switchTo(page, "Shows");
  await switchTo(page, "Home");

  expect(await page.evaluate(() => window.history.length)).toBe(opened + 3);
});
