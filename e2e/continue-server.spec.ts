import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { preferencesKey, recordRequests, seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale. With the cookie fake-continue, its Continue watching holds,
// newest first: The Harbour at season 1, episode 2, "Low Tide", 12 s in; The Quiet Coast; Atlas's next episode, not
// started; a special of The Harbour, whose length isn't known; and 12 Rooms. Without it the list is empty.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const continuePath = "/api/v1/continue-watching";
const harbourId = "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11";
const quietCoastId = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const narrow = { width: 390, height: 844 };

function isContinue(address: URL) {
  return address.pathname === continuePath;
}

function isPlay(request: Request) {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

async function withEntries(page: Page) {
  await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
}

async function open(page: Page, path = "") {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}${path}`);
}

async function openHome(page: Page) {
  await withEntries(page);
  await open(page);
}

function continueRow(page: Page) {
  return page.getByRole("region", { name: "Continue watching" });
}

function lead(page: Page) {
  return page.getByRole("region", { name: "The Harbour" });
}

function resume(page: Page) {
  return lead(page).getByRole("button", { name: /^Resume \u2068Low Tide\u2069 The Harbour, Season 1, episode 2 · 42 minutes left, ends at \d/ });
}

async function expectNoSeriousFinding(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical")).toEqual([]);
}

// Tabs forward, past Details and the row's scroll buttons where they show, until the target holds focus.
async function tabTo(page: Page, target: Locator) {
  for (let press = 0; press < 5; press += 1) {
    await page.keyboard.press("Tab");
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  await expect(target).toBeFocused();
}

// 12 Rooms has no picture: its card shows its name, not its initial, and the name ends above the place line.
async function expectNameAboveLine(page: Page) {
  const card = continueRow(page).locator(".wide-card", { has: page.getByRole("link", { name: "12 Rooms", exact: true }) });
  await expect(card.locator(".type-card__title")).toBeVisible();
  await expect(card.locator(".type-card__initial")).toBeHidden();
  const name = await card.locator(".type-card__title").boundingBox();
  const line = await card.getByRole("progressbar").boundingBox();
  expect((name?.y ?? Infinity) + (name?.height ?? 0) <= (line?.y ?? 0)).toBe(true);
}

// The server lands each report this long after it is sent, so the player's last one is still in flight on Back.
async function slowReports(page: Page) {
  await page.context().addCookies([{ name: "fake-report-wait", value: "1500", url: fakeServerAddress }]);
}

// Stops the playing title a second before the fake film's end, past the share the server counts as played to the end.
async function stopNearTheEnd(page: Page) {
  const video = page.locator("video");
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime), { timeout: 15_000 }).toBeGreaterThan(0);
  await video.evaluate(async (element: HTMLVideoElement) => {
    element.pause();
    const seeked = new Promise((resolve) => element.addEventListener("seeked", resolve, { once: true }));
    element.currentTime = 29;
    await seeked;
  });
}

// Nothing reaches past the window's side, so the page never scrolls sideways.
async function expectNoSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

test.describe("Home", () => {
  test("leads with the newest title to continue and its place, and the row holds the rest with their progress", async ({ page }) => {
    await openHome(page);

    await expect(resume(page)).toBeVisible();
    await expect(resume(page)).toContainText(/Season 1, episode 2 · 42 min left, ends at \d/);
    // A title to continue has no kind and year under its name: Resume says where it is.
    await expect(lead(page).locator(".title-card__facts")).toHaveCount(0);
    await expect(lead(page).getByRole("link", { name: "Details" })).toHaveAttribute("href", `#/title/${harbourId}`);

    const row = continueRow(page);
    const plays = row.locator(".wide-card__picture");
    await expect(plays).toHaveCount(4);
    await expect(plays.nth(0)).toHaveAccessibleName("Resume The Quiet Coast 1961, 1 h 2 min left");
    // A next episode not started plays; a part-way one with no known length resumes, and neither draws progress.
    await expect(plays.nth(1)).toHaveAccessibleName("Play Atlas S2 E1, no picture");
    await expect(plays.nth(2)).toHaveAccessibleName("Resume The Harbour ⁨Christmas at the Harbour⁩");
    await expect(plays.nth(3)).toHaveAccessibleName("Resume 12 Rooms 2004, 46 min left, no picture");
    await expect(row.getByRole("progressbar")).toHaveCount(2);
    await expect(row.getByRole("progressbar", { name: "The Quiet Coast, 1 h 2 min left" })).toBeVisible();
    // A card's caption is its title and year, as any card's; the time left is the line's, never the caption's.
    await expect(row.locator(".wide-card__meta").first()).toHaveText("1961");
    await expect(row.getByText(/min left/)).toHaveCount(0);

    // The lead is not repeated in its row, and Recently added follows with every newest title.
    await expect(row.getByRole("link", { name: "The Harbour", exact: true })).toHaveCount(1);
    const regions = page.getByRole("region");
    const names = await regions.evaluateAll((elements) => elements.map((element) => document.getElementById(element.getAttribute("aria-labelledby") ?? "")?.textContent));
    expect(names).toEqual(["The Harbour", "Continue watching", "Recently added"]);
    await expect(page.getByRole("region", { name: "Recently added" }).getByRole("link", { name: /^North 10/ })).toBeVisible();
  });

  test("Resume plays the entry's episode from the server's place", async ({ page }) => {
    await openHome(page);

    const play = page.waitForRequest(isPlay);
    await resume(page).click();
    await expect(page).toHaveURL(`${fakeServerAddress}#/watch/harbour-1-2`);
    const asked = (await play).postDataJSON() as { titleId: string; startMs?: number };
    expect(asked.titleId).toBe("harbour-1-2");
    expect(asked.startMs).toBeUndefined();
    const at = () => page.locator("video").evaluate((element: HTMLVideoElement) => element.currentTime);
    await expect.poll(at, { timeout: 15_000 }).toBeGreaterThanOrEqual(12);
  });

  test("without a known length, Resume says only where the episode is, with no ring, and its card draws no line", async ({ page }) => {
    await page.route(isContinue, async (route) => {
      const answer = await route.fetch();
      const body = await answer.json() as { entries: { lengthMs: number | null }[] };
      for (const entry of body.entries) entry.lengthMs = null;
      await route.fulfill({ response: answer, json: body });
    });
    await openHome(page);

    const button = lead(page).getByRole("button", { name: "Resume \u2068Low Tide\u2069 The Harbour, Season 1, episode 2" });
    await expect(button).toBeVisible();
    await expect(button.locator(".play-button__ring--place")).toHaveCount(0);
    await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
    await expect(continueRow(page).getByRole("progressbar")).toHaveCount(0);
  });

  test("a card's picture plays from the server's place, and its title opens the title's page", async ({ page }) => {
    await openHome(page);

    const play = page.waitForRequest(isPlay);
    await continueRow(page).getByRole("link", { name: /^Resume The Quiet Coast/ }).click();
    await expect(page).toHaveURL(`${fakeServerAddress}#/watch/${quietCoastId}`);
    expect(((await play).postDataJSON() as { startMs?: number }).startMs).toBeUndefined();

    await page.goBack();
    await continueRow(page).getByRole("link", { name: "Atlas", exact: true }).click();
    await expect(page).toHaveURL(`${fakeServerAddress}#/title/show-atlas`);
  });

  test("a card with no picture shows the title's name above its place line", async ({ page }) => {
    await openHome(page);
    await expectNameAboveLine(page);
  });

  test("with the keyboard, Resume takes Tab, Enter to skip, Tab and Enter, and the row's cards take the arrows", async ({ page }) => {
    await openHome(page);
    await expect(resume(page)).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(resume(page)).toBeFocused();

    const plays = continueRow(page).locator(".wide-card__picture");
    await tabTo(page, plays.nth(0));
    await page.keyboard.press("ArrowRight");
    await expect(plays.nth(1)).toBeFocused();

    await resume(page).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`${fakeServerAddress}#/watch/harbour-1-2`);
  });

  test("is asked for page by page through the signed-in client, at the largest page the contract allows", async ({ page }) => {
    const sent = recordRequests(page);
    await page.context().addCookies([{ name: "fake-continue-page", value: "2", url: fakeServerAddress }]);
    await openHome(page);

    await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
    const asked = sent.filter((request) => isContinue(new URL(request.url)));
    expect(asked).toHaveLength(3);
    expect(asked.every((request) => request.pageKey)).toBe(true);
    expect(new URL(asked[0]?.url ?? "").searchParams.get("from")).toBeNull();
    expect(new URL(asked[1]?.url ?? "").searchParams.get("from")).not.toBeNull();
    expect(asked.every((request) => new URL(request.url).searchParams.get("limit") === "200")).toBe(true);
  });

  test("the lead and the rows show while later pages are still coming", async ({ page }) => {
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

    await expect(resume(page)).toBeVisible();
    await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(1);
    await expect(page.getByRole("region", { name: "Recently added" })).toBeVisible();
    release();
    await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
  });

  test("a server that keeps giving new cursors is asked a bounded number of times, and a show moved to another episode shows once", async ({ page }) => {
    const sent = recordRequests(page);
    await page.context().addCookies([{ name: "fake-continue-endless", value: "yes", url: fakeServerAddress }]);
    await openHome(page);

    await expect(resume(page)).toBeVisible();
    await expect.poll(() => sent.filter((request) => isContinue(new URL(request.url))).length).toBe(5);
    await page.waitForTimeout(500);
    expect(sent.filter((request) => isContinue(new URL(request.url)))).toHaveLength(5);
    await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
    await expect(page.getByRole("link", { name: /^Resume The Harbour S2 E1/ })).toHaveCount(0);
  });

  test("with nothing to continue, Home is the newest title with Play, then Recently added, and no row", async ({ page }) => {
    await open(page);
    await expect(page.getByRole("button", { name: /^Play North 10/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Recently added" })).toBeVisible();
    await expect(continueRow(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Resume/ })).toHaveCount(0);
  });

  test("with nothing to continue, the lead's Play starts the newest film from the beginning, and a card opens its page", async ({ page }) => {
    await open(page);
    const play = page.waitForRequest(isPlay);
    await page.getByRole("button", { name: /^Play North 10/ }).click();
    await expect(page).toHaveURL(`${fakeServerAddress}#/watch/film-229`);
    const started = (await play).postDataJSON() as { titleId: string; startMs?: number };
    expect(started.titleId).toBe("film-229");
    expect(started.startMs).toBeUndefined();

    await page.goBack();
    await page.getByRole("link", { name: "Under the Ice, no picture", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Under the Ice" })).toBeVisible();
  });

  test("with nothing to continue, the lead's Play takes Tab, Enter to skip, Tab and Enter", async ({ page }) => {
    await open(page);
    const play = page.getByRole("button", { name: /^Play North 10/ });
    await expect(play).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await expect(play).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(`${fakeServerAddress}#/watch/film-229`);
  });

  test("that fails holds its error and Try again in its row, under the newest title, and the rest of Home works", async ({ page }) => {
    let fail = true;
    await page.route(isContinue, (route) => (fail ? route.fulfill({ status: 500, body: "not a contract answer" }) : route.continue()));
    await openHome(page);

    const row = continueRow(page);
    await expect(row.getByRole("alert")).toContainText("Couldn’t load Continue watching.");
    await expect(page.getByRole("button", { name: /^Play North 10/ })).toBeVisible();
    await expect(page.getByRole("region", { name: "Recently added" })).toBeVisible();

    fail = false;
    await row.getByRole("button", { name: "Try again" }).focus();
    await page.keyboard.press("Enter");
    await expect(resume(page)).toBeFocused();
    await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
  });

  test("with films and shows failing, still leads with Resume and the row, and says what failed", async ({ page }) => {
    for (const kind of ["films", "shows"]) {
      await page.route((address) => address.pathname === `/api/v1/${kind}`, (route) => route.fulfill({ status: 500, json: { service: "jellyscale", reason: "failed", action: "retry" } }));
    }
    await openHome(page);

    await expect(resume(page)).toBeVisible();
    await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
    await expect(page.getByRole("alert")).toContainText("Couldn’t load films.");
    await expect(page.getByRole("heading", { name: "No films or shows here yet" })).toHaveCount(0);
  });

  test("that the server refuses on asking again goes, and its words show", async ({ page }) => {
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

  test("that can't be reached on asking again stays as shown, and says nothing", async ({ page }) => {
    await openHome(page);
    await continueRow(page).getByRole("link", { name: "Atlas", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Atlas" })).toBeVisible();

    const asked = page.waitForRequest((request) => isContinue(new URL(request.url())));
    await page.route(isContinue, (route) => route.abort());
    await page.goBack();
    await asked;
    await page.waitForTimeout(300);
    await expect(resume(page)).toBeVisible();
    await expect(continueRow(page).locator(".wide-card__picture")).toHaveCount(4);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("after playing, Back to Home waits for the new answer instead of showing the one kept", async ({ page }) => {
    await openHome(page);
    const play = page.waitForRequest(isPlay);
    await resume(page).click();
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
    await expect(lead(page).getByRole("button", { name: /^Resume \u2068Low Tide\u2069/ })).toBeVisible();
  });

  test("after an episode is played to its end, Back to Home leads with the next title, even while the last report is landing", async ({ page }) => {
    await slowReports(page);
    await openHome(page);
    await resume(page).click();
    await expect(page).toHaveURL(`${fakeServerAddress}#/watch/harbour-1-2`);
    await stopNearTheEnd(page);

    await page.goBack();
    await expect(page.getByRole("region", { name: "The Quiet Coast" }).getByRole("button", { name: /^Resume/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Low Tide/ })).toHaveCount(0);
  });

  test("with one title to continue, Home leads with it and shows no Continue watching row", async ({ page }) => {
    await page.route(isContinue, async (route) => {
      const response = await route.fetch();
      const answer = (await response.json()) as { entries: unknown[] };
      await route.fulfill({ response, json: { ...answer, entries: answer.entries.slice(0, 1) } });
    });
    await openHome(page);

    await expect(resume(page)).toBeVisible();
    await expect(page.getByRole("region", { name: "Recently added" })).toBeVisible();
    await expect(continueRow(page)).toHaveCount(0);
  });

  test("while Who’s watching is open, it is never asked for; once someone is chosen, theirs is", async ({ page }) => {
    const sent = recordRequests(page);
    await withEntries(page);
    await seedSignIn(page, page.request, { goStraight: false });
    await page.goto(fakeServerAddress);

    await expect(page.getByRole("heading", { level: 1, name: "Who’s watching?" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    expect(sent.filter((request) => isContinue(new URL(request.url)))).toEqual([]);

    await page.getByRole("list", { name: "Who’s watching?" }).getByRole("button", { name: "This account", exact: true }).click();
    await expect(resume(page)).toBeVisible();
  });

  test("while watching with others, it is never asked for, and Home is the newest title's", async ({ page }) => {
    const sent = recordRequests(page);
    await withEntries(page);
    await seedSignIn(page, page.request);
    await page.evaluate((name) => localStorage.setItem(name, JSON.stringify({ goStraight: "web", withOthers: true })), preferencesKey);
    await page.goto(fakeServerAddress);

    await expect(page.getByRole("button", { name: /^Play North 10/ })).toBeVisible();
    await expect(continueRow(page)).toHaveCount(0);
    expect(sent.filter((request) => isContinue(new URL(request.url)))).toEqual([]);
  });

  test("has no serious accessibility finding", async ({ page }) => {
    await openHome(page);
    // A role query before axe crashes Firefox on any Home, so this waits on the cards themselves.
    await expect(page.locator(".wide-card")).toHaveCount(4);
    await expectNoSeriousFinding(page);
  });
});

test.describe("Home under 600 px wide", () => {
  test.use({ viewport: narrow });

  test("leads with Resume over its picture, the row follows, every card is reached, and nothing scrolls sideways", async ({ page }) => {
    await openHome(page);
    await expect(resume(page)).toBeVisible();
    await expect(resume(page)).toBeInViewport();
    const plays = continueRow(page).locator(".wide-card__picture");
    await expect(plays).toHaveCount(4);
    await expectNoSidewaysScroll(page);

    await resume(page).focus();
    await tabTo(page, plays.nth(0));
    await page.keyboard.press("End");
    await expect(plays.nth(3)).toBeFocused();
    await expect(plays.nth(3)).toBeInViewport();

    await plays.nth(3).click();
    await expect(page).toHaveURL(`${fakeServerAddress}#/watch/film-rooms`);
  });

  test("a card with no picture shows the title's name above its place line", async ({ page }) => {
    await openHome(page);
    await expectNameAboveLine(page);
  });

  test("at 320 px Resume's words wrap inside the window", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await openHome(page);
    await expect(resume(page)).toBeVisible();
    await expectNoSidewaysScroll(page);
    const box = await resume(page).boundingBox();
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? Infinity) <= 320).toBe(true);
  });

  test("has no serious accessibility finding", async ({ page }) => {
    await openHome(page);
    await expect(page.locator(".wide-card")).toHaveCount(4);
    await expectNoSeriousFinding(page);
  });
});

test.describe("A title's page", () => {
  test("a film stopped part-way resumes there, with the time left and when it ends", async ({ page }) => {
    await withEntries(page);
    await open(page, `#/title/${quietCoastId}`);

    const button = page.getByRole("button", { name: /^The Quiet Coast, Resume, ?1 hour, 2 minutes left, ends at \d/ });
    await expect(button).toBeVisible();
    await expect(button).toContainText(/1 h 2 min left, ends at \d/);

    const play = page.waitForRequest(isPlay);
    await button.click();
    expect(((await play).postDataJSON() as { startMs?: number }).startMs).toBeUndefined();
  });

  test("a show resumes its episode by name, with its season open", async ({ page }) => {
    await withEntries(page);
    await open(page, `#/title/${harbourId}`);

    const button = page.getByRole("button", { name: /^The Harbour, Resume \u2068Low Tide\u2069, ?Season 1, episode 2 · 42 minutes left, ends at \d/ });
    await expect(button).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Episodes, Season 1" })).toBeVisible();

    const play = page.waitForRequest(isPlay);
    await button.click();
    await expect(page).toHaveURL(`${fakeServerAddress}#/watch/harbour-1-2`);
    expect(((await play).postDataJSON() as { startMs?: number }).startMs).toBeUndefined();
  });

  test("after the episode is played to its end, Back to the show's page no longer offers to resume it, even while the last report is landing", async ({ page }) => {
    await slowReports(page);
    await withEntries(page);
    await open(page, `#/title/${harbourId}`);
    await page.getByRole("button", { name: /^The Harbour, Resume \u2068Low Tide\u2069/ }).click();
    await expect(page).toHaveURL(`${fakeServerAddress}#/watch/harbour-1-2`);
    await stopNearTheEnd(page);

    await page.goBack();
    await expect(page.getByRole("button", { name: /^The Harbour, Play/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Resume/ })).toHaveCount(0);
  });

  test("waits for Continue watching before it offers Play or Resume, so its button never changes under the viewer", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(isContinue, async (route) => {
      await held;
      await route.continue();
    });
    await withEntries(page);
    await open(page, `#/title/${quietCoastId}`);

    await expect(page.getByRole("status").filter({ hasText: "Loading…" })).toHaveText("Loading…");
    await expect(page.getByRole("button", { name: /^The Quiet Coast, Play/ })).toHaveCount(0);
    release();
    await expect(page.getByRole("button", { name: /^The Quiet Coast, Resume/ })).toBeVisible();
  });

  test("a show at its next episode, not started, plays that episode with its season open", async ({ page }) => {
    await withEntries(page);
    await open(page, "#/title/show-atlas");

    await expect(page.getByRole("button", { name: /^Atlas, Play episode 1, Season 2, episode 1/ })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Episodes, Season 2" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Resume/ })).toHaveCount(0);
  });

  test("with nothing to continue, or a Continue watching that fails, Play shows and the page works", async ({ page }) => {
    await open(page, `#/title/${quietCoastId}`);
    await expect(page.getByRole("button", { name: /^The Quiet Coast, Play/ })).toBeVisible();

    await withEntries(page);
    await page.route(isContinue, (route) => route.fulfill({ status: 503, json: { service: "jellyscale", reason: "unavailable", action: "retry" } }));
    await page.goto(`${fakeServerAddress}#/title/film-rooms`);
    await page.reload();
    await expect(page.getByRole("button", { name: /^12 Rooms, Play/ })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("with Resume has no serious accessibility finding", async ({ page }) => {
    await withEntries(page);
    await open(page, `#/title/${harbourId}`);
    await expect(page.getByRole("button", { name: /^The Harbour, Resume \u2068Low Tide\u2069/ })).toBeVisible();
    await expectNoSeriousFinding(page);
  });

  test.describe("under 600 px wide", () => {
    test.use({ viewport: narrow });

    test("Resume fits the window and plays", async ({ page }) => {
      await withEntries(page);
      await open(page, `#/title/${harbourId}`);
      const button = page.getByRole("button", { name: /^The Harbour, Resume \u2068Low Tide\u2069/ });
      await expect(button).toBeVisible();
      await expectNoSidewaysScroll(page);
      await button.focus();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(`${fakeServerAddress}#/watch/harbour-1-2`);
    });

    test("with Resume has no serious accessibility finding", async ({ page }) => {
      await withEntries(page);
      await open(page, `#/title/${harbourId}`);
      await expect(page.getByRole("button", { name: /^The Harbour, Resume \u2068Low Tide\u2069/ })).toBeVisible();
      await expectNoSeriousFinding(page);
    });
  });
});
