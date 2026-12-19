import { expect, test, type Locator, type Page } from "@playwright/test";
import { initialScreenReady, screenReady } from "./ready.ts";
import { appAddress, emptyBrowser } from "./servers.ts";
import { question } from "./who.ts";

const phone = { width: 390, height: 844 };

function mainNavigation(page: Page) {
  return page.getByRole("navigation", { name: "Main" });
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error("not drawn");
  return found;
}

// The bar runs from 16 at the left to 96 from the right, beside Search's round button 16 from the right, with its tabs
// spread evenly across that span and no empty slot at the right.
async function expectFullWidthBar(tabs: Locator, width: number) {
  const bar = await box(tabs);
  expect(Math.round(bar.x)).toBe(16);
  expect(Math.round(width - (bar.x + bar.width))).toBe(96);
  const search = await box(tabs.page().getByRole("link", { name: "Search", exact: true }));
  expect(Math.round(width - (search.x + search.width))).toBe(16);
  expect(Math.round(search.width)).toBe(64);
  expect(search.y + search.height / 2).toBeCloseTo(bar.y + bar.height / 2, 0);
  const tabBoxes = await tabs.getByRole("link").evaluateAll((links) => links.map((link) => {
    const rect = link.getBoundingClientRect();
    return { left: rect.left, right: rect.right, middle: rect.left + rect.width / 2 };
  }));
  const [first, middle, last] = tabBoxes;
  if (!first || !middle || !last) throw new Error("the bar does not hold three tabs");
  expect(first.left).toBeGreaterThanOrEqual(bar.x);
  expect(last.right).toBeLessThanOrEqual(bar.x + bar.width);
  expect(middle.middle - first.middle).toBeCloseTo(last.middle - middle.middle, 0);
  expect(middle.middle).toBeCloseTo(bar.x + bar.width / 2, 0);
  const leftGap = first.left - bar.x;
  const rightGap = bar.x + bar.width - last.right;
  expect(rightGap).toBeCloseTo(leftGap, 0);
  return bar;
}

// Wholly in the window and the topmost thing at its middle, so nothing floating covers it.
function inViewUncovered(locator: Locator) {
  return locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const inside = rect.left >= -1 && rect.top >= -1 && rect.right <= window.innerWidth + 1 && rect.bottom <= window.innerHeight + 1;
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return inside && hit !== null && (element.contains(hit) || hit.contains(element));
  });
}

test("under 600 px the tab bar takes the top bar's place, and at 600 px the top bar comes back", async ({ page }) => {
  await page.setViewportSize({ width: 599, height: 844 });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const tabs = mainNavigation(page);
  const wordmark = page.getByRole("link", { name: "Octave" });
  await expect(wordmark).toHaveCount(0);
  await expect(tabs.getByRole("link")).toHaveText(["Home", "Films", "Shows"]);
  // It floats at the window's foot beside Search's round button.
  const bar = await expectFullWidthBar(tabs, 599);
  expect(bar.y + bar.height).toBeGreaterThan(844 - 40);
  expect(bar.y + bar.height).toBeLessThan(844);

  // A tab that has focus keeps it as the window widens.
  await tabs.getByRole("link", { name: "Films" }).focus();
  await page.setViewportSize({ width: 600, height: 844 });
  await expect(wordmark).toBeVisible();
  await expect(tabs.getByRole("link")).toHaveText(["Home", "Films", "Shows"]);
  await expect(tabs.getByRole("link", { name: "Films" })).toBeFocused();
  expect((await box(tabs)).y).toBeLessThan(64);
  await expect(page.getByRole("link", { name: "Search", exact: true })).toHaveCount(0);
});

test("the tab bar marks the page the viewer is on, a title page under its kind", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const tabs = mainNavigation(page);
  const current = tabs.locator("[aria-current=page]");
  await expect(current).toHaveText("Home");

  await tabs.getByRole("link", { name: "Films" }).click();
  await screenReady(page, "Films");
  await expect(current).toHaveText("Films");
  await expect(current).toHaveCount(1);

  await page.locator("#browse-grid").getByRole("link", { name: /^7 Days South/ }).click();
  await screenReady(page, "7 Days South");
  await expect(current).toHaveText("Films");
});

test("Tab reaches each tab after Skip to content, with a ring in view and nothing over it", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(appAddress);
  await initialScreenReady(page, "Home");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  for (const name of ["Home", "Films", "Shows"]) {
    await page.keyboard.press("Tab");
    const tab = mainNavigation(page).getByRole("link", { name });
    await expect(tab).toBeFocused();
    expect(await tab.evaluate((element) => element.matches(":focus-visible") && getComputedStyle(element).outlineStyle !== "none")).toBe(true);
    expect(await inViewUncovered(tab)).toBe(true);
  }
  // Search's round button follows the tabs, and Home's own account button follows it.
  await page.keyboard.press("Tab");
  const search = page.getByRole("link", { name: "Search", exact: true });
  await expect(search).toBeFocused();
  expect(await inViewUncovered(search)).toBe(true);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Account" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Account", exact: true })).toBeVisible();
});

