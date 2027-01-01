import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { words } from "../src/words.ts";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { recordRequests, seedSignIn, storedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, which serves its lists from the contract's examples
// among invented titles: 354 films in pages of 100, 129 of them under Y, none under X.
test.use({ storageState: emptyBrowser });

const sortName = words["sort.trigger"]({ order: words["sort.titleAscending"]() });
const films = `${fakeServerAddress}#/films`;
const shows = `${fakeServerAddress}#/shows`;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

function listRequests(sent: readonly { url: string }[], path: string): URL[] {
  return sent.map((request) => new URL(request.url)).filter((address) => address.pathname === path);
}

function refusal(reason: string, action: string, status: number) {
  return (route: Route) => route.fulfill({ status, json: { service: "jellyscale", reason, action } });
}

async function openSignedIn(page: Page, address: string) {
  await seedSignIn(page, page.request);
  await page.goto(address);
}

// Presses End on the grid until the count shows, each press nearing the end of the pages loaded.
async function loadToEnd(page: Page, count: RegExp) {
  await page.getByRole("grid").locator("[data-index='0']").focus();
  for (let press = 0; press < 10 && !(await page.getByText(count).isVisible()); press += 1) {
    await page.keyboard.press("End");
    await page.waitForTimeout(200);
  }
  await expect(page.getByText(count)).toBeVisible();
}

test("Films loads the server's pages only as the viewer nears the end, in its title order, with no filter on", async ({ page }) => {
  const sent = recordRequests(page);
  await openSignedIn(page, films);
  const grid = page.getByRole("grid", { name: "Films" });
  // Digits first; a missing year is left out of the card; no poster gives a type card.
  await expect(grid.locator("[data-index='0']")).toHaveAccessibleName("12 Rooms, 2004, no picture");
  await expect(page.getByRole("link", { name: "Émile, no picture", exact: true })).toBeVisible();
  // The server gives no count, so none shows until every page is in.
  await expect(page.getByText(/^\d+ films$/)).toHaveCount(0);
  expect(listRequests(sent, "/api/v1/films")).toHaveLength(1);
  await expect(page.getByRole("button", { name: sortName })).toBeVisible();
  await expect(page.getByRole("button", { name: "Not watched yet" })).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByRole("button", { name: "Clear all" })).toHaveCount(0);

  await loadToEnd(page, /^354 films$/);
  const pages = listRequests(sent, "/api/v1/films");
  expect(pages).toHaveLength(4);
  expect(pages.every((address) => address.searchParams.get("sort") === "name")).toBe(true);
  expect(pages[0]?.searchParams.get("from")).toBeNull();
  expect(pages.slice(1).every((address) => address.searchParams.get("from"))).toBe(true);
});

test("a film's card opens its page", async ({ page }) => {
  await openSignedIn(page, films);
  const card = page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true });
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${fakeServerAddress}#/title/film-rooms`);
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeFocused();
});

async function letterPlaces(page: Page): Promise<Map<string, string>> {
  const answer = page.waitForResponse((response) => new URL(response.url()).pathname === "/api/v1/films/letters");
  await openSignedIn(page, films);
  const starts: { letters: { letter: string; from: string }[] } = await (await answer).json();
  return new Map(starts.letters.map((entry) => [entry.letter, entry.from]));
}

test("a letter not loaded yet starts the list at the server's place for it, and the letters lead back to the titles before it", async ({ page }) => {
  const sent = recordRequests(page);
  const places = await letterPlaces(page);
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeVisible();

  const letters = page.getByRole("navigation", { name: "Letters" });
  // No film starts with X, so the index skips it.
  await expect(letters.getByRole("button", { name: "Jump to X" })).toHaveCount(0);
  await letters.getByRole("button", { name: "Jump to Z" }).click();
  const zephyr = page.getByRole("link", { name: "Zephyr 1, 1973, no picture", exact: true });
  await expect(zephyr).toBeFocused();
  await expect(zephyr).toHaveAttribute("data-index", "0");
  expect(listRequests(sent, "/api/v1/films").map((address) => address.searchParams.get("from"))).toEqual([null, places.get("Z")]);

  await letters.getByRole("button", { name: "Jump to A" }).click();
  await expect(page.getByRole("link", { name: /^Amber 1, / })).toBeFocused();
});

test("a letter longer than a page is listed whole, page after page, before the next letter", async ({ page }) => {
  const sent = recordRequests(page);
  const places = await letterPlaces(page);
  await page.getByRole("navigation", { name: "Letters" }).getByRole("button", { name: "Jump to Y" }).click();
  await expect(page.getByRole("link", { name: "Yarrow 1, 1972, no picture", exact: true })).toBeFocused();
  const zephyr = page.getByRole("link", { name: "Zephyr 1, 1973, no picture", exact: true });
  for (let press = 0; press < 6 && (await zephyr.count()) === 0; press += 1) {
    await page.keyboard.press("End");
    await page.waitForTimeout(200);
  }
  // Nine Yarrows and 120 Yews, the last by name Yew 99, then Z.
  await expect(zephyr).toHaveAttribute("data-index", "129");
  await expect(page.getByRole("link", { name: "Yew 99, no picture", exact: true })).toHaveAttribute("data-index", "128");
  const asked = listRequests(sent, "/api/v1/films").map((address) => address.searchParams.get("from"));
  expect(asked[1]).toBe(places.get("Y"));
});

