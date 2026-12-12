import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { recordRequests, seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale: 354 films and 4 shows, each list in the order added.
test.use({ storageState: emptyBrowser });

function refusal(reason: string, action: string, status: number) {
  return (route: Route) => route.fulfill({ status, json: { service: "jellyscale", reason, action } });
}

function isList(kind: "films" | "shows" | "continue-watching") {
  return (address: URL) => address.pathname === `/api/v1/${kind}`;
}

async function openHome(page: Page) {
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
}

function row(page: Page, name: string) {
  return page.getByRole("region", { name });
}

test("Home shows the server's newest films and shows", async ({ page }) => {
  const sent = recordRequests(page);
  await openHome(page);

  const films = row(page, "Films");
  const shows = row(page, "Shows");
  await expect(films.getByRole("link", { name: /no picture$/ })).toHaveCount(20);
  await expect(films.getByRole("link", { name: /no picture$/ }).first()).toHaveAccessibleName("North 10 1969, no picture");
  const showCards = shows.locator(".poster-card");
  await expect(showCards).toHaveCount(4);
  const newestShows = ["Under the Ice, no picture", "Night Ferry 2021, no picture", "Atlas 2019, no picture", "The Harbour 2012"];
  for (const [index, name] of newestShows.entries()) await expect(showCards.nth(index)).toHaveAccessibleName(name);
  // The server gives no count, so only a row it answered in full has one.
  await expect(films.getByText(/titles$/)).toHaveCount(0);
  await expect(shows.getByText("4 titles")).toBeVisible();

  const asked = sent.map((request) => new URL(request.url)).filter((address) => /^\/api\/v1\/(films|shows)$/.test(address.pathname));
  expect(asked).toHaveLength(2);
  expect(asked.every((address) => address.searchParams.get("sort") === "added" && address.searchParams.get("order") === "desc")).toBe(true);
});

test("a card opens its title's page, and See all opens the list newest first", async ({ page }) => {
  await openHome(page);
  const card = row(page, "Shows").getByRole("link", { name: "Atlas 2019, no picture" });
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${fakeServerAddress}#/title/show-atlas`);
  await expect(page.getByRole("heading", { level: 1, name: "Atlas" })).toBeFocused();

  await page.goBack();
  await row(page, "Films").getByRole("link", { name: "See all Films" }).click();
  await expect(page).toHaveURL(`${fakeServerAddress}#/films?sort=newest`);
  await expect(page.getByRole("button", { name: /^Sort by/ })).toBeVisible();
});

test("a row refused with choose-another says to choose another title, with no Back to the Home it is on", async ({ page }) => {
  await page.route(isList("films"), refusal("something-new", "choose-another", 409));
  await openHome(page);

  const films = row(page, "Films");
  await expect(films.getByRole("alert")).toHaveText("Couldn’t load films. Choose another title.");
  await expect(films.getByRole("link", { name: "Back" })).toHaveCount(0);
  await expect(films.getByRole("button")).toHaveCount(0);
  await expect(row(page, "Shows").getByRole("link", { name: "Atlas 2019, no picture" })).toBeVisible();
});

test("a row that fails holds its error and Try again, and the other row works", async ({ page }) => {
  let refuse = true;
  await page.route(isList("films"), (route) => (refuse ? refusal("unavailable", "retry", 503)(route) : route.continue()));
  await openHome(page);

  const films = row(page, "Films");
  await expect(films.getByRole("alert")).toBeVisible();
  await expect(row(page, "Shows").getByRole("link", { name: "Atlas 2019, no picture" })).toBeVisible();

  refuse = false;
  await films.getByRole("button", { name: "Try again" }).focus();
  await page.keyboard.press("Enter");
  const newest = films.getByRole("link", { name: "North 10 1969, no picture" });
  await expect(newest).toBeVisible();
  // Focus stays in the row as Try again goes, and the next Tab reaches its cards.
  await expect(films.getByRole("heading", { name: "Films" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(films.getByRole("link", { name: "See all Films" })).toBeFocused();
});

test("Try again on a row that fails again keeps focus on that row's heading", async ({ page }) => {
  await page.route(isList("films"), refusal("unavailable", "retry", 503));
  await openHome(page);
  const films = row(page, "Films");
  await films.getByRole("button", { name: "Try again" }).focus();
  await page.keyboard.press("Enter");
  await expect(films.getByRole("heading", { name: "Films" })).toBeFocused();
  await expect(films.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(films.getByRole("heading", { name: "Films" })).toBeFocused();
});

test("when every row fails, Home gives the reason's words with Try again, which takes focus", async ({ page }) => {
  let refuse = true;
  for (const kind of ["films", "shows", "continue-watching"] as const) {
    await page.route(isList(kind), (route) => (refuse ? refusal("failed", "retry", 500)(route) : route.continue()));
  }
  await openHome(page);

  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeFocused();
  await expect(retry).toHaveCount(1);
  await expect(page.getByRole("region")).toHaveCount(0);

  refuse = false;
  await retry.click();
  await expect(row(page, "Continue watching")).toBeVisible();
  await expect(row(page, "Films")).toBeVisible();
  await expect(row(page, "Shows")).toBeVisible();
});

test("a refusal with nothing to try again shows its words and no Try again", async ({ page }) => {
  for (const kind of ["films", "shows", "continue-watching"] as const) await page.route(isList(kind), refusal("invalid-request", "update-app", 400));
  await openHome(page);
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("a row's refusal waits for the other lists, so Home's one message is all a viewer sees", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  for (const kind of ["films", "continue-watching"] as const) await page.route(isList(kind), refusal("invalid-request", "update-app", 400));
  await page.route(isList("shows"), async (route) => {
    await held;
    await refusal("invalid-request", "update-app", 400)(route);
  });
  await openHome(page);
  await expect(page.locator("[data-placeholders]")).not.toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  release();
  await expect(page.getByRole("alert")).toBeFocused();
});

test("Try again on one failed row leaves the other row's error and Try again in place", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let filmAsks = 0;
  await page.route(isList("shows"), refusal("unavailable", "retry", 503));
  await page.route(isList("films"), async (route) => {
    filmAsks += 1;
    if (filmAsks > 1) await held;
    await refusal("unavailable", "retry", 503)(route);
  });
  await openHome(page);
  const films = row(page, "Films");
  const shows = row(page, "Shows");
  await expect(films.getByRole("alert")).toHaveCount(1);
  await expect(shows.getByRole("alert")).toHaveCount(1);

  await films.getByRole("button", { name: "Try again" }).click();
  await expect(films.getByRole("alert")).toHaveCount(0);
  await expect(shows.getByRole("alert")).toHaveCount(1);
  await expect(shows.getByRole("button", { name: "Try again" })).toBeVisible();

  release();
  await expect(films.getByRole("alert")).toHaveCount(1);
  await expect(shows.getByRole("alert")).toHaveCount(1);
});

test("when Home's Try again fails again, one list answering late still gives one message", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let showAsks = 0;
  for (const kind of ["films", "continue-watching"] as const) await page.route(isList(kind), refusal("failed", "retry", 500));
  await page.route(isList("shows"), async (route) => {
    showAsks += 1;
    if (showAsks > 1) await held;
    await refusal("failed", "retry", 500)(route);
  });
  await openHome(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator("[data-placeholders]")).not.toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);

  release();
  await expect(page.getByRole("button", { name: "Try again" })).toBeFocused();
  await expect(page.getByRole("alert")).toHaveCount(1);
});

test("an empty library says so, and a kind with nothing in it has no row", async ({ page }) => {
  await page.route(isList("continue-watching"), (route) => route.fulfill({ json: { entries: [], next: null } }));
  await page.route(isList("films"), (route) => route.fulfill({ json: { films: [], next: null } }));
  await openHome(page);
  await expect(row(page, "Shows")).toBeVisible();
  await expect(row(page, "Films")).toHaveCount(0);

  await page.route(isList("shows"), (route) => route.fulfill({ json: { shows: [], next: null } }));
  await page.reload();
  await expect(page.getByRole("heading", { name: "No films or shows here yet" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nothing to continue yet" })).toBeVisible();
  await expect(page.getByRole("region")).toHaveCount(0);
});

test("while the lists load, the rows' placeholders show, then the titles take their place", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(isList("films"), async (route) => {
    await held;
    await route.continue();
  });
  await openHome(page);
  await expect(page.locator("[data-placeholders]")).toHaveCount(1);
  release();
  await expect(page.locator("[data-placeholders]")).toHaveCount(0);
  await expect(row(page, "Films").getByRole("link", { name: "North 10 1969, no picture" })).toBeVisible();
});

// Where a part starts on the page, so a test can say it never moved.
function pageTop(locator: Locator) {
  return locator.evaluate((element) => Math.round(element.getBoundingClientRect().top + window.scrollY));
}

async function holdUntilReleased(page: Page, matches: (address: URL) => boolean) {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(matches, async (route) => {
    await held;
    await route.continue();
  });
  return () => release();
}

test("while Continue watching answers late, only the lead's place is drawn, and the lead's picture lands in it", async ({ page }) => {
  const release = await holdUntilReleased(page, isList("continue-watching"));
  await openHome(page);
  // In a wide window the place is the stage's.
  const place = page.locator("[data-placeholders] .title-card");
  await expect(place.locator(".picture")).toBeVisible();
  await expect(page.getByRole("region")).toHaveCount(0);
  const waiting = await place.boundingBox();

  release();
  const stage = page.getByRole("region", { name: "The Harbour" }).locator(".title-card");
  await expect(stage).toBeVisible();
  expect(await stage.boundingBox()).toEqual(waiting);
  await expect(row(page, "Shows").locator(".poster-card")).toHaveCount(4);
});

test("while Films answers late, its row keeps its room, so the row below never moves", async ({ page }) => {
  const release = await holdUntilReleased(page, isList("films"));
  await openHome(page);
  const shows = row(page, "Shows");
  await expect(shows.locator(".poster-card")).toHaveCount(4);
  const before = await pageTop(shows);

  release();
  await expect(row(page, "Films").locator(".poster-card")).toHaveCount(20);
  expect(await pageTop(shows)).toBe(before);
});

test("the loading words are said once, kept in one place when Continue watching answers before the rows", async ({ page }) => {
  const releaseContinue = await holdUntilReleased(page, isList("continue-watching"));
  const releaseFilms = await holdUntilReleased(page, isList("films"));
  const releaseShows = await holdUntilReleased(page, isList("shows"));
  await openHome(page);
  const loading = page.getByRole("status").filter({ hasText: "Loading" });
  await expect(loading).toHaveCount(1);
  await loading.evaluate((element) => element.setAttribute("data-first-said", ""));

  releaseContinue();
  await expect(page.getByRole("region", { name: "The Harbour" })).toBeVisible();
  // A live region removed and drawn again is announced again; the same one is not.
  await expect(loading).toHaveCount(1);
  await expect(loading).toHaveAttribute("data-first-said", "");
  releaseFilms();
  releaseShows();
  await expect(loading).toHaveCount(0);
});

test("Back to Home shows its rows at once, at the card and place left, and asking again moves nothing", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await openHome(page);
  const card = row(page, "Shows").getByRole("link", { name: "Atlas 2019, no picture" });
  await card.focus();
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(scrolled).toBeGreaterThan(0);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Atlas" })).toBeFocused();

  // The lists answer only when let go, so until then Home has only what it kept.
  const sent = recordRequests(page);
  const lists = ["films", "shows", "continue-watching"] as const;
  const releases = await Promise.all(lists.map((kind) => holdUntilReleased(page, isList(kind))));
  await page.evaluate(() => {
    // Notes any placeholder or loading message drawn, however briefly.
    new MutationObserver(() => {
      if (document.querySelector("[data-placeholders], .home [role='status']")) document.body.dataset.sawLoading = "yes";
    }).observe(document.body, { subtree: true, childList: true });
  });
  await page.goBack();
  await expect(card).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await expect(row(page, "Films").locator(".poster-card")).toHaveCount(20);

  const answered = page.waitForResponse((response) => isList("shows")(new URL(response.url())));
  releases.forEach((release) => release());
  await answered;
  await page.waitForTimeout(300);
  await expect(card).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  expect(await page.evaluate(() => document.body.dataset.sawLoading)).toBeUndefined();
  // Each list is asked for once again, no more.
  const asked = sent.map((request) => new URL(request.url).pathname).filter((path) => /^\/api\/v1\/(films|shows|continue-watching)$/.test(path));
  expect(asked.toSorted()).toEqual(["/api/v1/continue-watching", "/api/v1/films", "/api/v1/shows"]);
});

// Opens a title from Home, so Home's rows are kept, and leaves the films list to `answer` on the way back.
async function backToHome(page: Page, answer: (route: Route) => Promise<void>) {
  await openHome(page);
  await row(page, "Shows").getByRole("link", { name: "Atlas 2019, no picture" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Atlas" })).toBeVisible();
  const asked = page.waitForRequest((request) => isList("films")(new URL(request.url())));
  await page.route(isList("films"), answer);
  await page.goBack();
  await asked;
}

test("a Home row the server refuses on asking again goes, and its words show", async ({ page }) => {
  await backToHome(page, refusal("invalid-request", "update-app", 400));
  const films = row(page, "Films");
  await expect(films.getByRole("alert")).toBeVisible();
  await expect(films.getByText("Updating Octave may fix it.")).toBeVisible();
  await expect(films.locator(".poster-card")).toHaveCount(0);
});

test("a Home row that can't be reached on asking again stays as shown, and says nothing", async ({ page }) => {
  await backToHome(page, (route) => route.abort());
  await page.waitForTimeout(300);
  await expect(row(page, "Films").locator(".poster-card")).toHaveCount(20);
  await expect(page.getByRole("alert")).toHaveCount(0);
});
