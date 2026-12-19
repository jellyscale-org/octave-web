import { expect, test } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress } from "./servers.ts";
import { choose } from "./who.ts";

const settings = `${appAddress}#/settings`;
const storageKey = "octave.web.preferences";
const searchName = "Search films and shows";

test("an old grouped Settings link lands on Settings", async ({ page }) => {
  await page.goto(`${appAddress}#/settings/account`);
  await screenReady(page, "Settings");
  await expect(page).toHaveURL(`${appAddress}#/settings`);
  await expect(page.getByRole("switch", { name: "Single-key shortcuts" })).toBeVisible();
});

test("the skip step saves at once and survives a reload", async ({ page }) => {
  await page.goto(`${appAddress}#/settings`);
  await expect(page.getByRole("radio", { name: "10 seconds" })).toBeChecked();
  await page.getByRole("radio", { name: "30 seconds" }).click();
  await expect(page.getByRole("radio", { name: "30 seconds" })).toBeChecked();
  await page.reload();
  await expect(page.getByRole("radio", { name: "30 seconds" })).toBeChecked();
});

test("a skip step outside the fixed set is refused on load and the default stands", async ({ page }) => {
  await page.goto(`${appAddress}#/settings`);
  await page.evaluate((key) => {
    const stored = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, unknown>;
    localStorage.setItem(key, JSON.stringify({ ...stored, skipStep: 999 }));
  }, storageKey);
  await page.reload();
  await expect(page.getByRole("radio", { name: "10 seconds" })).toBeChecked();
});

test("Copy details copies the About rows and nothing of the account or address", async ({ page, browserName }) => {
  // Firefox has no clipboard permission to grant; there the copied confirmation is the evidence.
  if (browserName === "chromium") await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(settings);
  await expect(page.getByText("Octave", { exact: true })).toBeVisible();
  await expect(page.getByText("development", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Copy details for support" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Details copied." })).toBeVisible();
  if (browserName !== "chromium") return;
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(`Octave: development\nServer: Unknown\nContract: Unknown`);
  expect(copied).not.toContain(new URL(appAddress).host);
});

test("single-key shortcuts persist and control letter keys, and / goes to the search box only while they are on", async ({ page }) => {
  await page.goto(appAddress);
  const field = page.getByRole("searchbox", { name: searchName });
  const heading = page.getByRole("heading", { level: 1, name: "Home" });
  await heading.focus();
  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");

  await page.goto(settings);
  const singleKeys = page.getByRole("switch", { name: "Single-key shortcuts" });
  await singleKeys.click();
  await expect(singleKeys).not.toBeChecked();
  await page.reload();
  await expect(singleKeys).not.toBeChecked();
  await singleKeys.focus();
  await page.keyboard.press("/");
  await expect(singleKeys).toBeFocused();

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${appAddress}#/films`);
  const letters = page.getByRole("navigation", { name: "Letters" });
  await letters.focus();
  await page.keyboard.press("m");
  await expect(page.getByRole("button", { name: "Jump to #" })).toHaveAttribute("aria-current", "true");

  await page.goto(settings);
  await singleKeys.click();
  await page.keyboard.press("/");
  await expect(field).toBeFocused();
});

test("preference writes keep another tab's changes and follow them without a reload", async ({ context, page }) => {
  const otherPage = await context.newPage();
  await Promise.all([
    page.goto(settings),
    otherPage.goto(`${appAddress}#/settings`),
  ]);
  const singleKeys = page.getByRole("switch", { name: "Single-key shortcuts" });
  await page.evaluate((key) => {
    const stored = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, unknown>;
    localStorage.setItem(key, JSON.stringify({ ...stored, skipStep: 5 }));
  }, storageKey);
  await singleKeys.click();
  const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null") as unknown, storageKey);
  expect(stored).toMatchObject({ singleKeys: false, skipStep: 5 });

  await otherPage.getByRole("radio", { name: "30 seconds" }).click();
  await expect(page.getByRole("radio", { name: "30 seconds" })).toBeChecked();
  await otherPage.close();
});

test("the search shortcut leaves typing and modified keys alone", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const field = page.getByRole("searchbox", { name: searchName });
  await field.focus();
  await page.keyboard.press("/");
  await expect(field).toHaveValue("/");
  await field.fill("");
  await page.getByRole("heading", { level: 1, name: "Search" }).focus();

  for (const init of [
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { isComposing: true },
  ]) {
    const prevented = await page.evaluate((eventInit) => {
      const event = new KeyboardEvent("keydown", { key: "/", bubbles: true, cancelable: true, ...eventInit });
      document.activeElement?.dispatchEvent(event);
      return event.defaultPrevented;
    }, init);
    expect(prevented).toBe(false);
    await expect(page.getByRole("heading", { level: 1, name: "Search" })).toBeFocused();
  }

  await page.keyboard.press("/");
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("");
});