test("a letter jump the server fails asks once, offers Try again, and reaches the list when the server answers", async ({ page }) => {
  await openSignedIn(page, films);
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeVisible();
  let asked = 0;
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    asked += 1;
    await refusal("unavailable", "retry", 503)(route);
  });
  // On the letters, End chooses the last one, Z.
  await page.getByRole("navigation", { name: "Letters" }).focus();
  await page.keyboard.press("End");
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load your films.");
  await expect(tryAgain).toBeFocused();

  // A second failure is the second request: nothing was asked in between.
  await page.keyboard.press("Enter");
  await expect(tryAgain).toBeFocused();
  expect(asked).toBe(2);

  await page.unrouteAll();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeFocused();
});

test("a later page that fails during a letter jump ends the jump, so Try again reads only that page", async ({ page }) => {
  const sent = recordRequests(page);
  // Without the letters' places, the jump looks for its letter page by page.
  await page.route((address) => address.pathname === "/api/v1/films/letters", refusal("unavailable", "retry", 503));
  await page.route((address) => address.pathname === "/api/v1/films" && address.searchParams.has("from"), refusal("unavailable", "retry", 503));
  await openSignedIn(page, `${films}?sort=newest`);
  await page.getByRole("navigation", { name: "Letters" }).getByRole("button", { name: "Jump to Z" }).click();
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load more films.");

  await page.unrouteAll();
  const before = listRequests(sent, "/api/v1/films").length;
  await tryAgain.click();
  await expect(page.getByRole("grid", { name: "Films" }).locator("[data-index='100']")).toBeFocused();
  expect(listRequests(sent, "/api/v1/films")).toHaveLength(before + 1);
});

test("Back to the earlier order returns to the place in it, loading that far again", async ({ page }) => {
  await openSignedIn(page, `${films}?sort=newest`);
  const grid = page.getByRole("grid", { name: "Films" });
  await grid.locator("[data-index='0']").focus();
  await page.keyboard.press("End");
  await expect(grid.locator("[data-index='100']")).toBeAttached();
  await page.keyboard.press("End");
  await expect(grid.locator("[data-index='199']")).toBeFocused();
  const place = await page.evaluate(() => window.scrollY);

  await page.getByRole("navigation", { name: "Letters" }).getByRole("button", { name: "Jump to Z" }).click();
  await expect(page.getByRole("link", { name: "Zephyr 1, 1973, no picture", exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Back to Newest added" }).click();
  // The grid's rows sit on fractional heights, so the place it restores can land a pixel off the one it left; the card
  // the viewer stopped on is the promise, and it stays in view.
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - place)).toBeLessThanOrEqual(1);
  await expect(grid.locator("[data-index='199']")).toBeInViewport();
});

test("a later page that fails keeps the titles shown and offers Try again after them", async ({ page }) => {
  await page.route((address) => address.pathname === "/api/v1/films" && address.searchParams.has("from"), refusal("unavailable", "retry", 503));
  await openSignedIn(page, films);
  const grid = page.getByRole("grid", { name: "Films" });
  await grid.locator("[data-index='0']").focus();
  await page.keyboard.press("End");
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load more films.");
  await expect(tryAgain).toBeVisible();
  await expect(grid.locator("[data-index='99']")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeFocused();

  await page.unrouteAll();
  await tryAgain.click();
  await expect(tryAgain).toHaveCount(0);
  // Focus left with Try again goes on to the page's first title.
  await expect(grid.locator("[data-index='100']")).toBeFocused();
});

test("Try again on a later page says it is loading while it waits, and says so again when it fails again", async ({ page }) => {
  let release = () => {};
  let asked = 0;
  await page.route((address) => address.pathname === "/api/v1/films" && address.searchParams.has("from"), async (route) => {
    asked += 1;
    if (asked > 1) {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    }
    await refusal("unavailable", "retry", 503)(route);
  });
  await openSignedIn(page, films);
  await page.getByRole("grid", { name: "Films" }).locator("[data-index='0']").focus();
  await page.keyboard.press("End");
  const tryAgain = page.getByRole("button", { name: "Try again" });
  const alert = page.getByRole("alert");
  await expect(alert).toHaveText("Couldn’t load more films.");

  // The line drawn for the first failure, to tell it from the one a second failure draws.
  await alert.locator("span:not(.icon)").evaluate((words) => words.setAttribute("data-first", ""));
  await tryAgain.focus();
  await page.keyboard.press("Enter");
  // The wait is heard and shown on the button, which keeps focus; the line shows no loading words.
  await expect(page.locator(".browse__state [role='status']")).toHaveText("Loading…");
  await expect(alert).toHaveText("Couldn’t load more films.");
  await expect(tryAgain).toHaveAttribute("aria-disabled", "true");
  await expect(tryAgain).toBeFocused();
  await page.keyboard.press("Enter");
  expect(asked).toBe(2);

  release();
  await expect(tryAgain).not.toHaveAttribute("aria-disabled");
  await expect(tryAgain).toBeFocused();
  // A second failure draws its line afresh, so it is announced again.
  await expect(alert).toHaveText("Couldn’t load more films.");
  await expect(alert.locator("[data-first]")).toHaveCount(0);
});

test("a list whose order changed is read again from its start, letters and all, on Try again", async ({ page }) => {
  const sent = recordRequests(page);
  await page.route((address) => address.pathname === "/api/v1/films" && address.searchParams.has("from"), refusal("list-changed", "reload", 400));
  await openSignedIn(page, films);
  const grid = page.getByRole("grid", { name: "Films" });
  await grid.locator("[data-index='0']").focus();
  await page.keyboard.press("End");
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(tryAgain).toBeVisible();

  await page.unrouteAll();
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    await held;
    await route.continue();
  });
  const before = sent.length;
  await tryAgain.focus();
  await page.keyboard.press("Enter");
  await expect(tryAgain).toHaveCount(0);
  // Focus waits on the heading while the list starts over, then goes to its first title.
  await expect(page.getByRole("heading", { name: "Films", level: 1 })).toBeFocused();
  release();
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeFocused();
  const again = sent.slice(before);
  expect(listRequests(again, "/api/v1/films")[0]?.searchParams.get("from")).toBeNull();
  expect(listRequests(again, "/api/v1/films/letters")).toHaveLength(1);
});

