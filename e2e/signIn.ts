import { expect, type APIRequestContext, type BrowserContext, type Page, type Request } from "@playwright/test";
import { fakeServerAddress } from "./servers.ts";

export const signInKey = "octave.web.sign-in";
export const preferencesKey = "octave.web.preferences";
const day = 24 * 60 * 60_000;

export function signInButton(page: Page) {
  return page.getByRole("button", { name: "Sign in", exact: true });
}

// What the page sent to the fake server, with the page key header if any.
export interface Sent {
  url: string;
  method: string;
  pageKey: string | undefined;
  body: string | null;
}

export function recordRequests(page: Page | BrowserContext): Sent[] {
  const sent: Sent[] = [];
  page.on("request", (request: Request) => {
    sent.push({ url: request.url(), method: request.method(), pageKey: request.headers()["jellyscale-page-key"], body: request.postData() });
  });
  return sent;
}

export function finishes(sent: readonly Sent[]) {
  return sent.filter((request) => request.method === "POST" && new URL(request.url).pathname === "/api/v1/sign-in/web");
}

interface Seed {
  session: string;
  key: string;
}

// A browser that signed in earlier: the server's session cookie, and the page key with its times.
export async function seedSignIn(page: Page, request: APIRequestContext, options: { cookie?: boolean; signedInDaysAgo?: number; usedDaysAgo?: number; goStraight?: boolean } = {}): Promise<Seed> {
  const seed: Seed = await (await request.post(`${fakeServerAddress}fake/session`)).json();
  if (options.cookie !== false) {
    await page.context().addCookies([{ name: "jellyscale", value: seed.session, url: fakeServerAddress, httpOnly: true, sameSite: "Strict" }]);
  }
  const now = Date.now();
  const stored = {
    key: seed.key,
    signedInAt: now - (options.signedInDaysAgo ?? 0) * day,
    lastAcceptedAt: now - (options.usedDaysAgo ?? 0) * day,
  };
  const preferences = options.goStraight === false ? null : { goStraight: "web", withOthers: false };
  await page.goto(`${fakeServerAddress}fake/blank`);
  await page.evaluate(([signInName, signIn, preferencesName, chosen]) => {
    localStorage.setItem(signInName, signIn);
    if (chosen) localStorage.setItem(preferencesName, chosen);
  }, [signInKey, JSON.stringify(stored), preferencesKey, preferences && JSON.stringify(preferences)] as const);
  return seed;
}

export async function endAtServer(request: APIRequestContext, seed: Seed) {
  await request.post(`${fakeServerAddress}fake/end?session=${seed.session}`);
}

export function storedSignIn(page: Page) {
  return page.evaluate((name) => localStorage.getItem(name), signInKey);
}

// The page key reached only the server's own operations, in a header, and never an address.
export function expectKeyOnlyInHeaders(sent: readonly Sent[], key: string) {
  for (const request of sent) {
    expect(request.url).not.toContain(key);
    if (request.pageKey === undefined) continue;
    expect(new URL(request.url).origin).toBe(new URL(fakeServerAddress).origin);
    expect(new URL(request.url).pathname).toMatch(/^\/api(\/|$)/);
  }
}

export async function chooseOutcome(context: BrowserContext, outcome: string) {
  await context.addCookies([{ name: "fake-outcome", value: outcome, url: fakeServerAddress }]);
}
