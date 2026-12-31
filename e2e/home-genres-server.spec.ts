import { expect, test, type Page } from "@playwright/test";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { recordRequests, seedSignIn, type Sent } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, whose titles carry genres here: Drama, Mystery and Science
// Fiction with enough unwatched titles for a row, and Western with too few. Which row comes first changes by the day.
test.use({ storageState: emptyBrowser });

const genreHeadings = ["Drama you haven’t watched yet", "Mystery you haven’t watched yet", "Science Fiction you haven’t watched yet"];

async function cookie(page: Page, name: string, value: string) {
  await page.context().addCookies([{ name, value, url: fakeServerAddress }]);
}

async function openHome(page: Page) {
  await cookie(page, "fake-genres", "yes");
  const seed = await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
  return seed;
}

const row = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
// A genre stands between marks that keep its direction to itself, which a name holds but nothing reads.
const genreRow = (page: Page, genre: string) => page.getByRole("region", { name: new RegExp(`^\\W${genre}\\W you haven’t watched yet$`) });
const genreRows = (page: Page) => page.getByRole("region", { name: / you haven’t watched yet$/ });

function genreRequests(sent: readonly Sent[]) {
  return sent.map((request) => new URL(request.url)).filter((address) => address.searchParams.has("genre"));
}

// The address changes before the title's page replaces Home, so wait for Home to go.
async function leftForTitle(page: Page) {
  await expect(page).toHaveURL(/#\/title\//);
  await expect(page.getByRole("heading", { level: 1, name: "Home", exact: true })).toHaveCount(0);
}

// Every genre row's heading and cards, as they stand.
function shown(page: Page) {
  return genreRows(page).evaluateAll((rows) => rows.map((each) => ({
    heading: each.querySelector("h2")?.textContent,
    cards: Array.from(each.querySelectorAll("a"), (card) => card.getAttribute("href")),
  })));
}

test("genre rows of unwatched titles are added at the foot, moving neither focus nor the page", async ({ page }) => {
  const sent = recordRequests(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route((address) => address.searchParams.has("genre"), async (route) => {
    await held;
    await route.continue();
  });
  await openHome(page);
  const card = row(page, "Recently added").getByRole("link").nth(1);
  await card.focus();
  await expect.poll(() => genreRequests(sent).length).toBe(2);
  const scrolled = await page.evaluate(() => window.scrollY);
  await expect(genreRows(page)).toHaveCount(0);

  release();
  await expect(genreRows(page)).toHaveCount(3);
  await expect(card).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  const headings = await genreRows(page).getByRole("heading").allTextContents();
  // The heading holds its genre apart from the words around it, with marks that aren't read.
  expect(headings.map((heading) => heading.replace(/[⁨⁩]/g, "")).toSorted()).toEqual(genreHeadings);
  // Films and shows share a row, and its arrows are named by its genre.
  await expect(genreRow(page, "Drama").getByRole("link", { name: /^Atlas 2019/ })).toBeAttached();
  await expect(page.getByRole("button", { name: /^Scroll \WDrama\W forward$/, includeHidden: true })).toBeAttached();

  // One genre at a time, films and shows together, each the unwatched titles added last.
  const asked = genreRequests(sent);
  expect(asked.map((address) => address.searchParams.get("genre"))).toHaveLength(8);
  expect(asked.every((address) => address.search.includes("sort=added&order=desc") && address.searchParams.get("watched") === "false" && address.searchParams.get("limit") === "200")).toBe(true);
});

test("Back from a title returns to the same rows, where the viewer left them", async ({ page }) => {
  const sent = recordRequests(page);
  await openHome(page);
  await expect(genreRows(page)).toHaveCount(3);
  const before = await shown(page);
  const card = genreRows(page).nth(2).getByRole("link").nth(8);
  await card.focus();
  const scrolled = await page.evaluate(() => window.scrollY);
  const asked = genreRequests(sent).length;

  await page.keyboard.press("Enter");
  await leftForTitle(page);
  await page.goBack();
  await expect(card).toBeFocused();
  await expect(card).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  expect(await shown(page)).toEqual(before);
  expect(genreRequests(sent)).toHaveLength(asked);
});

test("a title watched while Home is open stays in its row", async ({ page }) => {
  const sent = recordRequests(page);
  await cookie(page, "fake-continue", "yes");
  const seed = await openHome(page);
  await expect(genreRows(page)).toHaveCount(3);
  const before = await shown(page);
  const asked = genreRequests(sent).length;
  // Watched on another device, then a mark here, which asks for Home's lists again.
  const marked = await page.request.put(`${fakeServerAddress}api/v1/titles/film-12/watched`, {
    headers: { "jellyscale-page-key": seed.key, origin: new URL(fakeServerAddress).origin },
    data: { watched: true },
  });
  expect(marked.status()).toBe(204);
  const continuing = row(page, "Continue watching");
  await continuing.getByRole("button", { name: "More for The Quiet Coast", exact: true }).click();
  await page.getByRole("menuitem", { name: "Mark as watched", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Marked as watched." })).toBeVisible();
  await expect(continuing.getByRole("link", { name: /The Quiet Coast/ })).toHaveCount(0);

  expect(await shown(page)).toEqual(before);
  // And on coming back from another screen.
  await genreRows(page).first().getByRole("link").first().click();
  await leftForTitle(page);
  await page.goBack();
  await expect(genreRows(page)).toHaveCount(3);
  expect(await shown(page)).toEqual(before);
  expect(genreRequests(sent)).toHaveLength(asked);
});

test("another profile's Home has rows of its own", async ({ page }) => {
  const sent = recordRequests(page);
  await cookie(page, "fake-profiles", "Maya,Sam");
  const seed = await openHome(page);
  await expect(genreRows(page)).toHaveCount(3);
  // Maya has watched all but five of the Mystery films.
  for (let film = 12; film < 17; film += 1) {
    await page.request.put(`${fakeServerAddress}api/v1/titles/film-${film}/watched`, {
      headers: { "jellyscale-page-key": seed.key, origin: new URL(fakeServerAddress).origin },
      data: { watched: true },
    });
  }
  await page.reload();
  await expect(genreRows(page)).toHaveCount(2);
  const asked = genreRequests(sent).length;

  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Switch profile/ }).press("Enter");
  await page.getByRole("menuitemradio", { name: "Sam" }).click();
  await expect(page.getByRole("button", { name: "Account", exact: true })).toHaveText("S");
  await expect(genreRows(page)).toHaveCount(3);
  expect(genreRequests(sent).length).toBeGreaterThan(asked);
});

test("there are no genre rows where a list failed", async ({ page }) => {
  const sent = recordRequests(page);
  await page.route((address) => address.pathname === "/api/v1/films" && !address.searchParams.has("genre"), (route) => route.fulfill({ status: 502, body: "" }));
  await openHome(page);
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(row(page, "Recently added")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(sent.filter((request) => new URL(request.url).pathname.endsWith("/filters"))).toEqual([]);
  await expect(genreRows(page)).toHaveCount(0);
});

test("a genre written as one long word wraps on a narrow screen", async ({ page }) => {
  const genre = "Dokumentarfilmgesellschaftsgeschichten";
  await page.setViewportSize({ width: 320, height: 640 });
  for (const kind of ["films", "shows"]) {
    await page.route(`**/api/v1/${kind}/filters`, (route) => route.fulfill({ json: { audioLanguages: [], genres: [genre], subtitleLanguages: [] } }));
  }
  // The fake has no such genre, so it answers with Drama's titles.
  await page.route((address) => address.searchParams.has("genre"), (route) => route.continue({ url: route.request().url().replace(genre, "Drama") }));
  await openHome(page);
  const heading = genreRows(page).getByRole("heading");
  await expect(heading).toContainText(genre);
  expect(await heading.evaluate((element) => element.scrollWidth <= element.clientWidth && element.getBoundingClientRect().right <= 320)).toBe(true);
});
