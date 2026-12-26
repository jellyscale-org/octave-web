import { expect, test, type Page } from "@playwright/test";
import { initialScreenReady, screenReady } from "./ready.ts";
import { appAddress, emptyBrowser } from "./servers.ts";

const films = `${appAddress}#/films`;
const shows = `${appAddress}#/shows`;

test("five keys from page load reach the first film", async ({ page }) => {
  await page.goto(films);
  await initialScreenReady(page, "Films");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to films" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("grid", { name: "Films" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toHaveAccessibleName(/^7 Days South/);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "7 Days South" })).toBeVisible();
});

const screenColor = (page: Page) => page.evaluate(() => document.documentElement.dataset.titleColor ?? null);

test("the page takes the first title's color, and another's only once focus rests on it, never one only hovered", async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(films);
  await expect.poll(() => screenColor(page)).toMatch(/^\d+$/);
  const first = await screenColor(page);
  // Passing titles has to take less than the dwell, so hold time still until the test advances it.
  await page.clock.pauseAt(Date.now() + 5_000);
  const grid = page.getByRole("grid", { name: "Films" });
  await grid.getByRole("link").first().focus();

  // Passing titles leaves the ground alone, and each move starts the wait again. The clock must not run on until
  // the tab stop shows the card the viewer moved to, or a timer from the card passed before can fire after it.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(grid.locator("a[tabindex='0']")).toHaveAccessibleName(/^Blue Hour/);
  await page.clock.runFor(150);
  await page.keyboard.press("ArrowLeft");
  await expect(grid.locator("a[tabindex='0']")).toHaveAccessibleName(/^Ash and Amber/);
  await page.clock.runFor(150);
  expect(await screenColor(page)).toBe(first);
  await page.clock.runFor(400);
  await expect.poll(() => screenColor(page)).not.toBe(first);
  const rested = await screenColor(page);

  await grid.getByRole("link").nth(7).hover();
  await page.clock.runFor(1000);
  expect(await screenColor(page)).toBe(rested);

  await page.getByRole("link", { name: "Home", exact: true }).click();
  await screenReady(page, "Home");
  await page.getByRole("button", { name: /^Account/ }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await screenReady(page, "Settings");
  expect(await screenColor(page)).toBeNull();
});

