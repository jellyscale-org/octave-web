import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, whose titles carry genres here: Western is Iris 2,
// Juniper 2 and Kestrel 2, Mystery ten films from Meadow 1 to Willow 1, and Drama the only one with a show, Atlas.
test.use({ storageState: emptyBrowser, viewport: { width: 1440, height: 900 } });

const phone = { width: 390, height: 844 };
const western = ["film-32", "film-33", "film-34"];
// Every film from Willow 1, and from Zephyr 1 with the one after them all: each name comes again 24 films on.
const willows = Array.from({ length: 9 }, (_, index) => `film-${21 + index * 24}`);
const zephyrsAndLast = [...Array.from({ length: 9 }, (_, index) => `film-${23 + index * 24}`), "film-tokyo"];
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function cookie(page: Page, name: string, value: string) {
  await page.context().addCookies([{ name, value, url: fakeServerAddress }]);
}

async function open(page: Page, path: string, genres = "yes") {
  await cookie(page, "fake-genres", genres);
  const { key } = await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/${path}`);
  return key;
}

const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
const notWatched = (page: Page) => button(page, "Not watched yet");
// A genre stands between marks that keep its direction to itself, which a name holds but nothing reads.
const genreIs = (page: Page, genre: string) => button(page, new RegExp(`^Genre: \\W?${genre}\\W?$`));
const genrePill = (page: Page) => button(page, /^Genre: /);
const cards = (page: Page) => page.getByRole("grid").getByRole("link");
const count = (page: Page, words: string) => expect(page.locator(".browse__count")).toHaveText(words);
const card = (page: Page, id: string) => page.locator(`#browse-grid a[href$="/title/${id}"]`);

async function pickGenre(page: Page, genre: string) {
  await genrePill(page).click();
  await page.getByRole("menuitemradio", { name: genre, exact: true }).click();
}

async function sortBy(page: Page, order: string) {
  await button(page, /^Sort by/).click();
  await page.getByRole("menuitemradio", { name: order, exact: true }).click();
}

async function goTo(page: Page, tab: "Home" | "Films" | "Shows") {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: tab, exact: true }).click();
  await screenReady(page, tab);
}

async function markFromMenu(page: Page, id: string) {
  await card(page, id).press("Shift+F10");
  const answered = page.waitForResponse((response) => response.url().endsWith(`/${id}/watched`));
  await page.getByRole("menuitem", { name: "Mark as watched", exact: true }).press("Enter");
  await answered;
  await expect(page.getByRole("menuitem")).toHaveCount(0);
}

// Watched on another device: this page hears nothing of it.
async function watchElsewhere(page: Page, key: string, ids: readonly string[]) {
  for (const id of ids) {
    const answer = await page.request.put(`${fakeServerAddress}api/v1/titles/${id}/watched`, { headers: { "jellyscale-page-key": key }, data: { watched: true } });
    expect(answer.status()).toBe(204);
  }
}

const fitsSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

// How much of the last row in view shows above the sheet's buttons.
function shownOfLastRow(sheet: Locator) {
  return sheet.locator(".filter-sheet").evaluate((box) => {
    const foot = box.getBoundingClientRect().bottom;
    const rows = Array.from(box.querySelectorAll(".sheet-row"), (row) => row.getBoundingClientRect());
    const last = rows.findLast((row) => row.top < foot);
    return last ? Math.min(1, (foot - last.top) / last.height) : 0;
  });
}

async function seriousFindings(page: Page) {
  const findings = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return findings.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
}

function refusal(reason: string, action: string, status: number) {
  return (route: Route) => route.fulfill({ status, json: { service: "jellyscale", reason, action } });
}

test("Films narrows to a genre and to what isn't watched yet, from its top, with its count and letters", async ({ page }) => {
  await open(page, "films");
  await page.getByRole("grid").locator("[data-index='0']").focus();
  await page.keyboard.press("End");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  await genreIs(page, "any").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio")).toHaveText(["Any genre", "Drama", "Mystery", "Science Fiction", "Western"]);
  await expect(page.getByRole("menuitemradio", { name: "Any genre" })).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(genreIs(page, "Western")).toBeFocused();
  await expect(cards(page)).toHaveCount(3);
  await count(page, "3 films");
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const letters = page.getByRole("navigation", { name: "Letters" }).getByRole("button", { name: /^Jump to/ });
  await expect(letters).toHaveCount(3);

  await markFromMenu(page, "film-33");
  await notWatched(page).focus();
  await page.keyboard.press("Space");
  await expect(notWatched(page)).toHaveAttribute("aria-pressed", "true");
  await expect(cards(page)).toHaveCount(2);
  await count(page, "2 films");
  await expect(letters).toHaveCount(2);
  await expect(notWatched(page)).toBeFocused();
  expect(await seriousFindings(page)).toEqual([]);

  await pickGenre(page, "Any genre");
  await expect(genreIs(page, "any")).toBeFocused();
  // A letter leads into the narrowed list, whose later pages follow it.
  await page.getByRole("button", { name: "Jump to Y" }).click();
  await expect(page.getByRole("link", { name: "Yarrow 1, 1972, no picture", exact: true })).toBeFocused();
  const zephyr = page.getByRole("link", { name: "Zephyr 1, 1973, no picture", exact: true });
  await expect(async () => {
    await page.keyboard.press("End");
    await expect(zephyr).toBeAttached({ timeout: 500 });
  }).toPass();
});

