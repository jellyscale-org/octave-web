import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress, emptyBrowser } from "./servers.ts";
import { watchPolicy } from "./violations.ts";
import { choose, question } from "./who.ts";

test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function seriousFindings(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
}

// Wholly in the window and not covered by anything sticky.
async function expectWhollyInView(target: Locator) {
  await expect.poll(() => target.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const inside = box.left >= -1 && box.top >= -1 && box.right <= window.innerWidth + 1 && box.bottom <= window.innerHeight + 1;
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return inside && hit !== null && (element.contains(hit) || hit.contains(element));
  })).toBe(true);
}

async function sidewaysScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test("Who's watching? has no serious accessibility finding and keeps to the policy", async ({ page }) => {
  const violations = await watchPolicy(page);
  await page.goto(`${appAddress}?people=3`, { waitUntil: "networkidle" });
  await expect(question(page)).toBeFocused();
  expect(await seriousFindings(page)).toEqual([]);
  expect(await violations()).toEqual([]);
});

test("Settings has no serious accessibility finding", async ({ page }) => {
  await page.goto(appAddress);
  await choose(page, "Robin");
  await screenReady(page, "Home");
  await page.getByRole("button", { name: "Account" }).click();
  await page.getByRole("menuitem", { name: /^Settings/ }).click();
  await expect(page.getByRole("switch", { name: "Single-key shortcuts" })).toBeVisible();
  expect(await seriousFindings(page)).toEqual([]);
});

// Phone width and a wide window.
for (const size of [
  { width: 320, height: 640 },
  { width: 1920, height: 1080 },
]) {
  test(`at ${size.width} wide the keyboard alone chooses, opens each menu and watches with others`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(`${appAddress}?people=3`);
    await expect(question(page)).toBeFocused();
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);

    for (const name of ["Robin", "Sam", "نور"]) {
      await page.keyboard.press("Tab");
      const person = page.getByRole("button", { name, exact: true });
      await expect(person).toBeFocused();
      await expectWhollyInView(person);
      await page.keyboard.press("Tab");
      const options = page.getByRole("button", { name: `Options for ${name}` });
      await expect(options).toBeFocused();
      await expectWhollyInView(options);
    }

    await page.keyboard.press("Enter");
    const item = page.getByRole("menu", { name: "Options for نور" }).getByRole("menuitem").first();
    await expect(item).toBeFocused();
    await expectWhollyInView(item);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("menu")).toHaveCount(0);

    await page.getByRole("button", { name: "Robin", exact: true }).focus();
    await page.keyboard.press("Shift+F10");
    await page.keyboard.press("Enter");
    await screenReady(page, "Home");
    await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeFocused();
    if (size.width < 600) {
      await expectPersonTabWatchingWithOthers(page);
    } else {
      await expectAccountMenuWatchingWithOthers(page);
    }
    expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
  });
}

// Under 600 px the line is only words, and the person's tab leads to a page whose every row is in view.
async function expectPersonTabWatchingWithOthers(page: Page) {
  await expect(page.getByText(/^Watching with others\./)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Watching with others\./ })).toHaveCount(0);
  const tab = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Robin" });
  await tab.focus();
  await expectWhollyInView(tab);
  await page.keyboard.press("Enter");
  await screenReady(page, "Robin");
  const main = page.getByRole("main");
  const rows = [
    main.getByRole("button", { name: "Switch profile", exact: true }),
    main.getByRole("link", { name: "Settings", exact: true }),
    main.getByRole("button", { name: "Use another address", exact: true }),
    main.getByRole("button", { name: "Sign out", exact: true }),
  ];
  for (const row of rows) {
    await row.focus();
    await expectWhollyInView(row);
  }
}

async function expectAccountMenuWatchingWithOthers(page: Page) {
  const account = page.getByRole("button", { name: "Account, watching with others" });
  await account.focus();
  await expectWhollyInView(account);
  const line = page.getByRole("button", { name: /^Watching with others\./ });
  await expectWhollyInView(line);

  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu", { name: "Account" });
  for (const entry of await menu.getByRole("menuitem").all()) {
    await entry.focus();
    await expectWhollyInView(entry);
  }
  await page.keyboard.press("Home");
  await expect(menu.getByRole("menuitem", { name: /^Settings/ })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: /^Use another server/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(account).toBeFocused();
  await expect(line).toBeVisible();
}

test("without hover, every control for who's watching is at least 48 px", async ({ browser, browserName }) => {
  // Only Chromium emulates a phone's touch screen with no hover.
  test.skip(browserName !== "chromium", "Firefox has no mobile emulation");
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, isMobile: true, storageState: emptyBrowser });
  const page = await context.newPage();
  await page.goto(appAddress);
  const sizes: { name: string; width: number; height: number }[] = [];
  async function measure(target: Locator, name: string) {
    const box = await target.boundingBox();
    sizes.push({ name, width: Math.round(box?.width ?? 0), height: Math.round(box?.height ?? 0) });
  }
  await measure(page.getByRole("button", { name: "Robin", exact: true }), "name");
  await measure(page.getByRole("button", { name: "Options for Robin" }), "options");
  await page.getByRole("button", { name: "Options for Robin" }).tap();
  for (const entry of await page.getByRole("menuitem").all()) await measure(entry, "menu item");
  await page.getByRole("menuitem").first().tap();
  await screenReady(page, "Home");
  await measure(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Robin" }), "person tab");
  expect(sizes.filter(({ width, height }) => width < 48 || height < 48)).toEqual([]);
  await context.close();
});
