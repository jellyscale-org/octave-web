import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { expectKeyOnlyInHeaders, recordRequests, seedSignIn, storedSignIn } from "./signIn.ts";
import { watchPolicy } from "./violations.ts";

// Signing in is the one thing this browser keeps; the pages it reaches need a server that answers.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const host = new URL(fakeServerAddress).host;
const headingWords = words["reason.octave.no-answer.title"]({ serverNamed: "address", serverName: "", address: host });
const heading = (page: Page) => page.getByRole("heading", { level: 1, name: headingWords });
const tryAgain = (page: Page) => page.getByRole("button", { name: words["action.tryAgain"](), exact: true });
const signOut = (page: Page) => page.getByRole("button", { name: words["action.signOut"](), exact: true });

// The browser is signed in and the server has gone: every ask fails until the test lets it answer.
async function noAnswer(page: Page) {
  await page.route("**/api/v1/me", (route) => route.abort());
}

async function seriousFindings(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
}

test("a server that doesn't answer after sign-in shows the whole screen with the wordmark alone, says so, and Try again brings the page back", async ({ page, request }) => {
  const violations = await watchPolicy(page);
  await seedSignIn(page, request);
  await noAnswer(page);
  await page.goto(`${fakeServerAddress}#/films`);

  // What may be wrong and when Octave tries again, read out as it appears; Try again is one press away.
  const alert = page.getByRole("alert");
  await expect(alert).toBeVisible();
  await expect(heading(page)).toBeVisible();
  await expect(alert).toContainText(headingWords);
  await expect(alert).toContainText(words["error.serverUnreachable"]());
  await expect(tryAgain(page)).toBeFocused();

  // The bar holds the wordmark alone: nothing of the person's pages is reachable while the server is away.
  await expect(page.getByRole("img", { name: "Octave" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: words["nav.main"]() })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Account/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: words["nav.home"]() })).toHaveCount(0);

  // The next stop is Sign out, in the order they are drawn.
  await page.keyboard.press("Tab");
  await expect(signOut(page)).toBeFocused();

  expect(await seriousFindings(page)).toEqual([]);
  expect(await violations()).toEqual([]);

  // The server answers again: Try again asks at once and the page asked for appears.
  await page.unroute("**/api/v1/me");
  await page.keyboard.press("Shift+Tab");
  await expect(tryAgain(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await screenReady(page, "Films");
});

test("with no answer, Octave asks again by itself every 15 seconds without taking the words down", async ({ page, request }) => {
  await page.clock.install();
  await seedSignIn(page, request);
  let asks = 0;
  await page.route("**/api/v1/me", (route) => {
    asks += 1;
    return asks === 1 ? route.abort() : route.continue();
  });
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(tryAgain(page)).toBeFocused();

  // Nothing is pressed, and the wait for the next ask leaves the error, its words and its focus where they are.
  await page.clock.fastForward(14_000);
  expect(asks).toBe(1);
  await expect(heading(page)).toBeVisible();
  await expect(page.getByText(words["error.serverUnreachable"]())).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();

  // The next ask comes at 15 seconds and the server answers: the page they asked for appears.
  await page.clock.fastForward(1_000);
  await screenReady(page, "Films");
  expect(asks).toBe(2);
});

test("no automatic ask starts while one is out, not even after the Sign out confirmation closes", async ({ page, request }) => {
  await page.clock.install();
  await seedSignIn(page, request);
  let asks = 0;
  // The second ask hangs, so the first is still out while the rest of this runs.
  const hung: Array<() => void> = [];
  await page.route("**/api/v1/me", (route) => {
    asks += 1;
    if (asks === 1) return route.abort();
    if (asks === 2) {
      hung.push(() => void route.abort());
      return;
    }
    return route.abort();
  });
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(tryAgain(page)).toBeFocused();

  // The automatic ask goes out and hangs, and the words stay up while it waits.
  await page.clock.fastForward(15_000);
  await expect.poll(() => asks).toBe(2);
  await expect(heading(page)).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();

  // Closing the Sign out confirmation reconsiders the automatic ask, which must still wait for the one that is out.
  await signOut(page).click();
  const dialog = page.getByRole("dialog", { name: words["account.signOutTitleUnnamed"]() });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  const anotherAsk = page.waitForRequest((item) => new URL(item.url()).pathname === "/api/v1/me", { timeout: 500 });
  await page.clock.fastForward(15_000);
  await expect(anotherAsk).rejects.toThrow(/Timeout/);
  expect(asks).toBe(2);
  expect(hung).toHaveLength(1);
});