test("a film finished while Not watched yet is on stays through its page and back, and goes when the list next loads", async ({ page }) => {
  await open(page, "films");
  await notWatched(page).click();
  await pickGenre(page, "Western");
  await expect(cards(page)).toHaveCount(3);

  await card(page, "film-33").press("Enter");
  await page.getByRole("button", { name: "Mark as watched", exact: true }).click();
  await expect(page.getByRole("button", { name: "Watched", exact: true })).toBeVisible();
  await page.goBack();
  await screenReady(page, "Films");
  await expect(card(page, "film-33")).toBeFocused();
  await expect(cards(page)).toHaveCount(3);
  await count(page, "3 films");
  await expect(notWatched(page)).toHaveAttribute("aria-pressed", "true");
  await expect(genreIs(page, "Western")).toBeVisible();

  await sortBy(page, "Newest added");
  await expect(cards(page)).toHaveCount(2);
  await markFromMenu(page, "film-32");
  await expect(cards(page)).toHaveCount(2);
  // An order used before is asked for again, not brought back with what was finished since.
  await sortBy(page, "Title, A to Z");
  await expect(cards(page)).toHaveCount(1);

  // The last one, then another tab and back: nothing is left.
  await markFromMenu(page, "film-34");
  await expect(cards(page)).toHaveCount(1);
  await goTo(page, "Home");
  await goTo(page, "Films");
  await expect(page.getByRole("heading", { name: /^No \W?Western\W? films left to watch$/ })).toBeVisible();
  await expect(cards(page)).toHaveCount(0);
  await expect(notWatched(page)).toHaveAttribute("aria-pressed", "true");
  await button(page, "Show all films").press("Enter");
  await expect(notWatched(page)).toHaveAttribute("aria-pressed", "false");
  await expect(genreIs(page, "any")).toBeVisible();
  await expect(page.getByRole("grid").locator("[data-index='0']")).toBeFocused();
});

test("a letter whose last films were watched elsewhere leads to the films after it, to the top, or to the empty words", async ({ page }) => {
  const key = await open(page, "films");
  await notWatched(page).click();
  const jump = (letter: string) => page.getByRole("button", { name: `Jump to ${letter}`, exact: true });
  await expect(notWatched(page)).toHaveAttribute("aria-pressed", "true");
  await expect(jump("W")).toBeVisible();

  await watchElsewhere(page, key, willows);
  await jump("W").click();
  await expect(page.getByRole("link", { name: "Yarrow 1, 1972, no picture", exact: true })).toBeFocused();
  await expect(jump("W")).toHaveCount(0);

  await watchElsewhere(page, key, zephyrsAndLast);
  await jump("Z").click();
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeFocused();
  await expect(jump("Z")).toHaveCount(0);

  await page.route((address) => address.pathname === "/api/v1/films", (route) => route.fulfill({ json: { films: [], next: null } }));
  await jump("V").click();
  await expect(page.getByRole("heading", { name: "No films left to watch", exact: true })).toBeVisible();
  await expect(page.locator("#browse-grid")).toBeFocused();
});

