import { expect, test } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress } from "./servers.ts";
import { choose } from "./who.ts";

const settings = `${appAddress}#/settings/keyboard`;
const storageKey = "octave.web.preferences";
const searchName = "Search films and shows";

test("local playback choices save at once and survive a reload", async ({ page }) => {
  await page.goto(`${appAddress}#/settings/playback`);
  const autoplay = page.getByRole("switch", { name: "Autoplay next episode" });
  await expect(autoplay).toBeChecked();
  await autoplay.click();
  await expect(autoplay).not.toBeChecked();
  await page.getByLabel("Skip back and forward by").selectOption("30");
  await page.reload();
  await expect(autoplay).not.toBeChecked();
  await expect(page.getByLabel("Skip back and forward by")).toHaveValue("30");
});

test("a choice outside the fixed set is refused and nothing is stored", async ({ page }) => {
  await page.goto(`${appAddress}#/settings/playback`);
  const skipStep = page.getByLabel("Skip back and forward by");
  await skipStep.selectOption("30");
  const before = await page.evaluate((key) => localStorage.getItem(key), storageKey);
  await skipStep.evaluate((select) => select.append(new Option("Off-list", "999")));
  await skipStep.selectOption("999");
  await expect(page.getByRole("alert")).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), storageKey)).toBe(before);
});

test("single-key shortcuts persist and control letter keys, and / stays idle while search is not offered", async ({ page }) => {
  await page.goto(appAddress);
  await expect(page.getByRole("combobox", { name: searchName })).toHaveCount(0);
  const heading = page.getByRole("heading", { level: 1, name: "Home" });
  await heading.focus();
  await page.keyboard.press("/");
  await expect(heading).toBeFocused();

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
  await expect(singleKeys).toBeFocused();
});

test("preference writes keep another tab's changes and follow them without a reload", async ({ context, page }) => {
  const otherPage = await context.newPage();
  await Promise.all([
    page.goto(settings),
    otherPage.goto(`${appAddress}#/settings/playback`),
  ]);
  const singleKeys = page.getByRole("switch", { name: "Single-key shortcuts" });
  await page.evaluate((key) => {
    const stored = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, unknown>;
    localStorage.setItem(key, JSON.stringify({ ...stored, autoplay: false }));
  }, storageKey);
  await singleKeys.click();
  const stored = await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? "null") as unknown, storageKey);
  expect(stored).toMatchObject({ singleKeys: false, autoplay: false });

  await otherPage.getByRole("switch", { name: "Autoplay next episode" }).click();
  await page.getByRole("link", { name: "Playback", exact: true }).click();
  await expect(page.getByRole("switch", { name: "Autoplay next episode" })).toBeChecked();
  await otherPage.close();
});

test("the hidden search shortcut leaves typing and modified keys alone", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const field = page.getByRole("combobox", { name: searchName });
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
  await expect(page.getByRole("heading", { level: 1, name: "Search" })).toBeFocused();
  await expect(field).not.toBeFocused();
});

test("invalid and hostile stored values are ignored and unknown fields are never kept", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(settings);
  const hostile = JSON.stringify({
    singleKeys: "false",
    autoplay: 0,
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
    await page.goto(`${appAddress}#/settings/playback`);
    await expect(page.getByRole("switch", { name: "Autoplay next episode" })).toBeChecked();
    await expect(page.getByLabel("Skip back and forward by")).toHaveValue("10");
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
    autoplay: true,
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
  await page.getByRole("link", { name: "Playback", exact: true }).click();
  await page.getByLabel("Skip back and forward by").selectOption("30");
  await expect(page.getByLabel("Skip back and forward by")).toHaveValue("10");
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
  await page.keyboard.press("/");
  await expect(singleKeys).toBeFocused();
  expect(errors).toEqual([]);
});

test("? opens the shortcut sheet outside Keyboard settings and returns focus", async ({ page }) => {
  await page.goto(appAddress);
  const heading = page.getByRole("heading", { level: 1, name: "Home" });
  await heading.focus();
  await page.keyboard.press("?");
  const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Done" })).toBeFocused();
  await expect(sheet.getByRole("definition").filter({ hasText: "This list" })).toBeVisible();
  await expect(sheet.getByRole("definition").filter({ hasText: searchName })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(heading).toBeFocused();

  await page.goto(`${appAddress}#/settings/playback`);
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
  await expect(page.getByRole("combobox", { name: searchName })).toHaveCount(0);
  await expect(menu).toBeVisible();
});

test("the search shortcut stays out of an open dialog", async ({ page }) => {
  await page.goto(appAddress);
  await page.getByRole("button", { name: "Play Saltmarsh Radio" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Clear your place" }).click();
  const dialog = page.getByRole("dialog", { name: /Clear your place in Saltmarsh Radio/ });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("/");
  await expect(page.getByRole("combobox", { name: searchName })).toHaveCount(0);
  await expect(dialog).toBeVisible();
});

test("Every shortcut hides character-key hints when they are off", async ({ page }) => {
  await page.goto(settings);
  await page.getByText("Every shortcut", { exact: true }).click();
  await expect(page.getByRole("definition").filter({ hasText: "This list" })).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: searchName })).toHaveCount(0);
  await page.getByRole("switch", { name: "Single-key shortcuts" }).click();
  await expect(page.getByRole("definition").filter({ hasText: "This list" })).toHaveCount(0);
  await expect(page.getByText("Play or pause", { exact: true })).toBeVisible();
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
