import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress } from "./servers.ts";

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function seriousFindings(page: import("@playwright/test").Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
}

test("the account menu shows who is watching and where, Settings, Use another address and Sign out", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const host = new URL(page.url()).host;
  const account = page.getByRole("button", { name: "Account", exact: true });
  await account.focus();
  await page.keyboard.press("Enter");

  const menu = page.getByRole("menu", { name: "Account", exact: true });
  await expect(menu).toBeVisible();
  // The sample build's one person, with no profiles from a server: no row switches or adds one.
  await expect(menu.getByText("Robin", { exact: true })).toBeVisible();
  await expect(menu.getByText(host, { exact: true })).toBeVisible();
  const items = menu.getByRole("menuitem");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toHaveAccessibleName("Settings");
  await expect(items.nth(1)).toHaveAccessibleName("Use another address");
  await expect(items.nth(2)).toHaveAccessibleName("Sign out");
  await expect(menu.getByText(/server|Approve a device|Watch with others|Switch profile|Add a profile/)).toHaveCount(0);
  await expect(items.nth(0)).toBeFocused();

  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(2)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(account).toBeFocused();
});

test("ArrowDown on the focused account button opens the menu, and Escape returns focus to it", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const account = page.getByRole("button", { name: "Account", exact: true });
  await expect(account).toHaveAttribute("aria-haspopup", "menu");
  await account.focus();
  await page.keyboard.press("ArrowDown");
  const menu = page.getByRole("menu", { name: "Account", exact: true });
  await expect(menu.getByRole("menuitem", { name: "Settings" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(account).toBeFocused();
});

test("at 650 wide the account popup is a menu: every item is reached by keyboard, and Escape dismisses it", async ({ page }) => {
  await page.setViewportSize({ width: 650, height: 800 });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const account = page.getByRole("button", { name: "Account", exact: true });
  await account.focus();
  await page.keyboard.press("ArrowDown");
  const menu = page.getByRole("menu", { name: "Account", exact: true });
  await expect(menu).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Account", exact: true })).toHaveCount(0);
  expect(await seriousFindings(page)).toEqual([]);
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Use another address" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(account).toBeFocused();
});

test("resizing from 650 to 390 off Home closes the account popup instead of stranding the sheet", async ({ page }) => {
  await page.setViewportSize({ width: 650, height: 800 });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Films" }).click();
  await screenReady(page, "Films");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await expect(page.getByRole("menu", { name: "Account", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.getByRole("menu", { name: "Account", exact: true })).toHaveCount(0);
  await expect(page.getByRole("dialog", { name: "Account", exact: true })).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeVisible();
});

test("in the sample build the Sign out confirmation closes and can be opened again", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  const confirm = page.getByRole("dialog");
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
  await confirm.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(confirm).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
});

test("choosing Settings in the account menu opens Settings", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await screenReady(page, "Settings");
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeFocused();
});

test("the open desktop account menu has no serious accessibility finding", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await expect(page.getByRole("menu", { name: "Account", exact: true })).toBeVisible();
  expect(await seriousFindings(page)).toEqual([]);
});

// Under 600 px the person's tab takes the account menu's place: its page holds the same ways out, and fits the window.
for (const width of [320, 390]) {
  test(`at ${width} wide the person's tab opens a page whose rows fit the window`, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    await page.goto(appAddress);
    await screenReady(page, "Home");
    await expect(page.getByRole("button", { name: "Account", exact: true })).toHaveCount(0);
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Robin" }).click();
    await screenReady(page, "Robin");
    const main = page.getByRole("main");
    const rows = [
      main.getByRole("link", { name: "Settings", exact: true }),
      main.getByRole("button", { name: "Use another address", exact: true }),
      main.getByRole("button", { name: "Sign out", exact: true }),
    ];
    for (const row of rows) {
      await row.scrollIntoViewIfNeeded();
      await expect(row).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
