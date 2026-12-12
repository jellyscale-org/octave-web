import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { recordRequests, seedSignIn, storedSignIn } from "./signIn.ts";
import { watchPolicy } from "./violations.ts";

// Signing in is the one thing this browser keeps; the pages it reaches need a server that answers.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const host = new URL(fakeServerAddress).host;
const heading = (page: Page) => page.getByRole("heading", { level: 1, name: words["reason.octave.no-answer.title"]({ serverNamed: "address", serverName: "", address: host }) });
const tryAgain = (page: Page) => page.getByRole("button", { name: words["action.tryAgain"](), exact: true });
// The browser is signed in and the server has gone: every ask fails until the test lets it answer.
async function noAnswer(page: Page) {
  await page.route("**/api/v1/me", (route) => route.abort());
}

async function seriousFindings(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
}

test("a server that doesn't answer after sign-in shows the whole screen with the wordmark alone, and Try again brings the page back", async ({ page, request }) => {
  const violations = await watchPolicy(page);
  await seedSignIn(page, request);
  await noAnswer(page);
  await page.goto(`${fakeServerAddress}#/films`);

  // What happened, what may be wrong and what Octave is doing about it; Try again is one press away.
  await expect(heading(page)).toBeVisible();
  await expect(page.getByText(words["reason.octave.no-answer.body"]())).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();

  // The bar holds the wordmark alone: nothing of the person's pages is reachable while the server is away.
  await expect(page.getByRole("img", { name: "Octave" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: words["nav.main"]() })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Account/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: words["nav.home"]() })).toHaveCount(0);

  // The next stop is Sign out, in the order they are drawn.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: words["action.signOut"](), exact: true })).toBeFocused();

  expect(await seriousFindings(page)).toEqual([]);
  expect(await violations()).toEqual([]);

  // The server answers again: Try again asks at once and the page asked for appears.
  await page.unroute("**/api/v1/me");
  await page.keyboard.press("Shift+Tab");
  await expect(tryAgain(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await screenReady(page, "Films");
});

test("with no answer, Octave asks again by itself every 15 seconds, keeping the error's words up", async ({ page, request }) => {
  await page.clock.install();
  await seedSignIn(page, request);
  let asks = 0;
  await page.route("**/api/v1/me", (route) => {
    asks += 1;
    return asks === 1 ? route.abort() : route.continue();
  });
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(tryAgain(page)).toBeFocused();

  // Nothing is pressed: the page load's own ask failed, and the next one comes 15 seconds later.
  await page.clock.fastForward(14_000);
  expect(asks).toBe(1);
  await page.clock.fastForward(1_000);
  await screenReady(page, "Films");
  expect(asks).toBe(2);
});

test("Sign out asks first, then ends the sign-in here and at the server, though the server can't be reached", async ({ page, request }) => {
  await seedSignIn(page, request);
  await noAnswer(page);
  const sent = recordRequests(page);
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(tryAgain(page)).toBeFocused();

  const signOut = page.getByRole("button", { name: words["action.signOut"](), exact: true });
  await signOut.click();
  const dialog = page.getByRole("dialog", { name: words["account.signOutTitleUnnamed"]() });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: words["action.cancel"](), exact: true })).toBeFocused();

  // Cancel keeps the sign-in: the error is still there, and nothing was forgotten.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await storedSignIn(page)).not.toBeNull();
  await expect(heading(page)).toBeVisible();
  await expect(signOut).toBeFocused();

  await signOut.click();
  await dialog.getByRole("button", { name: words["action.signOut"](), exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: words["who.title"]() })).toBeVisible();
  await expect(page.getByText(words["signIn.signedOutTitle"]())).toBeVisible();
  expect(await storedSignIn(page)).toBeNull();
  expect(sent.some((request) => request.method === "POST" && new URL(request.url).pathname === "/api/v1/sign-out")).toBe(true);
});

for (const width of [390, 320]) {
  test(`at ${width} wide both ways forward are reached by the keyboard and nothing scrolls sideways`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 740 });
    await seedSignIn(page, request);
    await noAnswer(page);
    await page.goto(`${fakeServerAddress}#/films`);
    await expect(tryAgain(page)).toBeFocused();
    await expect(tryAgain(page)).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: words["action.signOut"](), exact: true })).toBeInViewport({ ratio: 1 });

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
