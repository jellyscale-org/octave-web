import { expect, test, type Page } from "@playwright/test";
import { video } from "./filmStarts.ts";
import { filmOpened, screenReady, showTheBand, wordsInFont } from "./ready.ts";
import { appAddress } from "./servers.ts";
import { doubleText, setTextSize } from "./sideways.ts";
import { expectInsideWindow, expectStillOn, fingers, middleOf, opensBrowserMenu, pastLongPress, uncovered } from "./touch.ts";

const phone = { width: 390, height: 844 };
const link = (page: Page, name: string) => page.getByRole("link", { name, exact: true });
const tipOf = (page: Page, name: string) => link(page, name).locator(".tip, .player-tip");

async function openFilms(page: Page) {
  await page.setViewportSize(phone);
  await page.goto(`${appAddress}#/films`);
  await screenReady(page, "Films");
  await wordsInFont(page);
}

async function openSearch(page: Page) {
  await openFilms(page);
  await link(page, "Search").click();
  await screenReady(page, "Search");
}

async function openPlayer(page: Page) {
  await page.setViewportSize(phone);
  await page.goto(`${appAddress}#/watch/glasshouse`);
  await filmOpened(page);
  // Paused, the band stays shown.
  await expect.poll(() => video(page).evaluate((film: HTMLVideoElement) => film.readyState)).toBeGreaterThan(0);
  await video(page).evaluate((film: HTMLVideoElement) => film.pause());
  await showTheBand(page);
}

// The links outside the tab bar whose name a long press shows, and where each leads.
const links = [
  {
    where: "a title page's Back",
    name: "Back to Films",
    leadsTo: /#\/films/,
    open: async (page: Page) => {
      await openFilms(page);
      await page.goto(`${appAddress}#/title/glasshouse`);
      await screenReady(page, "Glasshouse");
    },
  },
  { where: "the player's Back", name: "Back to Glasshouse", leadsTo: /#\/title\/glasshouse/, open: openPlayer },
  {
    where: "Search, with the tabs' names hidden,",
    name: "Search",
    leadsTo: /#\/search/,
    open: async (page: Page) => {
      await openFilms(page);
      await doubleText(page);
    },
  },
  {
    where: "the button back from Search, with the tabs' names hidden,",
    name: "Back to Films",
    leadsTo: /#\/films/,
    open: async (page: Page) => {
      await openSearch(page);
      await doubleText(page);
    },
  },
];

for (const { where, name, leadsTo, open } of links) {
  test(`a click on ${where} that asks for a new tab opens one and leaves this page`, async ({ page, context }) => {
    await open(page);
    const address = page.url();
    const opened = context.waitForEvent("page");
    await link(page, name).click({ modifiers: ["ControlOrMeta"] });
    await expect(await opened).toHaveURL(leadsTo);
    expect(page.url()).toBe(address);
  });

  test(`on ${where} the mouse's other button opens the browser's menu and goes nowhere, and the next click goes`, async ({ page }) => {
    await open(page);
    const address = page.url();
    await link(page, name).click({ button: "right" });
    expect(await opensBrowserMenu(link(page, name))).toBe(true);
    await expectStillOn(page, address);
    await link(page, name).click();
    await expect(page).toHaveURL(leadsTo);
  });
}

// The player's controls can appear under a finger that is already down, and the browser then asks the control for its menu.
for (const { where, name, open } of links.slice(0, 2)) {
  test(`a finger that was down before ${where} appeared doesn't open the browser's menu on it`, async ({ page }) => {
    await open(page);
    const opens = await link(page, name).evaluate((element) =>
      element.dispatchEvent(new PointerEvent("contextmenu", { bubbles: true, cancelable: true, pointerType: "touch" })));
    expect(opens).toBe(false);
  });
}

for (const { name, open } of [{ name: "Search", open: openFilms }, { name: "Back to Films", open: openSearch }]) {
  test(`with the tabs' names hidden the mouse shows no name over ${name}`, async ({ page }) => {
    await open(page);
    await doubleText(page);
    await link(page, name).hover();
    await expect(tipOf(page, name)).toBeHidden();
  });
}

test.describe("a long press", () => {
  // Only Chrome's own protocol can hold a finger.
  test.skip(({ browserName }) => browserName !== "chromium", "touches that are held need Chrome's protocol");
  test.use({ hasTouch: true });

  for (const { where, name, leadsTo, open } of links) {
    test(`on ${where} shows its name and goes nowhere, and the next tap goes`, async ({ page }) => {
      await open(page);
      const address = page.url();
      const finger = await fingers(page);
      await finger.down(await middleOf(link(page, name)));
      await expect(tipOf(page, name)).toBeVisible();
      await expect(tipOf(page, name)).toHaveText(name);
      await expect(link(page, name)).toHaveAccessibleName(name);
      await expectInsideWindow(page, tipOf(page, name));
      expect(await uncovered(tipOf(page, name))).toBe(true);
      expect(await opensBrowserMenu(link(page, name))).toBe(false);
      await finger.lift();
      await expectStillOn(page, address);
      await expect(tipOf(page, name)).toBeHidden();
      const { x, y } = await middleOf(link(page, name));
      await page.touchscreen.tap(x, y);
      await expect(page).toHaveURL(leadsTo);
    });

    test(`on ${where} leaves a key press alone while the finger is still down`, async ({ page }) => {
      await open(page);
      const finger = await fingers(page);
      await finger.down(await middleOf(link(page, name)));
      await expect(tipOf(page, name)).toBeVisible();
      await link(page, name).focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(leadsTo);
    });
  }

  for (const { name, open } of [{ name: "Search", open: openFilms }, { name: "Back to Films", open: openSearch }]) {
    test(`on ${name} stays the browser's own while the tabs' names fit, whatever size the text was before`, async ({ page }) => {
      await open(page);
      const finger = await fingers(page);
      const holdShowsNoName = async () => {
        await finger.down(await middleOf(link(page, name)));
        await page.waitForTimeout(pastLongPress);
        await expect(tipOf(page, name)).toBeHidden();
        expect(await opensBrowserMenu(link(page, name))).toBe(true);
        await finger.cancel();
      };
      await holdShowsNoName();

      await doubleText(page);
      await finger.down(await middleOf(link(page, name)));
      await expect(tipOf(page, name)).toBeVisible();
      // It goes once the tabs' own names are back.
      await setTextSize(page, 100);
      await expect(tipOf(page, name)).toBeHidden();
      await finger.cancel();

      await holdShowsNoName();
    });
  }

  test("on Films each hidden name shows over the sort pill beside it", async ({ page }) => {
    await openFilms(page);
    await doubleText(page);
    const finger = await fingers(page);
    for (const name of ["Shows", "Robin", "Search"]) {
      await finger.down(await middleOf(link(page, name)));
      await expect(tipOf(page, name)).toBeVisible();
      expect(await uncovered(tipOf(page, name)), `${name} is covered`).toBe(true);
      await finger.cancel();
    }
  });

  test("on a tab leaves no name behind when the search page opens meanwhile", async ({ page }) => {
    await openFilms(page);
    await doubleText(page);
    const finger = await fingers(page);
    await finger.down(await middleOf(link(page, "Shows")));
    await expect(tipOf(page, "Shows")).toBeVisible();
    await page.keyboard.press("/");
    await screenReady(page, "Search");
    await expect(page.locator(".header__nav .tip")).toBeHidden();
    await finger.lift();
  });
});
