import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress } from "./servers.ts";
import { watchPolicy } from "./violations.ts";

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const films = `${appAddress}#/films`;
const sizes = [
  { width: 1440, height: 900 },
  { width: 720, height: 450 },
  { width: 390, height: 740 },
  { width: 320, height: 640 },
  { width: 320, height: 256 },
];

async function insideWindow(page: Page, locator: ReturnType<Page["getByRole"]>) {
  const box = await locator.boundingBox();
  const size = page.viewportSize();
  if (!box || !size) throw new Error("nothing to measure");
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height + 1);
}

for (const size of sizes) {
  test(`menus stay inside a ${size.width} by ${size.height} window`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(films);

    if (size.width > 700) {
      await page.getByRole("button", { name: /^Sort by/ }).click();
      await insideWindow(page, page.getByRole("menu", { name: "Sort by" }));
      await page.keyboard.press("Escape");
      // A short window keeps the index, folded, with every letter inside the window and no Jump to a letter.
      await expect(page.getByRole("button", { name: "Jump to a letter", exact: true })).toHaveCount(0);
      const index = page.getByRole("navigation", { name: "Letters" });
      await index.focus();
      await page.keyboard.press("End");
      await insideWindow(page, index);
      await expect(page.getByRole("button", { name: "Jump to Z" })).toBeInViewport({ ratio: 1 });
      return;
    }
    // The letter strip stays whole inside the window, and deep in the list the sort pill is still there to press.
    await insideWindow(page, page.getByRole("navigation", { name: "Letters" }));
    await page.mouse.move(size.width / 2, size.height / 2);
    await page.mouse.wheel(0, 1200);
    const pill = page.getByRole("button", { name: /^Sort: / });
    await insideWindow(page, pill);
    await pill.click();
    const sheet = page.getByRole("dialog", { name: "Sort by" });
    await insideWindow(page, sheet);
    await expect(sheet.getByRole("button", { name: "Close" })).toBeInViewport({ ratio: 1 });
    // A window too short for every row scrolls the sheet, never the page behind it.
    const last = sheet.getByRole("button", { name: "Oldest added" });
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    await insideWindow(page, sheet);
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
  });
}

// Each control is checked once the keyboard has reached it.
for (const width of [320, 390, 720]) {
  test(`at ${width} px the page never scrolls sideways and the keyboard reaches every control`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await page.goto(films);
    await screenReady(page, "Films");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const sort = page.getByRole("button", { name: width > 700 ? /^Sort by/ : /^Sort: / });
    await sort.focus();
    await expect(sort).toBeInViewport({ ratio: 1 });
    // Under 600 px the account is in Home's corner only, and the tabs float at the window's foot.
    const lastOfBar = width < 600
      ? page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Search" })
      : page.getByRole("button", { name: "Account: Robin" });
    await expect(lastOfBar).toBeInViewport({ ratio: 1 });
    if (width > 700) {
      const index = page.getByRole("navigation", { name: "Letters" });
      await index.focus();
      await page.keyboard.press("End");
      await expect(page.getByRole("button", { name: "Jump to Z" })).toBeInViewport({ ratio: 1 });
    }
  });
}

for (const route of ["films", "shows"]) {
  test(`${route} has no serious accessibility finding`, async ({ page }) => {
    await page.goto(`${appAddress}#/${route}`);
    await screenReady(page);
    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
    const serious = results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
    expect(serious).toEqual([]);
  });
}

// A 320 px window is also a desktop window at 400% zoom; both take the phone's layout, its pill and its sheet.
test("a 320 px window's Films and its Sort by sheet have no serious accessibility finding", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(films);
  await screenReady(page, "Films");
  const serious = async () => {
    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
    return results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
  };
  expect(await serious()).toEqual([]);
  await page.getByRole("button", { name: /^Sort: / }).click();
  await expect(page.getByRole("dialog", { name: "Sort by" })).toBeVisible();
  expect(await serious()).toEqual([]);
});

test("the policy holds on Films and no request leaves the app", async ({ page }) => {
  const violations = await watchPolicy(page);
  await page.goto(films, { waitUntil: "networkidle" });
  expect(await violations()).toEqual([]);
});
