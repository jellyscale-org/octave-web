import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress, releaseAddress } from "./servers.ts";
import {
  chooseOutcome,
  endAtServer,
  expectKeyOnlyInHeaders,
  finishes,
  recordRequests,
  seedSignIn,
  signInButton,
  signInKey,
  storedSignIn,
} from "./signIn.ts";
import { watchPolicy } from "./violations.ts";
import { question } from "./who.ts";

test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const deviceQuestion = (page: Page) => page.getByRole("heading", { level: 1, name: "Is this your own device?" });
const randomText = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");

async function seriousFindings(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
}

const colorsKey = "octave.web.colours";
// A redirect to another name for this server: another origin, whatever port the suite uses.
const otherServerMe = `${fakeServerAddress.replace("127.0.0.1", "localhost")}api/v1/me`;

// A poster's color kept from earlier browsing on this device.
async function keepEarlierColor(page: Page, server: string) {
  await page.goto(`${fakeServerAddress}fake/blank`);
  await page.evaluate(([name, entry]) => localStorage.setItem(name, JSON.stringify([[entry, 4]])), [colorsKey, `${server} /posters/earlier.jpg`] as const);
}

function keptColors(page: Page) {
  return page.evaluate((name) => localStorage.getItem(name) ?? "", colorsKey);
}

async function signInFrom(page: Page, address: string) {
  await page.goto(address);
  await expect(signInButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(deviceQuestion(page)).toBeFocused();
}

test("a release build without a server shows only sign-in, at any address, and says so when Sign in is pressed", async ({ page }) => {
  await page.goto(`${releaseAddress}#/films`);
  await expect(signInButton(page)).toBeVisible();
  await expect(signInButton(page)).toBeFocused();
  await expect(page.getByText(new URL(releaseAddress).host, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Films" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Account/ })).toHaveCount(0);

  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "The server couldn’t do that." })).toBeVisible();
  await expect(page).toHaveURL(`${releaseAddress}#/films`);
  await expect(signInButton(page)).toBeFocused();
});

