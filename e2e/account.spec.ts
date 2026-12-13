import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress } from "./servers.ts";

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function seriousFindings(page: import("@playwright/test").Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
}

test("the account menu shows the server address, Settings, Use another server and Sign out, and no name", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const host = new URL(page.url()).host;
  const account = page.getByRole("button", { name: "Account", exact: true });
  await account.focus();
  await page.keyboard.press("Enter");

  const menu = page.getByRole("menu", { name: "Account", exact: true });
  await expect(menu).toBeVisible();
  await expect(menu.getByText(`Signed in to ${host}`)).toBeVisible();
  const items = menu.getByRole("menuitem");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).toHaveAccessibleName("Settings");
  await expect(items.nth(1)).toHaveAccessibleName("Use another server");
  await expect(items.nth(2)).toHaveAccessibleName("Sign out");
  await expect(menu.getByText(/Robin|Sam|Approve a device|Watch with others|Switch profile/)).toHaveCount(0);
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
  await expect(menu.getByRole("menuitem", { name: "Use another server" })).toBeFocused();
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

// Under 600 px the account menu is a bottom sheet over a scrim, with a round Close.
for (const width of [320, 390]) {
  test(`at ${width} wide the account opens as a bottom sheet and focus returns to its button`, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    await page.goto(appAddress);
    await screenReady(page, "Home");
    const host = new URL(page.url()).host;
    const account = page.getByRole("button", { name: "Account", exact: true });
    await expect(account).toHaveAttribute("aria-haspopup", "dialog");
    await account.focus();
    await page.keyboard.press("Enter");

    const sheet = page.getByRole("dialog", { name: "Account", exact: true });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByText(`Signed in to ${host}`)).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Settings" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Use another server" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: "Sign out" })).toBeVisible();
    await expect(sheet.getByRole("button", { name: /^Approve a device/ })).toHaveCount(0);
    const close = sheet.getByRole("button", { name: "Close" });
    await expect(close).toBeVisible();
    expect(await seriousFindings(page)).toEqual([]);

    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(account).toBeFocused();
  });
}

test("at 390 wide choosing Settings in the sheet opens Settings", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Account", exact: true });
  await sheet.getByRole("button", { name: "Settings" }).click();
  await screenReady(page, "Settings");
});