test("Sort asks the server for its order instead of sorting on the page", async ({ page }) => {
  const sent = recordRequests(page);
  await openSignedIn(page, films);
  await page.getByRole("button", { name: sortName }).click();
  await page.getByRole("menuitemradio", { name: "Newest added" }).click();

  await expect(page.getByRole("grid", { name: "Films" }).locator("[data-index='0']")).toHaveAccessibleName("North 10, 1969, no picture");
  const last = listRequests(sent, "/api/v1/films").at(-1);
  expect(last?.searchParams.get("sort")).toBe("added");
  expect(last?.searchParams.get("order")).toBe("desc");
});

test("a letter chosen in another order asks for title order and lands on that letter once it arrives", async ({ page }) => {
  await openSignedIn(page, `${films}?sort=newest`);
  await expect(page.getByRole("link", { name: "North 10, 1969, no picture", exact: true })).toBeVisible();
  await page.getByRole("navigation", { name: "Letters" }).getByRole("button", { name: "Jump to Z" }).click();
  await expect(page.getByText("Sorted by title, A to Z, to jump to Z.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Zephyr 1, 1973, no picture", exact: true })).toBeInViewport();
});

test("Shows come from the server too, each card giving its year", async ({ page }) => {
  await openSignedIn(page, shows);
  await expect(page.getByText(/^4 shows$/)).toBeVisible();
  const grid = page.getByRole("grid", { name: "Shows" });
  await expect(grid.locator("[data-index='0']")).toHaveAccessibleName("Atlas, 2019, no picture");
  await expect(grid.locator("[data-index='1']")).toHaveAccessibleName("The Harbour, 2012");
  await expect(page.getByRole("link", { name: "Under the Ice, no picture", exact: true })).toBeVisible();
});

test("an empty library says films added to the server show up here, under its own heading", async ({ page }) => {
  await page.route((address) => address.pathname === "/api/v1/films", (route) => route.fulfill({ json: { films: [], next: null } }));
  await openSignedIn(page, films);
  await expect(page.getByRole("heading", { name: "No films yet", level: 2 })).toBeVisible();
  await expect(page.getByText(`Films added to ${new URL(fakeServerAddress).host} show up here.`)).toBeVisible();
  await expect(page.getByText(/^0 films$/)).toBeVisible();
  // Nothing on the page had focus, so the words saying the list is empty don't take it.
  await expect(page.locator("#browse-grid")).not.toBeFocused();
});

const longLabel = "Extended Cut Restored from the Original Camera Negative";

// Two cuts of one film, a part with no year, a long label, a blank one, one in Arabic and one carrying a direction override.
const labeledFilms = [
  { id: "film-rooms", name: "12 Rooms", year: 2004, label: null, poster: null, widePicture: null },
  { id: "film-rooms-cut", name: "12 Rooms", year: 2004, label: "Director's Cut", poster: null, widePicture: null },
  { id: "film-emile-part", name: "Émile", year: null, label: "Pt 2", poster: null, widePicture: null },
  { id: "film-long-label", name: "Yew 1", year: 1999, label: longLabel, poster: null, widePicture: null },
  { id: "film-blank-label", name: "Yew 2", year: 2000, label: "  ", poster: null, widePicture: null },
  { id: "film-arabic-label", name: "Yew 3", year: 2001, label: "النسخة الممتدة", poster: null, widePicture: null },
  { id: "film-override-label", name: "Yew 4", year: 2002, label: "‮Extended‬", poster: null, widePicture: null },
];

test("a film's label tells two cuts of one film apart, on the card and in its name, and only the label is cut", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route((address) => address.pathname === "/api/v1/films", (route) => route.fulfill({ json: { films: labeledFilms, next: null } }));
  await openSignedIn(page, films);
  const grid = page.getByRole("grid", { name: "Films" });

  const theatrical = grid.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true });
  const cut = grid.getByRole("link", { name: "12 Rooms, 2004, Director's Cut, no picture", exact: true });
  await expect(theatrical).toBeVisible();
  await expect(cut).toBeVisible();
  await expect(cut.getByText("2004 · Director's Cut")).toBeVisible();
  await expect(theatrical.getByText("2004", { exact: true })).toBeVisible();
  await expect(theatrical.getByText("·")).toHaveCount(0);

  // With no year, the label stands alone.
  const part = grid.getByRole("link", { name: "Émile, Pt 2, no picture", exact: true });
  await expect(part.locator(".poster-card__meta")).toHaveText("Pt 2");

  // A long label is cut at its own end; the year stays whole, and the whole label is in the name and the tooltip.
  const long = grid.getByRole("link", { name: `Yew 1, 1999, ${longLabel}, no picture`, exact: true });
  await expect(long.getByText("1999", { exact: true })).toBeVisible();
  const label = long.locator(".card-meta__label");
  expect(await label.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await expect(long.locator(".poster-card__meta")).toHaveAttribute("title", longLabel);
  expect(await long.locator(".card-meta__facts").evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

  // A blank label is no label; a label's direction never reorders the words around it.
  await expect(grid.getByRole("link", { name: "Yew 2, 2000, no picture", exact: true })).toBeVisible();
  const arabic = grid.getByRole("link", { name: "Yew 3, 2001, النسخة الممتدة, no picture", exact: true });
  await expect(arabic.locator("bdi")).toHaveText("النسخة الممتدة");
  const override = grid.getByRole("link", { name: "Yew 4, 2002, Extended, no picture", exact: true });
  await expect(override.locator("bdi")).toHaveText("Extended");

  await cut.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${fakeServerAddress}#/title/film-rooms-cut`);
});

