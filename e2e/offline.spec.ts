import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type Request, type Route } from "@playwright/test";
import { words } from "../src/words.ts";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { expectKeyOnlyInHeaders, recordRequests, seedSignIn, storedSignIn } from "./signIn.ts";
import { watchPolicy } from "./violations.ts";

// Signing in is the one thing this browser keeps; the pages it reaches need a server that answers.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const host = new URL(fakeServerAddress).host;
const headingWords = words["reason.octave.no-answer.title"]({ address: host });
const heading = (page: Page) => page.getByRole("heading", { level: 1, name: headingWords });
const tryAgain = (page: Page) => page.getByRole("button", { name: words["action.tryAgain"](), exact: true });
const signOut = (page: Page) => page.getByRole("button", { name: words["action.signOut"](), exact: true });

// The browser is signed in and the server has gone: every ask fails until the test lets it answer.
async function noAnswer(page: Page) {
  await page.route("**/api/v1/me", (route) => route.abort());
}

const notSignedIn = {
  status: 401,
  contentType: "application/json",
  body: JSON.stringify({ service: "jellyscale", reason: "not-signed-in", action: "sign-in" }),
};

// Every ask whether the browser is still signed in, in the order sent, and which of them are no longer out.
function watchAsks(page: Page) {
  const sent: Request[] = [];
  const done = new Set<Request>();
  const isAsk = (item: Request) => new URL(item.url()).pathname === "/api/v1/me";
  page.on("request", (item) => {
    if (isAsk(item)) sent.push(item);
  });
  page.on("requestfinished", (item) => done.add(item));
  page.on("requestfailed", (item) => done.add(item));
  return { sent, ended: (index: number) => sent[index] !== undefined && done.has(sent[index]) };
}

// Lets the page act on what has just reached it, before a test checks that nothing changed.
async function settle(page: Page) {
  for (let turn = 0; turn < 3; turn += 1) {
    await page.evaluate(() => new Promise((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => resolve(null);
      channel.port2.postMessage(null);
    }));
  }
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

test("Try again while an automatic ask is out replaces it, so one ask is out at a time, and the next automatic ask waits its turn", async ({ page, request }) => {
  await page.clock.install();
  await seedSignIn(page, request);
  const asks = watchAsks(page);
  let routed = 0;
  await page.route("**/api/v1/me", (route) => {
    routed += 1;
    // The second ask, the first automatic one, hangs; every other fails.
    if (routed === 2) return;
    return route.abort();
  });
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(tryAgain(page)).toBeFocused();

  await page.clock.fastForward(15_000);
  await expect.poll(() => asks.sent.length).toBe(2);

  // The viewer's own ask replaces the hung one, which is no longer out, and fails; the error stays.
  await tryAgain(page).click();
  await expect.poll(() => asks.sent.length).toBe(3);
  await expect.poll(() => asks.ended(1)).toBe(true);
  await expect.poll(() => asks.ended(2)).toBe(true);
  await expect(heading(page)).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();

  // The next automatic ask goes out on time, with nothing else out.
  await page.clock.fastForward(15_000);
  await expect.poll(() => asks.sent.length).toBe(4);
  expect([0, 1, 2].map(asks.ended)).toEqual([true, true, true]);
});

test("an older ask's late refusal changes nothing once a newer ask has brought the page back", async ({ page, request }) => {
  await page.clock.install();
  await seedSignIn(page, request);
  const asks = watchAsks(page);
  const held: Array<Route> = [];
  let routed = 0;
  await page.route("**/api/v1/me", (route) => {
    routed += 1;
    if (routed === 1) return route.abort();
    if (routed === 2) {
      held.push(route);
      return;
    }
    return route.continue();
  });
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(tryAgain(page)).toBeFocused();

  // The automatic ask hangs; Try again replaces it and the server answers, so the page comes back.
  await page.clock.fastForward(15_000);
  await expect.poll(() => held.length).toBe(1);
  await tryAgain(page).click();
  await screenReady(page, "Films");

  // The hung ask's answer, that the sign-in has ended, comes too late to count: the sign-in and the page stay.
  await held[0]?.fulfill(notSignedIn).catch(() => undefined);
  await settle(page);
  await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeVisible();
  expect(await storedSignIn(page)).not.toBeNull();
  expect(asks.ended(1)).toBe(true);
});

test("while Try again waits for its answer, the error and its focus stay; a failed answer leaves them, and no automatic ask goes out meanwhile", async ({ page, request }) => {
  await page.clock.install();
  await seedSignIn(page, request);
  const asks = watchAsks(page);
  const held: Array<Route> = [];
  let routed = 0;
  await page.route("**/api/v1/me", (route) => {
    routed += 1;
    if (routed === 2) {
      held.push(route);
      return;
    }
    return route.abort();
  });
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(tryAgain(page)).toBeFocused();

  await page.clock.fastForward(10_000);
  await page.keyboard.press("Enter");
  await expect.poll(() => held.length).toBe(1);
  await expect(heading(page)).toBeVisible();
  await expect(page.getByText(words["error.serverUnreachable"]())).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();

  // The automatic ask that was due waits for the viewer's.
  await page.clock.fastForward(10_000);
  expect(asks.sent).toHaveLength(2);
  await expect(heading(page)).toBeVisible();

  // The viewer's ask fails: the error stays as it was, and the automatic asks start again 15 seconds on.
  await held[0]?.abort();
  await expect.poll(() => asks.ended(1)).toBe(true);
  await expect(heading(page)).toBeVisible();
  await expect(tryAgain(page)).toBeFocused();
  await page.clock.fastForward(15_000);
  await expect.poll(() => asks.sent.length).toBe(3);
});

for (const outcome of ["the server ends the sign-in", "the server answers"] as const) {
  test(`an answer that comes while the Sign out confirmation is open waits for it to close: ${outcome}`, async ({ page, request }) => {
    await page.clock.install();
    await seedSignIn(page, request);
    const asks = watchAsks(page);
    const held: Array<Route> = [];
    let routed = 0;
    await page.route("**/api/v1/me", (route) => {
      routed += 1;
      if (routed === 2) {
        held.push(route);
        return;
      }
      return route.abort();
    });
    await page.goto(`${fakeServerAddress}#/films`);
    await expect(tryAgain(page)).toBeFocused();
    await page.clock.fastForward(15_000);
    await expect.poll(() => held.length).toBe(1);

    await signOut(page).click();
    const dialog = page.getByRole("dialog", { name: words["account.signOutTitleUnnamed"]() });
    const cancel = dialog.getByRole("button", { name: words["action.cancel"](), exact: true });
    await expect(cancel).toBeFocused();

    // The answer arrives; the confirmation and its focus stay, and nothing is forgotten yet.
    if (outcome === "the server ends the sign-in") await held[0]?.fulfill(notSignedIn);
    else await held[0]?.continue();
    await expect.poll(() => asks.ended(1)).toBe(true);
    await settle(page);
    await expect(dialog).toBeVisible();
    await expect(cancel).toBeFocused();
    expect(await storedSignIn(page)).not.toBeNull();

    // Closing it acts on the answer at once, without another ask.
    await page.keyboard.press("Escape");
    if (outcome === "the server ends the sign-in") {
      await expect(page.getByRole("heading", { level: 1, name: words["signIn.headingUnnamed"]() })).toBeVisible();
      expect(await storedSignIn(page)).toBeNull();
    } else {
      await screenReady(page, "Films");
    }
    expect(asks.sent).toHaveLength(2);
  });
}

test("confirming Sign out while offline does not sign out locally, and Try again completes it once the server answers", async ({ page, request }) => {
  await seedSignIn(page, request);
  await noAnswer(page);
  let failing = true;
  await page.route("**/api/v1/sign-out", (route) => (failing ? route.abort() : route.continue()));
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(tryAgain(page)).toBeFocused();

  await signOut(page).click();
  const dialog = page.getByRole("dialog", { name: words["account.signOutTitleUnnamed"]() });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: words["action.signOut"](), exact: true }).click();

  // No local-only sign-out: the HttpOnly cookie is still the server's to clear, so the key and sign-in stay.
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveText(`Couldn’t reach ${host}, so this browser is still signed in.`);
  await expect(dialog.getByRole("button", { name: words["action.tryAgain"](), exact: true })).toBeFocused();
  expect(await storedSignIn(page)).not.toBeNull();
  await expect(heading(page)).toBeVisible();

  failing = false;
  await dialog.getByRole("button", { name: words["action.tryAgain"](), exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: words["signIn.headingUnnamed"]() })).toBeVisible();
  expect(await storedSignIn(page)).toBeNull();
});