test("leaving the grid before focus rests keeps the ground, and every new sort starts it again from its first title", async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${films}?sort=titleDesc`);
  await expect.poll(() => screenColor(page)).toMatch(/^\d+$/);
  const zeroHour = await screenColor(page);
  const grid = page.getByRole("grid", { name: "Films" });
  await expect(grid.getByRole("link").first()).toHaveAccessibleName(/^Zero Hour/);

  await grid.getByRole("link").first().focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Tab");
  await expect(grid.locator(":focus")).toHaveCount(0);
  await page.clock.runFor(1000);
  // The ground's color arrives from a picture's decode, not a timer, so it is waited for rather than read once.
  await expect.poll(() => screenColor(page)).toBe(zeroHour);

  await grid.getByRole("link").first().focus();
  for (let step = 0; step < 3; step += 1) await page.keyboard.press("ArrowRight");
  await page.clock.runFor(1000);
  await expect.poll(() => screenColor(page)).not.toBe(zeroHour);

  // Newest added starts with Zero Hour too, and still takes its color again.
  await page.getByRole("button", { name: /^Sort by/ }).click();
  await page.getByRole("menuitemradio", { name: "Newest added" }).click();
  await expect(grid.getByRole("link").first()).toHaveAccessibleName(/^Zero Hour/);
  await page.clock.runFor(1000);
  await expect.poll(() => screenColor(page)).toBe(zeroHour);
});

test("in a narrow window, a letter tapped on the strip leaves the ground alone, and a new sort takes its first title's", async ({ page }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto(`${films}?sort=newest`);
  await expect.poll(() => screenColor(page)).toMatch(/^\d+$/);
  const newestFirst = await screenColor(page);
  await page.goto(films);
  await expect.poll(() => screenColor(page)).toMatch(/^\d+$/);
  const titleFirst = await screenColor(page);

  const spots = await stripSpots(page);
  await page.mouse.click(spots.at("M").x, spots.at("M").y);
  await expect(page.getByRole("link", { name: /^Marrow and Stone/ })).toBeInViewport();
  await page.clock.runFor(1000);
  expect(await screenColor(page)).toBe(titleFirst);

  const pill = page.getByRole("button", { name: /^Sort: / });
  await pill.click();
  await page.getByRole("dialog", { name: "Sort by" }).getByRole("menuitemradio", { name: "Newest added" }).click();
  await expect(pill).toBeFocused();
  await page.clock.runFor(1000);
  expect(await screenColor(page)).toBe(newestFirst);
});

test("Films opens on a count, a poster grid and no buttons on the posters", async ({ page }) => {
  await page.goto(films);
  await expect(page.getByText(/^40 films$/)).toBeVisible();
  const grid = page.getByRole("grid", { name: "Films" });
  await expect(grid.getByRole("link")).toHaveCount(40);
  expect(await grid.locator("button").count()).toBe(0);
  await expect(grid.getByRole("gridcell")).toHaveCount(40);
  await expect(page.getByRole("link", { name: "Ash and Amber, 2024, no picture", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: /^7 Days South/ })).toBeVisible();
});

test("a card with no picture shows its title on its own color, with no letter behind it", async ({ page }) => {
  await page.goto(films);
  const card = page.getByRole("link", { name: "The Paper Orchard, 2021, no picture", exact: true });
  await expect(card.locator(".type-card__title")).toHaveAttribute("data-words", "The Paper Orchard");
  await expect(card.locator(".type-card__title")).toBeVisible();
  await expect(card.locator(".type-card__initial")).toBeHidden();
  await page.getByRole("button", { name: "Jump to P" }).click();
  await expect(card).toBeInViewport();
});

test("in the phone's layout a type card keeps a title that fits at the serif's minimum, and shows the initial alone for one that can't", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(films);
  const blueHour = page.getByRole("link", { name: "Blue Hour, 2025, no picture", exact: true });
  await expect(blueHour.locator(".type-card__title")).toBeVisible();
  await expect(blueHour.locator(".type-card__initial")).toBeHidden();

  // Home's narrower row has no room for "Northbound", one word, so its type card shows the initial alone there.
  await page.getByRole("link", { name: "Home", exact: true }).click();
  await screenReady(page, "Home");
  const northbound = page.getByRole("region", { name: "Recently added" }).getByRole("link", { name: /^Northbound/ });
  await expect(northbound.locator(".type-card__initial")).toBeVisible();
  await expect(northbound.locator(".type-card__initial")).toHaveAttribute("data-words", "N");
  await expect(northbound.locator(".type-card__title")).toBeHidden();

});

test("Films offers sort alone, with no watch filter, Finish by or Clear all", async ({ page }) => {
  await page.goto(films);
  await expect(page.getByText(/^40 films$/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^Sort by/ })).toHaveText("Title, A to Z");
  await expect(page.getByRole("group", { name: "Filters" })).toHaveCount(0);
  for (const name of [/^Not watched yet/, /^In progress/, /^Finish by/, /^Clear all/, /^Filter and sort/]) {
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  }
});

test("ArrowDown on Sort by opens its menu on the sort in use, the arrows move, and Escape returns focus to the button", async ({ page }) => {
  await page.goto(films);
  const sortBy = page.getByRole("button", { name: /^Sort by/ });
  await sortBy.focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemradio", { name: "Title, A to Z" })).toBeFocused();
  await expect(page.getByRole("menuitemradio", { name: "Title, A to Z" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemradio", { name: "Title, Z to A" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("menuitemradio", { name: "Title, A to Z" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitemradio", { name: "Title, A to Z" })).toHaveCount(0);
  await expect(sortBy).toBeFocused();
});

test("a filter named in the address or kept on this device leaves the whole list showing", async ({ page }) => {
  await page.goto(`${films}?filter=under`);
  await expect(page.getByText(/^40 films$/)).toBeVisible();
  await expect(page).toHaveURL(/#\/films\?filter=none$/);
  await page.goto(`${films}?filter=not-watched&filter=in-progress&finish=23:30`);
  await expect(page.getByText(/^40 films$/)).toBeVisible();

  await page.evaluate(() => localStorage.setItem("octave.web.browse-choices", JSON.stringify([["robin", { filmsFilters: ["not-watched", "in-progress"], filmsFinishBy: Date.now() + 3_600_000 }]])));
  await page.goto(films);
  await page.reload();
  await expect(page.getByText(/^40 films$/)).toBeVisible();
  await expect(page.getByRole("grid", { name: "Films" }).getByRole("link", { name: /^Borrowed Time/ })).toBeVisible();
});

test("full filters, their sheet and the sample filters stay unavailable before server filtering", async ({ page }) => {
  await page.goto(`${films}?filter=audio:Spanish&filter=genre:Drama&sheet=filters`);
  await expect(page.getByText(/^40 films$/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Filter and sort", exact: true })).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.getByText(/Audio in|Subtitles in|Genre|4K|HDR|Sample|Save as/)).toHaveCount(0);
});

test("sorting has its own address, one Back leaves the list, and each kind keeps its sort", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await page.getByRole("link", { name: "Films", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeFocused();
  await page.getByRole("button", { name: /^Sort by/ }).click();
  await expect(page.getByRole("menuitemradio", { name: "Title, A to Z" })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("menuitemradio", { name: "Newest added" }).click();
  await expect(page).toHaveURL(/sort=newest/);
  await expect(page.getByRole("grid", { name: "Films" }).getByRole("link").first()).toHaveAccessibleName(/^Zero Hour/);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await page.goForward();
  await expect(page).toHaveURL(/sort=newest/);
  await screenReady(page, "Films");
  await page.getByRole("link", { name: "Shows", exact: true }).click();
  await expect(page).toHaveURL(/#\/shows$/);
  await page.getByRole("button", { name: /^Sort by/ }).click();
  await expect(page.getByRole("menuitemradio", { name: "Title, A to Z" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Films", exact: true }).click();
  await expect(page).toHaveURL(/#\/films\?sort=newest$/);
  await expect(page.getByRole("button", { name: /^Sort by/ })).toBeVisible();
  await page.getByRole("button", { name: /^Sort by/ }).click();
  await expect(page.getByRole("menuitemradio", { name: "Newest added" })).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Shows" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeVisible();
});

test("a failed sort save keeps the current list and explains why", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException("Storage is full", "QuotaExceededError"); };
  });
  await page.goto(films);
  const firstTitle = page.getByRole("grid", { name: "Films" }).getByRole("link").first();
  await expect(firstTitle).toHaveAccessibleName(/^7 Days South/);
  await page.getByRole("button", { name: /^Sort by/ }).click();
  await page.getByRole("menuitemradio", { name: "Newest added" }).click();
  await expect(page.getByRole("alert")).toHaveText("Something went wrong in Octave. Try again.");
  await expect(page).toHaveURL(/#\/films$/);
  await expect(firstTitle).toHaveAccessibleName(/^7 Days South/);
  await page.getByRole("button", { name: /^Sort by/ }).click();
  await expect(page.getByRole("menuitemradio", { name: "Title, A to Z" })).toBeChecked();
  await page.keyboard.press("Escape");
  await page.goto(films);
  await expect(firstTitle).toHaveAccessibleName(/^7 Days South/);
  expect(errors).toEqual([]);
});

test("Films and Shows remember separate sorts after a reload without a sort in the address", async ({ page }) => {
  await page.goto(films);
  await page.getByRole("button", { name: /^Sort by/ }).click();
  await page.getByRole("menuitemradio", { name: "Newest added" }).click();
  await page.goto(films);
  await page.getByRole("button", { name: /^Sort by/ }).click();
  await expect(page.getByRole("menuitemradio", { name: "Newest added" })).toBeChecked();
  await page.keyboard.press("Escape");

  await page.goto(shows);
  await page.getByRole("button", { name: /^Sort by/ }).click();
  await page.getByRole("menuitemradio", { name: "Oldest added" }).click();
  await page.goto(shows);
  await page.getByRole("button", { name: /^Sort by/ }).click();
  await expect(page.getByRole("menuitemradio", { name: "Oldest added" })).toBeChecked();
  await page.keyboard.press("Escape");

  await page.goto(films);
  await page.getByRole("button", { name: /^Sort by/ }).click();
  await expect(page.getByRole("menuitemradio", { name: "Newest added" })).toBeChecked();
});

test("the letter index jumps to a letter and follows the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(films);
  const index = page.getByRole("navigation", { name: "Letters" });
  await expect(index).toBeVisible();
  await index.focus();
  await expect(page.getByRole("button", { name: "Jump to #" })).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("m");
  await expect(page.getByRole("button", { name: "Jump to M" })).toHaveAttribute("aria-current", "true");
  await expect(index).toBeFocused();
  await index.press("Enter");
  await expect(page.locator(":focus")).toHaveAccessibleName(/^Marrow and Stone/);
  await expect(page.getByRole("status")).toHaveText("");
});

test("a letter chosen in another order switches to title order, says so, and keeps it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(films);
  const sort = page.getByRole("button", { name: /^Sort by/ });
  await expect(sort).toHaveText("Title, A to Z");
  await sort.click();
  await page.getByRole("menuitemradio", { name: "Newest added" }).click();
  await expect(sort).toHaveText("Newest added");
  const index = page.getByRole("navigation", { name: "Letters" });
  await expect(index).toBeVisible();
  await expect(index.locator("[aria-current]")).toHaveCount(0);

  await page.getByRole("button", { name: "Jump to M" }).click();
  await expect(sort).toHaveText("Title, A to Z");
  await expect(page.getByRole("status")).toHaveText("Sorted by title, A to Z, to jump to M.");
  await expect(page.locator(":focus")).toHaveAccessibleName(/^Marrow and Stone/);
  await expect(page.getByRole("button", { name: "Jump to M" })).toHaveAttribute("aria-current", "true");
  await expect(page).toHaveURL(/#\/films$/);

  await page.reload();
  await expect(sort).toHaveText("Title, A to Z");
  await expect(page.getByRole("status")).toHaveText("");

  await sort.click();
  await page.getByRole("menuitemradio", { name: "Newest added" }).click();
  await expect(page.getByRole("grid", { name: "Films" }).getByRole("link").first()).toHaveAccessibleName(/^Zero Hour/);
});

test("after a new sort the letter index marks the top title's letter, not the one jumped to before", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(films);
  await page.getByRole("button", { name: "Jump to M" }).click();
  await expect(page.getByRole("button", { name: "Jump to M" })).toHaveAttribute("aria-current", "true");

  await page.getByRole("button", { name: /^Sort by/ }).click();
  await page.getByRole("menuitemradio", { name: "Title, Z to A" }).click();
  const topName = await page.getByRole("grid", { name: "Films" }).getByRole("link").first().getAttribute("aria-label");
  const index = page.getByRole("navigation", { name: "Letters" });
  await expect(index.locator("[aria-current]")).toHaveCount(1);
  await expect(index.locator("[aria-current]")).toHaveAccessibleName(`Jump to ${topName?.charAt(0).toUpperCase()}`);
  await expect(page.getByRole("button", { name: "Jump to M" })).not.toHaveAttribute("aria-current", "true");
});

test("modified letters do not jump the letter index", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(films);
  const index = page.getByRole("navigation", { name: "Letters" });
  await index.focus();
  await page.keyboard.press("Control+m");
  await expect(page.getByRole("button", { name: "Jump to #" })).toHaveAttribute("aria-current", "true");
  await expect(index).toBeFocused();
});

test("composing letters do not jump the letter index", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(films);
  const index = page.getByRole("navigation", { name: "Letters" });
  await index.focus();
  const prevented = await index.evaluate((element) => {
    const event = new KeyboardEvent("keydown", { key: "m", isComposing: true, bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(false);
  await expect(page.getByRole("button", { name: "Jump to #" })).toHaveAttribute("aria-current", "true");
  await expect(index).toBeFocused();
});

test("letter index arrows follow the drawn list when titles are Z to A", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${films}?sort=titleDesc`);
  const index = page.getByRole("navigation", { name: "Letters" });
  await index.focus();
  await page.keyboard.press("m");
  await expect(page.getByRole("button", { name: "Jump to M" })).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("button", { name: "Jump to N" })).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("button", { name: "Jump to M" })).toHaveAttribute("aria-current", "true");
});

