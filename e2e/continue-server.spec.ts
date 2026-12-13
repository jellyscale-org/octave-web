import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { preferencesKey, recordRequests, seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, whose Continue watching holds, newest first: The
// Harbour at season 1, episode 2; The Quiet Coast; Atlas's next episode, not started; a special of The Harbour,
// whose length isn't known; and 12 Rooms.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const continuePath = "/api/v1/continue-watching";

function isContinue(address: URL) {
  return address.pathname === continuePath;
}

function isPlay(request: Request) {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

async function openHome(page: Page) {
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
}

function continueRow(page: Page) {
  return page.getByRole("region", { name: "Continue watching" });
}

function lead(page: Page) {
  return page.getByRole("region", { name: "The Harbour" });
}

test("Home leads with the newest title to continue, and its row holds the rest with their progress", async ({ page }) => {
  await openHome(page);

  await expect(lead(page).getByRole("heading", { level: 2, name: "The Harbour" })).toBeVisible();
  // The lead keeps its title, its play button and Details: the episode and the facts belong on the title's page, and the
  // first release's button carries the running time and when it ends rather than the place.
  await expect(lead(page).locator(".title-card__label, .title-card__facts")).toHaveCount(0);
  await expect(lead(page).getByRole("button", { name: /^Play The Harbour, \d+ minutes?, ends at \d/ })).toBeVisible();
  await expect(lead(page).getByText(/ min left/)).toHaveCount(0);
  await expect(lead(page).getByRole("link", { name: "Details" })).toHaveAttribute("href", "#/title/0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11");

  const row = continueRow(page);
  await expect(row.getByText("4 more")).toBeVisible();
  const plays = row.locator(".wide-card__picture");
  await expect(plays).toHaveCount(4);
  await expect(plays.nth(0)).toHaveAccessibleName("Resume The Quiet Coast 1961, 1 h 2 min left");
  // A next episode not started plays; a part-way one with no known length resumes, and neither draws progress.
  await expect(plays.nth(1)).toHaveAccessibleName("Play Atlas S2 E1, no picture");
  await expect(plays.nth(2)).toHaveAccessibleName("Resume The Harbour \u2068Christmas at the Harbour\u2069");
  await expect(plays.nth(3)).toHaveAccessibleName("Resume 12 Rooms 2004, 46 min left, no picture");
  await expect(row.getByRole("progressbar")).toHaveCount(2);
  await expect(row.getByRole("progressbar", { name: "The Quiet Coast, 1 h 2 min left" })).toBeVisible();

  // The lead's title is not repeated, and the other rows follow.
  await expect(row.getByRole("link", { name: "Low Tide" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Films" })).toBeVisible();
});

test("a lead whose place is at its end still plays from the start, with its running time and end time", async ({ page }) => {
  await page.route(isContinue, async (route) => {
    const answer = await route.fetch();
    const body = await answer.json() as { entries: { positionMs: number; lengthMs: number | null }[] };
    const [first] = body.entries;
    if (first?.lengthMs) first.positionMs = first.lengthMs;
    await route.fulfill({ response: answer, json: body });
  });
  await openHome(page);
  await expect(lead(page).getByRole("button", { name: /^Play The Harbour, \d+ minutes?, ends at \d/ })).toBeVisible();
  await expect(lead(page).getByText(/ min left/)).toHaveCount(0);
});

test("Continue watching is asked for page by page through the signed-in client", async ({ page }) => {
  const sent = recordRequests(page);
  await page.context().addCookies([{ name: "fake-continue-page", value: "2", url: fakeServerAddress }]);
  await openHome(page);

  await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
  const asked = sent.filter((request) => isContinue(new URL(request.url)));
  expect(asked).toHaveLength(3);
  expect(asked.every((request) => request.pageKey)).toBe(true);
  expect(new URL(asked[0]?.url ?? "").searchParams.get("from")).toBeNull();
  expect(new URL(asked[1]?.url ?? "").searchParams.get("from")).not.toBeNull();
  // The largest page the contract allows.
  expect(asked.every((request) => new URL(request.url).searchParams.get("limit") === "200")).toBe(true);
});

test("the lead and the other rows show while later pages of Continue watching are still coming", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.context().addCookies([{ name: "fake-continue-page", value: "2", url: fakeServerAddress }]);
  await page.route((address) => isContinue(address) && address.searchParams.has("from"), async (route) => {
    await held;
    await route.continue();
  });
  await openHome(page);

  await expect(lead(page).getByRole("button", { name: "Play The Harbour" })).toBeVisible();
  await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(1);
  await expect(page.getByRole("region", { name: "Films" }).locator(".poster-card")).toHaveCount(20);
  release();
  await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
});

test("a server that keeps giving new cursors is asked a bounded number of times, and a show moved to another episode shows once", async ({ page }) => {
  const sent = recordRequests(page);
  await page.context().addCookies([{ name: "fake-continue-endless", value: "yes", url: fakeServerAddress }]);
  await openHome(page);

  await expect(lead(page).getByRole("heading", { level: 2, name: "The Harbour" })).toBeVisible();
  await expect.poll(() => sent.filter((request) => isContinue(new URL(request.url))).length).toBe(5);
  await page.waitForTimeout(500);
  expect(sent.filter((request) => isContinue(new URL(request.url)))).toHaveLength(5);
  const plays = continueRow(page).locator(".wide-card__picture");
  await expect(plays).toHaveCount(4);
  await expect(continueRow(page).getByText("S2 E1")).toHaveCount(1);
  await expect(continueRow(page).getByRole("link", { name: "The Harbour", exact: true })).toHaveCount(1);
});

test("the lead's Play and a card's picture play from the start or the server's place, and a card's title opens its page", async ({ page }) => {
  await openHome(page);

  const resume = page.waitForRequest(isPlay);
  await lead(page).getByRole("button", { name: "Play The Harbour" }).click();
  await expect(page).toHaveURL(`${fakeServerAddress}#/watch/harbour-1-2`);
  const resumed = (await resume).postDataJSON() as { titleId: string; startMs?: number };
  expect(resumed.titleId).toBe("harbour-1-2");
  expect(resumed.startMs).toBeUndefined();

  await page.goBack();
  const play = page.waitForRequest(isPlay);
  await continueRow(page).getByRole("link", { name: /^Resume The Quiet Coast/ }).click();
  await expect(page).toHaveURL(`${fakeServerAddress}#/watch/5eb97db7-0e14-4f7e-a883-38f7173f875f`);
  expect(((await play).postDataJSON() as { startMs?: number }).startMs).toBeUndefined();

  await page.goBack();
  await continueRow(page).getByRole("link", { name: "Atlas", exact: true }).click();
  await expect(page).toHaveURL(`${fakeServerAddress}#/title/show-atlas`);
});

test("with the keyboard, the lead's Play takes Tab, Enter to skip, Tab and Enter", async ({ page }) => {
  await openHome(page);
  const play = lead(page).getByRole("button", { name: "Play The Harbour" });
  await expect(play).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(play).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${fakeServerAddress}#/watch/harbour-1-2`);
});

test("with nothing to continue, Home says so and the other rows show", async ({ page }) => {
  await page.route(isContinue, (route) => route.fulfill({ json: { entries: [], next: null } }));
  await openHome(page);
  await expect(page.getByRole("heading", { name: "Nothing to continue yet" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Resume/ })).toHaveCount(0);
  await expect(continueRow(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Films" })).toBeVisible();
});

test("Continue watching that fails holds its error and Try again, and the other rows work", async ({ page }) => {
  let fail = true;
  await page.route(isContinue, (route) => (fail ? route.fulfill({ status: 500, body: "not a contract answer" }) : route.continue()));
  await openHome(page);

  const row = continueRow(page);
  await expect(row.getByRole("alert")).toContainText("Couldn’t load Continue watching.");
  await expect(page.getByRole("region", { name: "Films" })).toBeVisible();

  fail = false;
  await row.getByRole("button", { name: "Try again" }).focus();
  await page.keyboard.press("Enter");
  await expect(lead(page).getByRole("button", { name: "Play The Harbour" })).toBeFocused();
  await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
});

test("while watching with others, Continue watching is never asked for", async ({ page }) => {
  const sent = recordRequests(page);
  await seedSignIn(page, page.request);
  await page.evaluate((name) => localStorage.setItem(name, JSON.stringify({ goStraight: "web", withOthers: true })), preferencesKey);
  await page.goto(fakeServerAddress);

  await expect(page.getByRole("heading", { name: "Nothing to continue yet" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Films" })).toBeVisible();
  expect(sent.filter((request) => isContinue(new URL(request.url)))).toEqual([]);
});

test("watching with others and back, after a Try again, keeps Home's rows, scroll and focus, and never shows placeholders", async ({ page }) => {
  let fail = true;
  await page.route(isContinue, (route) => (fail ? route.fulfill({ status: 500, body: "not a contract answer" }) : route.continue()));
  await openHome(page);
  const retry = continueRow(page).getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible();
  fail = false;
  await retry.click();
  const films = page.getByRole("region", { name: "Films" });
  await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
  await films.scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => window.scrollY);
  await page.evaluate(() => {
    // Notes any placeholder drawn, however briefly.
    new MutationObserver(() => {
      if (document.querySelector("[data-placeholders], .home [role='status']")) document.body.dataset.sawLoading = "yes";
    }).observe(document.body, { subtree: true, childList: true });
  });

  const account = page.getByRole("button", { name: /^Account/ });
  await account.click();
  await page.getByRole("menuitem", { name: /^Watch with others/ }).click();
  await expect(page.getByRole("heading", { name: "Nothing to continue yet" })).toBeVisible();
  await account.click();
  await page.getByRole("menuitem", { name: /^Stop watching with others/ }).click();

  await expect(lead(page).getByRole("button", { name: "Play The Harbour" })).toBeVisible();
  await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
  await expect(account).toBeFocused();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.body.dataset.sawLoading)).toBeUndefined();
  await expect(films.locator(".poster-card")).toHaveCount(20);
  expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrolled)).toBeLessThan(400);
});

test("watching with others and back keeps the row in view where it stood, though the lead and Continue watching go and come back above it", async ({ page }) => {
  await openHome(page);
  const films = page.getByRole("region", { name: "Films" });
  await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
  await films.scrollIntoViewIfNeeded();
  const top = async () => Math.round((await films.boundingBox())?.y ?? Number.NaN);
  const before = await top();

  const account = page.getByRole("button", { name: /^Account/ });
  await account.click();
  await page.getByRole("menuitem", { name: /^Watch with others/ }).click();
  await expect(page.getByRole("heading", { name: "Nothing to continue yet" })).toBeVisible();
  expect(await top()).toBe(before);

  await account.click();
  await page.getByRole("menuitem", { name: /^Stop watching with others/ }).click();
  await expect(lead(page)).toBeVisible();
  expect(await top()).toBe(before);
});

test("Home with Continue watching has no serious accessibility finding", async ({ page }) => {
  await openHome(page);
  // A role query before axe crashes Firefox on any Home, so this waits on the cards themselves.
  await expect(page.locator(".wide-card")).toHaveCount(4);
  await expect(page.locator(".poster-card")).toHaveCount(24);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical")).toEqual([]);
});

test("after playing, Back to Home waits for Continue watching's new answer instead of showing the one kept", async ({ page }) => {
  await openHome(page);
  const play = page.waitForRequest(isPlay);
  await lead(page).getByRole("button", { name: "Play The Harbour" }).click();
  await play;

  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(isContinue, async (route) => {
    await held;
    await route.continue();
  });
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeAttached();
  await page.waitForTimeout(300);
  await expect(lead(page)).toHaveCount(0);
  await expect(continueRow(page)).toHaveCount(0);
  release();
  await expect(lead(page).getByRole("button", { name: "Play The Harbour" })).toBeVisible();
});

test("a Continue watching the server refuses on asking again goes, and its words show", async ({ page }) => {
  await openHome(page);
  await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
  await continueRow(page).getByRole("link", { name: "Atlas", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Atlas" })).toBeVisible();

  await page.route(isContinue, (route) => route.fulfill({ status: 400, json: { service: "jellyscale", reason: "invalid-request", action: "update-app" } }));
  await page.goBack();
  await expect(continueRow(page).getByRole("alert")).toBeVisible();
  await expect(continueRow(page).getByText("Updating Octave may fix it.")).toBeVisible();
  await expect(lead(page)).toHaveCount(0);
});

test("a Continue watching that can't be reached on asking again stays as shown, and says nothing", async ({ page }) => {
  await openHome(page);
  await continueRow(page).getByRole("link", { name: "Atlas", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Atlas" })).toBeVisible();

  const asked = page.waitForRequest((request) => isContinue(new URL(request.url())));
  await page.route(isContinue, (route) => route.abort());
  await page.goBack();
  await asked;
  await page.waitForTimeout(300);
  await expect(lead(page).getByRole("button", { name: "Play The Harbour" })).toBeVisible();
  await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
  await expect(page.getByRole("alert")).toHaveCount(0);
});