test("Films and Shows keep their own choices, which end with a reload and with a change of profile, while the sort stays", async ({ page }) => {
  await cookie(page, "fake-profiles", "Maya,Sam");
  await open(page, "films");
  await sortBy(page, "Title, Z to A");
  await pickGenre(page, "Drama");
  await expect(cards(page)).toHaveCount(12);

  await goTo(page, "Shows");
  await expect(cards(page)).toHaveCount(4);
  await expect(genreIs(page, "any")).toBeVisible();
  await notWatched(page).click();
  await card(page, "show-atlas").press("Enter");
  await button(page, "Mark as watched").click();
  await page.getByRole("menuitemcheckbox", { name: "Whole show" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Mark as watched", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await screenReady(page, "Shows");
  await expect(cards(page)).toHaveCount(4);
  await goTo(page, "Films");
  await expect(genreIs(page, "Drama")).toBeVisible();
  await expect(notWatched(page)).toHaveAttribute("aria-pressed", "false");
  await expect(cards(page)).toHaveCount(12);
  await goTo(page, "Shows");
  await expect(notWatched(page)).toHaveAttribute("aria-pressed", "true");
  // Every regular episode of Atlas is watched, so it is gone now.
  await expect(cards(page)).toHaveCount(3);

  await page.reload();
  await expect(cards(page)).toHaveCount(4);
  await expect(notWatched(page)).toHaveAttribute("aria-pressed", "false");
  await goTo(page, "Films");
  await expect(genreIs(page, "any")).toBeVisible();
  await expect(button(page, /^Sort by/)).toContainText("Title, Z to A");

  await pickGenre(page, "Western");
  await expect(cards(page)).toHaveCount(3);
  await button(page, "Account").click();
  await page.getByRole("menuitem", { name: /^Switch profile/ }).click();
  await page.getByRole("menuitemradio", { name: "Sam", exact: true }).click();
  await screenReady(page, "Home");
  await goTo(page, "Films");
  await expect(genreIs(page, "any")).toBeVisible();
  await expect(notWatched(page)).toHaveAttribute("aria-pressed", "false");
});

test("an answer for an earlier choice that comes late changes neither the list, its count nor its letters", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const late: Promise<unknown>[] = [];
  await page.route((address) => address.searchParams.get("genre") === "Western", async (route) => {
    late.push(route.request().response());
    await held;
    await route.continue();
  });
  await open(page, "films");
  await pickGenre(page, "Western");
  await expect.poll(() => late.length).toBeGreaterThan(0);
  await pickGenre(page, "Mystery");
  await expect(cards(page)).toHaveCount(10);

  release();
  await Promise.allSettled(late);
  await count(page, "10 films");
  await expect(cards(page)).toHaveCount(10);
  for (const id of western) await expect(card(page, id)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Jump to M" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Jump to K" })).toHaveCount(0);
});

test("a chosen genre can still be seen and turned off once the genres can't be loaded or no longer hold it", async ({ page }) => {
  await open(page, "films");
  await pickGenre(page, "Western");
  await expect(cards(page)).toHaveCount(3);

  const genres = (address: URL) => address.pathname === "/api/v1/films/filters";
  const withoutWestern = page.waitForResponse((response) => genres(new URL(response.url())));
  await page.route(genres, (route) => route.fulfill({ json: { audioLanguages: [], genres: ["Drama"], subtitleLanguages: [] } }));
  const inGenre = (address: URL) => address.pathname === "/api/v1/films" && address.searchParams.has("genre");
  await page.route(inGenre, (route) => route.fulfill({ json: { films: [], next: null } }));
  await goTo(page, "Home");
  await goTo(page, "Films");
  await withoutWestern;
  await expect(page.getByRole("heading", { name: /^No \W?Western\W? films$/ })).toBeVisible();
  await genreIs(page, "Western").click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["Any genre", "Western", "Drama"]);
  await page.keyboard.press("Escape");

  await page.unrouteAll();
  await page.route(genres, refusal("unavailable", "retry", 503));
  await goTo(page, "Home");
  await goTo(page, "Films");
  await pickGenre(page, "Any genre");
  await expect(genreIs(page, "any")).toBeVisible();

  // Opened again, nothing is chosen and no genre is known, so there is no Genre; the rest still works.
  const refused = page.waitForResponse((response) => genres(new URL(response.url())));
  await page.reload();
  await refused;
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeVisible();
  await expect(notWatched(page)).toBeVisible();
  await expect(genrePill(page)).toHaveCount(0);
});

test("a genre whose name holds a comma, an accent and capitals is one genre", async ({ page }) => {
  await open(page, "films", "odd");
  await pickGenre(page, "Comédie, Film NOIR");
  await expect(genreIs(page, "Comédie, Film NOIR")).toBeVisible();
  await expect(cards(page)).toHaveCount(4);
  await expect(card(page, "film-35")).toBeVisible();
});

test("a genre with a very long name leaves the page as wide as the window, and is still read whole", async ({ page }) => {
  const long = "Documentary".repeat(18);
  await page.route((address) => address.pathname === "/api/v1/shows/filters", (route) => (
    route.fulfill({ json: { audioLanguages: [], genres: [long], subtitleLanguages: [] } })
  ));
  await page.setViewportSize({ width: 600, height: 844 });
  await open(page, "shows");
  await pickGenre(page, long);
  await expect(genreIs(page, long)).toBeVisible();
  await expect(page.getByRole("heading", { name: new RegExp(`^No \\W?${long}\\W? shows$`) })).toBeVisible();
  expect(await fitsSideways(page)).toBe(true);

  await page.setViewportSize({ width: 320, height: 640 });
  await button(page, /^Filter and sort/).click();
  const sheet = page.getByRole("dialog", { name: "Filter and sort", exact: true });
  await expect(sheet.getByRole("button", { name: `Genre ${long}`, exact: true })).toBeVisible();
  expect(await sheet.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await fitsSideways(page)).toBe(true);
});

