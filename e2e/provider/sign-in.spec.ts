import { expect } from "@playwright/test";
import { screenReady } from "../ready.ts";
import { finishes, recordRequests, signInButton } from "../signIn.ts";
import type { Seen } from "./evidence.ts";
import { throughProvider } from "./provider.ts";
import { plainHost, settings } from "./settings.ts";
import { apiPath, deviceQuestion, signIn, test } from "./test.ts";

// The web sign-in against a running server and its identity provider, checked by the contract's steps rather than by
// any provider's words.
const base = new URL(settings.baseUrl);
const secure = base.protocol === "https:";
const asked = (seen: readonly Seen[], method: string, path: string) =>
  seen.filter((each) => each.method === method && each.address.origin === base.origin && each.address.pathname.endsWith(apiPath(path)));

test("signing in goes to the provider with a fresh login and comes back signed in, the page key only in headers", {
  annotation: { type: "requirement", description: "web-sign-in" },
}, async ({ page, context, evidence }) => {
  const sent = recordRequests(page);
  const { trip, key } = await signIn(page, evidence);
  evidence.note("provider-pages", trip.pages);
  evidence.note("password-asked", trip.passwordAsked);
  expect(trip.pages, "the provider showed its own page").toBeGreaterThan(0);

  // The start: a challenge and a state, and the pending cookie the contract names for this scheme.
  const [start] = asked(evidence.seen, "GET", "sign-in/web");
  expect(start?.address.searchParams.get("challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(start?.address.searchParams.get("state")).toBeTruthy();
  const pendingCookie = secure ? "__Host-jellyscale_sign_in" : "jellyscale_web_sign_in";
  expect(start?.cookiesSet).toContain(pendingCookie);
  evidence.note("pending-cookie", pendingCookie);

  // The provider was asked for a login made now.
  const authorize = evidence.seen.find((each) => each.address.href.startsWith(settings.providerUrl));
  expect(authorize?.address.searchParams.get("prompt")).toBe("login");
  expect(authorize?.address.searchParams.get("max_age")).toBe("0");

  // The finish: once, with this page's key, answered 201.
  expect(asked(evidence.seen, "POST", "sign-in/web").map((each) => each.status)).toEqual([201]);
  expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
  // Compared as true or false, so that a failure never prints the key.
  expect(JSON.parse(finishes(sent)[0]?.body ?? "{}").pageKey === key, "the finish sent this page's key").toBe(true);

  // A reload goes straight back, after the server says this browser is still signed in.
  await page.reload();
  await screenReady(page, "Films");
  expect(asked(evidence.seen, "GET", "me").some((each) => each.status === 200)).toBe(true);
  expect(sent.some((each) => each.url.endsWith(apiPath("me")) && each.pageKey === key)).toBe(true);

  // The key went only in a header, only to the server's own operations; no script can read the session's cookie.
  for (const request of sent) {
    expect(request.url.includes(key), "the page key in an address").toBe(false);
    if (request.pageKey === undefined) continue;
    expect(request.pageKey === key, "only this page's key is sent").toBe(true);
    expect(new URL(request.url).origin).toBe(base.origin);
    expect(new URL(request.url).pathname).toContain("/api/");
  }
  const steering = new Set(settings.cookies.map((cookie) => cookie.name));
  const readable = (await context.cookies(settings.baseUrl)).filter((cookie) => !cookie.httpOnly && !steering.has(cookie.name));
  expect(readable.map((cookie) => cookie.name)).toEqual([]);
});

test("a signed-in browser stays signed in on reload, in a new tab and back from another page, asking the server each time", {
  annotation: { type: "requirement", description: "session-restore" },
}, async ({ page, context, evidence }) => {
  await signIn(page, evidence);
  const meAsked = () => asked(evidence.seen, "GET", "me").filter((each) => each.status === 200).length;

  const beforeReload = meAsked();
  await page.reload();
  await screenReady(page, "Films");
  await expect(signInButton(page)).toHaveCount(0);
  expect(meAsked()).toBeGreaterThan(beforeReload);
  await evidence.shot(page, "after-reload");

  const other = await context.newPage();
  evidence.watch(other);
  await other.goto(`${settings.baseUrl}#/shows`);
  await screenReady(other, "Shows");
  await evidence.shot(other, "new-tab");
  await other.close();

  const restores: boolean[] = [];
  await page.exposeFunction("noteRestore", (persisted: boolean) => restores.push(persisted));
  await page.addInitScript(() => {
    window.addEventListener("pageshow", (event) => (window as unknown as { noteRestore: (persisted: boolean) => void }).noteRestore(event.persisted));
  });
  await page.reload();
  await screenReady(page, "Films");
  const beforeLeaving = meAsked();
  await page.goto("data:text/html,<title>Elsewhere</title><h1>Elsewhere</h1>");
  // Playwright's own goBack waits for a request a cached page never makes.
  await page.evaluate(() => history.back());
  await screenReady(page, "Films");
  await expect.poll(meAsked).toBeGreaterThan(beforeLeaving);
  evidence.note("restored-from-back-forward-cache", restores.includes(true));
  await evidence.shot(page, "back-again");
});

test("signing out ends the sign-in at the server, and signing in again asks the provider for a fresh login", {
  annotation: { type: "requirement", description: "sign-out-and-fresh-login" },
}, async ({ page, context, evidence, playwright }) => {
  const { key } = await signIn(page, evidence);
  const cookieHeader = (await context.cookies(settings.baseUrl)).map((cookie) => `${cookie.name}=${cookie.value}`).join("; ");

  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  // The question names the server when the server gives a name.
  await page.getByRole("dialog", { name: /^Sign out/ }).getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "You’re signed out" })).toBeVisible();
  await expect(signInButton(page)).toBeFocused();
  await evidence.shot(page, "signed-out");

  // The old key with the old cookies is refused.
  const outsider = await playwright.request.newContext();
  const refused = await outsider.get(new URL(`api/v1/me`, settings.baseUrl).href, { headers: { "Jellyscale-Page-Key": key, Cookie: cookieHeader } });
  expect(refused.status()).toBe(401);
  await outsider.dispose();

  await page.keyboard.press("Enter");
  const trip = await throughProvider(page, evidence, "fresh-login", deviceQuestion(page));
  evidence.note("provider-pages", trip.pages);
  evidence.note("password-asked", trip.passwordAsked);
  expect(trip.pages, "the provider showed its own page again").toBeGreaterThan(0);
  // A provider with a password field asked for it again, though its own session was still open.
  if (settings.selectors.password) expect(trip.passwordAsked).toBe(true);
  await expect(deviceQuestion(page)).toBeVisible();
  await evidence.shot(page, "signed-in-again");
});

test("on plain http under a name that isn't loopback, the page offers only the https address and sends nothing", {
  annotation: { type: "requirement", description: "plain-http-refused" },
}, async ({ page, evidence }) => {
  test.skip(secure, "The server's address is https; a plain-http twin of it isn't known here.");
  const plainAddress = new URL(settings.baseUrl);
  plainAddress.hostname = plainHost;
  const httpsAddress = plainAddress.href.replace(/^http:/, "https:");
  const sent = recordRequests(page);
  await page.goto(plainAddress.href);
  await expect(page.getByRole("heading", { level: 1, name: "Sign in needs a secure connection" })).toBeVisible();
  const link = page.getByRole("link", { name: httpsAddress });
  await expect(link).toHaveAttribute("href", httpsAddress);
  await expect(page.getByRole("button")).toHaveCount(0);
  expect(sent.filter((request) => new URL(request.url).origin !== plainAddress.origin)).toEqual([]);
  expect(sent.some((request) => request.url.includes("/sign-in/web"))).toBe(false);
  await evidence.shot(page, "plain-http");
});
