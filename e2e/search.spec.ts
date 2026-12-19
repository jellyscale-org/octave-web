import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { filmOpened, initialScreenReady, screenReady, showTheBand } from "./ready.ts";
import { appAddress } from "./servers.ts";
import { watchPolicy } from "./violations.ts";

const fieldName = "Search films and shows";
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const wide = { width: 1440, height: 900 };
const narrow = { width: 390, height: 780 };

function searchField(page: Page) {
  return page.getByRole("searchbox", { name: fieldName });
}

function results(page: Page) {
  return page.getByRole("grid", { name: "Search" }).getByRole("link");
}

async function sidewaysOverflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test("/ puts the viewer in the box, and typing opens results in server order with kind and year", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await page.keyboard.press("/");
  const field = searchField(page);
  await expect(field).toBeFocused();
  await page.keyboard.type("winter");
  await expect(page).toHaveURL(/#\/search\?q=winter$/);
  await expect(page.getByRole("heading", { level: 1, name: "“winter”" })).toBeVisible();
  await expect(field).toBeFocused();
  await expect(results(page)).toHaveCount(3);
  await expect(results(page).nth(0)).toHaveAccessibleName(/^Winter Crossing, Film · 2019/);
  await expect(results(page).nth(1)).toHaveAccessibleName(/^Winter Light, Film · 2019/);
  await expect(results(page).nth(2)).toHaveAccessibleName(/^A Field in Winter, Show · 2024/);
  await expect(page.getByRole("status")).toHaveText("Results for winter");
});

test("under 600 px / opens Search with the viewer in its field", async ({ page }) => {
  await page.setViewportSize(narrow);
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await expect(searchField(page)).toHaveCount(0);
  await page.keyboard.press("/");
  await screenReady(page, "Search");
  await expect(searchField(page)).toBeFocused();
  await page.keyboard.type("glass");
  await expect(results(page)).toHaveCount(2);
});

test("a cut or part is its own result, its label after the year", async ({ page }) => {
  await page.goto(`${appAddress}?crowd=10#/search?q=understudies`);
  await screenReady(page, "“understudies”");
  await expect(results(page).filter({ hasText: "Director's Cut" })).toHaveAccessibleName(/^The Understudies, Film · 2017, Director's Cut/);
});

test("the hint, no match, and a query with no letter or digit", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  await expect(page.getByText("Search by title, director or cast.")).toBeVisible();

  await searchField(page).fill("zzqx");
  await expect(page.getByText("No matches for “zzqx”")).toBeVisible();
  await expect(page.getByText("Try part of a title, or a director’s or actor’s name.")).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("No matches for zzqx");

  await searchField(page).fill("%");
  await expect(page.getByText("No matches for “%”")).toBeVisible();
  await expect(page.getByText("Couldn’t search right now.")).toHaveCount(0);
});

test("a query is drawn as text, never as markup", async ({ page }) => {
  const violations = await watchPolicy(page);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const query = `<img src=x onerror="window.failed=true">`;
  await searchField(page).fill(query);
  await expect(page.getByText(`No matches for “${query}”`)).toBeVisible();
  await expect(page.locator("img[src='x']")).toHaveCount(0);
  expect(await page.evaluate(() => "failed" in window)).toBe(false);
  expect(errors).toEqual([]);
  expect(await violations()).toEqual([]);
});

test("the box holds 100 characters, and a longer query in the address is cut to them", async ({ page }) => {
  await page.goto(`${appAddress}#/search?q=${"y".repeat(140)}`);
  await screenReady(page, `“${"y".repeat(100)}”`);
  await expect(searchField(page)).toHaveAttribute("maxlength", "100");
});

