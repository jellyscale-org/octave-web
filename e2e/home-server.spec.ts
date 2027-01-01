import { expect, test, type Page, type Route } from "@playwright/test";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { recordRequests, seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale: 354 films and 4 shows, each list in the order added. Home
// is the lead, then one Recently added row: the two lists interleaved (the contract carries no date added), the lead
// taken out of the row.
test.use({ storageState: emptyBrowser });

function refusal(reason: string, action: string, status: number) {
  return (route: Route) => route.fulfill({ status, json: { service: "jellyscale", reason, action } });
}

function isList(kind: "films" | "shows") {
  return (address: URL) => address.pathname === `/api/v1/${kind}`;
}

async function openHome(page: Page) {
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
}

function row(page: Page, name: string) {
  return page.getByRole("region", { name });
}

test("Home is the lead, then Recently added: the newest titles across films and shows", async ({ page }) => {
  const sent = recordRequests(page);
  await openHome(page);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();

  // The lead is the newest film, and its card leaves the row.
  const regions = page.getByRole("region");
  await expect(regions).toHaveCount(2);
  const names = await regions.evaluateAll((elements) => elements.map((element) => document.getElementById(element.getAttribute("aria-labelledby") ?? "")?.textContent));
  expect(names).toEqual(["North 10", "Recently added"]);
  await expect(row(page, "North 10").getByRole("button", { name: /^Play North 10/ })).toBeVisible();
  await expect(row(page, "North 10").getByRole("button", { name: "More for North 10" })).toBeVisible();

  // The newest film, then the newest show, then the next film: the two lists, each newest first, interleaved.
  const cards = row(page, "Recently added").getByRole("link");
  await expect(cards.nth(0)).toHaveAccessibleName("Under the Ice, no picture");
  await expect(cards.nth(1)).toHaveAccessibleName("Meadow 10 1968, no picture");
  await expect(cards.nth(2)).toHaveAccessibleName("Night Ferry 2021, no picture");
  await expect(cards.nth(3)).toHaveAccessibleName("Lantern 10 1967, no picture");
  await expect(row(page, "Films")).toHaveCount(0);
  await expect(row(page, "Shows")).toHaveCount(0);

  // Each list is asked for once, newest first.
  const asked = sent.map((request) => new URL(request.url)).filter((address) => /^\/api\/v1\/(films|shows)$/.test(address.pathname));
  expect(asked).toHaveLength(2);
  expect(asked.every((address) => address.searchParams.get("sort") === "added" && address.searchParams.get("order") === "desc")).toBe(true);
});

test("a card opens its title's page", async ({ page }) => {
  await openHome(page);
  const card = row(page, "Recently added").getByRole("link", { name: /^Night Ferry/ });
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${fakeServerAddress}#/title/show-ferry`);
  await expect(page.getByRole("heading", { level: 1, name: "Night Ferry" })).toBeFocused();
});

test("when the films list fails and the shows answer, the newest show leads, with the failure's words and Try again", async ({ page }) => {
  let refuse = true;
  await page.route(isList("films"), (route) => (refuse ? refusal("unavailable", "retry", 503)(route) : route.continue()));
  await openHome(page);
  const lead = row(page, "Under the Ice");
  await expect(lead.getByRole("button", { name: /^Play Under the Ice/ })).toBeVisible();
  await expect(row(page, "Recently added").locator(".poster-card")).toHaveCount(3);
  await expect(page.getByRole("alert")).toContainText("Couldn’t load films.");

  refuse = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(row(page, "North 10")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(row(page, "Recently added").getByRole("link").first()).toHaveAccessibleName("Under the Ice, no picture");
});

test("when every list fails, Home gives the reason's words with Try again, which takes focus", async ({ page }) => {
  let refuse = true;
  for (const kind of ["films", "shows"] as const) {
    await page.route(isList(kind), (route) => (refuse ? refusal("failed", "retry", 500)(route) : route.continue()));
  }
  await openHome(page);

  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeFocused();
  await expect(retry).toHaveCount(1);
  await expect(page.getByRole("region")).toHaveCount(0);

  refuse = false;
  await retry.click();
  await expect(row(page, "Recently added")).toBeVisible();
  await expect(row(page, "North 10")).toBeVisible();
});

test("a refusal with nothing to try again shows its words and no Try again", async ({ page }) => {
  for (const kind of ["films", "shows"] as const) await page.route(isList(kind), refusal("invalid-request", "update-app", 400));
  await openHome(page);
  await expect(page.getByRole("alert")).toBeFocused();
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
});

test("an empty library says so", async ({ page }) => {
  await page.route(isList("films"), (route) => route.fulfill({ json: { films: [], next: null } }));
  await page.route(isList("shows"), (route) => route.fulfill({ json: { shows: [], next: null } }));
  await openHome(page);
  await expect(page.getByRole("heading", { name: "No films or shows here yet" })).toBeVisible();
  await expect(page.getByRole("region")).toHaveCount(0);
});

test("while the lists load, the lead's place is held, and the page never moves when the lead lands", async ({ page }) => {
  let release = () => {};
  await page.route(isList("films"), async (route) => {
    await new Promise<void>((resolve) => { release = resolve; });
    await route.continue();
  });
  await openHome(page);
  await expect(page.locator("[data-placeholders]")).not.toHaveCount(0);
  const waiting = await page.locator("[data-placeholders] .title-card, [data-placeholders] .stacked").first().boundingBox();

  release();
  const stage = row(page, "North 10").locator(".title-card, .stacked").first();
  await expect(stage).toBeVisible();
  expect(await stage.boundingBox()).toEqual(waiting);
  await expect(page.locator("[data-placeholders]")).toHaveCount(0);
});

test("on a phone the stacked placeholder holds the lead's height while the lists answer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release = () => {};
  await page.route(isList("films"), async (route) => {
    await new Promise<void>((resolve) => { release = resolve; });
    await route.continue();
  });
  await openHome(page);
  const waiting = await page.locator(".lead").boundingBox();
  release();
  await expect(row(page, "North 10").locator(".stacked")).toBeVisible();
  const landed = await page.locator(".lead").boundingBox();
  expect(landed).toEqual(waiting);
});

test("the loading words are said once, kept in one place while the lists answer", async ({ page }) => {
  let releaseFilms = () => {};
  let releaseShows = () => {};
  await page.route(isList("films"), async (route) => {
    await new Promise<void>((resolve) => { releaseFilms = resolve; });
    await route.continue();
  });
  await page.route(isList("shows"), async (route) => {
    await new Promise<void>((resolve) => { releaseShows = resolve; });
    await route.continue();
  });
  await openHome(page);
  const loading = page.getByRole("status").filter({ hasText: "Loading" });
  await expect(loading).toHaveCount(1);
  await loading.evaluate((element) => element.setAttribute("data-first-said", ""));

  releaseFilms();
  await expect(loading).toHaveCount(1);
  await expect(loading).toHaveAttribute("data-first-said", "");
  releaseShows();
  await expect(loading).toHaveCount(0);
});

test("Back to Home shows its row at once, at the card and place left, and asking again moves nothing", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await openHome(page);
  const card = row(page, "Recently added").getByRole("link", { name: /^Night Ferry/ });
  await card.focus();
  await card.scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(scrolled).toBeGreaterThan(0);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Night Ferry" })).toBeFocused();

  // The lists answer only when let go, so until then Home has only what it kept.
  const sent = recordRequests(page);
  let release = () => {};
  for (const kind of ["films", "shows"] as const) {
    await page.route(isList(kind), async (route) => {
      await new Promise<void>((resolve) => { release = resolve; });
      await route.continue();
    });
  }
  await page.evaluate(() => {
    // Notes any placeholder or loading message drawn, however briefly.
    new MutationObserver(() => {
      if (document.querySelector("[data-placeholders], .home [role='status']")) document.body.dataset.sawLoading = "yes";
    }).observe(document.body, { subtree: true, childList: true });
  });
  await page.goBack();
  await expect(card).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  await expect(row(page, "Recently added").getByRole("link").first()).toHaveAccessibleName("Under the Ice, no picture");

  release();
  await page.waitForTimeout(300);
  await expect(card).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
  expect(await page.evaluate(() => document.body.dataset.sawLoading)).toBeUndefined();
  // Each list is asked for once again, no more.
  const asked = sent.map((request) => new URL(request.url).pathname).filter((path) => /^\/api\/v1\/(films|shows)$/.test(path));
  expect(asked.toSorted()).toEqual(["/api/v1/films", "/api/v1/shows"]);
});

// Opens a title from Home, so Home's row is kept, and leaves the films list to `answer` on the way back.
async function backToHome(page: Page, answer: (route: Route) => Promise<void>) {
  await openHome(page);
  await row(page, "Recently added").getByRole("link", { name: /^Night Ferry/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Night Ferry" })).toBeVisible();
  const asked = page.waitForRequest((request) => isList("films")(new URL(request.url())));
  await page.route(isList("films"), answer);
  await page.goBack();
  await asked;
}

test("a list the server refuses on asking again shows its words over the titles shown", async ({ page }) => {
  await backToHome(page, refusal("invalid-request", "update-app", 400));
  await expect(page.getByRole("alert")).toContainText("Updating Octave may fix it.");
  await expect(row(page, "Recently added").getByRole("link")).not.toHaveCount(0);
});

test("a list that can't be reached on asking again stays as shown, and says nothing", async ({ page }) => {
  await backToHome(page, (route) => route.abort());
  await page.waitForTimeout(300);
  await expect(row(page, "Recently added").getByRole("link")).not.toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});