test("in a short window, Skip to letters reaches the folded index, whose arrows move by column", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.goto(films);
  await initialScreenReady(page, "Films");
  await expect(page.getByRole("button", { name: "Jump to a letter", exact: true })).toHaveCount(0);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to letters" })).toBeFocused();
  await page.keyboard.press("Enter");
  const index = page.getByRole("navigation", { name: "Letters" });
  await expect(index).toBeFocused();

  const current = index.locator("[aria-current]");
  await page.keyboard.press("Home");
  await expect(current).toHaveAccessibleName("Jump to #");
  await page.keyboard.press("ArrowLeft");
  await expect(current).toHaveAccessibleName("Jump to #");
  await page.keyboard.press("ArrowRight");
  await expect(current).not.toHaveAccessibleName("Jump to #");
  await page.keyboard.press("ArrowLeft");
  await expect(current).toHaveAccessibleName("Jump to #");
  await page.keyboard.press("End");
  await expect(current).toHaveAccessibleName("Jump to Z");
  await expect(index.getByRole("button", { name: "Jump to Z" })).toBeInViewport({ ratio: 1 });
  await index.press("Enter");
  await expect(page.locator(":focus")).toHaveAccessibleName(/^Zero Hour/);
});

test("on a touch screen just past the narrow layout, every letter is reachable without the index scrolling", async ({ browser, browserName }) => {
  const context = await browser.newContext({
    viewport: { width: 701, height: 800 },
    hasTouch: true,
    isMobile: browserName === "chromium",
    storageState: emptyBrowser,
  });
  const page = await context.newPage();
  await page.goto(films);
  await screenReady(page, "Films");
  const index = page.getByRole("navigation", { name: "Letters" });
  await expect.poll(() => index.evaluate((element) => element.scrollHeight - element.clientHeight)).toBeLessThanOrEqual(0);
  for (const letter of ["#", "A", "M", "N", "Z"]) {
    await expect(index.getByRole("button", { name: `Jump to ${letter}` })).toBeInViewport({ ratio: 1 });
  }
  await context.close();
});