test("Escape and Clear empty the box and bring back the hint", async ({ page }) => {
  await page.goto(`${appAddress}#/search?q=winter`);
  await screenReady(page, "“winter”");
  const field = searchField(page);
  await field.focus();
  await field.press("Escape");
  await expect(field).toHaveValue("");
  await expect(page.getByText("Search by title, director or cast.")).toBeVisible();
  await expect(page).toHaveURL(/#\/search$/);

  await field.fill("glass");
  await expect(results(page)).toHaveCount(2);
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  await expect(page.getByRole("button", { name: "Clear" })).toHaveCount(0);
});

test("Escape and Clear bring back the hint at once, with no wait for typing to settle", async ({ page }) => {
  await page.clock.install();
  await page.goto(`${appAddress}#/search?q=winter`);
  await screenReady(page, "“winter”");
  const field = searchField(page);
  const hint = page.getByText("Search by title, director or cast.");
  // With the page's clock stopped no timer runs, so whatever shows next shows without one.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await field.press("Escape");
  await expect(hint).toBeVisible();

  await page.clock.resume();
  await field.fill("glass");
  await expect(results(page)).toHaveCount(2);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(hint).toBeVisible();
});

test("pressing / after browsing away from results starts a new search", async ({ page }) => {
  await page.setViewportSize(wide);
  await page.goto(`${appAddress}#/search?q=winter`);
  await screenReady(page, "“winter”");
  await page.getByRole("link", { name: "Films", exact: true }).click();
  await screenReady(page, "Films");
  await expect(searchField(page)).toHaveValue("");
  await page.keyboard.press("/");
  await expect(searchField(page)).toBeFocused();
  await page.keyboard.type("glass");
  await expect(page).toHaveURL(/#\/search\?q=glass$/);
  await expect(results(page)).toHaveCount(2);
});

test("a result opens its title page, and Back restores the query and focus", async ({ page }) => {
  await page.goto(`${appAddress}#/search?q=winter`);
  const card = page.getByRole("link", { name: /^Winter Crossing/ });
  await card.focus();
  await card.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Winter Crossing" })).toBeVisible();
  await page.goBack();
  await expect(card).toBeFocused();
  await expect(searchField(page)).toHaveValue("winter");
  await page.reload();
  await expect(card).toBeFocused();
  await expect(searchField(page)).toHaveValue("winter");
});

test("the crowded collection finds the last title and mounts only the visible grid", async ({ page }) => {
  await page.goto(`${appAddress}?crowd=12400#/search`);
  await screenReady(page, "Search");
  const field = searchField(page);
  await field.fill("Crowded Film 12399");
  await expect(results(page)).toHaveCount(1);
  await expect(results(page)).toHaveAccessibleName("X Crowded Film 12399, Film · 1959, no picture");
  await field.fill("Crowded Film 123");
  await expect(results(page).first()).toBeVisible();
  expect(await results(page).count()).toBeLessThan(200);
});

test("every address the router accepts for Search fills and drives the box", async ({ page }) => {
  for (const address of [`${appAddress}#/Search?q=winter`, `${appAddress}#/search/?q=winter`]) {
    await page.goto(address);
    await screenReady(page, "“winter”");
    const field = searchField(page);
    await expect(field).toHaveValue("winter");
    await expect(results(page)).toHaveCount(3);
    await field.fill("glass");
    await expect(results(page)).toHaveCount(2);
    await expect(page).toHaveURL(/#\/search\?q=glass$/);
  }
});

test("IME composition never submits early", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const field = searchField(page);
  await field.fill("glass");
  await field.dispatchEvent("compositionstart");
  const prevented = await field.evaluate((element) => {
    const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(true);
  await field.dispatchEvent("compositionend");
  await expect(field).toBeFocused();
});

test("the skip link stays first on Search", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await initialScreenReady(page, "Search");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test("the player has no search box", async ({ page }) => {
  await page.goto(`${appAddress}#/watch/the-long-quiet`);
  await filmOpened(page);
  await showTheBand(page);
  await expect(page.getByRole("link", { name: "Back to The Long Quiet" })).toBeVisible();
  await expect(searchField(page)).toHaveCount(0);
});

test("under 600 px Search is a round button that opens the box at the foot, and the tabs become one way back", async ({ page }) => {
  await page.setViewportSize(narrow);
  await page.goto(`${appAddress}#/films`);
  await screenReady(page, "Films");
  await expect(searchField(page)).toHaveCount(0);
  const nav = await page.locator(".header__nav").boundingBox();
  if (!nav) throw new Error("no tab bar to measure");
  expect(narrow.width - (nav.x + nav.width)).toBeCloseTo(96, 0);

  await page.getByRole("link", { name: "Search", exact: true }).click();
  await screenReady(page, "Search");
  const field = searchField(page);
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("link", { name: "Films", exact: true })).toBeHidden();
  await page.keyboard.type("glass");
  await expect(results(page)).toHaveCount(2);

  await page.getByRole("link", { name: "Back to Films" }).click();
  await screenReady(page, "Films");
  await expect(page.getByRole("link", { name: "Search", exact: true })).toBeVisible();

  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  await page.getByRole("link", { name: "Back to Home" }).click();
  await screenReady(page, "Home");
});

test("under 600 px the field rides above the on-screen keyboard while typing, and Close returns it to the bar", async ({ page }) => {
  await page.setViewportSize(narrow);
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const field = searchField(page);
  await field.focus();
  await page.keyboard.type("glass");
  await expect(results(page)).toHaveCount(2);

  // A touch screen's keyboard shrinks the visual viewport; this one leaves the top 400 px showing.
  const keyboardTop = 400;
  await page.evaluate((top) => {
    const view = window.visualViewport;
    if (!view) throw new Error("no visual viewport");
    Object.defineProperty(view, "height", { configurable: true, value: top });
    view.dispatchEvent(new Event("resize"));
  }, keyboardTop);
  const close = page.getByRole("button", { name: "Close" });
  await expect(close).toBeVisible();
  const above = await field.boundingBox();
  if (!above) throw new Error("no field to measure");
  expect(above.y + above.height).toBeLessThanOrEqual(keyboardTop);
  await expect(page.getByRole("link", { name: "Back to Home" })).toBeHidden();

  await close.click();
  await expect(field).not.toBeFocused();
  await expect(field).toHaveValue("glass");
  await expect(close).toHaveCount(0);
  const back = await field.boundingBox();
  if (!back) throw new Error("no field to measure");
  expect(back.y).toBeGreaterThan(keyboardTop);
  await expect(page.getByRole("link", { name: "Back to Home" })).toBeVisible();
});

for (const size of [wide, narrow, { width: 320, height: 640 }]) {
  test(`at ${size.width} wide the keyboard alone searches and opens a result, with no sideways scroll`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(`${appAddress}#/search`);
    await screenReady(page, "Search");
    await searchField(page).focus();
    await page.keyboard.type("winter");
    await page.keyboard.press("Enter");
    // A slow runner can settle a part of the query between keys; Enter's search is the one to walk.
    await expect(page.getByRole("status")).toHaveText("Results for winter");
    const first = page.getByRole("link", { name: /^Winter Crossing, Film · 2019/ });
    await expect(first).toBeVisible();

    for (let step = 0; step < 10; step += 1) {
      await page.keyboard.press("Tab");
      if (await first.evaluate((element) => element === document.activeElement)) break;
    }
    await expect(first).toBeFocused();
    await expect(first).toBeInViewport();
    expect(await sidewaysOverflow(page)).toBeLessThanOrEqual(0);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "Winter Crossing" })).toBeVisible();
  });
}

for (const size of [wide, narrow]) {
  test(`Search has no serious accessibility finding at ${size.width} wide`, async ({ page }) => {
    const violations = await watchPolicy(page);
    await page.setViewportSize(size);
    await page.goto(`${appAddress}#/search?q=winter`, { waitUntil: "networkidle" });
    await screenReady(page, "“winter”");
    await expect(results(page)).toHaveCount(3);
    await searchField(page).focus();
    const found = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
    const serious = found.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
    expect(serious).toEqual([]);
    expect(await violations()).toEqual([]);
  });
}
