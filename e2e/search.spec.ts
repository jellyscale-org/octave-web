import { expect, test, type Page } from "@playwright/test";
import { filmOpened, initialScreenReady, screenReady, showTheBand } from "./ready.ts";
import { appAddress, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { watchPolicy } from "./violations.ts";

const fieldName = "Search films and shows";

async function announcementTimes(page: Page) {
  return page.evaluate(() => {
    const root = window as typeof window & { announcementTimes?: number[] };
    return root.announcementTimes ?? [];
  });
}

test("a suggestion is chosen only after Down and Enter opens its title", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const field = page.getByRole("combobox", { name: fieldName });
  await field.fill("glass");
  const suggestions = page.getByRole("listbox", { name: "Suggestions" });
  const firstSuggestion = suggestions.getByRole("option").first();
  await expect(firstSuggestion.locator(".search-suggestion__title")).toHaveText("Glasshouse");
  await expect(firstSuggestion.locator(".search-suggestion__meta")).toHaveText("Film 2022");
  await expect(firstSuggestion).toHaveAccessibleName("Glasshouse 2022");
  expect(await field.getAttribute("aria-activedescendant")).toBeNull();
  await field.press("Enter");
  await expect(field).toBeFocused();
  await expect(page).toHaveURL(/#\/search\?q=glass$/);
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");

  await field.fill("glass");
  await field.press("ArrowDown");
  await expect(field).toHaveAttribute("aria-activedescendant", "search-option-0");
  await expect(field).toBeFocused();
  await field.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Glasshouse" })).toBeVisible();
});

test("results rank title starts first and keep the kind in the address", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  await page.getByRole("combobox", { name: fieldName }).fill("winter");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const grid = page.getByRole("grid", { name: "Search" });
  await expect(grid.getByRole("link")).toHaveCount(3);
  await expect(grid.getByRole("link").nth(0)).toHaveAccessibleName(/^Winter Crossing/);
  await expect(grid.getByRole("link").nth(1)).toHaveAccessibleName(/^Winter Light/);
  await expect(grid.getByRole("link").nth(2)).toHaveAccessibleName(/^A Field in Winter/);

  await page.getByRole("button", { name: "Films", exact: true }).click();
  await expect(grid.getByRole("link")).toHaveCount(2);
  await expect(page).toHaveURL(/kind=films/);
  await expect(page.getByRole("button", { name: "Not watched yet" })).toHaveCount(0);
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
});

test("a suggestion's picture, too small for a title, shows the letter it is filed under alone", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  await page.getByRole("combobox", { name: fieldName }).fill("paper orchard");
  const suggestion = page.getByRole("listbox", { name: "Suggestions" }).getByRole("option").first();
  await expect(suggestion.locator(".search-suggestion__title")).toHaveText("The Paper Orchard");
  await expect(suggestion.locator(".type-card__initial")).toHaveAttribute("data-words", "P");
  await expect(suggestion.locator(".type-card__initial")).toBeVisible();
  await expect(suggestion.locator(".type-card__title")).toBeHidden();
});

test("Escape closes suggestions before it empties the box, and leaving closes them", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const field = page.getByRole("combobox", { name: fieldName });
  await field.fill("glass");
  await expect(page.getByRole("listbox")).toBeVisible();
  await field.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await expect(field).toHaveValue("glass");
  await field.press("Escape");
  await expect(field).toHaveValue("");
  await field.fill("glass");
  await page.getByRole("link", { name: "Home", exact: true }).focus();
  await expect(page.getByRole("listbox")).toHaveCount(0);
});

test("recent searches reopen from the empty field", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const field = page.getByRole("combobox", { name: fieldName });
  await field.fill("glass");
  await field.press("Enter");
  await expect(page.getByRole("grid", { name: "Search" })).toBeVisible();
  await field.fill("");
  const recent = page.getByRole("listbox", { name: "Recent searches" });
  await expect(recent.getByRole("option", { name: "glass" })).toBeVisible();
  await recent.getByRole("option", { name: "glass" }).click();
  await expect(page).toHaveURL(/#\/search\?q=glass$/);
  await expect(page.getByRole("grid", { name: "Search" }).getByRole("link")).toHaveCount(2);
});

