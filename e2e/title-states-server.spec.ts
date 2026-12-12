import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { recordRequests, seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale: a title's page while its details are on their way, and
// when they, or the tracks of the episode Play plays, don't come.
test.use({ storageState: emptyBrowser });

const harbour = "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11";
const roomsCard = "12 Rooms, 2004, no picture";
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

// Signed in, on a list, with the page's clock stopped so the half-second wait before placeholders is the test's to run.
async function openStill(page: Page, list: "films" | "shows") {
  await seedSignIn(page, page.request);
  await page.clock.install();
  await page.goto(`${fakeServerAddress}#/${list}`);
  await expect(page.locator(".poster-card").first()).toBeVisible();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
}

// Title answers wait until let go.
async function holdTitles(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/titles/**", async (route: Route) => {
    await held;
    await route.continue();
  });
  return release;
}

function titlesAsked(sent: readonly { url: string }[]): string[] {
  return sent.map((request) => new URL(request.url).pathname).filter((path) => path.startsWith("/api/v1/titles/"));
}

test("a film opened from its card shows its name, kind and year at once, placeholders after a moment, then its page", async ({ page }) => {
  await openStill(page, "films");
  const release = await holdTitles(page);
  await page.getByRole("link", { name: roomsCard, exact: true }).click();

  const heading = page.getByRole("heading", { level: 1, name: "12 Rooms" });
  await expect(heading).toBeVisible();
  await expect(page.getByText("Film · 2004", { exact: true })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText("Loading…");
  // A quick answer never flashes placeholders.
  await expect(page.locator(".placeholder--play")).toBeHidden();
  await page.clock.runFor(500);
  await expect(page.locator(".placeholder--play")).toBeVisible();

  release();
  await page.clock.resume();
  await expect(page.getByRole("button", { name: /^12 Rooms, Play, Ends at / })).toBeVisible();
  await expect(page.getByText("Film · 2004 · 1 h 52 min", { exact: true })).toBeVisible();
  await expect(heading).toBeFocused();
  await expect(page.locator(".placeholder")).toHaveCount(0);
});

test("a show opened from its card waits with its seasons and episodes in their places", async ({ page }) => {
  await openStill(page, "shows");
  const release = await holdTitles(page);
  await page.getByRole("link", { name: /^The Harbour, 2012/ }).click();

  await expect(page.getByRole("heading", { level: 1, name: "The Harbour" })).toBeVisible();
  await expect(page.getByText("Show · 2012", { exact: true })).toBeVisible();
  await page.clock.runFor(500);
  await expect(page.locator(".placeholder--tab")).toHaveCount(3);
  await expect(page.locator(".placeholder--episode").first()).toBeVisible();

  release();
  await page.clock.resume();
  await expect(page.getByRole("button", { name: /^The Harbour, Play episode 1/ })).toBeVisible();
  await expect(page.locator(".placeholder")).toHaveCount(0);
});

test("a title opened by its address, with nothing known, waits with placeholders alone", async ({ page }) => {
  await seedSignIn(page, page.request);
  const release = await holdTitles(page);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  await expect(page.getByRole("status")).toHaveText("Loading…");
  await expect(page.locator(".placeholder--name")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(0);
  release();
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
});

test("a title whose details don't come keeps its card's name, with Try again where Play would be, and the rest works", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/films`);
  await page.route("**/api/v1/titles/**", (route: Route) => route.abort());
  await page.getByRole("link", { name: roomsCard, exact: true }).click();

  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
  await expect(page.getByText("Film · 2004", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load this title.");
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(tryAgain).toBeFocused();
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  // Try again waits, keeping focus, until the answer draws the page.
  await page.unroute("**/api/v1/titles/**");
  const release = await holdTitles(page);
  await page.keyboard.press("Enter");
  await expect(tryAgain).toHaveAttribute("aria-disabled", "true");
  await expect(tryAgain).toBeFocused();
  await expect(page.getByRole("status")).toHaveText("Loading…");
  release();
  await expect(page.getByRole("button", { name: /^12 Rooms, Play, Ends at / })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeFocused();

  // The rest of the page worked all along: the header leads back to Films.
  await page.goBack();
  await page.route("**/api/v1/titles/**", (route: Route) => route.abort());
  await page.getByRole("link", { name: "Cinder 1, 1952, no picture", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load this title.");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Films" }).click();
  await expect(page.getByRole("link", { name: roomsCard, exact: true })).toBeVisible();
});

test("a show whose first episode's tracks don't come says so in their place, and Try again asks only for what failed", async ({ page }) => {
  // The show answers; its episodes' own answers fail until let through.
  let failing = true;
  await page.route((address) => address.pathname.startsWith("/api/v1/titles/") && !address.pathname.endsWith(harbour), async (route) => {
    if (failing) return route.abort();
    return route.continue();
  });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${harbour}`);

  const play = page.getByRole("button", { name: /^The Harbour, Play episode 1/ });
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load audio and subtitles.");
  // Play works without them, and its running time is only left out.
  await expect(play).toHaveAccessibleName(/^The Harbour, Play episode 1, Season 1, episode 1$/);
  await expect(page.locator(".episode-row").first()).toBeVisible();

  failing = false;
  const sent = recordRequests(page);
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await tryAgain.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".card-choices")).toContainText("English 5.1");
  await expect(page.getByRole("alert")).toHaveCount(0);
  // Try again went with the line, so the keyboard is back on Play.
  await expect(play).toBeFocused();
  await expect(play).toHaveAccessibleName(/^The Harbour, Play episode 1, Season 1, episode 1 · 41 min$/);
  // Asked again for the episodes that failed alone; never the show.
  const asked = titlesAsked(sent);
  expect(asked.length).toBeGreaterThan(0);
  expect(asked).not.toContain(`/api/v1/titles/${harbour}`);
});

const headingTop = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name }).evaluate((heading) => Math.round(heading.getBoundingClientRect().top + window.scrollY));

for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  for (const opened of [{ list: "films", card: "Cinder 1, 1952, no picture", name: "Cinder 1", play: /^Cinder 1, Play/ }, { list: "shows", card: /^The Harbour, 2012/, name: "The Harbour", play: /^The Harbour, Play/ }] as const) {
    test(`at ${size.width} px, ${opened.list === "films" ? "a film with no picture" : "a show with a poster"} keeps its title in place as its details arrive`, async ({ page }) => {
      await page.setViewportSize(size);
      await seedSignIn(page, page.request);
      await page.goto(`${fakeServerAddress}#/${opened.list}`);
      const release = await holdTitles(page);
      await page.getByRole("link", { name: opened.card }).first().click();
      await expect(page.getByRole("status")).toHaveText("Loading…");
      const before = await headingTop(page, opened.name);
      release();
      await expect(page.getByRole("button", { name: opened.play })).toBeVisible();
      expect(await headingTop(page, opened.name)).toBe(before);
    });
  }
}

test("a title opened from a row on Home shows its card's name at once", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
  const card = page.locator(".shelf .poster-card").first();
  await expect(card).toBeVisible();
  const name = (await card.locator(".poster-card__title").textContent()) ?? "";
  const release = await holdTitles(page);
  await card.click();
  await expect(page.getByRole("status")).toHaveText("Loading…");
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
  release();
  await expect(page.getByRole("heading", { level: 1, name })).toBeFocused();
});
