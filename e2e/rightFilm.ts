import { expect, type Page, type Route } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { fakeServerAddress } from "./servers.ts";
import { seedSignIn, type Sent } from "./signIn.ts";

// The window an operator corrects a title's match in, over a release build signed in to the fake server
// (e2e/fake/match.ts says what its cookies do).

export const film = { id: "5eb97db7-0e14-4f7e-a883-38f7173f875f", name: "The Quiet Coast", kind: "film" } as const;
export const show = { id: "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11", name: "The Harbour", kind: "show" } as const;

export const phone = { width: 390, height: 844 };

export async function steer(page: Page, values: Record<string, string>) {
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
}

export async function openAsOperator(page: Page, title: { id: string; name: string } = film, steering: Record<string, string> = {}) {
  await steer(page, { "fake-operator": "yes", ...steering });
  const seed = await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${title.id}`);
  await screenReady(page, title.name);
  return seed;
}

export const moreButton = (page: Page) => page.getByRole("button", { name: "More", exact: true });
export const matchWindow = (page: Page) => page.getByRole("dialog", { name: /^Choose the right (film|show)$/ });
export const chooseRow = (page: Page) => page.getByRole("menuitem", { name: /^Choose the right (film|show)$/ });
export const field = (page: Page) => matchWindow(page).getByRole("searchbox", { name: "Title, or title and year" });
export const row = (page: Page, name: string | RegExp) => matchWindow(page).getByRole("listitem").getByRole("button", { name });
export const useButton = (page: Page) => matchWindow(page).getByRole("button", { name: /^Use this (film|show)$/ });
export const windowButton = (page: Page, name: string) => matchWindow(page).getByRole("button", { name, exact: true });

export async function openWindow(page: Page) {
  await moreButton(page).click();
  await chooseRow(page).click();
  await expect(matchWindow(page)).toBeVisible();
}

export async function chooseHarbourLights(page: Page) {
  await row(page, /^Harbour Lights 2019/).click();
  await useButton(page).click();
}

export const heard = (page: Page, words: string) => page.getByRole("status").filter({ hasText: words });

const matchPath = /\/api\/v1\/titles\/([^/]+\/match(\/suggestions)?|match\/posters\/.+)$/;
export const matchRequests = (sent: readonly Sent[]) => sent.filter(({ url }) => matchPath.test(new URL(url).pathname));
export const changesSent = (sent: readonly Sent[]) => matchRequests(sent).filter(({ method }) => method !== "GET");

export const matchAndQuery = /\/api\/v1\/titles\/[^/]+\/match(\?.*)?$/;
export const suggestionsAddress = /\/match\/suggestions/;

// The server never answers a request of this kind; with `after`, it does what it was asked and its answer is lost.
export async function loseAnswers(page: Page, methods: readonly string[], options: { after?: boolean } = {}) {
  await page.route(matchAndQuery, async (route: Route) => {
    if (!methods.includes(route.request().method())) return route.fallback();
    if (options.after) await route.fetch();
    await route.abort();
  });
}

// Holds every answer of this kind until the test lets it go.
export async function holdAnswers(page: Page, methods: readonly string[]) {
  let release = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(matchAndQuery, async (route: Route) => {
    if (!methods.includes(route.request().method())) return route.fallback();
    await released;
    await route.fallback();
  });
  return release;
}