test("a type card shows the initial alone when its title needs four lines, and the title when three fit", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route((address) => address.pathname === "/api/v1/films", (route) => route.fulfill({ json: { films: [
    { id: "four-lines", name: "A Quiet Place Beneath the Pines", label: null, year: 2020, poster: null, widePicture: null },
    { id: "three-lines", name: "Dust on the Window", label: null, year: 2019, poster: null, widePicture: null },
  ], next: null } }));
  await openSignedIn(page, films);

  const fourLines = page.getByRole("link", { name: "A Quiet Place Beneath the Pines, 2020, no picture", exact: true });
  await expect(fourLines.locator(".type-card__initial")).toBeVisible();
  await expect(fourLines.locator(".type-card__initial")).toHaveAttribute("data-words", "Q");
  await expect(fourLines.locator(".type-card__title")).toBeHidden();

  const threeLines = page.getByRole("link", { name: "Dust on the Window, 2019, no picture", exact: true });
  await expect(threeLines.locator(".type-card__title")).toBeVisible();
  await expect(threeLines.locator(".type-card__initial")).toBeHidden();
});

test("Home's newest films tell two cuts of one film apart by their labels", async ({ page }) => {
  await page.route((address) => address.pathname === "/api/v1/films", (route) => route.fulfill({ json: { films: labeledFilms, next: null } }));
  await openSignedIn(page, fakeServerAddress);
  // The newest film leads, so the row holds the other cut of it.
  const lead = page.getByRole("region", { name: "12 Rooms" });
  await expect(lead.getByRole("button", { name: /^Play 12 Rooms/ })).toBeVisible();
  const row = page.getByRole("region", { name: "Recently added" });
  const cut = row.getByRole("link", { name: "12 Rooms 2004, Director's Cut, no picture", exact: true });
  await expect(cut.getByText("2004 · Director's Cut")).toBeVisible();
});

test("a server that can't answer for now replaces the grid with its reason and Try again, which loads the list", async ({ page }) => {
  await page.route((address) => address.pathname === "/api/v1/films", refusal("unavailable", "retry", 503));
  await openSignedIn(page, films);
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load your films.");
  await expect(tryAgain).toBeFocused();
  await expect(page.getByRole("grid", { name: "Films" })).toHaveCount(0);
  const findings = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(findings.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  await page.unrouteAll();
  await tryAgain.click();
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeVisible();
});

test("a request the server won't take says updating may fix it, with nothing to try again", async ({ page }) => {
  await page.route((address) => address.pathname === "/api/v1/films", refusal("invalid-request", "update-app", 400));
  await openSignedIn(page, films);
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load your films. Updating Octave may fix it.");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await expect(page.getByRole("alert")).toBeFocused();
});

test("a reason the app doesn't know gets the general message, never a blank screen", async ({ page }) => {
  await page.route((address) => address.pathname === "/api/v1/films", refusal("something-new", "ask-operator", 409));
  await openSignedIn(page, films);
  await expect(page.getByRole("alert")).toHaveText(`Couldn’t load your films. Ask whoever runs ${new URL(fakeServerAddress).host}.`);
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("an answer that isn't jellyscale's says the films couldn't load", async ({ page }) => {
  await page.route((address) => address.pathname === "/api/v1/films", (route) => route.fulfill({ status: 502, body: "Bad gateway" }));
  await openSignedIn(page, films);
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load your films.");
  await expect(page.getByRole("button", { name: "Try again" })).toBeFocused();
});

test("a quick answer never flashes the placeholders or the words saying the list is loading", async ({ page }) => {
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await route.continue();
  });
  await page.addInitScript(() => {
    // Anything the wait would show, noted the moment React draws it.
    new MutationObserver(() => {
      const loading = document.querySelector(".browse__count")?.textContent === "Loading…";
      if (document.querySelector("[data-placeholders]") || loading) document.documentElement.dataset.flashed = "";
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await openSignedIn(page, films);
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeVisible();
  expect(await page.evaluate(() => "flashed" in document.documentElement.dataset)).toBe(false);
});

test("a slow answer says the list is loading after a moment, then shows it", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    await held;
    await route.continue();
  });
  await openSignedIn(page, films);
  const count = page.locator(".browse__count");
  await expect(page.locator("[data-placeholders]")).toBeVisible();
  // Heard, not seen: the placeholders are the only sign on screen.
  await expect(count).toHaveText("Loading…");
  await expect(count.getByText("Loading…")).toHaveClass("visually-hidden");

  release();
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeVisible();
  await expect(count).not.toHaveText("Loading…");
  await expect(page.locator("[data-placeholders]")).toHaveCount(0);
});

test("a later page refused for a reason the app doesn't know is read again from the list's start when its action says reload", async ({ page }) => {
  const sent = recordRequests(page);
  await page.route((address) => address.pathname === "/api/v1/films" && address.searchParams.has("from"), refusal("something-new", "reload", 409));
  await openSignedIn(page, films);
  await page.getByRole("grid", { name: "Films" }).locator("[data-index='0']").focus();
  await page.keyboard.press("End");
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load more films.");

  await page.unrouteAll();
  const before = sent.length;
  await tryAgain.click();
  await expect(tryAgain).toHaveCount(0);
  const again = sent.slice(before);
  expect(listRequests(again, "/api/v1/films")[0]?.searchParams.get("from")).toBeNull();
});

test("an action the app doesn't know means Try again, even on a phone's narrowest window and by keyboard alone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route((address) => address.pathname === "/api/v1/shows", refusal("something-new", "something-else", 409));
  await openSignedIn(page, shows);
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load your shows.");
  await expect(tryAgain).toBeFocused();
  await expect(tryAgain).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.unrouteAll();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "Atlas, 2019, no picture", exact: true })).toBeVisible();
});

