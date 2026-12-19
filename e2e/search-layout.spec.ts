import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress } from "./servers.ts";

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

test("from 600 px up the box sits in the bar's one row, between the links and the account", async ({ page }) => {
  await page.goto(`${appAddress}#/search?q=winter`);
  await screenReady(page, "“winter”");
  for (const width of [600, 640, 700, 760, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const boxes = await page.evaluate(() => {
      const box = (selector: string) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const { top, bottom, left, right } = element.getBoundingClientRect();
        return { top, bottom, left, right };
      };
      return { nav: box(".header__nav"), field: box(".header__search"), account: box(".header__account") };
    });
    const { nav, field, account } = boxes;
    if (!nav || !field || !account) throw new Error(`no bar at ${width} px`);
    for (const part of [field, account]) {
      expect(part.top).toBeLessThan(nav.bottom);
      expect(part.bottom).toBeGreaterThan(nav.top);
    }
    expect(field.left).toBeGreaterThanOrEqual(nav.right);
    expect(field.right).toBeLessThanOrEqual(account.left);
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
  const query = "x".repeat(100);
  await page.getByRole("searchbox", { name: "Search films and shows" }).fill(query);
  await expect(page.getByText(`No matches for “${query}”`)).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