test("responsive letter controls keep focus across the breakpoint", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(films);
  const index = page.getByRole("navigation", { name: "Letters" });
  await index.focus();
  await page.setViewportSize({ width: 390, height: 640 });
  await expect(page.getByRole("navigation", { name: "Letters" }).getByRole("button", { name: "Jump to #" })).toBeFocused();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(index).toBeFocused();
  await page.getByRole("button", { name: /^Sort by/ }).focus();
  await page.setViewportSize({ width: 390, height: 640 });
  await expect(page.getByRole("button", { name: "Sort: Title, A to Z" })).toBeFocused();
});

test("a narrow window's sort pill names the order, and its sheet applies a choice and closes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto(films);
  const pill = page.getByRole("button", { name: "Sort: Title, A to Z" });
  await expect(pill).toHaveText("Title, A to Z");
  await expect(page.getByRole("button", { name: /^Filter and sort/ })).toHaveCount(0);
  await pill.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Sort by" });
  await expect(sheet.getByRole("menuitemradio", { name: "Title, A to Z", checked: true })).toBeFocused();
  await expect(sheet.getByRole("button", { name: /^Clear all|^Show/ })).toHaveCount(0);
  await sheet.getByRole("menuitemradio", { name: "Newest added" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page).toHaveURL(/sort=newest/);
  const newest = page.getByRole("button", { name: "Sort: Newest added" });
  await expect(newest).toBeFocused();
  await expect(page.getByRole("grid", { name: "Films" }).getByRole("link").first()).toHaveAccessibleName(/^Zero Hour/);

  await newest.click();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  await expect(newest).toBeFocused();
  await expect(page).toHaveURL(/sort=newest/);
});

