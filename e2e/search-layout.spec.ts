import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress } from "./servers.ts";
import { watchPolicy } from "./violations.ts";

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const sizes = [
  { width: 1440, height: 900 },
  { width: 720, height: 450 },
  { width: 390, height: 740 },
  { width: 320, height: 640 },
];

// The header's height reaches the popup's maximum through a ResizeObserver, which runs before the frame is painted
// but can run after Playwright resizes the window; the popup is measured as the next painted frame shows it.
async function expectPopupInside(page: Page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const box = await page.locator(".search-popup").boundingBox();
  const size = page.viewportSize();
  if (!box || !size) throw new Error("no popup or window to measure");
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width + 1);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height + 1);
}

for (const size of sizes) {
  test(`suggestions fit a ${size.width} by ${size.height} window and resizing keeps focus`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(`${appAddress}#/search`);
    await screenReady(page, "Search");
    const field = page.getByRole("combobox", { name: "Search films and shows" });
    await field.fill("a");
    await field.press("ArrowDown");
    await expectPopupInside(page);
    for (let step = 0; step < 6; step += 1) await field.press("ArrowDown");
    await expect(page.getByRole("option").last()).toBeInViewport({ ratio: 1 });
    for (let step = 0; step < 6; step += 1) await field.press("ArrowUp");

    for (const width of [320, 720, 1440]) {
      await page.setViewportSize({ width, height: size.height });
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute("aria-activedescendant", "search-option-0");
      await expectPopupInside(page);
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

// Phone width and a wide window.
for (const size of [
  { width: 320, height: 640 },
  { width: 1920, height: 1080 },
]) {
  test(`at ${size.width} wide the keyboard alone searches, filters and opens a result`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(`${appAddress}#/search`);
    await screenReady(page, "Search");
    await page.getByRole("combobox", { name: "Search films and shows" }).focus();
    await page.keyboard.type("winter");
    await page.keyboard.press("Enter");
    const heading = page.getByRole("heading", { level: 1, name: "Search" });
    await heading.focus();
    await expect(heading).toBeFocused();
    // The results are the last stops the walk reaches; before the grid draws its cards, a press of Tab would run off
    // the page and leave nothing focused.
    const results = page.getByRole("link", { name: /^Winter Crossing, 2019/ });
    await expect(results).toBeVisible();

    const reached: string[] = [];
    const firstResult = "Winter Crossing, 2019";
    while (!reached.some((name) => name.startsWith(firstResult)) && reached.length < 10) {
      await page.keyboard.press("Tab");
      const focused = page.locator(":focus");
      reached.push(await focused.evaluate((element) => element.getAttribute("aria-label") ?? element.textContent?.trim() ?? ""));
      await expect.poll(() => focused.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const inside = box.left >= -1 && box.top >= -1 && box.right <= window.innerWidth + 1 && box.bottom <= window.innerHeight + 1;
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return inside && hit !== null && (element.contains(hit) || hit.contains(element));
      })).toBe(true);
      if (reached.at(-1) !== "Films") continue;
      await page.keyboard.press("Space");
      // The filter redraws the results; the next stop is a card only once they are drawn again.
      await expect(results).toBeVisible();
      await expect(page).toHaveURL(/\?q=winter/);
    }
    expect(reached).toEqual(["Films and shows", "Films", "Shows", firstResult].map((name) => expect.stringContaining(name)));
    await expect(page.getByRole("button", { name: "Films", exact: true })).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "Winter Crossing" })).toBeVisible();
  });
}

// Watches Home's lead's probe for the flip away from the wide stage, and acts in the same task. It returns once the
// observer is attached, so the window's size change that follows can never race the observer being there.
async function actOnLeadFlip(page: Page, act: "focus account" | "blur") {
  await page.evaluate((what) => {
    const probe = document.querySelector(".title-layout-probe");
    if (!probe) throw new Error("no lead to flip");
    const state = window as unknown as { leadFlipped?: boolean };
    state.leadFlipped = false;
    const observer = new MutationObserver(() => {
      if (probe.getAttribute("data-wide") !== "false") return;
      observer.disconnect();
      if (what === "focus account") document.querySelector<HTMLElement>(".header__account")?.focus();
      if (what === "blur" && document.activeElement instanceof HTMLElement) document.activeElement.blur();
      state.leadFlipped = true;
    });
    observer.observe(probe, { attributes: true });
  }, act);
}

// The flip follows the window's new size within a frame or two; a missed one names itself in seconds instead of
// hanging until the test's own timeout says only that something took too long.
async function awaitLeadFlip(page: Page) {
  await page.waitForFunction(() => (window as unknown as { leadFlipped?: boolean }).leadFlipped === true, undefined, { timeout: 5000 });
}

test("at a narrow window the bar keeps one row, with the account beside the links and the field on its own", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  for (const width of [600, 640, 700, 760]) {
    await page.setViewportSize({ width, height: 900 });
    const boxes = await page.evaluate(() => {
      const box = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const { top, bottom } = element.getBoundingClientRect();
        return { top, bottom };
      };
      return { nav: box(".header__nav"), field: box(".header__search"), account: box(".header__account") };
    });
    const { nav, field, account } = boxes;
    if (!nav || !field || !account) throw new Error(`no bar at ${width} px`);
    // The account beside the links, not below them, and the field heading the page beneath the bar.
    expect(account.top).toBeLessThan(nav.bottom);
    expect(account.bottom).toBeGreaterThan(nav.top);
    expect(field.top).toBeGreaterThanOrEqual(nav.bottom);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  }
});

test("when Home's lead changes layout, focus in the header keeps focus", async ({ page }) => {
  await page.setViewportSize({ width: 1001, height: 900 });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await page.getByRole("heading", { level: 1, name: "Home" }).focus();
  // The lead's layout flips as soon as the probe reports it; the viewer reaches the account button before that flip draws.
  await actOnLeadFlip(page, "focus account");
  await page.setViewportSize({ width: 1000, height: 900 });
  await awaitLeadFlip(page);
  await expect(page.locator(".header__account")).toBeFocused();
});

test("a viewer's blur is left alone when Home's lead changes layout", async ({ page }) => {
  await page.setViewportSize({ width: 1001, height: 900 });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const heading = page.getByRole("heading", { level: 1, name: "Home" });
  await heading.focus();
  // The lead's layout flips as soon as the probe reports it; the viewer blurs before that flip draws.
  await actOnLeadFlip(page, "blur");
  await page.setViewportSize({ width: 1000, height: 900 });
  await awaitLeadFlip(page);
  await expect(heading).not.toBeFocused();
  await expect(page.locator("body")).toBeFocused();
});

test("a long unbroken query does not cause sideways scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const query = "x".repeat(240);
  await page.getByRole("combobox", { name: "Search films and shows" }).fill(query);
  await expect(page.getByText(`No titles match “${query}”.`)).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("Search and its suggestions have no serious accessibility finding", async ({ page }) => {
  const violations = await watchPolicy(page);
  await page.goto(`${appAddress}#/search?q=winter`, { waitUntil: "networkidle" });
  await screenReady(page, "Search");
  await page.getByRole("combobox", { name: "Search films and shows" }).focus();
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  const serious = results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
  expect(serious).toEqual([]);
  expect(await violations()).toEqual([]);
});
