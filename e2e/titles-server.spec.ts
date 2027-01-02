import AxeBuilder from "@axe-core/playwright";
import { createHash } from "node:crypto";
import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { fadesEnded } from "./ready.ts";
import { sizedLink } from "./pictures.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { signInButton, recordRequests, seedSignIn } from "./signIn.ts";
import { expectInUse, moreButton, moreRow, openList } from "./titleMore.ts";

// A release build signed in to the local fake of jellyscale, which answers getTitle with the contract's examples
// and invented titles for what the examples don't show: several versions, versions not ready, episodes spanning
// numbers or none, and episodes not ready. The Quiet Coast and The Harbour have posters; no title has a wide picture
// or a note, unless a test injects one.
// A window under 600 px wide; the wide window is tested at the end.
test.use({ storageState: emptyBrowser, viewport: { width: 599, height: 800 } });

const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const harbour = "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11";
// Pictures the fake serves, for the tests that inject a server-wide picture.
const servedWide = `/api/stream/v1/pictures/film-1/poster/${createHash("sha256").update("birch").digest("base64url")}`;
const servedPoster = `/api/stream/v1/pictures/film-2/poster/${createHash("sha256").update("cinder").digest("base64url")}`;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

function titleAddress(id: string, season?: string): string {
  return `${fakeServerAddress}#/title/${id}${season ? `/season/${season}` : ""}`;
}

async function openSignedIn(page: Page, address: string) {
  await seedSignIn(page, page.request);
  await page.goto(address);
}

function titleRequests(sent: readonly { url: string }[]): string[] {
  return sent.map((request) => new URL(request.url).pathname).filter((path) => path.startsWith("/api/v1/titles/"));
}

test("a film's card in Films opens its page from the server, with only what the server reports", async ({ page }) => {
  await openSignedIn(page, `${fakeServerAddress}#/films`);
  await page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeFocused();
  await expect(page.getByText("\u2068Director’s cut\u2069", { exact: true })).toBeVisible();
  await expect(page.locator(".title-card__facts")).toHaveText("2004");
  // The server remembers no place yet, so the film plays from its start; it serves no picture, description or cast,
  // so the stage holds the title's hue alone, and nothing invented stands in for the rest.
  await expect(page.getByRole("button", { name: /^12 Rooms, Play, 1 hour, 52 minutes, ends at / })).toBeVisible();
  await expect(page.locator(".title-card .type-card")).toBeVisible();
  await expect(page.locator(".title-card__description, .genre-chips, .title-facts")).toHaveCount(0);
  await expectInUse(page, "Mark as watched");
  await expect(page.getByRole("button", { name: /^12 Rooms, Play, 1 hour, 52 minutes, ends at \d/ })).toBeVisible();
});

test("a film's enriched facts show as the server sends them, read-only, with where they come from", async ({ page }) => {
  await openSignedIn(page, titleAddress(quietCoast));
  await expect(page.getByRole("heading", { level: 1, name: "The Quiet Coast" })).toBeVisible();
  // The genres are in the one line under the title, not chips.
  await expect(page.locator(".title-card__facts")).toHaveText("\u2068Drama\u2069, \u2068Mystery\u2069 · 1961");
  await expect(page.getByRole("list", { name: "Genres" })).toHaveCount(0);
  await expect(page.locator(".title-facts__description")).toHaveText("\u2068A keeper returns to a coast lashed by storms.\u2069");
  const credits = page.getByRole("region", { name: "Cast & Crew" });
  await expect(credits.getByRole("listitem")).toHaveText([/Director A\u2069 Director$/, /Performer A/, /Performer B/]);
  await expect(page.getByRole("term")).toHaveText(["Directed by", "Studio"]);
  await expect(page.getByRole("definition")).toHaveText(["\u2068Director A\u2069", "\u2068Studio One\u2069"]);
  await expect(page.getByText(`Facts and pictures come from ${new URL(fakeServerAddress).host}, which may take them from TMDB.`, { exact: true })).toBeVisible();
  // None of it is a link or a button; under 600 px the one row of people is the only focus stop, so the keyboard can
  // scroll it sideways.
  await expect(page.locator(".genre-chips, .title-facts").locator("a, button")).toHaveCount(0);
  await expect(page.locator(".genre-chips, .title-facts").locator("[tabindex]")).toHaveCount(1);
  await expect(credits.getByRole("list", { name: "Cast & Crew" })).toHaveAttribute("tabindex", "0");
  // The server sends a score of 7.8, and the page shows it at neither width.
  const score = page.getByText(/TMDB rating|\/ 10|7\.8/);
  await expect(score).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.getByRole("list", { name: "Genres" })).toBeVisible();
  await expect(score).toHaveCount(0);
});

