import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { wordsInFont } from "./ready.ts";
import { sizedLink } from "./pictures.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { recordRequests, seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, which serves a few posters from invented art: The Harbour's
// as listed, The Quiet Coast's under a link gone stale in the lists, Birch 1's, and a link to another origin for Dune 1.
test.use({ storageState: emptyBrowser });

const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const harbour = "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11";
const quietCoastPoster = `/api/stream/v1/pictures/${quietCoast}/poster/q8bVb0d2mJx4Lk1nT7pZcA3sR9yE6uWf0hG2jK5oN1M`;
const harbourPoster = `/api/stream/v1/pictures/${harbour}/poster/Vn3Kp8sQ1xD7cF0bH4mJ2wL9tR6yA5eG1uZ3iO8kN0E`;

async function open(page: Page, address: string) {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}${address}`);
}

// The picture drawn, not only asked for.
async function expectDrawn(picture: Locator, path: string) {
  await expect(picture).toHaveAttribute("src", sizedLink(path));
  await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
}

test("Home's rows show a title's poster, sized before it loads, and a title without one keeps its letter", async ({ page }) => {
  const sent = recordRequests(page);
  await open(page, "");
  const shows = page.getByRole("region", { name: "Recently added" });
  const card = shows.getByRole("link", { name: "The Harbour 2012", exact: true });
  const picture = card.locator("img");
  await card.scrollIntoViewIfNeeded();
  await expectDrawn(picture, harbourPoster);
  await expect(picture).toHaveAttribute("width", "600");
  await expect(picture).toHaveAttribute("height", "900");
  await expect(picture).toHaveAttribute("loading", "lazy");
  await expect(shows.getByRole("link", { name: "Atlas 2019, no picture", exact: true }).locator(".type-card")).toBeVisible();

  // A poster needs no sign-in: nothing of the account's key goes with it.
  const posters = sent.filter((request) => new URL(request.url).pathname.startsWith("/api/stream/v1/pictures/"));
  expect(posters.length).toBeGreaterThan(0);
  expect(posters.every((request) => request.pageKey === undefined)).toBe(true);
});

test("a poster link gone stale is replaced by the title's current one", async ({ page }) => {
  await open(page, "#/films?sort=oldest");
  const card = page.getByRole("link", { name: "The Quiet Coast, 1961", exact: true });
  await expectDrawn(card.locator("img"), quietCoastPoster);
});

test("a card drawn again after a stale link goes straight to the current one", async ({ page }) => {
  const sent = recordRequests(page);
  await open(page, "#/films?sort=oldest");
  const card = page.getByRole("link", { name: "The Quiet Coast, 1961", exact: true });
  await expectDrawn(card.locator("img"), quietCoastPoster);
  const before = sent.length;

  await page.getByRole("link", { name: "Shows", exact: true }).click();
  await page.goBack();
  await expectDrawn(card.locator("img"), quietCoastPoster);
  const after = sent.slice(before).map((request) => new URL(request.url).pathname);
  expect(after.filter((path) => path === `/api/v1/titles/${quietCoast}`)).toEqual([]);
  expect(after.filter((path) => path.startsWith(`/api/stream/v1/pictures/${quietCoast}/`) && path !== quietCoastPoster)).toEqual([]);
});

test("a poster the server is too busy to send shows its title's card from the first try, and the picture once a later one works", async ({ page }) => {
  let busy = true;
  await page.route((address) => address.pathname.startsWith("/api/stream/v1/pictures/film-1/"), (route) => {
    if (!busy) return route.continue();
    return route.fulfill({ status: 429, json: { service: "jellyscale", reason: "too-busy", action: "retry" } });
  });
  await open(page, "#/films");
  // Its name never says it has no picture: the server lists one.
  const card = page.getByRole("link", { name: "Birch 1, 1951", exact: true });
  await card.scrollIntoViewIfNeeded();
  const title = card.locator(".type-card__title");
  await expect(title).toBeVisible();
  await expect(title).toHaveAttribute("data-words", "Birch 1");
  const before = await card.boundingBox();

  busy = false;
  await expect(title).toBeHidden();
  await expect(card).toBeVisible();
  await expect.poll(() => card.locator("img").evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  await expect(card.locator("img")).toHaveCSS("opacity", "1");
  expect(await card.boundingBox()).toEqual(before);

  // Drawn again, it counts as a picture that loads, with no title card under it.
  await page.getByRole("link", { name: "Shows", exact: true }).click();
  await expect(card).toHaveCount(0);
  await page.goBack();
  await expect.poll(() => card.locator("img").evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  await expect(title).toHaveCount(0);
});

test("a poster on another origin is never asked for, and its card keeps its letter", async ({ page }) => {
  const sent = recordRequests(page);
  await open(page, "#/films");
  const card = page.getByRole("link", { name: /^Dune 1, 1953/ });
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator(".type-card")).toBeVisible();
  expect(sent.filter((request) => new URL(request.url).hostname === "elsewhere.invalid")).toEqual([]);
});

test.describe("a title's page", () => {
  test.use({ viewport: { width: 599, height: 800 } });

  test("in a narrow window shows a film's poster in the picture's place, asked for at once", async ({ page }) => {
    await open(page, `#/title/${quietCoast}`);
    await expect(page.getByRole("heading", { level: 1, name: "The Quiet Coast" })).toBeVisible();
    const slot = page.locator(".title-card__poster .picture--poster");
    await expect(slot).toBeVisible();
    await expectDrawn(slot.locator("img"), quietCoastPoster);
    await expect(slot.locator("img")).toHaveAttribute("loading", "eager");
  });

  test("in a narrow window shows a show's poster, and a title with none its hue alone, under its heading", async ({ page }) => {
    await open(page, `#/title/${harbour}`);
    await expect(page.getByRole("heading", { level: 1, name: "The Harbour" })).toBeVisible();
    await expectDrawn(page.locator(".title-card__poster img"), harbourPoster);

    await page.goto(`${fakeServerAddress}#/title/film-rooms`);
    await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
    await expect(page.locator(".title-card .type-card")).toBeVisible();
    await expect(page.locator(".title-card .type-card [data-words]")).toHaveCount(0);
  });
});

