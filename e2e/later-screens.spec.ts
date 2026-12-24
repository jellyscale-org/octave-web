import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";
import { untrusted } from "../src/data/untrusted.ts";
import { words } from "../src/words.ts";
import { fadesEnded, screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn, signInButton } from "./signIn.ts";

// The title pages, Settings and the player load apart from the first load: fetched ahead where they can be, waited for
// where they can't, and saying so where they don't arrive.
test.use({ storageState: emptyBrowser });

const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const filmName = "The Quiet Coast";
// Oldest first, the film's card is drawn at the top of the list.
const films = "#/films?sort=oldest";
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const titleCode = /\/assets\/TitlePage-[^/]+\.js$/;
const settingsCode = /\/assets\/Settings-[^/]+\.js$/;
const playerCode = /\/assets\/PlayerPage-[^/]+\.js$/;
// What Try again asks before loading the page again, and what a page asks as it starts, to check the sign-in.
const identity = /\/api$/;
const signInCheck = /\/api\/v1\/me$/;

const missing = (route: Route) => route.fulfill({ status: 404, contentType: "text/html", body: "" });
const cut = (route: Route) => route.abort("connectionfailed");
const badGateway = (route: Route) => route.fulfill({ status: 502, contentType: "text/html", body: "<title>Bad gateway</title>" });
const notSignedIn = (route: Route) =>
  route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ service: "jellyscale", reason: "not-signed-in", action: "sign-in" }) });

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

// The title page's Play names the film, what it does and when it ends.
function playButton(page: Page) {
  return page.getByRole("button", { name: `${filmName}, ${words["action.play"]()},` });
}

function failureHeading(page: Page, word: "error.loadTitle" | "error.loadPlayer" | "error.loadSettings") {
  return page.getByRole("heading", { level: 1, name: words[word](), exact: true });
}

function tryAgain(page: Page) {
  return page.getByRole("button", { name: words["action.tryAgain"](), exact: true });
}

function backLink(page: Page, title: string) {
  return page.getByRole("main").getByRole("link", { name: words["action.backToTitle"]({ title }), exact: true });
}

async function seriousFindings(page: Page) {
  await fadesEnded(page);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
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

test("a title page whose code fails to load offers Try again, which opens it, and Back", async ({ page }) => {
  const loads = countPageLoads(page);
  await page.route(titleCode, missing);
  await openSignedIn(page, `#/title/${quietCoast}`);

  // Missing from the release itself: the page loads once more, then settles on the failure.
  await expect(failureHeading(page, "error.loadTitle")).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();
  await expect(page.getByRole("main").getByRole("link")).toHaveCount(1);
  await page.waitForTimeout(2_000);
  expect(loads.count).toBe(2);
  expect(await seriousFindings(page)).toEqual([]);

  // Still missing: Try again loads the page and shows the failure again.
  await tryAgain(page).press("Enter");
  await expect.poll(() => loads.count).toBe(3);
  await expect(failureHeading(page, "error.loadTitle")).toBeVisible();

  await page.unroute(titleCode);
  await tryAgain(page).click();
  await expect(filmHeading(page)).toBeVisible();
  expect(page.url()).toBe(`${fakeServerAddress}#/title/${quietCoast}`);
});

test("a tab left open across a new release opens the title by loading the page again, keeping where it was", async ({ page }) => {
  const loads = countPageLoads(page);
  // The old page's file is gone until the page is loaded again.
  await page.route(titleCode, (route) => (loads.count === 1 || loads.count === 3 ? missing(route) : route.continue()));
  await openSignedIn(page, films);
  await filmCard(page).click();

  await expect(filmHeading(page)).toBeVisible();
  expect(loads.count).toBe(2);

  // Once the title has loaded, the same place may load itself again after the next release.
  await page.reload();
  await expect.poll(() => loads.count).toBe(4);
  await expect(filmHeading(page)).toBeVisible();

  await page.goBack();
  await expect(filmCard(page)).toBeFocused();
});

test("with no connection, Try again keeps the screen, says to check, and works once the device is back online", async ({ page }) => {
  // A phone's width, where the title page also has Back at its top left.
  await page.setViewportSize({ width: 390, height: 844 });
  const loads = countPageLoads(page);
  await page.route(titleCode, cut);
  await openSignedIn(page, films);
  await expect(filmCard(page)).toBeVisible();
  await page.context().setOffline(true);
  await filmCard(page).click();

  await expect(failureHeading(page, "error.loadTitle")).toBeVisible();
  // The way back is drawn in the page: what is first shown with no connection cannot be fetched.
  await expect(page.locator(".title-page__back svg")).toHaveCount(1);
  const check = page.getByRole("alert").getByText(words["error.checkOnline"]());
  await expect(check).toHaveCount(0);

  await tryAgain(page).click();
  await expect(check).toBeVisible();
  const said = await check.elementHandle();
  await tryAgain(page).click();
  // The line is drawn anew, so the same words are announced again.
  await expect.poll(() => said?.evaluate((element) => element.isConnected)).toBe(false);
  await expect(check).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();
  expect(loads.count).toBe(1);

  await page.context().setOffline(false);
  await page.unroute(titleCode);
  await tryAgain(page).click();
  await expect(filmHeading(page)).toBeVisible();
});

test("Settings whose code fails to load offers Try again, and Back, by keyboard on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route(settingsCode, missing);
  await openSignedIn(page, "#/settings");

  await expect(failureHeading(page, "error.loadSettings")).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();
  await expect(tryAgain(page)).toBeInViewport();
  expect(await seriousFindings(page)).toEqual([]);

  await page.keyboard.press("Tab");
  const back = page.getByRole("main").getByRole("link");
  await expect(back).toBeFocused();
  await expect(back).toBeInViewport();
  await back.press("Enter");
  await expect(page).toHaveURL(`${fakeServerAddress}#/account`);
});