test("an older ask's late answer changes nothing", async ({ page, request }) => {
  await page.clock.install();
  await seedSignIn(page, request);
  const held: Array<() => Promise<void>> = [];
  let asks = 0;
  await page.route("**/api/v1/me", (route) => {
    asks += 1;
    if (asks === 1) return route.abort();
    if (asks === 2) {
      held.push(() => route.continue());
      return;
    }
    return asks === 4 ? route.continue() : route.abort();
  });
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(tryAgain(page)).toBeFocused();

  // The automatic ask hangs, then the viewer's own ask goes out and fails, so the error stays.
  await page.clock.fastForward(15_000);
  await expect.poll(() => asks).toBe(2);
  await tryAgain(page).click();
  await expect.poll(() => asks).toBe(3);
  await expect(heading(page)).toBeVisible();

  // The hung ask answers at last, with a server that would let them in. It is older than the failed one, so nothing changes.
  expect(held).toHaveLength(1);
  await held.pop()?.();
  await expect(heading(page)).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();
  await expect(page.getByRole("heading", { name: "Films" })).toHaveCount(0);

  // A fresh ask is the one that counts: the server answers it and the page appears.
  await tryAgain(page).click();
  await screenReady(page, "Films");
});

test("Sign out asks first, then ends the sign-in here with the server silent, and the key never leaves its header", async ({ page, request }) => {
  const seed = await seedSignIn(page, request);
  await noAnswer(page);
  await page.route("**/api/v1/sign-out", (route) => route.abort());
  const sent = recordRequests(page);
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(tryAgain(page)).toBeFocused();

  await signOut(page).click();
  const dialog = page.getByRole("dialog", { name: words["account.signOutTitleUnnamed"]() });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: words["action.cancel"](), exact: true })).toBeFocused();

  // Cancel keeps the sign-in: the error is still there, and nothing was forgotten.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await storedSignIn(page)).not.toBeNull();
  await expect(heading(page)).toBeVisible();
  await expect(signOut(page)).toBeFocused();

  await signOut(page).click();
  await dialog.getByRole("button", { name: words["action.signOut"](), exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: words["signIn.headingUnnamed"]() })).toBeVisible();
  await expect(page.getByText(words["signIn.signedOutTitle"]())).toBeVisible();
  expect(await storedSignIn(page)).toBeNull();
  expect(sent.some((item) => item.method === "POST" && new URL(item.url).pathname === "/api/v1/sign-out")).toBe(true);
  expectKeyOnlyInHeaders(sent, seed.key);
});

test("the Sign out confirmation holds the automatic asks until it closes", async ({ page, request }) => {
  await page.clock.install();
  await seedSignIn(page, request);
  let asks = 0;
  await page.route("**/api/v1/me", (route) => {
    asks += 1;
    return asks === 1 ? route.abort() : route.continue();
  });
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(tryAgain(page)).toBeFocused();

  await signOut(page).click();
  const dialog = page.getByRole("dialog", { name: words["account.signOutTitleUnnamed"]() });
  await expect(dialog).toBeVisible();
  await page.clock.fastForward(15_000);
  expect(asks).toBe(1);
  await expect(dialog).toBeVisible();

  // Closing the confirmation lets the asks resume; the server answers the next one.
  await page.keyboard.press("Escape");
  await page.clock.fastForward(15_000);
  await screenReady(page, "Films");
  expect(asks).toBe(2);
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
    await expect(signOut(page)).toBeInViewport({ ratio: 1 });

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
}
