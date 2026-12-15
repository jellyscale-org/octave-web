import { expect, test, type Locator, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress, emptyBrowser } from "./servers.ts";
import { choose, question } from "./who.ts";

const home = appAddress;
const films = `${appAddress}#/films`;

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

function historyLength(page: Page) {
  return page.evaluate(() => window.history.length);
}

// The page is scrolled to a card and the card has focus, which the scroll's own end may have come before: a key is what
// saves a place with the control it had focus on, as any press does.
async function scrolledToACard(page: Page) {
  const card = page.getByRole("link", { name: /^The Paper Orchard/ });
  await card.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  const scrolled = await scrollY(page);
  expect(scrolled).toBeGreaterThan(0);
  await card.focus();
  await page.keyboard.press("Shift");
  return { card, scrolled };
}

test("returning to Films by its link brings back the card and the place it was left at, one entry a visit", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  await page.goto(films);
  const { card, scrolled } = await scrolledToACard(page);
  const opened = await historyLength(page);

  await switchTo(page, "Shows");
  await switchTo(page, "Films");

  await expect(card).toBeFocused();
  await expect.poll(() => scrollY(page)).toBe(scrolled);
  expect(await historyLength(page)).toBe(opened + 2);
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

test("a tab left by its own link comes back to that link, not to where the viewer moved focus meanwhile", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  await page.goto(films);
  await page.getByRole("link", { name: /^The Paper Orchard/ }).focus();

  // Pressed, the link takes focus, as a mouse press does in Chrome, and the place Films was left in is saved with it.
  await mainLink(page, "Shows").click();
  await screenReady(page, "Shows");
  // Focus moves on before the viewer goes back, so only the saved place can bring it to the link again.
  await page.getByRole("heading", { level: 1, name: "Shows" }).focus();
  const opened = await historyLength(page);

  await page.goBack();
  await expect(page).toHaveURL(films);
  await expect(mainLink(page, "Shows")).toBeFocused();
  expect(await historyLength(page)).toBe(opened);
});

test.describe("with more than one person signed in", () => {
  test.use({ storageState: emptyBrowser });

  test("a place left by one profile is not the place another profile finds", async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 500 });
    await page.goto(`${appAddress}?people=2`);
    await choose(page, "Robin");
    await mainLink(page, "Films").click();
    await screenReady(page, "Films");
    const { card, scrolled } = await scrolledToACard(page);

    // The question comes back, and Sam opens Films: nothing of Robin's card or place is there.
    await page.reload();
    await expect(question(page)).toBeVisible();
    await choose(page, "Sam");
    await mainLink(page, "Films").click();
    await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeFocused();
    await expect(card).not.toBeFocused();
    expect(await scrollY(page)).toBe(0);

    // Robin's own place is still Robin's, for when the question comes back to them.
    await page.reload();
    await choose(page, "Robin");
    await mainLink(page, "Films").click();
    await expect(card).toBeFocused();
    await expect.poll(() => scrollY(page)).toBe(scrolled);
  });
});

test("a tab's place is still there after a reload, so opening the tab again finds the card and the place left", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  await page.goto(films);
  const { card, scrolled } = await scrolledToACard(page);

  await switchTo(page, "Shows");
  await page.reload();
  await screenReady(page, "Shows");
  await switchTo(page, "Films");

  await expect(card).toBeFocused();
  await expect.poll(() => scrollY(page)).toBe(scrolled);
});