test("a film whose score is its only fact shows no credits, details or source note", async ({ page }) => {
  await page.route(`**/api/v1/titles/${quietCoast}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const facts = { rating: 7.8, genres: [], description: null, director: null, cast: [], studio: null };
    await route.fulfill({ status: 200, json: { ...body, ...facts } });
  });
  await openSignedIn(page, titleAddress(quietCoast));
  await expect(page.getByRole("button", { name: /^The Quiet Coast, Play/ })).toBeVisible();
  await expect(page.locator(".title-facts")).toHaveCount(0);
  await expect(page.getByText(/TMDB|\/ 10/)).toHaveCount(0);
});

test("facts that are absent, blank or out of range are left out, and the rest show cleaned of controls", async ({ page }) => {
  await page.route(`**/api/v1/titles/${quietCoast}`, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const facts = { rating: 10.5, genres: ["", "  "], description: " \n ", director: null, cast: ["\u202e", ""], studio: "Studio\u202e One" };
    await route.fulfill({ status: 200, json: { ...body, ...facts } });
  });
  await openSignedIn(page, titleAddress(quietCoast));
  await expect(page.getByRole("heading", { level: 1, name: "The Quiet Coast" })).toBeVisible();
  await expect(page.locator(".genre-chips, .title-card__description")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: /^Cast/ })).toHaveCount(0);
  await expect(page.getByRole("term")).toHaveText(["Studio"]);
  await expect(page.getByRole("definition")).toHaveText(["\u2068Studio One\u2069"]);
  await expect(page.getByText(/^Facts and pictures come from /)).toBeVisible();
});

test("a film's versions are named by their picture, and choosing one changes its running time and tracks", async ({ page }) => {
  await openSignedIn(page, titleAddress("film-rooms"));
  const more = moreButton(page);
  await openList(page, "Subtitles Off");
  await expect(page.getByRole("menuitemradio")).toHaveText([
    "Off", "English", "English · Deaf & hard of hearing", "French · Signs & foreign", "Japanese",
  ]);
  // Under 600 px wide, More is a bottom sheet with Close, headed by the title, or by the list a row opened.
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("heading", { name: "Subtitles" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet.getByRole("heading", { name: "12 Rooms" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Close", exact: true })).toBeVisible();
  await expect(moreRow(page, /^Audio English 5\.1/)).toBeVisible();
  await moreRow(page, "Version 4K").click();
  await expect(sheet.getByRole("menuitemradio", { name: "4K", exact: true, checked: true })).toBeFocused();
  await sheet.getByRole("menuitemradio", { name: "1080p", exact: true, checked: false }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(more).toBeFocused();
  await expect(page.getByRole("button", { name: /^12 Rooms, Play, 1 hour, 50 minutes, ends at \d/ })).toBeVisible();
  // The value in use stands at each row's end; this version has no subtitles, so their row opens nothing.
  await more.click();
  await expect(moreRow(page, "Version 1080p")).toBeEnabled();
  await expect(moreRow(page, /^Subtitles /)).toBeDisabled();
});

test("the contract's film has one ready version, so More has no Version", async ({ page }) => {
  await openSignedIn(page, titleAddress(quietCoast));
  await expect(page.getByRole("heading", { level: 1, name: "The Quiet Coast" })).toBeVisible();
  await expect(page.locator(".title-card__facts")).toHaveText("\u2068Drama\u2069, \u2068Mystery\u2069 · 1961");
  await moreButton(page).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Mark as watched", /^Audio /, "Subtitles Off", /^Picture limit/]);
});

test("a film with no ready version says it isn't ready to play, with no year it doesn't have", async ({ page }) => {
  await openSignedIn(page, titleAddress("film-emile"));
  await expect(page.getByRole("heading", { level: 1, name: "Émile" })).toBeVisible();
  await expect(page.getByText("Not ready to play yet.")).toBeVisible();
  await expect(page.locator(".title-card__facts")).toHaveCount(0);
  // With nothing to play there is no track to choose.
  await moreButton(page).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Mark as watched", /^Picture limit/]);
});

test("a show lists its episodes as the server does, asking for the episode Play names and no other", async ({ page }) => {
  const sent = recordRequests(page);
  await openSignedIn(page, `${fakeServerAddress}#/shows`);
  await page.getByRole("link", { name: "The Harbour, 2012", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "The Harbour" })).toBeFocused();
  await expect(page.locator(".title-card__facts")).toHaveText("2012 · 3 seasons");
  // Specials come last, and a season's own name stands for it.
  await expect(page.getByRole("tab")).toHaveText(["Season 1", "\u2068The Last Winter\u2069", "Specials"]);
  const rows = page.locator(".episode-row .visually-hidden");
  await expect(rows).toHaveText([
    "Episode 1, 41 min", "Episode 2, \u2068Low Tide\u2069, 42 min", "Episodes 4 and 5, \u2068The Long Night\u2069, 44 min", "Episodes 6 and 7, 46 min",
    "Episode 8, \u2068Unfinished\u2069, Not ready yet", "\u2068Pilot\u2069, 49 min", "Unnumbered episode, 49 min",
  ]);
  // The show's details and Play's episode's; what the profile keeps, asked of the show and of no episode; and what can
  // play here, asked of the episode Play plays and no other.
  await expect.poll(() => titleRequests(sent)).toHaveLength(4);
  const asked = titleRequests(sent);
  expect(asked.filter((path, index) => asked.indexOf(path) !== index)).toEqual([]);
  expect(asked.filter((path) => path.endsWith("/track-picks"))).toEqual([`/api/v1/titles/${harbour}/track-picks`]);
  expect(asked.filter((path) => path.endsWith("/playability"))).toEqual(["/api/v1/titles/9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12/playability"]);

  await page.getByRole("tab", { name: "Specials" }).click();
  await expect(page).toHaveURL(new RegExp(`#/title/${harbour}/season/specials$`));
  await expect(rows).toHaveText(["Episode 1, \u2068Christmas at the Harbour\u2069, 41 min"]);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Specials" })).toHaveAttribute("aria-selected", "true");
});

test("an episode's own address opens its show at its season", async ({ page }) => {
  await openSignedIn(page, titleAddress("harbour-2-1"));
  await expect(page).toHaveURL(new RegExp(`#/title/${harbour}/season/2$`));
  await expect(page.getByRole("tab", { name: "\u2068The Last Winter\u2069" })).toHaveAttribute("aria-selected", "true");
});