test("under 600 px the foot bar holds three tabs beside Search's round button", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const tabs = mainNavigation(page);
  await expect(tabs.getByRole("link")).toHaveCount(3);
  await expect(tabs.getByRole("link")).toHaveText(["Home", "Films", "Shows"]);
  await expectFullWidthBar(tabs, phone.width);
  await expect(page.getByRole("searchbox")).toHaveCount(0);
  expect(await inViewUncovered(page.getByRole("link", { name: "Search", exact: true }))).toBe(true);

  // Each tab is one press away, and the last of them opens its page.
  await expect(tabs.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
  await tabs.getByRole("link", { name: "Shows" }).click();
  await screenReady(page, "Shows");
  await expect(page.getByRole("heading", { level: 1, name: "Shows" })).toBeVisible();
  await expect(mainNavigation(page).getByRole("link", { name: "Shows" })).toHaveAttribute("aria-current", "page");
});

test("on a phone the foot bar stays on a title page, and its tabs still lead away", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(`${appAddress}#/title/glasshouse`);
  await screenReady(page, "Glasshouse");
  const tabs = mainNavigation(page);
  await expect(tabs.getByRole("link")).toHaveText(["Home", "Films", "Shows"]);
  const bar = await expectFullWidthBar(tabs, phone.width);
  expect(bar.y + bar.height).toBeGreaterThan(844 - 40);
  expect(await inViewUncovered(tabs.getByRole("link", { name: "Home" }))).toBe(true);
  // The title's way out stays at the top left, clear of the foot bar.
  const back = page.getByRole("link", { name: "Back to Films", exact: true });
  await expect(back).toBeVisible();
  const backBox = await box(back);
  expect(Math.round(backBox.x)).toBe(16);
  expect(Math.round(backBox.y)).toBe(16);

  await tabs.getByRole("link", { name: "Films" }).click();
  await screenReady(page, "Films");
  await expect(mainNavigation(page).getByRole("link", { name: "Films" })).toHaveAttribute("aria-current", "page");
});

test("under 600 px the account sits in Home's top corner only", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const account = page.getByRole("button", { name: "Account" });
  const corner = await box(account);
  expect(corner.y).toBeLessThan(40);
  expect(phone.width - (corner.x + corner.width)).toBeLessThan(40);
  expect(await inViewUncovered(account)).toBe(true);
  // It scrolls away with the page, and comes back into view when the keyboard reaches it.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await account.focus();
  expect(await inViewUncovered(account)).toBe(true);

  await mainNavigation(page).getByRole("link", { name: "Films" }).click();
  await screenReady(page, "Films");
  await expect(account).toHaveCount(0);
});

test("on a phone, Films' sort pill sits just above the tab bar and the grid's last row ends above both", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(`${appAddress}#/films`);
  await screenReady(page, "Films");
  const pill = page.getByRole("button", { name: /^Sort: / });
  const bar = await box(mainNavigation(page));
  const pillBox = await box(pill);
  expect(pillBox.y + pillBox.height).toBeLessThanOrEqual(bar.y);
  expect(bar.y - (pillBox.y + pillBox.height)).toBeLessThan(24);
  expect(await inViewUncovered(pill)).toBe(true);

  // At the page's foot, the last card's words stand clear above the pill.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const lastCard = page.locator("#browse-grid [role=gridcell]").last();
  await expect(lastCard).toBeInViewport();
  const cardBox = await box(lastCard);
  expect(cardBox.y + cardBox.height).toBeLessThanOrEqual((await box(pill)).y);
});

test.describe("watching with others", () => {
  test.use({ storageState: emptyBrowser });

  test("on a phone, the line off Home is only words and opens no account sheet there", async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto(`${appAddress}?people=3`);
    await expect(question(page)).toBeFocused();
    await page.getByRole("button", { name: "Robin", exact: true }).focus();
    await page.keyboard.press("Shift+F10");
    await page.keyboard.press("Enter");
    await screenReady(page, "Home");

    await mainNavigation(page).getByRole("link", { name: "Films" }).click();
    await screenReady(page, "Films");
    const line = page.getByText(/^Watching with others\./);
    await expect(line).toBeVisible();
    await expect(page.getByRole("button", { name: /^Watching with others\./ })).toHaveCount(0);
    await line.click();
    await expect(page.getByRole("dialog", { name: "Account", exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeVisible();
  });
});

test("on a phone a bottom-sheet menu covers the tab bar, and closing it brings the bar back with focus on its button", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(`${appAddress}#/title/the-long-quiet`);
  await screenReady(page, "The Long Quiet");
  const subtitles = page.getByRole("button", { name: "Subtitles English" });
  await subtitles.click();
  const french = page.getByRole("menuitemradio", { name: "French" });
  await expect(french).toBeVisible();
  await expect(mainNavigation(page)).toBeHidden();
  expect(await inViewUncovered(french)).toBe(true);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(mainNavigation(page)).toBeVisible();
  await expect(subtitles).toBeFocused();
});