test("ArrowDown on the narrow sort pill opens its sheet on the sort in use, and Escape returns focus to the pill", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto(films);
  const pill = page.getByRole("button", { name: "Sort: Title, A to Z" });
  await pill.focus();
  await page.keyboard.press("ArrowDown");
  const sheet = page.getByRole("dialog", { name: "Sort by" });
  await expect(sheet.getByRole("menuitemradio", { name: "Title, A to Z" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(pill).toBeFocused();
});

test("the Sort by sheet keeps Tab inside it, and a window widened while it is open hands focus to Sort", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto(films);
  await page.getByRole("button", { name: /^Sort: / }).click();
  const sheet = page.getByRole("dialog", { name: "Sort by" });
  const close = sheet.getByRole("button", { name: "Close" });
  await sheet.getByRole("menuitemradio", { name: "Oldest added" }).focus();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  // The rows are one stop, the one in use, and arrows move among them.
  await page.keyboard.press("Shift+Tab");
  await expect(sheet.getByRole("menuitemradio", { name: "Title, A to Z" })).toBeFocused();
  for (let step = 0; step < 6; step += 1) {
    await page.keyboard.press("Tab");
    await expect(sheet.locator(":focus")).toHaveCount(1);
  }

  await page.setViewportSize({ width: 720, height: 740 });
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Sort by/ })).toBeFocused();
});

test("while the Sort by sheet is open the list underneath stays still, and in a short window its rows scroll alone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto(films);
  await page.mouse.move(150, 300);
  await page.mouse.wheel(0, 600);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  const place = await page.evaluate(() => window.scrollY);
  await page.getByRole("button", { name: /^Sort: / }).click();
  const sheet = page.getByRole("dialog", { name: "Sort by" });
  await expect(sheet).toBeVisible();
  await page.mouse.move(150, 40);
  await page.mouse.wheel(0, 800);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.scrollY)).toBe(place);
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 320, height: 256 });
  await page.getByRole("button", { name: /^Sort: / }).click();
  const rows = sheet.getByRole("menu").locator("ul");
  await rows.evaluate((element) => element.scrollTo({ top: 0, behavior: "instant" }));
  const box = await rows.boundingBox();
  if (!box) throw new Error("no sheet");
  const before = await page.evaluate(() => window.scrollY);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 300);
  await expect.poll(() => rows.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});

for (const width of [320, 390, 600, 700]) {
  test(`at ${width} px the grid keeps two posters a row`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto(films);
    const grid = page.getByRole("grid", { name: "Films" });
    await expect(grid).toHaveAttribute("aria-colcount", "2");
    const row = grid.getByRole("row").first();
    await expect(row.getByRole("gridcell")).toHaveCount(2);
  });
}

test("in a 320 by 256 window every letter on the strip takes its own press and shows its focus clear of the top bar and the pill", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 256 });
  await page.goto(films);
  await screenReady(page, "Films");
  const { box, at } = await stripSpots(page);
  const pill = await page.getByRole("button", { name: /^Sort: / }).boundingBox();
  if (!pill) throw new Error("no sort pill");
  expect(pill.x + pill.width <= box.x || pill.y >= box.y + box.height).toBe(true);
  for (const letter of stripLetters) {
    const point = at(letter);
    const pressed = await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest(".letter-strip")), point);
    expect(pressed, letter).toBe(true);
  }

  const strip = page.getByRole("navigation", { name: "Letters" });
  await strip.getByRole("button", { name: "Jump to #" }).focus();
  for (const letter of ["A", "B", "C", "D"]) {
    await page.keyboard.press("ArrowDown");
    const focused = strip.getByRole("button", { name: `Jump to ${letter}` });
    await expect(focused).toBeFocused();
    const shown = await focused.evaluate((element) => {
      const spot = element.getBoundingClientRect();
      const found = document.elementFromPoint(spot.left + spot.width / 2, spot.top + spot.height / 2);
      return spot.top >= 0 && spot.bottom <= window.innerHeight && Boolean(found?.closest(".letter-strip"));
    });
    expect(shown, letter).toBe(true);
  }
  await expect(page.locator(".letter-strip__bubble")).toHaveText("D");
});

const stripLetters = [..."#ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

// The spot of a letter on the strip, which is one control shared by 27 letters top to bottom.
async function stripSpots(page: Page) {
  const box = await page.getByRole("navigation", { name: "Letters" }).boundingBox();
  if (!box) throw new Error("no letter strip");
  expect(box.width).toBeGreaterThanOrEqual(48);
  return {
    box,
    at: (letter: string) => ({ x: box.x + box.width / 2, y: box.y + (stripLetters.indexOf(letter) + 0.5) * (box.height / stripLetters.length) }),
  };
}

for (const size of [{ width: 320, height: 640 }, { width: 360, height: 740 }]) {
  test(`on an upright ${size.width} by ${size.height} phone the letter strip draws every letter above the sort pill and stays put as the page scrolls`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(films);
    await screenReady(page, "Films");
    const strip = page.getByRole("navigation", { name: "Letters" });
    await expect(strip.locator("li")).toHaveText(stripLetters);
    const before = await stripSpots(page);
    const pill = page.getByRole("button", { name: /^Sort: / });
    const pillBox = await pill.boundingBox();
    if (!pillBox) throw new Error("no sort pill");
    expect(before.box.y + before.box.height).toBeLessThanOrEqual(pillBox.y);

    await page.mouse.move(size.width / 2, size.height / 2);
    await page.mouse.wheel(0, 1600);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
    expect(await strip.boundingBox()).toEqual(before.box);
    expect(await pill.boundingBox()).toEqual(pillBox);
  });
}