test("a later page that asks to reload, then fails again from the start, hands focus to Try again", async ({ page }) => {
  await page.route((address) => address.pathname === "/api/v1/films" && address.searchParams.has("from"), refusal("list-changed", "reload", 400));
  await openSignedIn(page, films);
  await page.getByRole("grid", { name: "Films" }).locator("[data-index='0']").focus();
  await page.keyboard.press("End");
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(tryAgain).toBeVisible();

  await page.unrouteAll();
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    await held;
    await refusal("unavailable", "retry", 503)(route);
  });
  await tryAgain.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Films", level: 1 })).toBeFocused();
  release();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load your films.");
  await expect(tryAgain).toBeFocused();
});

test("a quick answer in a new order never inherits the wait of the slow order before it", async ({ page }) => {
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    // Title order never answers; the newest first answers quickly.
    if (new URL(route.request().url()).searchParams.get("sort") !== "added") return;
    await new Promise((resolve) => setTimeout(resolve, 80));
    await route.continue();
  });
  await openSignedIn(page, films);
  await expect(page.locator("[data-placeholders]")).toBeVisible();
  await expect(page.locator(".browse__count")).toHaveText("Loading…");
  await page.evaluate(() => {
    // From the moment the new order is picked, anything the old wait showed is noted.
    document.addEventListener("click", (event) => {
      if (event.target instanceof Element && event.target.closest("[role='menuitemradio']")) document.documentElement.dataset.picked = "";
    }, { capture: true });
    new MutationObserver(() => {
      if (!("picked" in document.documentElement.dataset)) return;
      const loading = document.querySelector(".browse__count")?.textContent === "Loading…";
      if (document.querySelector("[data-placeholders]") || loading) document.documentElement.dataset.carried = "";
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });

  await page.getByRole("button", { name: sortName }).click();
  await page.getByRole("menuitemradio", { name: "Newest added" }).click();
  await expect(page.getByRole("grid", { name: "Films" }).locator("[data-index='0']")).toHaveAccessibleName("North 10, 1969, no picture");
  expect(await page.evaluate(() => "picked" in document.documentElement.dataset)).toBe(true);
  expect(await page.evaluate(() => "carried" in document.documentElement.dataset)).toBe(false);
});

test("a list that fails while the viewer is on another control leaves focus there, and its sort still asks again", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    await held;
    await refusal("unavailable", "retry", 503)(route);
  });
  await openSignedIn(page, films);
  const home = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home", exact: true });
  await home.focus();
  release();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load your films.");
  await expect(home).toBeFocused();

  await page.unrouteAll();
  await page.getByRole("button", { name: sortName }).click();
  await page.getByRole("menuitemradio", { name: "Newest added" }).click();
  await expect(page.getByRole("grid", { name: "Films" }).locator("[data-index='0']")).toHaveAccessibleName("North 10, 1969, no picture");
});

// Each action the contract knows, carried by a reason this release doesn't know, and a known reason's own action.
const refusalsByAction = [
  { reason: "wrong-origin", action: "update-app", status: 403, line: "Couldn’t load your films. Updating Octave may fix it.", control: undefined },
  { reason: "something-new", action: "retry", status: 409, line: "Couldn’t load your films.", control: "Try again" },
  { reason: "something-new", action: "sign-in", status: 409, line: "Couldn’t load your films.", control: "Sign in" },
  { reason: "something-new", action: "choose-another", status: 409, line: "Couldn’t load your films.", control: "Back to Home" },
];

for (const { reason, action, status, line, control } of refusalsByAction) {
  test(`a refusal for ${reason} carrying ${action} gives the next step that action names`, async ({ page }) => {
    await page.route((address) => address.pathname === "/api/v1/films", refusal(reason, action, status));
    await openSignedIn(page, films);
    await expect(page.getByRole("alert")).toHaveText(line);
    const ways = page.locator("#browse-grid").getByRole(control?.startsWith("Back") ? "link" : "button");
    if (!control) return expect(ways).toHaveCount(0);
    await expect(ways).toHaveAccessibleName(control);
    await expect(ways).toBeFocused();
  });
}