test("with nobody signed in, the page offers Sign in alone under this server's address, read with what it does, and it reads Signing in… while it leaves", async ({ page }) => {
  await page.goto(fakeServerAddress);
  const host = new URL(fakeServerAddress).host;
  await expect(page.getByRole("heading", { level: 1, name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByText(host, { exact: true })).toBeVisible();
  await expect(signInButton(page)).toBeFocused();
  // Focused at rest, so Enter is enough; the ring waits for the keyboard.
  expect(await signInButton(page).evaluate((button) => button.matches(":focus-visible"))).toBe(false);
  await expect(signInButton(page)).toHaveAccessibleDescription(
    `${host} Nobody is signed in here. You’ll sign in on your server’s sign-in page, then come back to your films and shows.`,
  );
  await expect(page.getByRole("button")).toHaveCount(1);
  // No server or account name is invented: the server gives neither.
  await expect(page.getByText(/Who’s watching|Add a person|This account/)).toHaveCount(0);

  // The sign-in page doesn't open (an answer with no content leaves this page in place): Sign in waits, and
  // can't be pressed again.
  const sent = recordRequests(page);
  const trips = () => sent.filter((request) => new URL(request.url).pathname === "/api/v1/sign-in/web").length;
  await page.route((address) => address.pathname === "/api/v1/sign-in/web", (route) => route.fulfill({ status: 204 }));
  await page.keyboard.press("Enter");
  const signingIn = page.getByRole("button", { name: "Signing in…", exact: true });
  await expect(signingIn).toBeFocused();
  await expect(signingIn).toBeDisabled();
  await expect.poll(trips).toBe(1);
  await page.keyboard.press("Enter");
  await expect(signingIn).toBeFocused();
  expect(trips()).toBe(1);
});

test("signing in sends the page key only to the server's own operations, then asks whose device it is and opens the page asked for", async ({ page }) => {
  const violations = await watchPolicy(page);
  const sent = recordRequests(page);
  await signInFrom(page, `${fakeServerAddress}#/films`);
  await expect(page).toHaveURL(`${fakeServerAddress}#/films`);
  expect(await seriousFindings(page)).toEqual([]);

  // The first Tab reaches Only I use it; no single press answered.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Only I use it" })).toBeFocused();
  await page.keyboard.press("Enter");
  await screenReady(page, "Films");

  const stored = JSON.parse(await storedSignIn(page) ?? "null");
  expect(stored.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const [finish] = finishes(sent);
  expect(finishes(sent)).toHaveLength(1);
  const body = JSON.parse(finish?.body ?? "{}");
  expect(body.pageKey).toBe(stored.key);
  expect(body.name).toMatch(/^(Chrome|Firefox) on /);
  expect(sent.filter((request) => request.url.includes("/api/v1/sign-in/web?"))).toHaveLength(1);
  expect(sent.some((request) => request.url.includes(`challenge=${stored.key}`))).toBe(false);

  // A reload goes straight to the page, after the server says this browser is still signed in.
  await page.reload();
  await screenReady(page, "Films");
  expect(sent.some((request) => request.url === `${fakeServerAddress}api/v1/me` && request.pageKey === stored.key)).toBe(true);
  expectKeyOnlyInHeaders(sent, stored.key);
  expect(await violations()).toEqual([]);
});

test("signing in to another server keeps none of the colors kept from before", async ({ page }) => {
  await keepEarlierColor(page, "https://another.example");
  await signInFrom(page, `${fakeServerAddress}#/films`);
  expect(await keptColors(page)).not.toContain("/posters/earlier.jpg");
});

test("Others use it too leads through Who's watching? to the page asked for", async ({ page }) => {
  await signInFrom(page, `${fakeServerAddress}#/shows`);
  await page.getByRole("button", { name: "Others use it too" }).click();
  await expect(question(page)).toBeFocused();
  // The server gives no account name, so nobody is invented: the one sign-in is "This account".
  await page.getByRole("list", { name: "Who’s watching?" }).getByRole("button", { name: "This account", exact: true }).click();
  await screenReady(page, "Shows");
  await expect(page.getByRole("button", { name: "Account", exact: true })).toBeVisible();
  await expect(page.getByText("Viewer")).toHaveCount(0);
});

test("Escape is Decide later, and a reload before answering is shared", async ({ page }) => {
  await signInFrom(page, fakeServerAddress);
  await page.reload();
  await expect(question(page)).toBeVisible();
  await expect(deviceQuestion(page)).toHaveCount(0);

  await signInFromSignedIn(page);
});

// Signs out through the account menu, then signs in again and answers with Escape.
async function signInFromSignedIn(page: Page) {
  await page.getByRole("button", { name: "Options for this account" }).click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "You’re signed out" })).toBeVisible();
  await expect(signInButton(page)).toBeFocused();
  // Read with Sign in as focus lands, in the order shown: the address, what happened, then what happens next.
  await expect(signInButton(page)).toHaveAccessibleDescription(
    `${new URL(fakeServerAddress).host} You’re signed out The sign-in page may still remember you. Nobody is signed in here. You’ll sign in on your server’s sign-in page, then come back to your films and shows.`,
  );
  await page.keyboard.press("Enter");
  await expect(deviceQuestion(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(question(page)).toBeFocused();
}

test("a foreign state, a code replayed and a reason injected are never acted on", async ({ page }) => {
  const sent = recordRequests(page);
  await page.goto(`${fakeServerAddress}#state=${randomText()}&code=${randomText()}`);
  await expect(signInButton(page)).toBeFocused();
  await expect(page).toHaveURL(`${fakeServerAddress}#/`);
  await expect(page.locator(".sign-in__message")).toHaveCount(0);
  expect(finishes(sent)).toHaveLength(0);

  // The real return, captured, then opened again in the same tab.
  let returned = "";
  page.on("response", (response) => {
    const location = response.headers()["location"];
    if (response.status() === 302 && location?.includes("code=")) returned = new URL(location, fakeServerAddress).href;
  });
  await page.keyboard.press("Enter");
  await expect(deviceQuestion(page)).toBeVisible();
  expect(returned).toContain("#state=");
  await page.goto(`${fakeServerAddress}fake/blank`);
  await page.goto(returned);
  await expect(question(page)).toBeVisible();
  expect(finishes(sent)).toHaveLength(1);
  await expect(page).not.toHaveURL(/code=/);

  // A reason in the query is shown only for invalid-request or wrong-origin, and never starts anything.
  const signedOut = await page.context().browser()?.newContext();
  const fresh = await signedOut?.newPage();
  if (!fresh || !signedOut) throw new Error("no browser");
  await fresh.goto(`${fakeServerAddress}?reason=account-off&action=ask-operator#reason=no-access&action=ask-operator`);
  await expect(signInButton(fresh)).toBeFocused();
  await expect(fresh.locator(".sign-in__message")).toHaveCount(0);
  await expect(fresh).toHaveURL(`${fakeServerAddress}#/`);
  await fresh.goto(`${fakeServerAddress}?reason=wrong-origin&action=ask-operator`);
  await expect(fresh.getByRole("heading", { name: "The server couldn’t do that." })).toBeVisible();
  await expect(fresh.getByText("Ask whoever runs the server.")).toBeVisible();
  await expect(fresh).toHaveURL(`${fakeServerAddress}#/`);
  await signedOut.close();
});

for (const [outcome, title] of [
  ["no-access", "You don’t have access to this server"],
  ["account-off", "This account can’t sign in right now."],
  ["provider-unavailable", "The sign-in service isn’t answering"],
  ["provider-did-not-ask", "Sign-in didn’t finish"],
] as const) {
  test(`a sign-in refused with ${outcome} says so above Sign in`, async ({ page, context }) => {
    await chooseOutcome(context, outcome);
    await page.goto(`${fakeServerAddress}#/films`);
    await expect(signInButton(page)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(signInButton(page)).toBeFocused();
    await expect(page).toHaveURL(`${fakeServerAddress}#/films`);
    expect(await storedSignIn(page)).toBeNull();
  });
}

test("Back from the sign-in page finds Sign in ready, and another tab offers to wait for it", async ({ page, context }) => {
  await chooseOutcome(context, "provider");
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(signInButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Sign-in service" })).toBeVisible();

  const other = await context.newPage();
  await other.goto(fakeServerAddress);
  await expect(other.getByText("Signing in is under way in another tab.")).toBeVisible();
  await expect(signInButton(other)).toHaveAccessibleDescription(/Signing in is under way in another tab\. Finish there, and this tab follows by itself\. Nobody is signed in here\./);
  await expect(signInButton(other)).toBeVisible();

  await page.goBack();
  await expect(signInButton(page)).toBeFocused();
  await expect(signInButton(page)).not.toHaveAttribute("aria-disabled", "true");

  // Finishing in the first tab signs in the other, which never asks whose device it is.
  await page.keyboard.press("Enter");
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(deviceQuestion(page)).toBeVisible();
  await expect(question(other)).toBeVisible();
  await expect(deviceQuestion(other)).toHaveCount(0);
});

test("a stolen page key alone signs nobody in, and is dropped", async ({ page, request }) => {
  await seedSignIn(page, request, { cookie: false });
  await page.goto(fakeServerAddress);
  await expect(page.getByRole("heading", { name: "This sign-in had already ended." })).toBeVisible();
  await expect(signInButton(page)).toBeFocused();
  expect(await storedSignIn(page)).toBeNull();
});

// The approved words never say why a sign-in ended, however old it was.
for (const age of [{ signedInDaysAgo: 31 }, { usedDaysAgo: 15 }, {}]) {
  test(`an ended sign-in shows the already-ended words and never guesses why: ${JSON.stringify(age)}`, async ({ page, request }) => {
    const seed = await seedSignIn(page, request, age);
    await endAtServer(request, seed);
    await page.goto(fakeServerAddress);
    await expect(page.getByRole("heading", { name: "This sign-in had already ended." })).toBeVisible();
    await expect(page.getByText("Sign in again to keep watching. Your place in every film and show is kept.", { exact: true })).toBeVisible();
    await expect(page.getByText(/most likely|days/)).toHaveCount(0);
    expect(await storedSignIn(page)).toBeNull();
  });
}

test("a redirect, a 3xx or no answer is never followed and signs nobody out", async ({ page, request }) => {
  const seed = await seedSignIn(page, request);
  const sent = recordRequests(page);
  const answers = [
    (route: Parameters<Parameters<Page["route"]>[1]>[0]) => route.fulfill({ status: 302, headers: { location: otherServerMe } }),
    (route: Parameters<Parameters<Page["route"]>[1]>[0]) => route.fulfill({ status: 300, body: "{}" }),
    (route: Parameters<Parameters<Page["route"]>[1]>[0]) => route.abort("failed"),
  ];
  for (const answer of answers) {
    await page.route("**/api/v1/me", answer);
    await page.goto(`${fakeServerAddress}#/films`);
    await expect(page.getByRole("button", { name: "Try again" })).toBeFocused();
    await expect(page.getByRole("heading", { name: "Films" })).toHaveCount(0);
    expect(JSON.parse(await storedSignIn(page) ?? "null")?.key).toBe(seed.key);
    await page.unroute("**/api/v1/me");
  }
  expect(sent.some((item) => item.url.startsWith("http://localhost"))).toBe(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await screenReady(page, "Films");
  expectKeyOnlyInHeaders(sent, seed.key);
});

test("a browser that blocks storage starts no sign-in and says why", async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ["localStorage", "sessionStorage"]) {
      Object.defineProperty(window, name, { get: () => { throw new DOMException("blocked", "SecurityError"); } });
    }
  });
  const sent = recordRequests(page);
  await page.goto(fakeServerAddress);
  await expect(signInButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByText("This browser isn’t letting Octave keep a sign-in.", { exact: false })).toBeVisible();
  await expect(signInButton(page)).toBeFocused();
  await expect(page).toHaveURL(fakeServerAddress);
  expect(sent.some((item) => item.url.includes("/api/v1/sign-in/web"))).toBe(false);
});

test("signing out ends the sign-in, clears this browser and every open tab, and Back shows nothing", async ({ page, context, request }) => {
  const seed = await seedSignIn(page, request);
  await keepEarlierColor(page, new URL(fakeServerAddress).origin);
  await page.goto(`${fakeServerAddress}#/films`);
  await screenReady(page, "Films");
  await page.getByRole("link", { name: "Shows", exact: true }).click();
  await screenReady(page, "Shows");
  const other = await context.newPage();
  await other.goto(`${fakeServerAddress}#/films`);
  await screenReady(other, "Films");

  await page.evaluate(() => Object.assign(window, { beforeSignOut: true }));
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  const confirm = page.getByRole("dialog", { name: "Sign out?" });
  await expect(confirm.getByRole("button", { name: "Cancel" })).toBeFocused();
  await confirm.getByRole("button", { name: "Sign out", exact: true }).click();

  await expect(page.getByRole("heading", { name: "You’re signed out" })).toBeVisible();
  await expect(signInButton(page)).toBeFocused();
  // A new page: nothing this one held in memory survives.
  expect(await page.evaluate(() => "beforeSignOut" in window)).toBe(false);
  expect(await page.evaluate(() => (performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming).type)).toBe("reload");
  expect(await storedSignIn(page)).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("octave.web.preferences"))).not.toContain("\"goStraight\":\"web\"");
  expect(await keptColors(page)).toBe("");
  expect((await context.cookies(fakeServerAddress)).some((cookie) => cookie.name === "jellyscale")).toBe(false);
  await expect(signInButton(other)).toBeVisible();
  await page.goBack();
  await expect(signInButton(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Films" })).toHaveCount(0);

  // The server ended it too: the old key with the old cookie is refused.
  const refused = await request.get(`${fakeServerAddress}api/v1/me`, { headers: { "Jellyscale-Page-Key": seed.key, Cookie: `jellyscale=${seed.session}` } });
  expect(refused.status()).toBe(401);
});

test("a page brought back from the back-forward cache asks the server before showing anything", async ({ page, request }) => {
  const seed = await seedSignIn(page, request);
  await page.goto(`${fakeServerAddress}#/films`);
  await screenReady(page, "Films");
  await page.goto(`${fakeServerAddress}fake/blank`);
  await endAtServer(request, seed);
  await page.goBack();
  await expect(signInButton(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "This sign-in had already ended." })).toBeVisible();
  expect(await storedSignIn(page)).toBeNull();
});