test("a show whose first episode isn't ready says so where the action would be", async ({ page }) => {
  await openSignedIn(page, titleAddress("show-ferry"));
  await expect(page.getByText("Episode 1 isn’t ready to play yet.")).toBeVisible();
  await expect(page.locator(".episode-row .visually-hidden")).toHaveText(["Episode 1, Not ready yet", "Episode 2, 42 min"]);
});

test("more than five seasons use a Season menu, each season with its own address", async ({ page }) => {
  await openSignedIn(page, titleAddress("show-atlas"));
  const seasons = page.getByRole("button", { name: /Donaudampfschifffahrtsgesellschaftskapitän/ });
  await seasons.click();
  await expect(page.getByRole("menuitemradio", { name: /Donaudampfschifffahrtsgesellschaftskapitän/ })).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/title\/show-atlas\/season\/6$/);
  await expect(page.getByRole("button", { name: "Season 6, 6 seasons" })).toBeFocused();
});

test("a long season name stays inside a 320 px window, and the keyboard opens its menu", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openSignedIn(page, titleAddress("show-atlas"));
  const seasons = page.getByRole("button", { name: /Donaudampfschifffahrtsgesellschaftskapitän/ });
  await expect(seasons).toBeVisible();
  const noSidewaysScroll = async () =>
    page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await noSidewaysScroll()).toBeLessThanOrEqual(0);
  const box = await seasons.boundingBox();
  expect(box?.x).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(320);

  // Reach the button by keyboard alone, as a viewer tabbing through the page would.
  await page.getByRole("heading", { level: 1, name: "Atlas" }).focus();
  for (let press = 0; press < 20; press += 1) {
    if (await seasons.evaluate((button) => button === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(seasons).toBeFocused();
  expect(await noSidewaysScroll()).toBeLessThanOrEqual(0);

  await page.keyboard.press("Enter");
  const first = page.getByRole("menuitemradio", { name: /Donaudampfschifffahrtsgesellschaftskapitän/ });
  await expect(first).toBeVisible();
  await expect(first).toBeFocused();
  // With the menu open the long name wraps in its row: nothing runs past the window.
  expect(await noSidewaysScroll()).toBeLessThanOrEqual(0);
  const firstBox = await first.boundingBox();
  expect(firstBox?.x).toBeGreaterThanOrEqual(0);
  expect((firstBox?.x ?? 0) + (firstBox?.width ?? 0)).toBeLessThanOrEqual(320);
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitemradio", { name: "Season 2", exact: true })).toBeFocused();
  expect(await noSidewaysScroll()).toBeLessThanOrEqual(0);
  await page.keyboard.press("Escape");
  await expect(seasons).toBeFocused();
  expect(await noSidewaysScroll()).toBeLessThanOrEqual(0);
});

test("names from the server are shown cleaned of direction controls, each in its own direction, also inside sentences", async ({ page }) => {
  const pilot = "\u05E4\u05D9\u05D9\u05DC\u05D5\u05D8 1";
  await openSignedIn(page, titleAddress("show-mirror"));
  await expect(page.getByRole("status").filter({ hasText: "ready to play" })).toHaveText(`“\u2068${pilot}\u2069” isn’t ready to play yet.`);
  const tabs = page.getByRole("tab");
  await expect(tabs).toHaveText(["\u2068retniw\u2069", "Season 1"]);
  const ids = await tabs.evaluateAll((elements) => elements.map((element) => element.id));
  expect(new Set(ids).size).toBe(2);
  await expect(page.locator(".episode-row__name")).toHaveText([`\u2068${pilot}\u2069`]);
  expect(await page.locator("main").textContent()).not.toContain("\u0007");
  await expect(page.locator("main")).not.toContainText(/[\u202A-\u202E\u2066\u2067]/);

  await page.goto(titleAddress("film-mirror"));
  await expect(page.locator(".title-card__label")).toHaveText("\u2068тuc s’rotcerid\u2069");
  await moreButton(page).click();
  await expect(page.getByRole("menuitem").filter({ hasText: "\u2068ראשי\u2069" })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(/[\u202A-\u202E\u2066\u2067]/);
});

test("a show with no seasons says so", async ({ page }) => {
  await openSignedIn(page, titleAddress("show-ice"));
  await expect(page.locator(".title-card__facts")).toHaveText("0 seasons");
  await expect(page.getByText("No episodes in this season yet")).toBeVisible();
});

test("a title that is gone says so, and a problem says why with Try again, which asks again", async ({ page }) => {
  await openSignedIn(page, titleAddress("not-a-title"));
  await expect(page.getByRole("heading", { level: 1, name: "This isn’t available any more." })).toBeVisible();
  // The page's own Back, and the narrow window's Back at its top left, both say where they go.
  await expect(page.getByRole("link", { name: "Back to Home", exact: true })).toHaveCount(2);

  let refusals = 1;
  await page.route("**/api/v1/titles/**", (route: Route) => {
    if (refusals === 0) return route.continue();
    refusals -= 1;
    return route.fulfill({ status: 503, json: { service: "jellyscale", reason: "unavailable", action: "retry" } });
  });
  await page.goto(titleAddress(quietCoast));
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeFocused();
  await retry.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "The Quiet Coast" })).toBeVisible();

  // An answer the contract doesn't describe is a problem, never a blank screen.
  await page.unroute("**/api/v1/titles/**");
  await page.route("**/api/v1/titles/**", (route: Route) => route.fulfill({ status: 200, json: { kind: "trailer", id: "x" } }));
  await page.goto(titleAddress("film-rooms"));
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

// Title answers wait until let go.
async function holdTitles(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/titles/**", async (route: Route) => {
    await held;
    await route.continue();
  });
  return release;
}

test("a title opened again shows at once, and asks for itself again", async ({ page }) => {
  await openSignedIn(page, `${fakeServerAddress}#/films`);
  await page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true }).click();
  const heading = page.getByRole("heading", { level: 1, name: "12 Rooms" });
  await expect(heading).toBeFocused();
  await page.goBack();
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toBeVisible();

  const sent = recordRequests(page);
  const release = await holdTitles(page);
  await page.goForward();
  await expect(heading).toBeVisible();
  await expect(page.locator(".title-card__facts")).toHaveText("2004");
  await expect(page.getByRole("button", { name: /^12 Rooms, Play, 1 hour, 52 minutes, ends at / })).toBeVisible();
  release();
  await expect.poll(() => titleRequests(sent).sort()).toEqual([
    "/api/v1/titles/film-rooms", "/api/v1/titles/film-rooms/playability", "/api/v1/titles/film-rooms/track-picks",
  ]);
  await expect(heading).toBeVisible();
});

// Opens 12 Rooms from Films, so its details are kept, and goes back to Films.
async function keepRooms(page: Page) {
  await openSignedIn(page, `${fakeServerAddress}#/films`);
  await page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeFocused();
}

test("a title played is asked for again before it shows, never shown as kept", async ({ page }) => {
  await keepRooms(page);
  const play = page.waitForRequest((request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks");
  await page.getByRole("button", { name: /^12 Rooms, Play, 1 hour, 52 minutes, ends at / }).click();
  await play;

  const release = await holdTitles(page);
  await page.goBack();
  await expect(page.getByRole("status")).toHaveText("Loading…");
  // Its card's name shows, never its kept details.
  await expect(page.getByRole("button", { name: /^12 Rooms, Play/ })).toHaveCount(0);
  release();
  await expect(page.getByRole("button", { name: /^12 Rooms, Play, 1 hour, 52 minutes, ends at / })).toBeVisible();
});

test("a title the server refuses on asking again goes, and its words show", async ({ page }) => {
  await keepRooms(page);
  await page.goBack();
  await page.route("**/api/v1/titles/**", (route: Route) => route.fulfill({ status: 404, json: { service: "jellyscale", reason: "title-not-found", action: "reload" } }));
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1, name: "This isn’t available any more." })).toBeVisible();
});

test("a title that can't be reached on asking again stays as shown, and says nothing", async ({ page }) => {
  await keepRooms(page);
  await page.goBack();
  const asked = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/v1/titles/film-rooms");
  await page.route("**/api/v1/titles/**", (route: Route) => route.abort());
  await page.goForward();
  await asked;
  await page.waitForTimeout(300);
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^12 Rooms, Play, 1 hour, 52 minutes, ends at / })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("after signing out, a title opened before never shows from memory", async ({ page }) => {
  await keepRooms(page);
  // Under 600 px Sign out is on the person's page, behind their tab.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Account", exact: true }).click();
  await page.getByRole("main").getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out", exact: true }).click();
  const rooms = page.getByRole("heading", { level: 1, name: "12 Rooms" });
  await expect(signInButton(page)).toBeVisible();
  await expect(rooms).toHaveCount(0);
  // Back leads to the title's own address, still signed out, with nothing of the title kept.
  await page.goBack();
  await expect(signInButton(page)).toBeVisible();
  await expect(rooms).toHaveCount(0);
  await expect(page.getByText("Director’s cut")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "12 Rooms, 2004, no picture", exact: true })).toHaveCount(0);

  const release = await holdTitles(page);
  await openSignedIn(page, titleAddress("film-rooms"));
  await expect(page.getByRole("status")).toHaveText("Loading…");
  await expect(rooms).toHaveCount(0);
  release();
  await expect(rooms).toBeVisible();
});

test("a film's page works from the keyboard alone, and More closes on Tab", async ({ page }) => {
  await openSignedIn(page, titleAddress("film-rooms"));
  // More arrives with the film's details; a Tab pressed before then passes it by.
  await expect(moreButton(page)).toBeVisible();
  await page.getByRole("heading", { level: 1, name: "12 Rooms" }).focus();
  for (const name of [/^12 Rooms, Play, 1 hour, 52 minutes, ends at /, "More"]) {
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name, exact: typeof name === "string" })).toBeFocused();
  }
  await page.setViewportSize({ width: 600, height: 800 });
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(moreButton(page)).toBeFocused();

  // Under 600 px wide it is a sheet, so Tab stays inside it and Escape closes it back to More.
  await page.setViewportSize({ width: 599, height: 800 });
  await page.keyboard.press("Enter");
  await expect(moreRow(page, "Mark as watched")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(moreButton(page)).toBeFocused();
});

// Words that reach outside the window, or a page that scrolls sideways. A picture's own parts are decoration, cut by
// their place, and reach past it by design.
function overflow(page: Page) {
  return page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const found: string[] = [];
    if (document.documentElement.scrollWidth > width) found.push("the page scrolls sideways");
    for (const part of document.querySelectorAll<HTMLElement>("main *")) {
      const box = part.getBoundingClientRect();
      if (box.width === 0 || part.closest(".visually-hidden") || part.closest("[aria-hidden='true']")) continue;
      if (box.left < -1 || box.right > width + 1) found.push(part.className || part.tagName);
    }
    return found;
  });
}

for (const id of ["film-rooms", quietCoast, harbour]) {
  test(`${id} keeps everything inside a narrow window`, async ({ page }) => {
    await seedSignIn(page, page.request);
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto(titleAddress(id));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(moreButton(page)).toBeVisible();
    expect(await overflow(page)).toEqual([]);
  });

  test(`${id} and its open menu have no serious accessibility finding`, async ({ page }) => {
    await openSignedIn(page, titleAddress(id));
    await expect(moreButton(page)).toBeVisible();
    const serious = async () => (await new AxeBuilder({ page }).withTags(wcagTags).analyze()).violations.filter(({ impact }) => impact === "serious" || impact === "critical");
    expect(await serious()).toEqual([]);
    // The open sheet hides the page from the check.
    await moreButton(page).click();
    await expect(moreRow(page, /^Subtitles/)).toBeVisible();
    await fadesEnded(page);
    expect(await serious()).toEqual([]);
  });
}

test.describe("in a wide window", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("More opens by its button, and a version chosen there applies at once", async ({ page }) => {
    await openSignedIn(page, titleAddress("film-rooms"));
    const more = moreButton(page);
    // Down opens a menu, as it does everywhere; the menu, with too little room under its button, stands 8 over it.
    await more.focus();
    await page.keyboard.press("ArrowDown");
    await expect(moreRow(page, "Mark as watched")).toBeFocused();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    const menu = await page.locator(".menu:popover-open").boundingBox();
    const button = await more.boundingBox();
    expect((button?.y ?? 0) - ((menu?.y ?? 0) + (menu?.height ?? 0))).toBeCloseTo(8, 0);

    // A press outside only closes the menu, back on More.
    await page.mouse.click(1100, 300);
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(more).toBeFocused();
    await more.click();
    await expect(moreRow(page, "Mark as watched")).toBeFocused();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowUp");
    await expect(moreRow(page, "Version 4K")).toBeFocused();

    // The versions are choices, the one in use checked; Up goes to Back, then wraps to the last.
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitemradio", { name: "4K" })).toBeFocused();
    await expect(page.getByRole("menuitemradio", { name: "4K" })).toHaveAttribute("aria-checked", "true");
    await page.keyboard.press("ArrowUp");
    await expect(moreRow(page, "Back")).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(page.getByRole("menuitemradio", { name: "1080p" })).toBeFocused();
    // Escape goes back to the Version row before it closes the menu.
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: "Version 4K" })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await expect(more).toBeFocused();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page.getByText("Film · 2004 · 1 h 50 min", { exact: true })).toBeVisible();
    await more.click();
    await expect(moreRow(page, "Version 1080p")).toBeVisible();
  });

  test("a film's wide picture from the server fills its stage", async ({ page }) => {

    await page.addInitScript({ content: `
      const Original = window.Image;
      window.__imageObjects = 0;
      window.Image = new Proxy(Original, {
        construct(target, args) {
          window.__imageObjects += 1;
          return Reflect.construct(target, args);
        },
      });
    ` });
    await page.route("**/api/v1/titles/film-rooms", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({ status: 200, json: { ...body, widePicture: { link: servedWide, width: 1280, height: 720, lettering: false } } });
    });
    await openSignedIn(page, titleAddress("film-rooms"));
    const picture = page.locator(".title-card--wide .title-card__picture");
    await expect(picture).toHaveAttribute("src", sizedLink(servedWide));
    await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    // The page notes the color from this image; it must not decode a second copy for the color.
    expect(await page.evaluate("window.__imageObjects")).toBe(0);
  });

  test("a portrait file sent as a wide picture is not drawn over the title's words", async ({ page }) => {
    await page.route("**/api/v1/titles/film-rooms", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({ status: 200, json: { ...body, poster: servedPoster, widePicture: { link: servedWide, width: 2000, height: 3000, lettering: false } } });
    });
    await openSignedIn(page, titleAddress("film-rooms"));
    await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
    await expect(page.locator(".title-card--poster .picture__image")).toHaveAttribute("src", sizedLink(servedPoster));
    await expect(page.locator(".title-card--wide")).toHaveCount(0);
    await expect(page.locator(".title-card__picture")).toHaveCount(0);
  });

  test("a wide picture gone stale gives way to the title's current poster", async ({ page }) => {
    const stale = "/api/stream/v1/pictures/film-1/poster/stale";
    let answered = 0;
    await page.route("**/api/v1/titles/film-rooms", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      await route.fulfill({ status: 200, json: { ...body, poster: servedPoster, widePicture: { link: stale, width: 1280, height: 720, lettering: false } } });
      answered += 1;
    });
    await openSignedIn(page, titleAddress("film-rooms"));
    await expect(page.locator(".title-card__poster .picture__image")).toHaveAttribute("src", sizedLink(servedPoster));
    // The page reads the title again to replace the stale picture; ending before that answer breaks it off.
    await expect.poll(() => answered).toBeGreaterThan(1);
  });

  test("a film's stage shows only what the server reports: no picture, description or cast, and nothing below", async ({ page }) => {
    await openSignedIn(page, titleAddress("film-rooms"));
    await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
    await expect(page.locator(".title-card img")).toHaveCount(0);
    await expect(page.getByText("⁨Director’s cut⁩", { exact: true })).toBeVisible();
    await expect(page.getByText("Film · 2004 · 1 h 52 min", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: /^Cast/ })).toHaveCount(0);
    await expect(page.getByText(/TMDB/)).toHaveCount(0);
    await expect(page.getByRole("region", { name: "About this film" })).toHaveCount(0);
    // The server remembers no place yet: Play, saying when the film would end, and no note, ring or mark.
    await expect(page.getByRole("button", { name: /^12 Rooms, Play, Ends at \d/ })).toBeVisible();

    await page.getByRole("button", { name: "More", exact: true }).click();
    await expect(page.getByRole("menuitem").first()).toHaveText("Mark as watched");
    await page.getByRole("menuitem", { name: "Version 4K" }).click();
    await page.getByRole("menuitemradio", { name: "1080p" }).click();
    await expect(page.getByRole("button", { name: "More", exact: true })).toBeFocused();
    await expect(page.getByText("Film · 2004 · 1 h 50 min", { exact: true })).toBeVisible();
  });

  test("a film with no ready version says so in place of Play", async ({ page }) => {
    await openSignedIn(page, titleAddress("film-emile"));
    await expect(page.getByText("Not ready to play yet.")).toBeVisible();
    await expect(page.getByRole("button", { name: /Play$/ })).toHaveCount(0);
    await expect(page.getByText("Film", { exact: true })).toBeVisible();
  });

  test("a show's stage lists its episodes as the server does, each ready one to play, under its season tabs", async ({ page }) => {
    await openSignedIn(page, titleAddress(harbour));
    await expect(page.getByText("Show · 2012 · 3 seasons", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^The Harbour, Play episode 1, Season 1, episode 1 · 41 min$/ })).toBeVisible();
    // The names a viewer sees, beside the sentence a screen reader hears.
    await expect(page.locator(".episode-row__name")).toHaveText([
      "Episode 1", "2 · ⁨Low Tide⁩", "4 and 5 · ⁨The Long Night⁩", "Episodes 6 and 7", "8 · ⁨Unfinished⁩", "⁨Pilot⁩", "Unnumbered episode",
    ]);
    await expect(page.locator(".episode-row__time").first()).toHaveText("41 min");
    // The Harbour's episodes have no stills, so they are a list of rows, never cards with empty pictures.
    await expect(page.locator(".episode-card")).toHaveCount(0);
    await expect(page.locator(".episode-row").getByRole("link")).toHaveCount(6);
    await page.getByRole("tab", { name: "Specials" }).click();
    await expect(page).toHaveURL(new RegExp(`#/title/${harbour}/season/specials$`));
    await expect(page.getByRole("tab", { name: "Specials" })).toBeFocused();
  });

  test("a season with a still on any episode's details is all cards, a numbered tile standing in for a still missing or not loading", async ({ page }) => {
    await openSignedIn(page, titleAddress("show-tidewater"));
    const cards = page.locator(".episode-card");
    await expect(cards).toHaveCount(3);
    await expect(page.locator(".episode-row")).toHaveCount(0);
    await cards.nth(2).scrollIntoViewIfNeeded();
    const still = cards.nth(0).locator("img");
    await expect(still).toHaveAttribute("alt", "");
    await expect.poll(() => still.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    await expect(cards.nth(0).getByText(/^\u2068The ferry stops running/)).toBeVisible();
    // No still, and a still the server no longer has: the same quiet tile, never a broken picture.
    await expect(cards.nth(1).locator("img")).toHaveCount(0);
    await expect(cards.nth(1).locator(".episode-card__number")).toHaveText("Episode 2");
    await expect(cards.nth(2).locator("img")).toHaveCount(0);
    await expect(cards.nth(2).locator(".episode-card__number")).toHaveText("Episode 3");
    await expect(page.getByText(`Facts and pictures come from ${new URL(fakeServerAddress).host}, which may take them from TMDB.`, { exact: true })).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
    expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

    // The cards are one Tab stop, a card with a tile as much as one with a still.
    await page.getByRole("tab", { name: "Season 1" }).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Episode 1, \u2068Slack Water\u2069, 41 min", exact: true })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByRole("link", { name: "Episode 2, \u2068Neap\u2069, 42 min", exact: true })).toBeFocused();

    // A season with no stills stays a list of words, and with nothing from the enrichment, no footnote.
    await page.getByRole("tab", { name: "Season 2" }).click();
    await expect(page.locator(".episode-row")).toHaveCount(1);
    await expect(page.locator(".episode-card")).toHaveCount(0);
    await expect(page.getByText(/^Facts and pictures come from /)).toHaveCount(0);
  });

  test("an episode's synopsis shows cleaned of invisible characters, and one with nothing readable shows none", async ({ page }) => {
    const synopses: Record<string, string> = { "tide-1-2": "\u200b\u00ad", "tide-1-3": "Spring\u00adtide turns the\u200b harbour." };
    await page.route("**/api/v1/titles/show-tidewater", async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { seasons: { episodes: { id: string; description?: string }[] }[] };
      for (const episode of body.seasons.flatMap((season) => season.episodes)) episode.description = synopses[episode.id] ?? episode.description;
      await route.fulfill({ response, json: body });
    });
    await openSignedIn(page, titleAddress("show-tidewater"));
    const cards = page.locator(".episode-card");
    await expect(cards.nth(2).locator(".episode-card__about")).toHaveText("\u2068Springtide turns the harbour.\u2069");
    await expect(cards.nth(1).locator(".episode-card__about")).toHaveCount(0);
  });

  test("an episode row plays its episode; one not ready is no link and says so", async ({ page }) => {
    await openSignedIn(page, titleAddress(harbour));
    const unfinished = page.locator(".episode-row").filter({ hasText: "Unfinished" });
    await expect(unfinished).toContainText("Not ready yet");
    await expect(unfinished.getByRole("link")).toHaveCount(0);
    const lowTide = page.getByRole("link", { name: "Episode 2, ⁨Low Tide⁩, 42 min", exact: true });
    await expect(lowTide).toHaveAttribute("href", /#\/watch\/[^/?]+$/);
    await lowTide.click();
    await expect(page).toHaveURL(/#\/watch\//);
  });

  test("the episode rows are one Tab stop: the arrows move between the rows that play, and Enter plays", async ({ page }) => {
    await openSignedIn(page, titleAddress(harbour));
    await page.getByRole("tab", { name: "Season 1" }).focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Episode 1, 41 min", exact: true })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("link", { name: /^Episode 2, ⁨Low Tide⁩/ })).toBeFocused();
    await page.keyboard.press("End");
    await expect(page.getByRole("link", { name: "Unnumbered episode, 49 min", exact: true })).toBeFocused();
    // Down past Episodes 6 and 7 passes over Unfinished, which doesn't play.
    await page.keyboard.press("Home");
    for (let step = 0; step < 4; step += 1) await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("link", { name: "⁨Pilot⁩, 49 min", exact: true })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByRole("tab", { name: "Season 1" })).toBeFocused();
    // Tab returns to the row last focused.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "⁨Pilot⁩, 49 min", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#\/watch\//);
  });

  for (const id of ["film-rooms", harbour]) {
    test(`${id} card has no serious accessibility finding`, async ({ page }) => {
      await openSignedIn(page, titleAddress(id));
      await expect(page.locator(".title-card")).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
      expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
    });
  }
});