test("Back on a refusal that asks for something else returns Home, the parent screen, in the list's own entry", async ({ page }) => {
  await page.route((address) => address.pathname === "/api/v1/films", refusal("something-new", "choose-another", 409));
  await openSignedIn(page, films);
  const opened = await page.evaluate(() => window.history.length);
  await page.locator("#browse-grid").getByRole("link", { name: "Back to Home" }).click();
  await expect(page).toHaveURL(new RegExp(`^${fakeServerAddress}#/$`));
  expect(await page.evaluate(() => window.history.length)).toBe(opened);
});

test("Back on a refusal that asks for something else returns to the screen that opened the list, at the card and place left", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  await openSignedIn(page, shows);
  await loadToEnd(page, /^\d+ shows$/);
  await page.getByRole("grid").locator("[data-index='0']").focus();
  await page.keyboard.press("End");
  const card = page.locator("[data-focus-key]:focus");
  const name = await card.getAttribute("aria-label");
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(scrolled).toBeGreaterThan(0);

  await page.route((address) => address.pathname === "/api/v1/films", refusal("something-new", "choose-another", 409));
  // A press that leaves the card focused, as a mouse press does in Firefox.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Films", exact: true }).evaluate((link) => (link as HTMLElement).click());
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load your films.");
  const opened = await page.evaluate(() => window.history.length);

  // Named for where it goes, it goes back through history: no entry is added, and Shows is as it was left.
  await page.getByRole("link", { name: "Back to Shows", exact: true }).click();
  await expect(page).toHaveURL(shows);
  expect(await page.evaluate(() => window.history.length)).toBe(opened);
  await expect(card).toHaveAttribute("aria-label", name ?? "");
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolled);
});

test("Back with a title's page behind is named for the title it goes to", async ({ page }) => {
  await openSignedIn(page, `${fakeServerAddress}#/title/film-rooms`);
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
  await page.route((address) => address.pathname === "/api/v1/films", refusal("something-new", "choose-another", 409));

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Films", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load your films.");
  await expect(page.locator("#browse-grid").getByRole("link")).toHaveAccessibleName("Back to 12 Rooms");

  await page.getByRole("link", { name: "Back to 12 Rooms", exact: true }).click();
  await expect(page).toHaveURL(`${fakeServerAddress}#/title/film-rooms`);
});

test("returning to Films after a reload puts the card and place back when the titles arrive, however long they take", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  await openSignedIn(page, films);
  await loadToEnd(page, /^354 films$/);
  // The list's end is the card the viewer was on: the grid draws only the rows near it.
  await page.keyboard.press("End");
  const card = page.locator("[data-focus-key]:focus");
  const key = await card.getAttribute("data-focus-key");
  const scrolled = await page.evaluate(() => Math.round(window.scrollY));
  const nav = page.getByRole("navigation", { name: "Main" });

  // Away to Shows, and a reload: this page keeps the place, and has no titles at all.
  await nav.getByRole("link", { name: "Shows", exact: true }).evaluate((link) => (link as HTMLElement).click());
  await screenReady(page, "Shows");
  await page.reload();
  await screenReady(page, "Shows");

  // Films is asked for and held, so the card and the place can only come back once the titles do.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    await held;
    await route.continue();
  });
  await nav.getByRole("link", { name: "Films", exact: true }).evaluate((link) => (link as HTMLElement).click());
  await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeFocused();
  await expect(page.getByRole("grid", { name: "Films" })).toHaveCount(0);

  release();
  await expect(page.locator(`[data-focus-key="${key}"]`)).toBeFocused();
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBe(scrolled);
});

test("the faint wordmark shows below an empty list where it clears the words, and steps aside where it would reach them", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await page.route((address) => address.pathname === "/api/v1/films", (route) => route.fulfill({ json: { films: [], next: null } }));
  await openSignedIn(page, films);
  await expect(page.getByRole("heading", { name: "No films yet" })).toBeVisible();
  const mark = page.locator(".faint-wordmark");
  await expect(mark).toBeVisible();

  await page.setViewportSize({ width: 320, height: 300 });
  await expect(mark).toBeHidden();
});

// A later page's Try again answered by a refusal whose action gives another way forward.
const changedActions = [
  { action: "choose-another", focused: (page: Page) => page.locator(".browse__state").getByRole("link", { name: "Back to Home" }) },
  { action: "ask-operator", focused: (page: Page) => page.getByRole("alert") },
];

for (const { action, focused } of changedActions) {
  test(`a later page's Try again answered with ${action} hands focus to the new way forward`, async ({ page }) => {
    let release = () => {};
    let asked = 0;
    await page.route((address) => address.pathname === "/api/v1/films" && address.searchParams.has("from"), async (route) => {
      asked += 1;
      if (asked === 1) return refusal("unavailable", "retry", 503)(route);
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await refusal("something-new", action, 409)(route);
    });
    await openSignedIn(page, films);
    await page.getByRole("grid", { name: "Films" }).locator("[data-index='0']").focus();
    await page.keyboard.press("End");
    const tryAgain = page.getByRole("button", { name: "Try again" });
    await tryAgain.focus();
    await page.keyboard.press("Enter");
    await expect(tryAgain).toHaveAttribute("aria-disabled", "true");

    release();
    await expect(tryAgain).toHaveCount(0);
    await expect(focused(page)).toBeFocused();
  });
}