// The color row the screen is in: a bin from 0 to 23, or null on a neutral screen.
function screenColor(page: Page): Promise<string | null> {
  return page.evaluate(() => document.documentElement.dataset.titleColor ?? null);
}

function colorArrived(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.dataset.colorArrived !== undefined);
}

test.describe("a title's stage in a wide window", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("with only a poster, shows it whole against the trailing edge, and the page takes the poster's color once it loads", async ({ page }) => {
    await open(page, `#/title/${quietCoast}`);
    await expect(page.getByRole("heading", { level: 1, name: "The Quiet Coast" })).toBeVisible();
    await expectDrawn(page.locator(".title-card__poster img"), quietCoastPoster);
    // Opened by its own link, the page knew no color: it took it as the poster arrived.
    await expect.poll(() => screenColor(page)).toMatch(/^\d+$/);
    expect(await colorArrived(page)).toBe(true);
    // It stands against the window's trailing edge, its top at the window's top, under the top bar.
    const poster = await page.locator(".title-card__poster img").boundingBox();
    const header = await page.locator(".header").boundingBox();
    expect((poster?.x ?? 0) + (poster?.width ?? 0)).toBeCloseTo(await page.evaluate(() => document.documentElement.clientWidth), 0);
    expect(poster?.y).toBeCloseTo(header?.y ?? 0, 0);
  });

  // Down to the narrowest wide stage.
  for (const { width, height } of [{ width: 1440, height: 900 }, { width: 1001, height: 1000 }, { width: 1100, height: 560 }]) {
    test(`at ${width} by ${height}, the poster lies under no word, control or focus ring`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, `#/title/${quietCoast}`);
      await expectDrawn(page.locator(".title-card__poster img"), quietCoastPoster);
      await expect(page.locator(".title-card")).toBeVisible();
      const ring = 6;
      const overlaps = await page.locator(".title-card__body button, .title-card__body p, .title-card__body h1").evaluateAll((elements, room) => {
        const poster = document.querySelector(".title-card__poster")?.getBoundingClientRect();
        if (!poster) return ["no poster"];
        return elements.flatMap((element) => {
          const box = element.getBoundingClientRect();
          const clear = box.right + room <= poster.left || box.top - room >= poster.bottom;
          return clear ? [] : [element.textContent ?? element.tagName];
        });
      }, ring);
      expect(overlaps).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  }

  test("a screen with no title stays neutral, and the page's color goes with it", async ({ page }) => {
    await open(page, `#/title/${harbour}`);
    await expect.poll(() => screenColor(page)).toMatch(/^\d+$/);
    await page.goto(`${fakeServerAddress}#/settings`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await screenColor(page)).toBeNull();
  });

  test("a title's page opens in the color its poster gave on an earlier screen, at once", async ({ page }) => {
    await open(page, "");
    const card = page.getByRole("region", { name: "Recently added" }).getByRole("link", { name: "The Harbour 2012", exact: true });
    await card.scrollIntoViewIfNeeded();
    await expectDrawn(card.locator("img"), harbourPoster);
    await card.click();
    await expect(page.getByRole("heading", { level: 1, name: "The Harbour" })).toBeVisible();
    expect(await screenColor(page)).toMatch(/^\d+$/);
    expect(await colorArrived(page)).toBe(false);
  });

  test("a title with no picture shows its type card under the words, in its own color from the first moment", async ({ page }) => {
    await open(page, "#/title/film-rooms");
    await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
    await expect(page.locator(".title-card__art .type-card")).toBeVisible();
    expect(await screenColor(page)).toMatch(/^\d+$/);
    expect(await colorArrived(page)).toBe(false);
  });

  test("the poster and its color arriving late move nothing on the page", async ({ page }) => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route((address) => address.pathname.startsWith(`/api/stream/v1/pictures/${harbour}/`), async (route) => {
      await held;
      await route.continue();
    });
    await seedSignIn(page, page.request);
    // The page's load waits for the poster held back.
    await page.goto(`${fakeServerAddress}#/title/${harbour}`, { waitUntil: "domcontentloaded" });
    const heading = page.getByRole("heading", { level: 1, name: "The Harbour" });
    await expect(heading).toBeVisible();
    const watched = [heading, page.locator(".title-card__actions"), page.locator(".title-card__poster")];
    const before = await Promise.all(watched.map((element) => element.boundingBox()));
    expect(await screenColor(page)).toBeNull();

    release();
    await expect.poll(() => screenColor(page)).toMatch(/^\d+$/);
    const after = await Promise.all(watched.map((element) => element.boundingBox()));
    expect(after).toEqual(before);
  });

  test("a show's words never move once seen, though its episode's running time arrives late and widens Play", async ({ page }) => {
    // Beside the poster the words' column is narrow, so a wider Play has little room.
    await page.setViewportSize({ width: 1001, height: 1000 });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route((address) => address.pathname.startsWith("/api/v1/titles/") && !address.pathname.endsWith(harbour), async (route) => {
      await held;
      await route.continue();
    });
    // The season gives no running times, so Play's arrives with its episode's own details.
    await page.route(`**/api/v1/titles/${harbour}`, async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { seasons: { episodes: { lengthMs?: number }[] }[] };
      for (const episode of body.seasons.flatMap((season) => season.episodes)) delete episode.lengthMs;
      await route.fulfill({ response, json: body });
    });
    // Every frame the words can be seen, where the heading stands.
    await page.addInitScript(() => {
      const seen = new Set<number>();
      Object.assign(window, { headingPlaces: seen });
      const look = () => {
        const body = document.querySelector(".title-card__body");
        const heading = document.querySelector(".title-card__name");
        if (body && heading && getComputedStyle(body).opacity !== "0") seen.add(Math.round(heading.getBoundingClientRect().y));
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await open(page, `#/title/${harbour}`);
    await expect(page.getByRole("heading", { level: 1, name: "The Harbour" })).toBeAttached();
    // Only what arrives after the words are drawn in their own font counts as movement; until then, the fallback's
    // metrics may have wrapped a line of them.
    await wordsInFont(page);
    const play = page.locator(".title-card .play-button");
    await expect(play).not.toHaveAccessibleName(/min/);
    await page.evaluate(() => (window as unknown as { headingPlaces: Set<number> }).headingPlaces.clear());
    await page.waitForTimeout(300);
    release();
    await expect(play).toHaveAccessibleName(/41 min/);
    await page.waitForTimeout(300);
    const places = await page.evaluate(() => [...(window as unknown as { headingPlaces: Set<number> }).headingPlaces]);
    expect(places).toHaveLength(1);
  });

  test("the poster-only stage has no serious accessibility finding", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, `#/title/${harbour}`);
    await expect.poll(() => screenColor(page)).toMatch(/^\d+$/);
    const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
    expect(results.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical")).toEqual([]);
  });
});