test("a tap on a narrow window's letter strip in another order switches to title order, and Back returns to the place", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto(`${films}?sort=newest`);
  await screenReady(page, "Films");
  await expect(page.getByRole("button", { name: "Jump to a letter", exact: true })).toHaveCount(0);
  await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }));
  const spots = await stripSpots(page);

  // A spot whose letter has no films chooses the next letter that has some.
  await page.mouse.click(spots.at("T").x, spots.at("T").y);
  await expect(page.getByRole("button", { name: /^Sort: / })).toHaveText("Title, A to Z");
  await expect(page.getByRole("status")).toHaveText("Sorted by title, A to Z, to jump to U.");
  await expect(page.getByRole("link", { name: /^Uphill/ })).toBeInViewport();

  await page.getByRole("button", { name: "Back to Newest added" }).click();
  await expect(page.getByRole("button", { name: /^Sort: / })).toHaveText("Newest added");
  await expect(page).toHaveURL(/sort=newest/);
  await expect(page.getByRole("status")).toHaveText("");
  await expect(page.getByRole("button", { name: "Back to Newest added" })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600);
});

test("a finger on a narrow window's letter strip shows the letter large, moves the grid, and cancels when slid off", async ({ browser, browserName }) => {
  // Only Chromium takes touch moves from a test, through its DevTools protocol.
  test.skip(browserName !== "chromium", "touch moves need Chromium");
  const context = await browser.newContext({ viewport: { width: 390, height: 740 }, hasTouch: true, isMobile: true, storageState: emptyBrowser });
  const page = await context.newPage();
  await page.goto(films);
  await screenReady(page, "Films");
  const spots = await stripSpots(page);
  const touch = await context.newCDPSession(page);
  const large = page.locator(".letter-strip__bubble");
  const drag = async (path: readonly { x: number; y: number }[]) => {
    for (const [step, point] of path.entries()) {
      await touch.send("Input.dispatchTouchEvent", { type: step === 0 ? "touchStart" : "touchMove", touchPoints: [point] });
    }
  };

  // A drag slid off without choosing puts back the grid's place and its one Tab stop.
  const grid = page.getByRole("grid", { name: "Films" });
  const tabStop = grid.locator("a[tabindex='0']");
  await expect(tabStop).toHaveAccessibleName(/^7 Days South/);
  await drag([spots.at("A"), spots.at("N"), { x: spots.box.x - 80, y: spots.at("N").y }]);
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.getByRole("link", { name: /^7 Days South/ })).toBeInViewport();
  await expect(tabStop).toHaveAccessibleName(/^7 Days South/);

  await drag(["A", "E", "J", "M"].map(spots.at));
  await expect(large).toHaveText("M");
  await expect(page.getByRole("link", { name: /^Marrow and Stone/ })).toBeInViewport();
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(large).toHaveCount(0);
  await expect(page.getByRole("link", { name: /^Marrow and Stone/ })).toBeInViewport();
  await expect(page.getByRole("link", { name: /^7 Days South/ })).not.toBeInViewport();

  // Sliding off sideways before lifting puts the grid back where it was.
  const off = { x: spots.box.x - 80, y: spots.at("Z").y };
  await drag([spots.at("W"), spots.at("Z"), off]);
  await expect(large).toHaveCount(0);
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.getByRole("link", { name: /^Marrow and Stone/ })).toBeInViewport();
  await expect(page.getByRole("link", { name: /^Zero Hour/ })).not.toBeInViewport();
  await expect(tabStop).toHaveAccessibleName(/^Marrow and Stone/);
  await context.close();
});

test("a narrow window's letter strip is one Tab stop, reached by Skip to letters, whose arrows skip letters with no titles", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto(`${films}?sort=newest`);
  await initialScreenReady(page, "Films");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to letters" })).toBeFocused();
  await page.keyboard.press("Enter");
  const strip = page.getByRole("navigation", { name: "Letters" });
  await expect(strip.getByRole("button", { name: "Jump to #" })).toBeFocused();
  await expect(strip.getByRole("button", { name: "Jump to T" })).toHaveCount(0);

  await page.keyboard.press("End");
  await expect(strip.getByRole("button", { name: "Jump to Z" })).toBeFocused();
  for (const letter of ["Y", "X", "W", "V", "U", "S"]) {
    await page.keyboard.press("ArrowUp");
    await expect(strip.getByRole("button", { name: `Jump to ${letter}` })).toBeFocused();
  }
  await expect(page.locator(".letter-strip__bubble")).toHaveText("S");
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator(":focus")).not.toHaveAccessibleName(/^Jump to/);
  await page.keyboard.press("Tab");
  await expect(strip.getByRole("button", { name: "Jump to S" })).toBeFocused();

  // Nothing is chosen until Enter, which switches to title order and focuses the letter's first title.
  await expect(page.getByRole("button", { name: /^Sort: / })).toHaveText("Newest added");
  await page.keyboard.press("Enter");
  await expect(page.locator(":focus")).toHaveAccessibleName(/^Salt and Light/);
  await expect(page.getByRole("status")).toHaveText("Sorted by title, A to Z, to jump to S.");
});