test("a show's episode cards come with their stills, synopses and running times, without waiting for any episode's own details", async ({ page }) => {
  // No episode's own details ever answer.
  await page.route((address) => address.pathname.startsWith("/api/v1/titles/tide-"), () => undefined);
  await page.route("**/api/v1/titles/show-tidewater", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { seasons: { episodes: { lengthMs?: number }[] }[] };
    delete body.seasons[0]?.episodes[1]?.lengthMs;
    await route.fulfill({ response, json: body });
  });
  await openSignedIn(page, titleAddress("show-tidewater"));

  const cards = page.locator(".episode-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0).locator("img")).toHaveCount(1);
  await expect(cards.nth(0).getByText(/^\u2068The ferry stops running/)).toBeVisible();
  await expect(cards.nth(0).locator(".episode-card__meta")).toHaveText("41 min");
  // A fact the season doesn't give is left out, with no place held for it.
  await expect(cards.nth(1).locator(".episode-card__meta")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Tidewater, Play episode 1, Season 1, episode 1 · 41 min$/ })).toBeVisible();
});

test("a season that turns into cards when the show is read again keeps focus on the episode it was on", async ({ page }) => {
  // The first answer has no stills; the next, which waits, has them.
  let reads = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/titles/show-tidewater", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { seasons: { episodes: { still?: string }[] }[] };
    reads += 1;
    if (reads > 1) await held;
    else for (const episode of body.seasons.flatMap((season) => season.episodes)) delete episode.still;
    await route.fulfill({ response, json: body });
  });
  // The episode's own details never answer, so the player waits and no playback starts: the show stays as it was kept.
  await page.route("**/api/v1/titles/tide-1-2", () => undefined);
  await openSignedIn(page, titleAddress("show-tidewater"));
  await expect(page.locator(".episode-row")).toHaveCount(3);
  await page.getByRole("tab", { name: "Season 1" }).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowDown");
  // The address changes before the player is drawn, and a Back that early never leaves the show's page. Only the player
  // asks for this episode.
  const playerAsked = page.waitForRequest("**/api/v1/titles/tide-1-2");
  await page.keyboard.press("Enter");
  await playerAsked;
  await page.goBack();
  await expect(page.getByRole("link", { name: /^Episode 2, \u2068Neap\u2069/ })).toBeFocused();

  await expect.poll(() => reads).toBe(2);
  release();
  await expect(page.locator(".episode-card")).toHaveCount(3);
  await expect(page.getByRole("link", { name: "Episode 2, \u2068Neap\u2069, 42 min", exact: true })).toBeFocused();
});

