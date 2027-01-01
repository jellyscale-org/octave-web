import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Route } from "@playwright/test";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { recordRequests, seedSignIn } from "./signIn.ts";
import { expectInUse, moreButton, moreRow } from "./titleMore.ts";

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

// Title asks fail until `hold` is called, then wait until `release`. One route serves both: swapping routes between the
// asks let the second one through unheld in CI, so the page drew the title before the test looked.
async function failThenHoldTitles(page: Page): Promise<{ hold: () => void; release: () => void }> {
  let failing = true;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/titles/**", async (route: Route) => {
    if (failing) return route.abort();
    await held;
    await route.continue();
  });
  return {
    hold: () => {
      failing = false;
    },
    release: () => release(),
  };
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
  // A placeholder carries no words.
  await expect(page.locator(".placeholder--play .play-button__words")).toBeHidden();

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
  const titles = await failThenHoldTitles(page);
  await page.getByRole("link", { name: roomsCard, exact: true }).click();

  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
  await expect(page.getByText("Film · 2004", { exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load this title.");
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(tryAgain).toBeFocused();
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  // Try again waits, keeping focus, until the answer draws the page.
  titles.hold();
  await page.keyboard.press("Enter");
  await expect(tryAgain).toHaveAttribute("aria-disabled", "true");
  await expect(tryAgain).toBeFocused();
  await expect(page.getByRole("status")).toHaveText("Loading…");
  titles.release();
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

test("a show whose first episode's tracks don't come says so in More, and Try again asks only for what failed", async ({ page }) => {
  // The show answers; its episodes' own answers fail until let through.
  let failing = true;
  await page.route((address) => address.pathname.startsWith("/api/v1/titles/") && !address.pathname.endsWith(harbour), async (route) => {
    if (failing) return route.abort();
    return route.continue();
  });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${harbour}`);

  const play = page.getByRole("button", { name: /^The Harbour, Play episode 1/ });
  await expect(play).toBeVisible();
  await moreButton(page).click();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load audio and subtitles.");
  await expect(moreRow(page, /^Audio|^Subtitles/)).toHaveCount(0);
  // Play works without them, and its running time is only left out.
  await expect(play).toHaveAccessibleName(/^The Harbour, Play episode 1, Season 1, episode 1$/);
  await expect(page.locator(".episode-row").first()).toBeVisible();

  failing = false;
  const sent = recordRequests(page);
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("button", { name: "Try again" })).toBeFocused();
  await page.keyboard.press("Enter");
  // Try again went with the line, so the keyboard is on the first of the rows it brought.
  await expect(moreRow(page, /^Audio English 5\.1/)).toBeFocused();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(play).toHaveAccessibleName(/^The Harbour, Play episode 1, Season 1, episode 1 · 41 min$/);
  // Asked again for the episodes that failed alone; never the show.
  const asked = titlesAsked(sent);
  expect(asked.length).toBeGreaterThan(0);
  expect(asked).not.toContain(`/api/v1/titles/${harbour}`);
});

test("tracks that fail while focus is on their row leave it on Try again, among rows a short window shows whole", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  let fail = () => {};
  const held = new Promise<void>((resolve) => {
    fail = resolve;
  });
  await page.route(isEpisode, async (route) => {
    await held;
    await route.abort();
  });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${harbour}`);
  await moreButton(page).click();
  await moreRow(page, "Subtitles").focus();
  fail();
  await expect(page.getByRole("button", { name: "Try again" })).toBeFocused();
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  await page.keyboard.press("Home");
  const first = page.getByRole("button", { name: "Mark episode 1 as watched" });
  await expect(first).toBeFocused();
  await expect(first).toBeInViewport({ ratio: 1 });
});

const headingTop = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name }).evaluate((heading) => Math.round(heading.getBoundingClientRect().top + window.scrollY));

for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  const titles = [
    { list: "films", card: "Cinder 1, 1952, no picture", name: "Cinder 1", play: /^Cinder 1, Play/, is: "a film with no picture" },
    // Its label is one its card can't know of.
    { list: "films", card: roomsCard, name: "12 Rooms", play: /^12 Rooms, Play/, is: "a film with two versions" },
    { list: "shows", card: /^The Harbour, 2012/, name: "The Harbour", play: /^The Harbour, Play/, is: "a show with a poster" },
  ] as const;
  for (const opened of titles) {
    test(`at ${size.width} px, ${opened.is} keeps its title in place as its details arrive`, async ({ page }) => {
      await page.setViewportSize(size);
      await seedSignIn(page, page.request);
      await page.goto(`${fakeServerAddress}#/${opened.list}`);
      const release = await holdTitles(page);
      await page.getByRole("link", { name: opened.card }).first().click();
      await expect(page.getByRole("status")).toHaveText("Loading…");
      const before = await headingTop(page, opened.name);
      release();
      await expect(page.getByRole("button", { name: opened.play })).toBeVisible();
      const after = await headingTop(page, opened.name);
      // On a phone the words stand on the tab bar, so a row the waiting page could not know of (the version's label) lifts
      // the title above it rather than pushing Play down under the bar.
      if (size.width < 600 && opened.name === "12 Rooms") {
        expect(after).toBeLessThan(before);
        await expect(page.getByRole("button", { name: opened.play })).toBeInViewport({ ratio: 1 });
        return;
      }
      expect(after).toBe(before);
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

test("a slow title answer leaves focus on the header control the viewer moved to while it waited", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/films`);
  const release = await holdTitles(page);
  await page.getByRole("link", { name: roomsCard, exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Loading…");
  const shows = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Shows" });
  await shows.focus();
  release();
  await expect(page.getByRole("button", { name: /^12 Rooms, Play/ })).toBeVisible();
  await expect(shows).toBeFocused();
});

const playEpisode = "/api/v1/titles/9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12";
// Neither the show's own details nor what the profile keeps for it is an episode.
const isEpisode = (address: URL) => address.pathname.startsWith("/api/v1/titles/") && !address.pathname.endsWith(harbour) && !address.pathname.endsWith("/track-picks");

test("a refusal for the episode that feeds Audio and Subtitles says so in More, with the refusal's next step", async ({ page }) => {
  await page.route((address) => address.pathname === playEpisode, (route: Route) =>
    route.fulfill({ status: 403, json: { service: "jellyscale", reason: "wrong-origin", action: "ask-operator" } }));
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${harbour}`);
  await moreButton(page).click();
  await expect(page.getByRole("alert")).toHaveText(`Couldn’t load audio and subtitles. Ask whoever runs ${new URL(fakeServerAddress).host}.`);
  // Asking again would get the same answer, so nothing offers it.
  await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^The Harbour, Play episode 1/ })).toBeVisible();
});

test("Try again for Audio and Subtitles waits its turn: never more than four episodes are asked for at once", async ({ page }) => {
  let asking = 0;
  let most = 0;
  let refusedOnce = false;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(isEpisode, async (route: Route) => {
    if (new URL(route.request().url()).pathname === playEpisode && !refusedOnce) {
      refusedOnce = true;
      return route.abort();
    }
    asking += 1;
    most = Math.max(most, asking);
    await held;
    asking -= 1;
    return route.continue();
  });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${harbour}`);
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await moreButton(page).click();
  await tryAgain.click();
  await expect(tryAgain).toHaveAttribute("aria-disabled", "true");
  await expect.poll(() => asking).toBe(4);
  // Give any request over the limit the time to be sent.
  await page.waitForTimeout(500);
  expect(most).toBe(4);
  release();
  await expect(moreRow(page, /^Audio English 5\.1/)).toBeVisible();
});

test("a failed refresh keeps the Audio and Subtitles already shown, with no line", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/shows`);
  await page.getByRole("link", { name: /^The Harbour, 2012/ }).click();
  await expectInUse(page, /^Audio English 5\.1/);
  await page.goBack();

  const refused = page.waitForRequest((request) => new URL(request.url()).pathname === playEpisode);
  await page.route((address) => address.pathname === playEpisode, (route: Route) => route.abort());
  await page.getByRole("link", { name: /^The Harbour, 2012/ }).click();
  await refused;
  await page.waitForTimeout(300);
  await moreButton(page).click();
  await expect(moreRow(page, /^Audio English 5\.1/)).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a card that knows its title has no picture takes the title's color at once; one whose picture may still come waits neutral", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/films`);
  const release = await holdTitles(page);
  const colored = () => page.evaluate(() => document.documentElement.dataset.titleColor !== undefined);
  await page.getByRole("link", { name: roomsCard, exact: true }).click();
  await expect(page.getByRole("status")).toHaveText("Loading…");
  expect(await colored()).toBe(true);
  // The next hold goes on before this one lets go, so no ask can pass between them.
  await holdTitles(page);
  release();
  await page.goBack();

  await page.route("**/api/stream/v1/pictures/**", () => undefined);
  await page.goto(`${fakeServerAddress}#/shows`);
  await page.getByRole("link", { name: /^The Harbour, 2012/ }).click();
  await expect(page.getByRole("status")).toHaveText("Loading…");
  expect(await colored()).toBe(false);
});

const askOperator = { status: 403, json: { service: "jellyscale", reason: "wrong-origin", action: "ask-operator" } };
const harbourCard = /^The Harbour, 2012/;

test("tracks the server has refused never come back from memory on a later visit", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/shows`);
  await page.getByRole("link", { name: harbourCard }).click();
  await expectInUse(page, /^Audio English 5\.1/);
  await page.goBack();

  await page.route((address) => address.pathname === playEpisode, (route: Route) => route.fulfill(askOperator));
  await page.getByRole("link", { name: harbourCard }).click();
  await moreButton(page).click();
  await expect(page.getByRole("alert")).toContainText("Couldn’t load audio and subtitles.");
  await page.keyboard.press("Escape");
  await page.goBack();

  // The next answer waits: nothing of the refused tracks shows meanwhile.
  await page.unroute((address) => address.pathname === playEpisode);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route((address) => address.pathname === playEpisode, async (route: Route) => {
    await held;
    await route.continue();
  });
  await page.getByRole("link", { name: harbourCard }).click();
  await expect(page.getByRole("button", { name: /^The Harbour, Play episode 1/ })).toBeVisible();
  await moreButton(page).click();
  await page.waitForTimeout(300);
  await expect(moreRow(page, "Audio")).toBeVisible();
  release();
  await expect(moreRow(page, /^Audio English 5\.1/)).toBeVisible();
});

test("Try again asks again only for the episodes whose problem asking again may solve", async ({ page }) => {
  let playFailed = false;
  await page.route((address) => address.pathname === playEpisode, (route: Route) => {
    if (playFailed) return route.continue();
    playFailed = true;
    return route.abort();
  });
  // A sibling the server refuses for good.
  await page.route((address) => address.pathname === "/api/v1/titles/harbour-1-2", (route: Route) => route.fulfill(askOperator));
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${harbour}`);
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await moreButton(page).click();
  await expect(tryAgain).toBeVisible();
  // Every episode's first answer has come, the last asked for included, so only asking again is recorded.
  await expect(page.locator(".episode-row .visually-hidden").last()).toHaveText("Unnumbered episode, 49 min");

  const sent = recordRequests(page);
  await tryAgain.click();
  await expect(moreRow(page, /^Audio English 5\.1/)).toBeVisible();
  // With the episode Play would play now known, the page asks which of its versions play here.
  await expect.poll(() => titlesAsked(sent)).toEqual([playEpisode, `${playEpisode}/playability`]);
});

test("never more than four episodes are asked for at once, even after leaving a show for another", async ({ page }) => {
  let asking = 0;
  let most = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route((address) => isEpisode(address) && !address.pathname.endsWith("/show-ferry"), async (route: Route) => {
    asking += 1;
    most = Math.max(most, asking);
    await held;
    asking -= 1;
    await route.continue();
  });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${harbour}`);
  await expect.poll(() => asking).toBe(4);

  await page.goto(`${fakeServerAddress}#/title/show-ferry`);
  await expect(page.getByRole("heading", { level: 1, name: "Night Ferry" })).toBeVisible();
  // Give any request over the limit the time to be sent.
  await page.waitForTimeout(500);
  expect(most).toBe(4);
  release();
  await expect(page.locator(".episode-row .visually-hidden").last()).toHaveText(/min$/);
});

test("a failed refresh with no tracks already shown says so in their place", async ({ page }) => {
  // The episode's first answer has no tracks at all.
  let emptied = false;
  await page.route((address) => address.pathname === playEpisode, async (route: Route) => {
    if (emptied) return route.abort();
    emptied = true;
    const answer = await route.fetch();
    const body = (await answer.json()) as { versions: { tracks: unknown[] | null }[] };
    for (const version of body.versions) version.tracks = [];
    return route.fulfill({ response: answer, json: body });
  });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/shows`);
  await page.getByRole("link", { name: harbourCard }).click();
  await expect(page.getByRole("button", { name: /^The Harbour, Play episode 1, Season 1, episode 1 · 41 min$/ })).toBeVisible();
  await moreButton(page).click();
  await expect(moreRow(page, /^Mark/).first()).toBeVisible();
  await expect(moreRow(page, /^Audio/)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.goBack();

  await page.getByRole("link", { name: harbourCard }).click();
  await moreButton(page).click();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t load audio and subtitles.");
});

test("a title with nothing known whose details don't come takes the whole screen, with Try again first and Back", async ({ page }) => {
  await seedSignIn(page, page.request);
  const titles = await failThenHoldTitles(page);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);

  await expect(page.getByRole("heading", { level: 1, name: "Couldn’t load this title." })).toBeVisible();
  await expect(page.getByRole("alert")).toContainText("Try again in a moment.");
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await expect(tryAgain).toBeFocused();
  await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  // Try again waits, keeping focus, until the answer draws the page.
  titles.hold();
  await page.keyboard.press("Enter");
  await expect(tryAgain).toHaveAttribute("aria-disabled", "true");
  await expect(tryAgain).toBeFocused();
  await expect(page.getByRole("status")).toHaveText("Loading…");
  titles.release();
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
});

test("Back on the whole-screen title error leads Home in the same entry when the title was the first page opened", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.route("**/api/v1/titles/**", (route: Route) => route.abort());
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  const arrived = await page.evaluate(() => window.history.length);
  await page.getByRole("button", { name: "Back" }).click();
  await expect(page).toHaveURL(`${fakeServerAddress}#/`);
  expect(await page.evaluate(() => window.history.length)).toBe(arrived);
});