test("invalid and hostile stored values are ignored and unknown fields are never kept", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(settings);
  const hostile = JSON.stringify({
    singleKeys: "false",
    skipStep: "10",
    filmsSort: "newest\"><img src=x onerror=alert(1)>",
    showsSort: "__proto__",
    token: "never-read-this",
    query: "never-store-this",
    title: "never-store-this-either",
  });
  for (const value of ["{", "null", "[]", hostile]) {
    await page.evaluate(({ key, stored }) => localStorage.setItem(key, stored), { key: storageKey, stored: value });
    await page.goto(settings);
    await page.reload();
    // Nothing readable says this browser goes straight, so it asks first.
    await choose(page, "Robin");
    await page.goto(settings);
    await expect(page.getByRole("switch", { name: "Single-key shortcuts" })).toBeChecked();
    await expect(page.getByRole("radio", { name: "10 seconds" })).toBeChecked();
    await page.goto(`${appAddress}#/films`);
    await page.getByRole("button", { name: /^Sort by/ }).click();
    await expect(page.getByRole("menuitemradio", { name: "Title, A to Z" })).toBeChecked();
    await page.keyboard.press("Escape");
  }

  await page.goto(settings);
  await page.getByRole("switch", { name: "Single-key shortcuts" }).click();
  const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null") as unknown, storageKey);
  expect(stored).toEqual({
    singleKeys: false,
    skipStep: 10,
    filmsSort: "titleAsc",
    showsSort: "titleAsc",
    filmsFilters: [],
    showsFilters: [],
    filmsFinishBy: null,
    showsFinishBy: null,
    goStraight: null,
    withOthers: true,
  });
  expect(errors).toEqual([]);
  await expect(page.locator("img[src='x']")).toHaveCount(0);
});

test("blocked storage rolls settings back and explains the failure", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() { throw new DOMException("Storage is blocked", "SecurityError"); },
    });
  });
  await page.goto(settings);
  // A browser that can't keep the answer is shared: it asks.
  await choose(page, "Robin");
  await page.goto(settings);
  const singleKeys = page.getByRole("switch", { name: "Single-key shortcuts" });
  await singleKeys.click();
  await expect(singleKeys).toBeChecked();
  await expect(page.getByRole("alert")).toHaveText("Something went wrong in Octave. Try again.");
  await page.getByRole("radio", { name: "30 seconds" }).click();
  await expect(page.getByRole("radio", { name: "10 seconds" })).toBeChecked();
  expect(errors).toEqual([]);
});

test("full storage rolls settings back and explains the failure", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException("Storage is full", "QuotaExceededError"); };
  });
  await page.goto(settings);
  const singleKeys = page.getByRole("switch", { name: "Single-key shortcuts" });
  await singleKeys.click();
  await expect(singleKeys).toBeChecked();
  await expect(page.getByRole("alert")).toHaveText("Something went wrong in Octave. Try again.");
  // Single keys are still on, so / still goes to the search box.
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox", { name: searchName })).toBeFocused();
  expect(errors).toEqual([]);
});

test("? opens the shortcut sheet outside Keyboard settings and returns focus", async ({ page }) => {
  await page.goto(appAddress);
  const heading = page.getByRole("heading", { level: 1, name: "Home" });
  await heading.focus();
  await page.keyboard.press("?");
  const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Close" })).toBeFocused();
  await expect(sheet.getByRole("definition").filter({ hasText: "This list" })).toBeVisible();
  await expect(sheet.getByRole("definition").filter({ hasText: searchName })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(heading).toBeFocused();

  await page.goto(`${appAddress}#/settings`);
  await screenReady(page, "Settings");
  await page.keyboard.press("?");
  await expect(sheet).toBeVisible();
});

test("the search shortcut stays out of an open menu", async ({ page }) => {
  await page.goto(`${appAddress}#/films`);
  await page.getByRole("button", { name: /^Sort by/ }).click();
  const menu = page.getByRole("menu", { name: "Sort by" });
  await expect(menu).toBeVisible();
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox", { name: searchName })).not.toBeFocused();
  await expect(menu).toBeVisible();
});

test("the search shortcut stays out of an open dialog", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("/");
  await expect(page.getByRole("searchbox", { name: searchName })).not.toBeFocused();
  await expect(dialog).toBeVisible();
});

test("turning single-key shortcuts off stops ? opening the shortcut list", async ({ page }) => {
  await page.goto(settings);
  await page.getByRole("heading", { level: 1, name: "Settings" }).focus();
  await page.keyboard.press("?");
  const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(dialog.getByRole("definition").filter({ hasText: "This list" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  const singleKeys = page.getByRole("switch", { name: "Single-key shortcuts" });
  await singleKeys.click();
  await expect(singleKeys).not.toBeChecked();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("definition").filter({ hasText: "This list" })).toHaveCount(0);
});