test("while a server's episode tracks answer, Play is seen and can be used, and Audio and Subtitles follow", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  // Only the episodes' own details wait; the show answers at once.
  await page.route((address) => address.pathname.startsWith("/api/v1/titles/") && !address.pathname.endsWith(harbour), async (route) => {
    await held;
    await route.continue();
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await openSignedIn(page, titleAddress(harbour));
  await page.getByRole("heading", { level: 1, name: "The Harbour" }).focus();
  await page.keyboard.press("Tab");
  const play = page.getByRole("button", { name: /^The Harbour, Play episode 1/ });
  await expect(play).toBeFocused();
  await expect(play).toBeVisible();
  expect(await play.evaluate((button) => getComputedStyle(button.closest(".title-card__body") ?? button).opacity)).toBe("1");
  // Their rows are there, with no value yet and nothing to open.
  await moreButton(page).click();
  await expect(moreRow(page, "Audio")).toBeDisabled();
  await expect(moreRow(page, "Subtitles")).toBeDisabled();

  release();
  await expect(moreRow(page, /^Audio English 5\.1/)).toBeVisible();
  await expect(moreRow(page, /^Subtitles ./)).toBeVisible();
});

test.describe("in a narrow window", () => {
  test.use({ viewport: { width: 390, height: 700 } });

  test("at 320 px a long subtitle name fits, with its focus ring, and the page never scrolls sideways", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await openSignedIn(page, titleAddress("film-rooms"));
    await openList(page, "Subtitles Off");
    await page.getByRole("menuitemradio", { name: "English · Deaf & hard of hearing" }).click();
    await moreButton(page).click();
    const chosen = moreRow(page, "Subtitles English · Deaf & hard of hearing");
    await chosen.focus();
    expect(await overflow(page)).toEqual([]);
    // The ring, 3 px wide and 2 px out, stays inside the window too.
    const box = await chosen.boundingBox();
    expect((box?.x ?? 0) + (box?.width ?? 0) + 5).toBeLessThanOrEqual(320);
  });

  test("at 320 px a film's only sound is cut to one line on its row, which opens a list with its whole name, checked", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.route("**/api/v1/titles/film-rooms", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const [version] = body.versions;
      const sound = { ...version.tracks[0], audioDescription: true, hearingImpaired: true };
      await route.fulfill({ status: 200, json: { ...body, versions: [{ ...version, tracks: [sound] }] } });
    });
    await openSignedIn(page, titleAddress("film-rooms"));
    const name = "English 5.1, AAC, audio description, for hard of hearing";
    const shown = (words: Locator) => words.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const lines = new Set(Array.from(range.getClientRects(), (line) => Math.round(line.top))).size;
      return { lines, cut: element.scrollWidth > element.clientWidth };
    });
    await moreButton(page).click();
    const row = moreRow(page, `Audio ${name}`);
    expect(await shown(row.getByText(name))).toEqual({ lines: 1, cut: true });
    await row.click();
    const sound = page.getByRole("menuitemradio");
    await expect(sound).toHaveAccessibleName(name);
    await expect(sound).toBeChecked();
    await expect(sound).toBeFocused();
    expect(await shown(sound.getByText(name))).toEqual({ lines: 2, cut: false });
    expect(await overflow(page)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(row).toBeFocused();
  });

  test("a poster-only film keeps Play and More reachable, with no serious accessibility finding", async ({ page }) => {
    await openSignedIn(page, titleAddress(quietCoast));
    const heading = page.getByRole("heading", { level: 1, name: "The Quiet Coast" });
    await expect(heading).toBeVisible();
    await expect(page.locator(".title-card--poster")).toBeVisible();
    await heading.focus();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: /^The Quiet Coast, Play/ })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(moreButton(page)).toBeFocused();
    expect(await overflow(page)).toEqual([]);
    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
    expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
  });

  test("at 390 by 844 the open Subtitles and Audio sheets sit over the episode play discs, and their shade over Back", async ({ page }) => {
    const languages = ["afr", "ara", "bul", "ces", "dan", "deu", "ell", "fin", "fra", "heb", "hin", "hrv", "hun", "ita", "jpn", "kor", "lav", "lit", "nor", "pol", "por", "ron", "spa", "swe"];
    const track = (id: string, kind: string, language: string) => ({
      id, kind, codec: kind === "audio" ? "aac" : "subrip", language, title: null, channels: kind === "audio" ? 6 : null,
      text: kind === "subtitle", image: false, beside: false, default: false, forced: false, hearingImpaired: false,
      audioDescription: false, commentary: false,
    });
    // The episode Play starts has tracks in many languages, so its Audio and Subtitles sheets are as tall as a sheet gets.
    await page.route("**/api/v1/titles/9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12", async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const tracks = body.versions[0].tracks;
      for (const language of languages) tracks.push(track(`extra-sub-${language}`, "subtitle", language));
      for (const language of languages) tracks.push(track(`extra-audio-${language}`, "audio", language));
      await route.fulfill({ status: 200, json: body });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await openSignedIn(page, titleAddress(harbour));
    // Behind the open sheet: what is hit at each episode disc's point, at Back's, and at the first row's.
    async function sheetStanding() {
      await page.evaluate(() => document.querySelector(".episode-row__disc")?.scrollIntoView({ block: "center" }));
      return page.evaluate(() => {
        const menu = document.querySelector<HTMLElement>("dialog[open] .sheet-dialog__body");
        const back = document.querySelector<HTMLElement>(".title-page__back");
        const firstRow = menu?.querySelector<HTMLElement>("[role='menuitemradio']");
        if (!menu || !back || !firstRow) return null;
        const sheets = menu.getBoundingClientRect();
        const row = firstRow.getBoundingClientRect();
        const discs = [...document.querySelectorAll<HTMLElement>(".episode-row__disc")].flatMap((disc) => {
          const box = disc.getBoundingClientRect();
          const point = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
          const behindSheet = point.x >= sheets.left && point.x <= sheets.right && point.y >= sheets.top && point.y <= sheets.bottom;
          if (!behindSheet) return [];
          const hit = document.elementFromPoint(point.x, point.y);
          return [{ atSheet: hit !== null && menu.contains(hit), hit: hit?.className ?? "nothing" }];
        });
        const place = back.getBoundingClientRect();
        const atBack = document.elementFromPoint(place.left + place.width / 2, place.top + place.height / 2);
        const atRow = document.elementFromPoint(row.left + 24, row.top + row.height / 2);
        return {
          discs,
          firstRowTop: row.top,
          backBottom: place.bottom,
          backCovered: atBack !== null && !back.contains(atBack),
          firstRowHitBySheet: atRow !== null && menu.contains(atRow),
        };
      });
    }
    for (const row of [/^Subtitles /, /^Audio /]) {
      await openList(page, row);
      await expect(page.getByRole("dialog").getByRole("menuitemradio").first()).toBeVisible();
      const standing = await sheetStanding();
      expect(standing).not.toBeNull();
      expect(standing?.discs.length).toBeGreaterThanOrEqual(2);
      expect(standing?.discs.every((disc) => disc.atSheet)).toBe(true);
      expect(standing?.firstRowTop).toBeGreaterThanOrEqual(standing?.backBottom ?? 0);
      expect(standing?.firstRowHitBySheet).toBe(true);
      expect(standing?.backCovered).toBe(true);
      await page.getByRole("button", { name: "Close", exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
  });
});