for (const outcome of ["loads", "fails again"]) {
  test(`focus the viewer moves while Try again starts the list over stays where they put it when the list ${outcome}`, async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = 0;
    // One route for both answers: replacing it after the first failure can let the retry reach the real server.
    await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
      asked += 1;
      if (asked === 1) return refusal("unavailable", "retry", 503)(route);
      await held;
      if (outcome === "loads") return route.continue();
      await refusal("unavailable", "retry", 503)(route);
    });
    await openSignedIn(page, films);
    const tryAgain = page.getByRole("button", { name: "Try again" });
    await expect(tryAgain).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(tryAgain).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Films", level: 1 })).toBeFocused();
    const home = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home", exact: true });
    await home.focus();

    release();
    if (outcome === "loads") await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeVisible();
    else await expect(page.getByRole("alert")).toHaveText("Couldn’t load your films.");
    await expect(home).toBeFocused();
  });
}

test("Sign in on a list the server asks to sign in again takes this browser through the same server's sign-in and back", async ({ page }) => {
  const sent = recordRequests(page);
  await page.route((address) => address.pathname === "/api/v1/films", refusal("something-new", "sign-in", 409));
  await openSignedIn(page, films);
  const signIn = page.locator(".browse__state").getByRole("button", { name: "Sign in" });
  await expect(signIn).toBeFocused();

  await page.unrouteAll();
  await page.keyboard.press("Enter");
  await expect.poll(() => sent.filter((request) => new URL(request.url).pathname === "/api/v1/sign-in/web").length).toBeGreaterThan(0);
  await screenReady(page, "Films");
  await expect(page).toHaveURL(films);
});

test("a sign-in this browser already has stays when the trip can't start, and says why above Sign in", async ({ page }) => {
  await page.route((address) => address.pathname === "/api/v1/films", refusal("something-new", "sign-in", 409));
  await openSignedIn(page, films);
  const signIn = page.locator(".browse__state").getByRole("button", { name: "Sign in" });
  await expect(signIn).toBeFocused();

  // The server won't say it signs a browser in, so the trip stops before leaving for it.
  await page.route((address) => address.pathname === "/api", refusal("unavailable", "retry", 503));
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "Sign-in didn’t finish" })).toBeVisible();
  // The list stays as it was, with the notice above the button that asked; the sign-in screen never shows.
  await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Sign in", exact: true })).toHaveCount(0);
  await expect(signIn).toBeVisible();
  await expect(page).toHaveURL(films);

  // Nothing of the sign-in was thrown away: the next load finds this browser still signed in, on the same list.
  await page.unrouteAll();
  await page.reload();
  await expect(page.getByRole("grid", { name: "Films" })).toBeVisible();
});

test("a sign-in the server ends while the trip is under way leaves the viewer signed out, never signed in", async ({ page }) => {
  await page.route((address) => address.pathname === "/api/v1/films", refusal("something-new", "sign-in", 409));
  await openSignedIn(page, films);
  const signIn = page.locator(".browse__state").getByRole("button", { name: "Sign in" });
  await expect(signIn).toBeFocused();

  // The answer to the trip itself is the server ending this browser's sign-in, partway through the await.
  await page.route((address) => address.pathname === "/api", refusal("not-signed-in", "sign-in", 409));
  await page.keyboard.press("Enter");
  // Signed out: the sign-in screen says the sign-in ended, and nothing of the sign-in is kept.
  await expect(page.getByRole("heading", { level: 1, name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByText("This sign-in had already ended.", { exact: true })).toBeVisible();
  await expect(page.getByText("Sign-in didn’t finish")).toHaveCount(0);
  expect(await storedSignIn(page)).toBeNull();
});

test("the faint wordmark steps aside from the pill at the window's foot in a narrow window", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.route((address) => address.pathname === "/api/v1/films", refusal("unavailable", "retry", 503));
  await openSignedIn(page, films);
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load your films.");
  await expect(page.getByRole("button", { name: words["action.filters"]() })).toBeVisible();
  const mark = page.locator(".faint-wordmark");
  await expect(mark).toBeHidden();

  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(mark).toBeVisible();
});

const windows = [
  { name: "on a phone", viewport: { width: 390, height: 844 }, sort: words["action.filters"]() },
  { name: "in a wide window", viewport: { width: 1280, height: 720 }, sort: sortName },
];

for (const { name, viewport, sort } of windows) {
  test(`${name}, the sort, the letters and the placeholders hold their places while the list loads, so nothing moves when it arrives`, async ({ page }) => {
    await page.setViewportSize(viewport);
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
      await held;
      await route.continue();
    });
    await page.addInitScript(() => {
      // Where the letters are first drawn, read as React draws them, before any later measure could move them.
      new MutationObserver((_, observer) => {
        const letters = document.querySelector("#browse-letters");
        if (!letters) return;
        const box = letters.getBoundingClientRect();
        document.documentElement.dataset.lettersFirstBox = [box.left, box.top, box.width, box.height].map(Math.round).join(",");
        observer.disconnect();
      }).observe(document, { subtree: true, childList: true });
    });
    await openSignedIn(page, films);
    await expect(page.getByRole("button", { name: sort })).toBeVisible();
    const waiting = page.locator("[data-placeholders]");
    await expect(waiting).toBeVisible();
    // The first pictures, where the placeholders draw them and where the titles do.
    const boxes = (pictures: Locator) => pictures.evaluateAll((items) => items.slice(0, 6).map((item) => {
      const box = item.getBoundingClientRect();
      return [box.left, box.top, box.width, box.height].map(Math.round);
    }));
    const before = await boxes(waiting.locator(".picture"));

    release();
    const grid = page.getByRole("grid");
    await expect(grid.getByRole("link").nth(5)).toBeVisible();
    expect(await boxes(grid.locator(".picture"))).toEqual(before);
    const letters = page.getByRole("navigation", { name: "Letters" });
    await expect(letters).toBeVisible();
    const box = await letters.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return [rect.left, rect.top, rect.width, rect.height].map(Math.round).join(",");
    });
    expect(await page.evaluate(() => document.documentElement.dataset.lettersFirstBox)).toBe(box);
  });
}

