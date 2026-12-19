import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress } from "./servers.ts";

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test("? opens the shortcuts dialog with Close focused, both groups, and the Settings link", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const heading = page.getByRole("heading", { level: 1, name: "Home" });
  await heading.focus();
  await page.keyboard.press("?");

  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();

  await expect(dialog.getByRole("heading", { name: "Anywhere" })).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "In the player" })).toBeVisible();
  await expect(dialog.getByText("This list")).toBeVisible();
  await expect(dialog.getByRole("definition").filter({ hasText: /^Search$/ })).toBeVisible();
  await expect(dialog.getByText("Close a menu or hide the bar, then leave full screen")).toBeVisible();
  await expect(dialog.getByText("Play or pause")).toBeVisible();
  await expect(dialog.getByText("Back or forward 10 seconds")).toBeVisible();
  await expect(dialog.getByText("Volume up or down")).toBeVisible();
  await expect(dialog.getByText("Mute or unmute")).toBeVisible();
  await expect(dialog.getByText("Full screen on or off")).toBeVisible();
  await expect(dialog.getByText("Subtitles on or off")).toBeVisible();
  await expect(dialog.getByText("Next episode")).toBeVisible();

  const settings = dialog.getByRole("link", { name: "Settings" });
  await expect(settings).toBeVisible();
  await settings.click();
  await screenReady(page, "Settings");
  await expect(dialog).toHaveCount(0);
});

test("Close returns focus to what opened the dialog, by button and by Escape", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const heading = page.getByRole("heading", { level: 1, name: "Home" });
  await heading.focus();
  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(heading).toBeFocused();

  await page.keyboard.press("?");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(heading).toBeFocused();
});

test("focus stays inside the dialog while it is open", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await page.getByRole("heading", { level: 1, name: "Home" }).focus();
  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("link", { name: "Settings" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("link", { name: "Settings" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("? pressed right after Close opens the dialog again", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await page.getByRole("heading", { level: 1, name: "Home" }).focus();
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  for (let cycle = 0; cycle < 5; cycle += 1) {
    await page.keyboard.press("?");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);
  }
});

test("with single-key shortcuts off, the list from Settings shows only Space, the arrows and Escape", async ({ page }) => {
  await page.goto(`${appAddress}#/settings`);
  await screenReady(page, "Settings");
  const singleKeys = page.getByRole("switch", { name: "Single-key shortcuts" });
  await singleKeys.click();
  await expect(singleKeys).not.toBeChecked();

  const everyShortcut = page.getByRole("button", { name: "Every shortcut" });
  await everyShortcut.click();
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  await expect(dialog.getByRole("definition").filter({ hasText: "Play or pause" })).toBeVisible();
  await expect(dialog.getByText("Close a menu or hide the bar, then leave full screen")).toBeVisible();
  await expect(dialog.getByRole("definition").filter({ hasText: "This list" })).toHaveCount(0);
  await expect(dialog.getByRole("definition").filter({ hasText: "Mute or unmute" })).toHaveCount(0);
  await expect(dialog.getByRole("definition").filter({ hasText: "Next episode" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(everyShortcut).toBeFocused();
});

test("the open shortcuts dialog has no serious accessibility finding", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await page.getByRole("heading", { level: 1, name: "Home" }).focus();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  const serious = results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
  expect(serious).toEqual([]);
});

for (const width of [320, 390]) {
  test(`at ${width} wide the shortcuts dialog fits and Close is reachable`, async ({ page }) => {
    await page.setViewportSize({ width, height: 760 });
    await page.goto(appAddress);
    await screenReady(page, "Home");
    await page.getByRole("heading", { level: 1, name: "Home" }).focus();
    await page.keyboard.press("?");
    const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
    await expect(dialog.getByText("In the player")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  });
}
