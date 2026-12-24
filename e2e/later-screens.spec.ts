import { expect, test, type Page, type Route } from "@playwright/test";
import { words } from "../src/words.ts";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn, signInButton } from "./signIn.ts";

// The title pages, Settings and the player load apart from the first load: fetched ahead where they can be, waited for
// where they can't, and saying so where they don't arrive.
test.use({ storageState: emptyBrowser });

const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const filmName = "The Quiet Coast";
// Oldest first, the film's card is drawn at the top of the list.
const films = "#/films?sort=oldest";
const titleCode = /\/assets\/TitlePage-[^/]+\.js$/;
const settingsCode = /\/assets\/Settings-[^/]+\.js$/;

const missing = (route: Route) => route.fulfill({ status: 404, contentType: "text/html", body: "" });
const cut = (route: Route) => route.abort("connectionfailed");

// Each time the app's page itself is loaded.
function countPageLoads(page: Page) {
  const loads = { count: 0 };
  page.on("request", (request) => {
    if (request.isNavigationRequest() && new URL(request.url()).pathname === "/") loads.count += 1;
  });
  return loads;
}

async function openSignedIn(page: Page, route: string) {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}${route}`);
}

function filmCard(page: Page) {
  return page.getByRole("link", { name: `${filmName}, 1961`, exact: true });
}

function filmHeading(page: Page) {
  return page.getByRole("heading", { level: 1, name: filmName });
}

test("a title page and Settings open with no new request once the first screen is drawn", async ({ page }) => {
  const title = page.waitForResponse(titleCode);
  const settings = page.waitForResponse(settingsCode);
  await openSignedIn(page, films);
  await Promise.all([title, settings]);
  await page.route(/\/assets\/.+\.js$/, cut);

  await filmCard(page).click();
  await expect(filmHeading(page)).toBeFocused();
  await page.goto(`${fakeServerAddress}#/settings`);
  await screenReady(page, words["nav.settings"]());
});

test("code that fails ahead of need changes nothing on screen and loads no page again", async ({ page }) => {
  const loads = countPageLoads(page);
  await page.route(titleCode, missing);
  await page.route(settingsCode, cut);
  await openSignedIn(page, films);
  await expect(filmCard(page)).toBeVisible();
  await page.waitForTimeout(2_000);

  await expect(filmCard(page)).toBeVisible();
  expect(loads.count).toBe(1);
});

test("signing out while a title page loads stays signed out when the code arrives", async ({ page }) => {
  const held: Route[] = [];
  await page.route(titleCode, (route) => void held.push(route));
  await openSignedIn(page, films);
  await filmCard(page).click();
  await page.getByRole("button", { name: words["nav.account"](), exact: true }).click();
  await page.getByRole("menuitem", { name: words["action.signOut"](), exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: words["action.signOut"](), exact: true }).click();
  await expect(signInButton(page)).toBeVisible();

  await Promise.all(held.map((route) => route.continue()));
  await page.waitForTimeout(1_000);
  await expect(signInButton(page)).toBeVisible();
  await expect(filmHeading(page)).toHaveCount(0);
});

test("the signed-out page asks for no title page or Settings code", async ({ page }) => {
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await page.goto(fakeServerAddress);
  await expect(signInButton(page)).toBeVisible();
  await page.waitForLoadState("networkidle");

  expect(asked.filter((url) => titleCode.test(url) || settingsCode.test(url))).toEqual([]);
});

test("a tab left open across a new release opens the title by loading the page again, keeping where it was", async ({ page }) => {
  const loads = countPageLoads(page);
  // The old page's file is gone until the page is loaded again.
  await page.route(titleCode, (route) => (loads.count < 2 ? missing(route) : route.continue()));
  await openSignedIn(page, films);
  await filmCard(page).click();

  await expect(filmHeading(page)).toBeVisible();
  expect(loads.count).toBe(2);
  await page.goBack();
  await expect(filmCard(page)).toBeFocused();
});

test("a slow title page keeps the screen it was opened from, and Back during it stays there", async ({ page }) => {
  const held: Route[] = [];
  await page.route(titleCode, (route) => void held.push(route));
  await openSignedIn(page, films);
  await filmCard(page).click();
  await expect(page).toHaveURL(`${fakeServerAddress}#/title/${quietCoast}`);
  await expect(filmCard(page)).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL(`${fakeServerAddress}${films}`);
  await Promise.all(held.map((route) => route.continue()));
  await expect(filmCard(page)).toBeVisible();
  await expect(filmHeading(page)).toHaveCount(0);

  await page.goForward();
  await expect(filmHeading(page)).toBeVisible();
});

test("a title page opened directly draws once its code is here, with no screen in between", async ({ page }) => {
  const held: Route[] = [];
  await page.route(titleCode, (route) => void held.push(route));
  await openSignedIn(page, `#/title/${quietCoast}`);
  await expect.poll(() => held.length).toBeGreaterThan(0);
  // The wait for the sign-in stays on screen: the app's header is not drawn around an empty page.
  await page.waitForTimeout(1_000);
  await expect(page.getByRole("navigation")).toHaveCount(0);

  await Promise.all(held.map((route) => route.continue()));
  await expect(filmHeading(page)).toBeVisible();
});