test("Sort chosen while the list loads hands focus to the words saying the list is empty, never losing it", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    await held;
    await route.fulfill({ json: { films: [], next: null } });
  });
  await openSignedIn(page, films);
  await page.getByRole("button", { name: sortName }).focus();

  release();
  await expect(page.getByRole("heading", { name: "No films yet" })).toBeVisible();
  await expect(page.getByRole("button", { name: sortName })).toHaveCount(0);
  await expect(page.locator("#browse-grid")).toBeFocused();
});

test("Back to Films shows every title loaded at once, at the card and place left, and asking again moves nothing", async ({ page }) => {
  await openSignedIn(page, films);
  await loadToEnd(page, /^354 films$/);
  await page.keyboard.press("End");
  const last = page.getByRole("grid").locator("[data-index='353']");
  await expect(last).toBeFocused();
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(scrolled).toBeGreaterThan(0);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();

  // The list answers only when let go, so until then Films has only what it kept.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const sent = recordRequests(page);
  await page.route((address) => address.pathname.startsWith("/api/v1/films"), async (route) => {
    await held;
    await route.continue();
  });
  await page.evaluate(() => {
    new MutationObserver(() => {
      const counting = document.querySelector(".browse__count")?.textContent === "Loading…";
      if (counting || document.querySelector(".browse [data-placeholders]")) document.body.dataset.sawLoading = "yes";
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await page.goBack();
  await expect(last).toBeFocused();
  await expect(page.getByText(/^354 films$/)).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);

  // Every page shown is asked for again, one after another, from the start of the list.
  release();
  await expect.poll(() => listRequests(sent, "/api/v1/films").length).toBe(4);
  await page.waitForTimeout(300);
  await expect(last).toBeFocused();
  await expect(page.getByText(/^354 films$/)).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  expect(await page.evaluate(() => document.body.dataset.sawLoading)).toBeUndefined();
  expect(listRequests(sent, "/api/v1/films")).toHaveLength(4);
  expect(listRequests(sent, "/api/v1/films/letters")).toHaveLength(1);
});

test("Back from Details in a poster's menu returns to that poster when the list has to load again", async ({ page }) => {
  // Narrow, so the title's page draws its own Back.
  await page.setViewportSize({ width: 500, height: 500 });
  await openSignedIn(page, films);
  await loadToEnd(page, /^354 films$/);
  await page.keyboard.press("End");
  const card = page.locator("[data-focus-key]:focus");
  const poster = page.locator(`[data-focus-key="${await card.getAttribute("data-focus-key")}"]`);
  const ownBack = () => page.getByRole("link", { name: "Back to Films", exact: true }).press("Enter");
  for (const goBack of [ownBack, () => page.goBack()]) {
    await page.keyboard.press("Shift+F10");
    await expect(page.getByRole("menuitem", { name: "Details" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    // A reload keeps the history entry and none of the titles.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await goBack();
    await expect(poster).toBeFocused();
    await expect(poster).toBeInViewport();
  }
});

// Opens a film from Films, so the list is kept, and leaves the list to `answer` on the way back.
async function backToFilms(page: Page, answer: (route: Route) => Promise<void>) {
  await openSignedIn(page, films);
  await page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
  const asked = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/v1/films");
  await page.route((address) => address.pathname === "/api/v1/films", answer);
  await page.goBack();
  await asked;
}

test("a list the server refuses on asking again goes, and its words show", async ({ page }) => {
  await backToFilms(page, refusal("invalid-request", "update-app", 400));
  await expect(page.getByText("Updating Octave may fix it.")).toBeVisible();
  await expect(page.getByRole("grid")).toHaveCount(0);
});

for (const { left, shown } of [
  { left: "others are left", shown: (page: Page) => page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true }) },
  { left: "none are left", shown: (page: Page) => page.locator("#browse-grid") },
]) {
  test(`Back to a list left at a letter whose titles are all gone starts again from the top, where ${left}`, async ({ page }) => {
    await openSignedIn(page, films);
    await page.getByRole("navigation", { name: "Letters" }).getByRole("button", { name: "Jump to Z" }).click();
    await page.getByRole("link", { name: "Zephyr 1, 1973, no picture", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Zephyr 1" })).toBeVisible();

    const nothing = { films: [], next: null };
    await page.route((address) => address.pathname === "/api/v1/films", (route) => {
      const atZ = new URL(route.request().url()).searchParams.has("from");
      return atZ || left === "none are left" ? route.fulfill({ json: nothing }) : route.continue();
    });
    await page.route((address) => address.pathname === "/api/v1/films/letters", (route) => route.fulfill({ json: { letters: [] } }));
    await page.goBack();

    // The card the viewer opened is gone, so focus goes to the first title, or to the words saying there is none.
    await expect(shown(page)).toBeFocused();
    if (left === "none are left") await expect(page.getByRole("heading", { name: "No films yet", level: 2 })).toBeVisible();
    await expect(page.getByText("Loading…")).toHaveCount(0);
  });
}

test("a list that can't be reached on asking again stays as shown, and says nothing", async ({ page }) => {
  await backToFilms(page, (route) => route.abort());
  await page.waitForTimeout(300);
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