// Home's lead is the newest film, North 10, which the fake server gives no picture; with no films and The Harbour the
// only show, that last show leads with only a poster.
function homeLead(page: Page, name = "North 10") {
  return page.getByRole("region", { name });
}

async function onlyHarbourLeads(page: Page) {
  await page.route((address) => address.pathname === "/api/v1/films", (route) => route.fulfill({ json: { films: [], next: null } }));
  await page.route((address) => address.pathname === "/api/v1/shows", async (route) => {
    const answer = await (await route.fetch()).json() as { shows: { id: string }[] };
    await route.fulfill({ json: { shows: answer.shows.filter((show) => show.id === harbour), next: null } });
  });
}

test.describe("Home's lead in a wide window", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("with only a poster, shows it, and Home takes the lead's color, which a screen with no title leaves", async ({ page }) => {
    await onlyHarbourLeads(page);
    await open(page, "");
    const lead = homeLead(page, "The Harbour");
    await expect(lead.getByRole("heading", { level: 2, name: "The Harbour" })).toBeVisible();
    await expectDrawn(lead.locator("img"), harbourPoster);
    await expect.poll(() => screenColor(page)).toMatch(/^\d+$/);

    await page.getByRole("button", { name: "Account", exact: true }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    expect(await screenColor(page)).toBeNull();
  });

  test("with no picture, shows its type card", async ({ page }) => {
    await open(page, "");
    const lead = homeLead(page);
    await expect(lead.getByRole("heading", { level: 2, name: "North 10" })).toBeVisible();
    await expect(lead.locator(".type-card")).toBeVisible();
    await expect(lead.locator("img")).toHaveCount(0);
  });
});