test("the sign-in page works with the keyboard alone at a phone's width", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(fakeServerAddress);
  await expect(signInButton(page)).toBeFocused();
  await expect(signInButton(page)).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  expect(await seriousFindings(page)).toEqual([]);
  // Reached with the keyboard, Sign in shows the ring.
  await page.keyboard.press("Shift+Tab");
  await expect(signInButton(page)).not.toBeFocused();
  await page.keyboard.press("Tab");
  await expect(signInButton(page)).toBeFocused();
  expect(await signInButton(page).evaluate((button) => button.matches(":focus-visible"))).toBe(true);
  await page.keyboard.press("Enter");
  await expect(deviceQuestion(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Only I use it" })).toBeInViewport();
});

test("a foreign state returning while this tab's own sign-in is under way is ignored, and the own one still finishes", async ({ page, context }) => {
  const sent = recordRequests(page);
  await chooseOutcome(context, "provider");
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(signInButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  const provider = page.getByRole("link", { name: "Continue" });
  await expect(provider).toBeVisible();
  const ownPage = page.url();

  await page.goto(`${fakeServerAddress}#state=${randomText()}&code=${randomText()}`);
  await expect(signInButton(page)).toBeFocused();
  await expect(page).toHaveURL(`${fakeServerAddress}#/`);
  expect(finishes(sent)).toHaveLength(0);

  await page.goto(ownPage);
  await provider.click();
  await expect(deviceQuestion(page)).toBeFocused();
  expect(finishes(sent)).toHaveLength(1);
});

test("when another tab signs in again, a request refused with the old key is sent once more with the new one", async ({ page, context, request }) => {
  const first = await seedSignIn(page, request);
  const second: { session: string; key: string } = await (await request.post(`${fakeServerAddress}fake/session`)).json();
  const other = await context.newPage();
  await other.goto(`${fakeServerAddress}fake/blank`);
  const sent = recordRequests(page);
  // The other tab's new sign-in lands while this tab's request with the old key is on its way.
  let refused = false;
  await page.route("**/api/v1/me", async (route) => {
    if (refused) return route.fallback();
    refused = true;
    await context.addCookies([{ name: "jellyscale", value: second.session, url: fakeServerAddress, httpOnly: true, sameSite: "Strict" }]);
    await other.evaluate(([name, key]) => {
      localStorage.setItem(name, JSON.stringify({ key, signedInAt: Date.now(), lastAcceptedAt: Date.now() }));
    }, [signInKey, second.key] as const);
    await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ service: "jellyscale", reason: "not-signed-in", action: "sign-in" }) });
  });
  await page.goto(`${fakeServerAddress}#/films`);
  await screenReady(page, "Films");
  const asked = sent.filter((item) => item.url === `${fakeServerAddress}api/v1/me`).map((item) => item.pageKey);
  expect(asked).toEqual([first.key, second.key]);
  expect(JSON.parse(await storedSignIn(page) ?? "null")?.key).toBe(second.key);
});

test("a sign-in that can't start because the address was refused leaves no 'signing in' mark for other tabs", async ({ page, context }) => {
  await chooseOutcome(context, "query-invalid-request");
  await page.goto(fakeServerAddress);
  await expect(signInButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Octave couldn’t do that." })).toBeVisible();
  const other = await context.newPage();
  await other.goto(fakeServerAddress);
  await expect(signInButton(other)).toBeFocused();
  await expect(other.getByText("Signing in is under way in another tab.")).toHaveCount(0);
});

test("a query the server's return rule refuses is left out of the return address, and sign-in still finishes", async ({ page }) => {
  await page.goto(`${fakeServerAddress}?note=a|b#/films`);
  await expect(signInButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(deviceQuestion(page)).toBeFocused();
  await expect(page).toHaveURL(`${fakeServerAddress}#/films`);
});