test("a screen reader's press on a strip letter, a click with no pointer gesture, jumps and focuses the first title", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto(films);
  await screenReady(page, "Films");
  const letter = page.getByRole("navigation", { name: "Letters" }).getByRole("button", { name: "Jump to S" });
  await letter.dispatchEvent("click", { detail: 1 });
  await expect(page.locator(":focus")).toHaveAccessibleName(/^Salt and Light/);
});

test("a narrow window's sort pill stays in view, and a card the keyboard reaches is never left under it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto(films);
  const pill = page.getByRole("button", { name: /^Sort: / });
  await page.mouse.move(150, 500);
  await page.mouse.wheel(0, 1600);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(1000);
  await expect(pill).toBeInViewport({ ratio: 1 });

  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.getByRole("grid", { name: "Films" }).getByRole("link").first().focus();
  for (let step = 0; step < 6; step += 1) {
    await page.keyboard.press("ArrowDown");
    const pillBox = await pill.boundingBox();
    const cardBox = await page.locator(":focus").boundingBox();
    if (!pillBox || !cardBox) throw new Error("nothing to measure");
    expect(cardBox.y + cardBox.height).toBeLessThanOrEqual(pillBox.y);
  }
});

test("grid arrows move in two dimensions, and Tab enters and leaves the grid at the card last focused", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(films);
  await initialScreenReady(page, "Films");
  const grid = page.getByRole("grid", { name: "Films" });
  const links = grid.getByRole("link");
  const names = await links.evaluateAll((elements) => elements.map((element) => element.getAttribute("aria-label") ?? ""));
  const columns = await links.first().evaluate((first) => {
    const top = first.getBoundingClientRect().top;
    const gridElement = first.closest("[role=grid]");
    if (!gridElement) return 0;
    return [...gridElement.querySelectorAll("a")].filter((link) => Math.abs(link.getBoundingClientRect().top - top) < 1).length;
  });
  expect(columns).toBeGreaterThan(1);
  await links.first().focus();
  await expect(grid.locator("a[tabindex='0']")).toHaveCount(1);

  const nameAt = (index: number) => {
    const name = names[index];
    if (name === undefined) throw new Error(`no card at ${index}`);
    return name;
  };
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(":focus")).toHaveAccessibleName(nameAt(columns));
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(":focus")).toHaveAccessibleName(nameAt(columns + 1));
  await page.keyboard.press("ArrowUp");
  await expect(page.locator(":focus")).toHaveAccessibleName(nameAt(1));
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(":focus")).toHaveAccessibleName(nameAt(0));

  await page.keyboard.press("ArrowDown");
  await expect(page.locator(":focus")).toHaveAccessibleName(nameAt(columns));
  await page.keyboard.press("Tab");
  await expect.poll(() => page.evaluate(() => document.activeElement?.closest("[role=grid]")?.getAttribute("aria-label") ?? null)).not.toBe("Films");
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator(":focus")).toHaveAccessibleName(nameAt(columns));
});

test("Home and End jump through a crowded grid without blanking the app", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${appAddress}?crowd=12400#/films`);
  const first = page.getByRole("link", { name: /^7 Days South/ });
  await first.focus();
  await page.keyboard.press("End");
  const focused = page.locator(":focus");
  await expect(focused).toHaveAccessibleName(/^Zero Hour/);
  await expect(focused).toBeInViewport();
  await page.keyboard.press("Home");
  await expect(focused).toHaveAccessibleName(/^7 Days South/);
  await expect(focused).toBeInViewport();
  await expect(page.getByRole("grid", { name: "Films" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("resizing keeps a far-down title focused and revealed", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${appAddress}?crowd=12400#/films`);
  const first = page.getByRole("link", { name: /^7 Days South/ });
  await first.focus();
  await page.keyboard.press("End");
  const focused = page.locator(":focus");
  const focusKey = await focused.getAttribute("data-focus-key");
  for (const width of [720, 320]) {
    await page.setViewportSize({ width, height: 640 });
    await expect(focused).toHaveAttribute("data-focus-key", focusKey ?? "");
    await expect(focused).toHaveAccessibleName(/^Zero Hour/);
    await expect(focused).toBeInViewport();
  }
});

test("a poster opens its page and Back restores the place and the focused card", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  await page.goto(films);
  const grid = page.getByRole("grid", { name: "Films" });
  const card = page.getByRole("link", { name: /^The Paper Orchard/ });
  await card.evaluate((element) => element.scrollIntoView({ block: "center", behavior: "instant" }));
  const before = await page.evaluate(() => Math.round(window.scrollY));
  expect(before).toBeGreaterThan(0);
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "The Paper Orchard" })).toBeFocused();
  await page.goBack();
  await expect(card).toBeFocused();
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(before);
  await expect(grid).toBeVisible();
});

