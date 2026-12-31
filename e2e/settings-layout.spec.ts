import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { screenReady, wordsInFont } from "./ready.ts";
import { appAddress, emptyBrowser } from "./servers.ts";
import { doubleText } from "./sideways.ts";
import { watchPolicy } from "./violations.ts";

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test("Settings has no serious accessibility finding and keeps to the policy", async ({ page }) => {
  const violations = await watchPolicy(page);
  await page.goto(`${appAddress}#/settings`, { waitUntil: "networkidle" });
  await screenReady(page, "Settings");
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  const serious = results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
  expect(serious).toEqual([]);
  expect(await violations()).toEqual([]);
});

async function expectFocusedInView(page: Page) {
  const focused = page.locator(":focus");
  await expect.poll(() => focused.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const inside = box.left >= -1 && box.top >= -1 && box.right <= window.innerWidth + 1 && box.bottom <= window.innerHeight + 1;
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return inside && hit !== null && (element.contains(hit) || hit.contains(element));
  })).toBe(true);
}

// Phone width and a wide window.
for (const size of [
  { width: 320, height: 640 },
  { width: 1920, height: 1080 },
]) {
  test(`at ${size.width} wide the keyboard alone changes every setting`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(`${appAddress}#/settings`);
    await screenReady(page, "Settings");
    await page.getByRole("heading", { level: 1, name: "Settings" }).focus();

    await page.keyboard.press("Tab");
    const tenSeconds = page.getByRole("radio", { name: "10 seconds" });
    await expect(tenSeconds).toBeFocused();
    await expect(tenSeconds).toBeChecked();
    await expectFocusedInView(page);
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("radio", { name: "30 seconds" })).toBeChecked();
    await page.keyboard.press("ArrowUp");
    await expect(tenSeconds).toBeChecked();

    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: /^Picture limit/ })).toBeFocused();
    await expectFocusedInView(page);

    await page.keyboard.press("Tab");
    const singleKeys = page.getByRole("switch", { name: "Single-key shortcuts" });
    await expect(singleKeys).toBeFocused();
    await expectFocusedInView(page);
    await page.keyboard.press("Space");
    await expect(singleKeys).not.toBeChecked();
    await expect(singleKeys).toHaveText(/Off/);
    await page.keyboard.press("Enter");
    await expect(singleKeys).toBeChecked();

    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Every shortcut" })).toBeFocused();

    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: /^Sign out .*SHIELD Android TV/ })).toBeFocused();
    await expectFocusedInView(page);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: /^Sign out .*Living room TV/ })).toBeFocused();
    await expectFocusedInView(page);
    await page.keyboard.press("Tab");
    const licenses = page.getByText("Licenses", { exact: true });
    await expect(licenses).toBeFocused();
    await expectFocusedInView(page);
    await page.keyboard.press("Enter");
    await expect(page.getByText(/React Aria Components — Apache License 2.0/)).toBeVisible();

    await page.keyboard.press("Tab");
    await expectFocusedInView(page);
    await page.keyboard.press("Tab");
    const copy = page.getByRole("button", { name: "Copy details for support" });
    await expect(copy).toBeFocused();
    await expectFocusedInView(page);
    await expect(page.getByText("Octave", { exact: true })).toBeVisible();
    await expect(page.getByText("Jellyscale", { exact: true })).toBeVisible();
    await expect(page.getByText("Contract", { exact: true })).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

test("without hover, every Signed-in devices sign-out control is at least 48 px", async ({ browser, browserName }) => {
  // Only Chromium emulates a phone's touch screen with no hover.
  test.skip(browserName !== "chromium", "Firefox has no mobile emulation");
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: emptyBrowser });
  const page = await context.newPage();
  await page.goto(`${appAddress}#/settings`);
  await screenReady(page, "Settings");
  const heights = await page.locator(".devices__signout").evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().height));
  expect(heights.length).toBeGreaterThan(0);
  expect(heights.every((height) => height >= 48)).toBe(true);
  await context.close();
});

test("narrow Settings keep controls reachable without sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`${appAddress}#/settings`);
  await expect(page.getByRole("switch", { name: "Single-key shortcuts" })).toBeVisible();
  await page.getByText("Licenses", { exact: true }).click();
  await expect(page.getByText(/hls\.js — Apache License 2.0/)).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

const skipChoices = (page: Page) => page.getByRole("group", { name: "Skip back and forward by" }).locator("label");

test("on a 390 px phone the three skip choices share one line", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${appAddress}#/settings`);
  await screenReady(page, "Settings");
  await wordsInFont(page);
  const tops = await skipChoices(page).evaluateAll((choices) => choices.map((choice) => Math.round(choice.getBoundingClientRect().top)));
  expect(tops).toHaveLength(3);
  expect(new Set(tops).size).toBe(1);
});

for (const width of [320, 390]) {
  test(`at ${width} wide with 200% text, Settings cuts off no skip choice and no focus ring`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${appAddress}#/settings`);
    await screenReady(page, "Settings");
    await doubleText(page);

    const choices = await skipChoices(page).evaluateAll((labels) => labels.map((label) => {
      const box = label.getBoundingClientRect();
      return { inside: box.left >= 0 && box.right <= window.innerWidth, cut: label.scrollWidth > label.clientWidth };
    }));
    expect(choices).toEqual(Array(3).fill({ inside: true, cut: false }));

    await page.getByRole("switch", { name: "Single-key shortcuts" }).focus();
    await page.keyboard.press("Tab");
    const everyShortcut = page.getByRole("button", { name: "Every shortcut" });
    await expect(everyShortcut).toBeFocused();
    const target = await everyShortcut.evaluate((button) => {
      const box = button.getBoundingClientRect();
      const style = getComputedStyle(button);
      const ring = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
      return { ring, left: box.left - ring, right: box.right + ring, height: box.height };
    });
    expect(target.ring).toBeGreaterThan(0);
    expect(target.left).toBeGreaterThanOrEqual(0);
    expect(target.right).toBeLessThanOrEqual(width);
    expect(target.height).toBeGreaterThanOrEqual(44);

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