test("IME composition never submits early", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const field = page.getByRole("combobox", { name: fieldName });
  await field.focus();
  await field.fill("glass");
  await field.dispatchEvent("compositionstart");
  const compositionEnter = await field.evaluate((element) => {
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(compositionEnter).toBe(true);
  await expect(field).toBeFocused();
  await field.dispatchEvent("compositionend");
  const nativeCompositionEnter = await field.evaluate((element) => {
    const event = new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(nativeCompositionEnter).toBe(true);
  await expect(field).toBeFocused();
  // Nothing was submitted during composition: the query was never remembered as a recent search.
  await field.fill("");
  await expect(page.getByRole("option", { name: "glass" })).toHaveCount(0);
  await field.fill("glass");
  await field.press("Enter");
  await expect(page).toHaveURL(/#\/search\?q=glass$/);
  await expect(field).toBeFocused();
  await field.fill("");
  await expect(page.getByRole("option", { name: "glass" })).toBeVisible();
});

test("no results and empty libraries explain what happens next", async ({ page, request }) => {
  const violations = await watchPolicy(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${appAddress}#/search`);
  await expect(page.getByRole("main").getByText("Search films and shows", { exact: true })).toBeVisible();

  const query = `<img src=x onerror="window.failed=true">`;
  const field = page.getByRole("combobox", { name: fieldName });
  await field.fill(query);
  await expect(page.getByText(`No titles match “${query}”.`)).toBeVisible();
  await expect(page.getByText("Check the spelling, or try fewer letters.")).toBeVisible();
  await expect(page.locator("img[src='x']")).toHaveCount(0);
  expect(await page.evaluate(() => "failed" in window)).toBe(false);
  expect(errors).toEqual([]);
  expect(await violations()).toEqual([]);

  await seedSignIn(page, request);
  await page.goto(`${fakeServerAddress}#/search?q=winter`);
  await expect(page.getByText("No films or shows here yet")).toBeVisible();
  await expect(page.getByText("Films and shows appear here as soon as they’re added to your library.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Not watched yet" })).toHaveCount(0);
});

test("Back and reload restore a result, its query and its filters", async ({ page }) => {
  await page.goto(`${appAddress}#/search?q=winter&kind=films`);
  const card = page.getByRole("link", { name: /^Winter Crossing/ });
  await card.focus();
  await card.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Winter Crossing" })).toBeVisible();
  await page.goBack();
  await expect(card).toBeFocused();
  await page.reload();
  await expect(card).toBeFocused();
  await expect(page.getByRole("combobox", { name: fieldName })).toHaveValue("winter");
  await expect(page.getByRole("button", { name: "Films", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("a result reuses the title menu and keeps focus when it closes", async ({ page }) => {
  await page.goto(`${appAddress}#/search?q=winter`);
  const card = page.getByRole("link", { name: /^Winter Crossing/ });
  await card.click({ button: "right" });
  await expect(page.getByRole("menu", { name: /Winter Crossing/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Details" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card).toBeFocused();
});

// The first release hides the watch filter, as Films and Shows hide their watched controls: the chip is gone, and an
// address naming it filters nothing.
test("Search offers the kind filters alone, in a window and in the address", async ({ page }) => {
  await page.goto(`${appAddress}#/search?q=winter`);
  await screenReady(page, "Search");
  const filters = page.getByRole("group", { name: "Filters" });
  await expect(filters.getByRole("button")).toHaveText(["Films and shows", "Films", "Shows"]);
  const grid = page.getByRole("grid", { name: "Search" });
  const unfiltered = await grid.getByRole("link").count();
  expect(unfiltered).toBe(3);

  await page.goto(`${appAddress}#/search?q=winter&filter=not-watched`);
  await screenReady(page, "Search");
  await expect(filters.getByRole("button")).toHaveText(["Films and shows", "Films", "Shows"]);
  await expect(grid.getByRole("link")).toHaveCount(unfiltered);
});

test("the crowded collection finds the last title and mounts only the visible grid", async ({ page }) => {
  await page.goto(`${appAddress}?crowd=12400#/search`);
  await screenReady(page, "Search");
  const field = page.getByRole("combobox", { name: fieldName });
  await field.fill("Crowded Film 12399");
  const grid = page.getByRole("grid", { name: "Search" });
  await expect(grid.getByRole("link")).toHaveCount(1);
  await expect(grid.getByRole("link")).toHaveAccessibleName("X Crowded Film 12399, 1959, no picture");
  await field.fill("Crowded Film 123");
  await expect(grid.getByRole("link").first()).toBeVisible();
  expect(await grid.getByRole("link").count()).toBeLessThan(200);
});

test("the skip link stays first on Search", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await initialScreenReady(page, "Search");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test("clicking the popup's heading keeps the field focused and its list controlled", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const field = page.getByRole("combobox", { name: fieldName });
  await field.fill("glass");
  await field.press("Enter");
  await screenReady(page, "Search");
  await field.fill("");
  await expect(field).toHaveAttribute("aria-controls", "search-suggestions");
  await page.getByRole("heading", { name: "Recent searches" }).click();
  await expect(field).toBeFocused();
  await expect(page.getByRole("listbox", { name: "Recent searches" })).toBeVisible();
  await field.press("Escape");
  expect(await field.getAttribute("aria-controls")).toBeNull();
});

test("result announcements advance once a second during continuous typing", async ({ page }) => {
  await page.goto(`${appAddress}#/search?q=winter`);
  const status = page.getByRole("status");
  await expect(status).toHaveText("3 titles");
  await page.evaluate(() => {
    const root = window as typeof window & { announcementTimes?: number[] };
    root.announcementTimes = [];
    const target = document.querySelector("[role='status']");
    if (!target) throw new Error("no result announcement");
    const observer = new MutationObserver(() => root.announcementTimes?.push(Date.now()));
    observer.observe(target, { childList: true, subtree: true, characterData: true });
  });
  const field = page.getByRole("combobox", { name: fieldName });
  await field.fill("winter c");
  await expect(status).toHaveText("1 title");
  await field.fill("winter");
  await expect(status).toHaveText("3 titles");

  for (let step = 0; step < 24; step += 1) {
    await field.fill(step % 3 === 0 ? "winter c" : "winter c ");
    if (step % 4 === 3) await field.fill("winter");
    await page.waitForTimeout(100);
  }
  await expect.poll(async () => (await announcementTimes(page)).length).toBeGreaterThan(1);
  const times = await announcementTimes(page);
  for (let index = 1; index < times.length; index += 1) {
    expect((times[index] ?? 0) - (times[index - 1] ?? 0)).toBeGreaterThanOrEqual(900);
  }
  await expect(status).toHaveText("3 titles");
});

test("a search opened by address starts with every kind, and the address's watch filter never comes back", async ({ page }) => {
  await page.goto(`${appAddress}#/search?q=winter&filter=not-watched`);
  await screenReady(page, "Search");
  const grid = page.getByRole("grid", { name: "Search" });
  await expect(grid.getByRole("link")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Not watched yet" })).toHaveCount(0);
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeFocused();
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const field = page.getByRole("combobox", { name: fieldName });
  await field.fill("winter");
  await field.press("Enter");
  await expect(page).toHaveURL(/#\/search\?q=winter$/);
  await expect(grid.getByRole("link")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Not watched yet" })).toHaveCount(0);
});

test("every address the router accepts for Search fills and drives the field", async ({ page }) => {
  for (const address of [`${appAddress}#/Search?q=winter`, `${appAddress}#/search/?q=winter`]) {
    await page.goto(address);
    await screenReady(page, "Search");
    const field = page.getByRole("combobox", { name: fieldName });
    await expect(field).toHaveValue("winter");
    await expect(page.getByRole("grid", { name: "Search" }).getByRole("link")).toHaveCount(3);
    await field.fill("glass");
    await expect(page.getByRole("grid", { name: "Search" }).getByRole("link")).toHaveCount(2);
    await expect(page).toHaveURL(/#\/search\?q=glass$/);
  }
});

test("the player route has no search box", async ({ page }) => {
  await page.goto(`${appAddress}#/watch/the-long-quiet`);
  await filmOpened(page);
  await showTheBand(page);
  await expect(page.getByRole("link", { name: "Back to The Long Quiet" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: fieldName })).toHaveCount(0);
});