test("Shows has its own grid, each poster captioned with its title and year", async ({ page }) => {
  await page.goto(shows);
  await expect(page.getByText(/^\d+ shows$/)).toBeVisible();
  const card = page.getByRole("link", { name: /^After the Flood, 2026/ });
  await expect(card).toBeVisible();
  await expect(card.locator(".poster-card__meta")).toHaveText("2026");
});

test("a poster opens its page and offers no Resume, no place and no watched controls", async ({ page }) => {
  await page.goto(films);
  const grid = page.getByRole("grid", { name: "Films" });
  await expect(grid.getByRole("link", { name: "7 Days South, 2026, no picture", exact: true })).toBeVisible();
  await expect(grid.getByText(/min left/)).toHaveCount(0);
  const card = grid.getByRole("link", { name: /^Ice Bound/ });
  await card.click({ button: "right" });
  await expect(page.getByRole("menu")).toHaveCount(0);
  await card.focus();
  await card.press("Shift+F10");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await card.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Ice Bound" })).toBeVisible();
});

test("a crowded library mounts a screenful and keeps letters, keys and Back", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${appAddress}?crowd=12400#/films`);
  const grid = page.getByRole("grid", { name: "Films" });
  await expect(grid.getByRole("link").first()).toBeVisible();
  expect(await grid.getByRole("link").count()).toBeLessThan(200);
  expect(Number(await grid.getAttribute("aria-rowcount"))).toBeGreaterThan(1000);

  const index = page.getByRole("navigation", { name: "Letters" });
  await index.focus();
  await page.keyboard.press("z");
  await expect(page.getByRole("button", { name: "Jump to Z" })).toBeInViewport({ ratio: 1 });
  await expect(index).toBeInViewport({ ratio: 1 });
  await index.press("Enter");
  const focused = page.locator(":focus");
  await expect(focused).toHaveAccessibleName(/^X Marks the Spot|^Yarrow|^Z/);
  await expect(focused).toBeInViewport();

  await page.keyboard.press("End");
  await expect(focused).toHaveAccessibleName(/^Zero Hour/);
  await page.keyboard.press("ArrowLeft");
  const name = await focused.getAttribute("aria-label");
  const before = await page.evaluate(() => Math.round(window.scrollY));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  await page.goBack();
  await expect(focused).toHaveAttribute("aria-label", name ?? "");
  // Firefox restores a scroll this deep to within a rounded pixel.
  await expect.poll(() => page.evaluate((saved) => Math.abs(Math.round(window.scrollY) - saved), before)).toBeLessThanOrEqual(1);

  // Scrolled away, the one Tab stop stays mounted and the rows on screen arrive.
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(grid.getByRole("link", { name: /^7 Days South/ })).toBeInViewport();
  await expect(focused).toHaveAttribute("aria-label", name ?? "");
});

test("the page's height stays put as a crowded grid draws and undraws rows on the way down and back", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  await page.goto(`${appAddress}?crowd=12400#/films`);
  const grid = page.getByRole("grid", { name: "Films" });
  await expect(grid.getByRole("link").first()).toBeVisible();
  // Rows out of sight are stood in for by one gap, so most of the list is never drawn. Scrolling through those gaps
  // must not move the page: a drawn row and the gap standing in for it are the same height.
  expect(await grid.getByRole("link").count()).toBeLessThan(200);
  const height = () => page.evaluate(() => document.documentElement.scrollHeight);
  const deepest = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(deepest).toBeGreaterThan(10_000);
  const heights: number[] = [];
  for (const part of [0, 1 / 4, 1 / 2, 3 / 4, 1, 1 / 3, 0]) {
    await page.evaluate((top) => window.scrollTo({ top, behavior: "instant" }), Math.round(deepest * part));
    await page.waitForTimeout(150);
    heights.push(await height());
  }
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
});

test("a sort menu opens on the chosen sort and keeps focus on Tab", async ({ page }) => {
  await page.goto(`${films}?sort=newest`);
  await page.getByRole("button", { name: /^Sort by/ }).press("Enter");
  const chosen = page.getByRole("menuitemradio", { name: "Newest added" });
  await expect(chosen).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(chosen).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Sort by/ })).toBeFocused();
});

test("without Finish by, a film's label ends its meta line and is in its name", async ({ page }) => {
  await page.goto(`${appAddress}?crowd=1#/films`);
  const grid = page.getByRole("grid", { name: "Films" });
  await expect(grid.getByRole("link", { name: "The Understudies, 2017", exact: true })).toBeVisible();
  const cut = grid.getByRole("link", { name: "The Understudies, 2017, Director's Cut", exact: true });
  await expect(cut.locator(".poster-card__meta")).toHaveText("2017 · Director's Cut");
  await expect(cut.locator(".poster-card__meta")).toHaveAttribute("title", "Director's Cut");
  // With no year, the label stands alone.
  const workprint = grid.getByRole("link", { name: "Harbour Lights, Workprint", exact: true });
  await expect(workprint.locator(".poster-card__meta")).toHaveText("Workprint");
});