test("a player whose code fails to load offers Try again, and Back to the title it was opened from", async ({ page }) => {
  await page.route(playerCode, missing);
  await openSignedIn(page, `#/title/${quietCoast}`);
  await expect(filmHeading(page)).toBeVisible();
  await playButton(page).click();

  await expect(failureHeading(page, "error.loadPlayer")).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();
  expect(await seriousFindings(page)).toEqual([]);

  // The page loaded itself again on the way, and has not shown the title's name since.
  await page.getByRole("main").getByRole("link", { name: words["action.backToDetails"](), exact: true }).click();
  await expect(filmHeading(page)).toBeVisible();

  await playButton(page).click();
  await expect(failureHeading(page, "error.loadPlayer")).toBeVisible();
  await backLink(page, untrusted(filmName) ?? "").click();
  await expect(filmHeading(page)).toBeVisible();

  await playButton(page).click();
  await expect(failureHeading(page, "error.loadPlayer")).toBeVisible();
  await page.unroute(playerCode);
  await tryAgain(page).click();
  await expect(page.locator("video")).toBeVisible();
});

test("Back from a player that didn't load goes to the title, named where it is known", async ({ page }) => {
  await page.route(playerCode, missing);
  await openSignedIn(page, `#/watch/${quietCoast}`);
  await expect(failureHeading(page, "error.loadPlayer")).toBeVisible();

  // Opened directly, nothing has named the title yet.
  await page.getByRole("link", { name: words["action.backToDetails"](), exact: true }).click();
  await expect(filmHeading(page)).toBeVisible();

  await playButton(page).click();
  await expect(failureHeading(page, "error.loadPlayer")).toBeVisible();
  await backLink(page, untrusted(filmName) ?? "").click();
  await expect(filmHeading(page)).toBeVisible();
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

test("leaving while the server is asked loads no page again, after a failure and after Try again", async ({ page }) => {
  const loads = countPageLoads(page);
  const asked: Route[] = [];
  await page.route(titleCode, missing);
  await openSignedIn(page, films);
  await expect(filmCard(page)).toBeVisible();
  await page.route(identity, (route) => void asked.push(route));

  await filmCard(page).click();
  await expect.poll(() => asked.length).toBe(1);
  await page.goBack();
  await expect(page).toHaveURL(`${fakeServerAddress}${films}`);
  await asked[0]?.continue();
  await page.waitForTimeout(1_000);
  await expect(filmCard(page)).toBeVisible();
  expect(loads.count).toBe(1);

  // Opened again, it says it couldn't load.
  await filmCard(page).click();
  await expect(failureHeading(page, "error.loadTitle")).toBeVisible();
  await tryAgain(page).click();
  await expect.poll(() => asked.length).toBe(2);
  await page.goBack();
  await expect(filmCard(page)).toBeVisible();
  await asked[1]?.continue();
  await page.waitForTimeout(1_000);
  await expect(filmCard(page)).toBeVisible();
  expect(loads.count).toBe(1);
});

test("a server that answers with an error keeps the failure screen, with no page loaded again", async ({ page }) => {
  const loads = countPageLoads(page);
  let asked = 0;
  let reply = badGateway;
  await page.route(titleCode, missing);
  await openSignedIn(page, films);
  await expect(filmCard(page)).toBeVisible();
  await page.route(identity, (route) => {
    asked += 1;
    return reply(route);
  });
  await filmCard(page).click();
  await expect(failureHeading(page, "error.loadTitle")).toBeVisible();

  const check = page.getByRole("alert").getByText(words["error.checkOnline"]());
  reply = cut;
  await tryAgain(page).click();
  await expect(check).toBeVisible();
  // An answer, even an error, shows the device is online.
  reply = badGateway;
  await tryAgain(page).click();
  await expect.poll(() => asked).toBe(3);
  await expect(check).toHaveCount(0);
  await page.waitForTimeout(1_000);
  await expect(failureHeading(page, "error.loadTitle")).toBeVisible();
  expect(loads.count).toBe(1);
});

test("a sign-in found ended while asking the server goes to signing in", async ({ page }) => {
  await page.route(titleCode, missing);
  await openSignedIn(page, films);
  await expect(filmCard(page)).toBeVisible();
  await page.route(identity, notSignedIn);
  await filmCard(page).click();

  await expect(signInButton(page)).toBeVisible();
});

test("a file missing from the release loads the page again once, however slow the sign-in check is", async ({ page }) => {
  const loads = countPageLoads(page);
  await page.clock.install();
  await page.route(titleCode, missing);
  // Each page's sign-in check takes longer than ten seconds.
  await page.route(signInCheck, async (route) => {
    await page.clock.fastForward(11_000);
    await route.continue();
  });
  await openSignedIn(page, `#/title/${quietCoast}`);

  await expect(failureHeading(page, "error.loadTitle")).toBeVisible();
  await page.waitForTimeout(2_000);
  expect(loads.count).toBe(2);
});

test("the failure screen starts at its top, and Back returns to the place in the list", async ({ page }) => {
  // A short window where the failure screen can scroll, yet shows Try again from its top.
  await page.setViewportSize({ width: 320, height: 430 });
  await page.route(titleCode, missing);
  await openSignedIn(page, films);
  await expect(filmCard(page)).toBeVisible();
  // A card well down the list, so the list is scrolled as it is opened.
  const card = page.getByRole("grid").getByRole("link").nth(5);
  await card.scrollIntoViewIfNeeded();
  const address = (await card.getAttribute("href")) ?? "";
  // No answer from the server: the failure shows in place of the scrolled list, with no page loaded again.
  await page.route(identity, cut);
  await card.click();

  await expect(failureHeading(page, "error.loadTitle")).toBeInViewport();
  await expect(tryAgain(page)).toBeFocused();
  await expect(tryAgain(page)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.getByRole("main").getByRole("link", { name: words["action.backToTitle"]({ title: words["nav.films"]() }), exact: true }).last().click();
  const opened = page.getByRole("grid").locator(`a[href="${address}"]`);
  await expect(opened).toBeFocused();
  await expect(opened).toBeInViewport();
});