test("Sign out asks first, stays signed in while the server is silent, and the key never leaves its header", async ({ page, request }) => {
  const seed = await seedSignIn(page, request);
  await noAnswer(page);
  let failing = true;
  await page.route("**/api/v1/sign-out", (route) => (failing ? route.abort() : route.continue()));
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
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveText(`Couldn’t reach ${host}, so this browser is still signed in.`);
  await expect(dialog.getByRole("button", { name: words["action.tryAgain"](), exact: true })).toBeFocused();
  expect(await storedSignIn(page)).not.toBeNull();
  await expect(heading(page)).toBeVisible();

  failing = false;
  await dialog.getByRole("button", { name: words["action.tryAgain"](), exact: true }).click();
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

// A mask that never arrived leaves its box as it is without the icon.
async function expectPainted(icon: Locator) {
  const drawn = await icon.screenshot({ animations: "disabled" });
  await icon.evaluate((element) => { element.style.opacity = "0"; });
  const empty = await icon.screenshot({ animations: "disabled" });
  await icon.evaluate((element) => { element.style.removeProperty("opacity"); });
  expect(drawn.equals(empty)).toBe(false);
}

test("on a phone whose connection goes after the first page, every icon of the tab bar shows on each tab", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedSignIn(page, request);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await page.waitForLoadState("networkidle");
  await page.context().setOffline(true);

  const tabs = page.getByRole("navigation", { name: words["nav.main"]() });
  // The person has no name, so their tab shows the account icon.
  for (const name of [words["nav.home"](), words["nav.films"](), words["nav.shows"](), words["nav.account"]()]) {
    const tab = tabs.getByRole("link", { name, exact: true });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-current", "page");
    await expect(page.locator(".header .icon")).toHaveCount(5);
    for (const icon of await page.locator(".header .icon").all()) await expectPainted(icon);
  }
  // On Search, the tabs give way to one button back to the tab before.
  await page.getByRole("link", { name: words["nav.search"](), exact: true }).click();
  await expectPainted(page.getByRole("link", { name: words["action.backToTitle"]({ title: words["nav.account"]() }), exact: true }).locator(".icon"));
  await expectPainted(page.getByRole("search").locator(".icon"));
});
