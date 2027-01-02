import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { recordRequests, seedSignIn, type Sent } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, whose search finds a title by its name, its director or
// a cast member, best match first: 120 films named Yew and a number, among others, fill more than two pages.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const searchPath = "/api/v1/search";

function searches(sent: readonly Sent[]): URL[] {
  return sent.map((request) => new URL(request.url)).filter((address) => address.pathname === searchPath);
}

function refusal(reason: string, action: string, status: number) {
  return (route: Route) => route.fulfill({ status, json: { service: "jellyscale", reason, action } });
}

async function openSignedIn(page: Page, query: string) {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/search${query ? `?q=${encodeURIComponent(query)}` : ""}`);
}

function results(page: Page) {
  return page.getByRole("grid", { name: "Search" }).getByRole("link");
}

for (const { by, query, found, caption, heading } of [
  { by: "name", query: "quiet", found: "The Quiet Coast", caption: "Film · 1961", heading: "The Quiet Coast" },
  { by: "director", query: "director a", found: "The Quiet Coast", caption: "Film · 1961", heading: "The Quiet Coast" },
  { by: "cast member", query: "mara", found: "The Harbour", caption: "Show · 2012", heading: "The Harbour" },
]) {
  test(`a title is found by its ${by} and opens its page`, async ({ page }) => {
    await openSignedIn(page, query);
    await screenReady(page, `“${query}”`);
    const card = results(page).first();
    await expect(card).toHaveAccessibleName(new RegExp(`^${found}, ${caption}`));
    await card.click();
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  });
}

test("more than 60 matches load 60 at a time as the viewer reaches the end", async ({ page }) => {
  const sent = recordRequests(page);
  await openSignedIn(page, "yew");
  await screenReady(page, "“yew”");
  await expect(results(page).first()).toBeVisible();
  expect(searches(sent)).toHaveLength(1);
  await results(page).first().focus();
  for (let press = 0; press < 12; press += 1) {
    const index = await page.evaluate(() => document.activeElement?.getAttribute("data-index"));
    if (index === "119") break;
    await page.keyboard.press("End");
    await page.waitForTimeout(200);
  }
  await expect(page.locator(":focus")).toHaveAttribute("data-index", "119");
  const asked = searches(sent);
  expect(asked).toHaveLength(2);
  expect(asked.every((address) => address.searchParams.get("q") === "yew" && address.searchParams.get("limit") === "60")).toBe(true);
  expect(asked[0]?.searchParams.get("from")).toBeNull();
  expect(asked[1]?.searchParams.get("from")).toBeTruthy();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("a search whose order changed starts again without a word", async ({ page }) => {
  const sent = recordRequests(page);
  // The route stays after its one refusal: a route that runs out turns interception off just as the search starts
  // again, and Playwright can then leave that request out of `sent`.
  let refused = false;
  await page.route((address) => address.pathname === searchPath && address.searchParams.has("from"), (route) => {
    if (refused) return route.continue();
    refused = true;
    return refusal("list-changed", "reload", 400)(route);
  });
  await openSignedIn(page, "yew");
  await screenReady(page, "“yew”");
  await results(page).first().focus();
  for (let press = 0; press < 12; press += 1) {
    const index = await page.evaluate(() => document.activeElement?.getAttribute("data-index"));
    if (index === "119") break;
    await page.keyboard.press("End");
    await page.waitForTimeout(200);
  }
  await expect(page.locator(":focus")).toHaveAttribute("data-index", "119");
  expect(searches(sent).filter((address) => !address.searchParams.has("from"))).toHaveLength(2);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("a search whose order keeps changing starts again three times at most, then says so", async ({ page }) => {
  const sent = recordRequests(page);
  await page.route((address) => address.pathname === searchPath && address.searchParams.has("from"), refusal("list-changed", "reload", 400));
  await openSignedIn(page, "yew");
  await screenReady(page, "“yew”");
  await results(page).first().focus();
  await page.keyboard.press("End");
  await expect(page.getByRole("alert")).toContainText("Couldn’t search right now.");
  expect(searches(sent).filter((address) => !address.searchParams.has("from"))).toHaveLength(4);
  // The titles shown stay in place above the message.
  await expect(results(page).first()).toHaveAccessibleName(/^Yew \d+, Film/);
});

test("a server that can't search for now says so with Try again, which searches again", async ({ page }) => {
  await page.route((address) => address.pathname === searchPath, refusal("unavailable", "retry", 503));
  await openSignedIn(page, "quiet");
  await expect(page.getByRole("alert")).toHaveText("Couldn’t search right now.");
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(tryAgain).toBeVisible();
  const findings = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(findings.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  await page.unrouteAll();
  await tryAgain.click();
  await expect(results(page).first()).toHaveAccessibleName(/^The Quiet Coast/);
});

test("a search that never reaches the server says so with Try again", async ({ page }) => {
  await page.route((address) => address.pathname === searchPath, (route) => route.abort());
  await openSignedIn(page, "quiet");
  await expect(page.getByRole("alert")).toHaveText("Couldn’t search right now.");
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("a search the server won't take says updating may fix it, with nothing to try again", async ({ page }) => {
  await page.route((address) => address.pathname === searchPath, refusal("invalid-request", "update-app", 400));
  await openSignedIn(page, "quiet");
  await expect(page.getByRole("alert")).toHaveText("Couldn’t search right now. Updating Octave may fix it.");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("a query with no letter or digit finds nothing without asking the server", async ({ page }) => {
  const sent = recordRequests(page);
  await openSignedIn(page, "%");
  await expect(page.getByText("No matches for “%”")).toBeVisible();
  expect(searches(sent)).toHaveLength(0);
});

test("typing quickly asks the server once, after the last key", async ({ page }) => {
  const sent = recordRequests(page);
  await openSignedIn(page, "");
  await screenReady(page, "Search");
  await page.getByRole("searchbox", { name: "Search films and shows" }).pressSequentially("quiet", { delay: 60 });
  await expect(results(page).first()).toHaveAccessibleName(/^The Quiet Coast/);
  const asked = searches(sent);
  expect(asked).toHaveLength(1);
  expect(asked[0]?.searchParams.get("q")).toBe("quiet");
});

test("typing from Home asks the server once, after the last key", async ({ page }) => {
  const sent = recordRequests(page);
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await page.keyboard.press("/");
  await page.keyboard.type("quiet", { delay: 60 });
  await expect(results(page).first()).toHaveAccessibleName(/^The Quiet Coast/);
  expect(searches(sent).map((address) => address.searchParams.get("q"))).toEqual(["quiet"]);
});

test("a cleared search shows none of its titles while the next one loads", async ({ page }) => {
  await openSignedIn(page, "quiet");
  await expect(results(page).first()).toHaveAccessibleName(/^The Quiet Coast/);
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(page.getByText("Search by title, director or cast.")).toBeVisible();

  let answer = (): void => undefined;
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route((address) => address.pathname === searchPath, async (route) => {
    await held;
    await route.continue();
  });
  const asked = page.waitForRequest((request) => new URL(request.url()).pathname === searchPath);
  await page.getByRole("searchbox", { name: "Search films and shows" }).pressSequentially("mara");
  await asked;
  await expect(page.getByRole("link", { name: /^The Quiet Coast/ })).toHaveCount(0);
  answer();
  await expect(results(page).first()).toHaveAccessibleName(/^The Harbour/);
});

test("leaving a search while its next titles come, then coming back by Back, goes on loading them", async ({ page }) => {
  const isMore = (address: URL) => address.pathname === searchPath && address.searchParams.has("from");
  let answer = (): void => undefined;
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route(isMore, async (route) => {
    await held;
    // The page has given this request up by now.
    await route.continue().catch(() => undefined);
  });
  const more = page.waitForRequest((request) => isMore(new URL(request.url())));
  await openSignedIn(page, "yew");
  await screenReady(page, "“yew”");
  await results(page).first().focus();
  await page.keyboard.press("End");
  await more;
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: /^Yew \d+$/ })).toBeVisible();
  answer();
  await page.goBack();
  for (let press = 0; press < 12; press += 1) {
    const index = await page.evaluate(() => document.activeElement?.getAttribute("data-index"));
    if (index === "119") break;
    await page.keyboard.press("End");
    await page.waitForTimeout(200);
  }
  await expect(page.locator(":focus")).toHaveAttribute("data-index", "119");
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});