test("on a phone one sheet holds the filters and the sort: each applies at once, the pill counts them, and Clear all keeps the sort", async ({ page }) => {
  await page.setViewportSize(phone);
  await open(page, "films");
  const pill = button(page, /^Filter and sort/);
  await expect(pill).toHaveAccessibleName("Filter and sort");
  await pill.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Filter and sort", exact: true });
  await expect(sheet.getByRole("radio", { name: "All", exact: true })).toBeChecked();
  await expect(sheet.getByRole("button", { name: "Clear all" })).toHaveAttribute("aria-disabled", "true");
  await sheet.getByRole("radio", { name: "All", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(sheet.getByRole("radio", { name: "Not watched yet" })).toBeChecked();
  await sheet.getByRole("radio", { name: "Newest added" }).click();
  await expect(sheet.getByRole("radio", { name: "Newest added" })).toBeChecked();
  expect(await seriousFindings(page)).toEqual([]);

  // The genres take the sheet's place, and Escape steps back out of them before it closes the sheet.
  const genreRow = sheet.getByRole("button", { name: /^Genre/ });
  await genreRow.focus();
  await page.keyboard.press("Enter");
  const genres = page.getByRole("dialog", { name: "Genre", exact: true });
  await expect(genres.getByRole("menuitemradio", { name: "Any genre" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(genres).toHaveCount(0);
  await expect(genreRow).toBeFocused();
  await genreRow.click();
  await genres.getByRole("menuitemradio", { name: "Western", exact: true }).click();
  await expect(genreRow).toBeFocused();
  await expect(genreRow).toHaveAccessibleName("Genre Western");
  // The page is out of reach under the sheet, so the sheet says the count itself.
  await expect(sheet.getByRole("status")).toHaveText("3 films");
  // Among the genres too, where the count of a choice made before they opened can come in.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const everyWestern = (address: URL) => address.pathname === "/api/v1/films" && !address.searchParams.has("watched");
  await page.route(everyWestern, async (route) => {
    await held;
    await route.continue();
  });
  await sheet.getByRole("radio", { name: "All", exact: true }).click();
  await genreRow.click();
  await expect(genres.getByRole("status")).toHaveText("");
  release();
  await expect(genres.getByRole("status")).toHaveText("3 films");
  await page.keyboard.press("Escape");
  await sheet.getByRole("radio", { name: "Not watched yet" }).click();
  await sheet.getByRole("button", { name: "Show 3 films", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(pill).toBeFocused();
  await expect(pill).toHaveAccessibleName("Filter and sort, 2 filters on");
  await expect(cards(page)).toHaveCount(3);

  // Close and a tap beside it close it too, back to the pill, changing nothing.
  for (const dismiss of [() => sheet.getByRole("button", { name: "Close", exact: true }).click(), () => page.mouse.click(phone.width / 2, 20)]) {
    await pill.click();
    await expect(sheet).toBeVisible();
    await dismiss();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(pill).toBeFocused();
    await expect(pill).toHaveAccessibleName("Filter and sort, 2 filters on");
  }

  await page.setViewportSize({ width: 320, height: 640 });
  await pill.click();
  expect(await sheet.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  // The orders go on past the foot here, and the last one in view is cut so that it shows.
  await expect.poll(() => shownOfLastRow(sheet)).toBeCloseTo(2 / 3, 1);
  await sheet.getByRole("button", { name: "Clear all" }).click();
  await expect(sheet.getByRole("radio", { name: "All", exact: true })).toBeChecked();
  await expect(genreRow).toHaveAccessibleName("Genre Any genre");
  await expect(sheet.getByRole("radio", { name: "Newest added" })).toBeChecked();
  await expect(sheet.getByRole("button", { name: "Show films", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(pill).toHaveAccessibleName("Filter and sort");
});

test("the filters stand over the list from 600 px wide, and focus on one goes to the pill that takes their place below it", async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 844 });
  await open(page, "films");
  await genrePill(page).focus();
  await expect(button(page, /^Sort by/)).toBeVisible();
  await expect(button(page, "Filter and sort")).toHaveCount(0);

  await page.setViewportSize({ width: 599, height: 844 });
  await expect(button(page, "Filter and sort")).toBeFocused();
  await expect(notWatched(page)).toHaveCount(0);
});
