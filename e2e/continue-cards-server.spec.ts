import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { wordsInFont } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { changeTitle, doubleText, expectNoSidewaysScroll, widePicture } from "./sideways.ts";
import { seedSignIn } from "./signIn.ts";

// Continue watching's wide cards and the Resume line, against the local fake of jellyscale. The Harbour leads, part-way
// through an episode; its row holds The Quiet Coast, part-way, and a special of The Harbour, whose length isn't known.
// The server has a poster for both and no wide picture.
test.use({ storageState: emptyBrowser });

// A test can end while the page still asks for a title that changeTitle answers.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const harbourPage = "#/title/0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11";
const phone = { width: 390, height: 844 };
const desktop = { width: 1440, height: 900 };
const time = String.raw`\d{1,2}:\d{2} [AP]M`;

interface Listed {
  name: string;
  widePicture: { link: string } | null;
}

interface Entry {
  film?: Listed;
  show?: Listed;
  episode?: { number: number; seasonNumber: number; name: string | null };
}

// The server's list as the test changes it.
async function changeEntries(page: Page, change: (entries: Entry[]) => void) {
  await page.route((address) => address.pathname === "/api/v1/continue-watching", async (route) => {
    const response = await route.fetch();
    const answer = await response.json() as { entries: Entry[] };
    change(answer.entries);
    await route.fulfill({ response, json: answer });
  });
}

async function open(page: Page, path = "") {
  await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}${path}`);
  await expect(resume(page)).toBeVisible();
  await wordsInFont(page);
}

const resume = (page: Page) => page.getByRole("button", { name: /Resume \u2068/ });
const row = (page: Page) => page.getByRole("region", { name: "Continue watching" });
const cardOf = (page: Page, name: RegExp) => row(page).getByRole("link", { name });

async function boxOf(part: Locator) {
  const box = await part.boundingBox();
  if (!box) throw new Error("a part of the card is not drawn");
  return box;
}

// A button's second line, row by row, as a viewer sees it: a character cut off by a box that clips it isn't seen.
async function rowsSeen(button: Locator): Promise<string[]> {
  return button.locator(".play-button__detail").evaluate((detail) => {
    const seen: { top: number; words: string }[] = [];
    const walker = document.createTreeWalker(detail, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    const clipped = (box: DOMRect, from: Element | null) => {
      for (let around = from; around && around !== detail.parentElement; around = around.parentElement) {
        if (getComputedStyle(around).overflowX === "visible") continue;
        const clip = around.getBoundingClientRect();
        if (box.right <= clip.left + 1 || box.left >= clip.right - 1) return true;
      }
      return false;
    };
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement?.closest(".visually-hidden")) continue;
      const text = node.textContent ?? "";
      for (let index = 0; index < text.length; index += 1) {
        range.setStart(node, index);
        range.setEnd(node, index + 1);
        const box = range.getBoundingClientRect();
        if (box.width === 0 || clipped(box, node.parentElement)) continue;
        const last = seen.at(-1);
        if (last && Math.abs(last.top - box.top) < box.height / 2) last.words += text[index];
        else seen.push({ top: box.top, words: text[index] ?? "" });
      }
    }
    return seen.map((line) => line.words.trim());
  });
}

for (const viewport of [phone, desktop]) {
  test.describe(`a wide card at ${viewport.width} px`, () => {
    test.use({ viewport });

    test("of a title with only a poster names the title and draws no poster, and says it has no picture", async ({ page }) => {
      await open(page);
      const card = cardOf(page, /^Resume The Quiet Coast/);
      await expect(card).toHaveAccessibleName("Resume The Quiet Coast 1961, 1 h 2 min left, no picture");
      await expect(card.locator(".type-card__title")).toBeVisible();
      await expect(row(page).locator("img")).toHaveCount(0);
    });

    test("of a title with a wide picture draws it, and never says it has none", async ({ page }) => {
      await changeEntries(page, ([, quietCoast]) => {
        if (quietCoast?.film) quietCoast.film.widePicture = widePicture;
      });
      await open(page);
      const card = cardOf(page, /^Resume The Quiet Coast/);
      await expect(card).toHaveAccessibleName("Resume The Quiet Coast 1961, 1 h 2 min left");
      await expect(card.locator("img")).toHaveAttribute("src", new URL(widePicture.link, fakeServerAddress).href);
      await expect(card.locator(".type-card")).toHaveCount(0);
    });

    test("whose wide picture's link has gone stale never draws the poster the server has instead", async ({ page }) => {
      await changeEntries(page, ([, quietCoast]) => {
        if (quietCoast?.film) quietCoast.film.widePicture = { ...widePicture, link: "/api/stream/v1/pictures/film-1/poster/stale" };
      });
      await open(page);
      const card = cardOf(page, /^Resume The Quiet Coast/);
      await card.scrollIntoViewIfNeeded();
      await expect(card.locator(".type-card__title")).toBeVisible();
      await expect(card.locator("img")).toHaveCount(0);
    });

    test("whose wide picture's link has gone stale draws the title's current wide picture", async ({ page }) => {
      await changeEntries(page, ([, , , , rooms]) => {
        if (rooms?.film) rooms.film.widePicture = { ...widePicture, link: "/api/stream/v1/pictures/film-1/poster/stale" };
      });
      await changeTitle(page, "film-rooms", { widePicture });
      await open(page);
      const card = cardOf(page, /^Resume 12 Rooms/);
      await card.scrollIntoViewIfNeeded();
      await expect(card.locator("img")).toHaveAttribute("src", new URL(widePicture.link, fakeServerAddress).href);
    });

    for (const [length, name, shown] of [
      ["a short", "Dune", "title"],
      ["a three-line", "The Lighthouse at the End of Every Long Northern Winter", "title"],
      ["a very long", "The Lighthouse at the End of Every Long and Bitter Northern Winter on the Coast", "initial"],
      ["an unbreakable", "Donaudampfschifffahrtsgesellschaft", "initial"],
    ] as const) {
      test(`shows ${length} title's ${shown === "title" ? "words" : "initial alone"} inside the card and above its place line`, async ({ page }) => {
        await changeEntries(page, ([, quietCoast, , special]) => {
          if (quietCoast?.film) quietCoast.film.name = name;
          if (special?.show) special.show.name = name;
        });
        await open(page);
        const cards = cardOf(page, new RegExp(`^Resume ${name}`));
        await expect(cards).toHaveCount(2);
        const hidden = shown === "title" ? "initial" : "title";
        for (const [index, lines] of [[0, 1], [1, 0]] as const) {
          const card = cards.nth(index);
          await card.scrollIntoViewIfNeeded();
          await expect(card.getByRole("progressbar")).toHaveCount(lines);
          await expect(card.locator(`.type-card__${shown}`)).toBeVisible();
          await expect(card.locator(`.type-card__${hidden}`)).toBeHidden();
          const words = await boxOf(card.locator(`.type-card__${shown}`));
          const picture = await boxOf(card.locator(".type-card"));
          const foot = lines === 0 ? picture.y + picture.height : (await boxOf(card.getByRole("progressbar"))).y;
          expect(words.y).toBeGreaterThanOrEqual(picture.y);
          expect(words.y + words.height).toBeLessThan(foot);
          expect(words.x + words.width).toBeLessThanOrEqual(picture.x + picture.width);
        }
      });
    }
  });
}

test.describe("Resume's second line", () => {
  test("at 1440 px is one row, its parts joined by a dot", async ({ page }) => {
    await page.setViewportSize(desktop);
    await open(page);
    expect(await rowsSeen(resume(page))).toEqual([expect.stringMatching(new RegExp(`^Season 1, episode 2 · 42 min left, ends at ${time}$`))]);
  });

  for (const [screen, path] of [["Home's lead", ""], ["a title's page", harbourPage]] as const) {
    test(`at 390 px on ${screen} is two rows with no dot, and is heard as before`, async ({ page }) => {
      await page.setViewportSize(phone);
      await open(page, path);
      expect(await rowsSeen(resume(page))).toEqual(["Season 1, episode 2", expect.stringMatching(new RegExp(`^42 min left, ends at ${time}$`))]);
      await expect(resume(page)).toHaveAccessibleName(new RegExp(`Season 1, episode 2 · 42 minutes left, ends at ${time}$`));
    });
  }

  for (const [setting, width, doubled] of [["at 320 px", 320, false], ["at 390 px with text twice the size", 390, true]] as const) {
    test(`${setting} shows every word of a long place, and no row starts or ends with a dot`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await changeEntries(page, ([harbour]) => {
        if (harbour?.episode) Object.assign(harbour.episode, { number: 1184, seasonNumber: 2026 });
      });
      await open(page);
      if (doubled) await doubleText(page);
      const rows = await rowsSeen(resume(page));
      expect(rows.join(" ")).toMatch(new RegExp(`^Season 2026, episode 1184 42 min left, ends at ${time}$`));
      await expectNoSidewaysScroll(page);
    });
  }

  test("moves to a second row with no dot when the next minute's time is too long for the first", async ({ page }) => {
    const minutesLeft = 42;
    const start = new Date();
    start.setHours(21, 59 - minutesLeft, 30, 0);
    await page.clock.install({ time: start });
    await page.setViewportSize({ width: 490, height: 844 });
    await open(page);
    const rowsAtEachWidth = async () => {
      const found: string[][] = [];
      for (let width = 480; width <= 510; width += 2) {
        await page.setViewportSize({ width, height: 844 });
        found.push(await rowsSeen(resume(page)));
      }
      return found;
    };
    await expect(resume(page)).toContainText("ends at 9:59 PM");
    const before = await rowsAtEachWidth();
    await page.clock.fastForward(60_000);
    await expect(resume(page)).toContainText("ends at 10:00 PM");
    const after = await rowsAtEachWidth();

    expect(before.some((rows, index) => rows.length === 1 && after[index]?.length === 2)).toBe(true);
    for (const rows of [...before, ...after]) {
      expect(rows.filter((line) => line.startsWith("·") || line.endsWith("·"))).toEqual([]);
      expect(rows.length === 1).toBe(rows.join(" ").includes("·"));
    }
  });

  test("for an episode not started breaks between its parts at 320 px, with no dot", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await changeEntries(page, (entries) => {
      entries.unshift(...entries.splice(2, 1));
    });
    await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
    await seedSignIn(page, page.request);
    await page.goto(fakeServerAddress);
    const play = page.getByRole("button", { name: "Play episode 1 Atlas, Season 2, episode 1 · 41 min", exact: true });
    await expect(play).toBeVisible();
    await wordsInFont(page);
    expect(await rowsSeen(play)).toEqual(["Season 2, episode 1", "41 min"]);
  });

  test("led by a version's name joins what shares its row by a dot, and starts no row with one", async ({ page }) => {
    await page.setViewportSize(phone);
    await page.context().addCookies([{ name: "fake-cannot-play", value: "reef-4k", url: fakeServerAddress }]);
    await seedSignIn(page, page.request);
    await page.goto(`${fakeServerAddress}#/title/show-reef`);
    const play = page.locator("[data-focus-key='title/primary']");
    await expect(play).toHaveAccessibleName(/, 1080p · Season 1, episode 1/);
    await wordsInFont(page);
    // Beside the check and More, a 390 px phone's Play holds one part a row: each is whole, with no dot.
    expect(await rowsSeen(play)).toEqual(["1080p", "Season 1, episode 1", expect.stringMatching(/^\d+ min$/)]);
    await page.setViewportSize({ width: 460, height: 844 });
    const [first, ...rest] = await rowsSeen(play);
    expect(first).toBe("1080p · Season 1, episode 1");
    expect(rest.filter((line) => line.startsWith("·") || line.endsWith("·"))).toEqual([]);
  });
});

test.describe("a row's arrows", () => {
  const arrows = (page: Page) => row(page).getByRole("button", { name: /^Scroll Continue watching/ });

  for (const viewport of [phone, desktop]) {
    test(`are there at ${viewport.width} px with a mouse`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await open(page);
      expect(await page.evaluate(() => matchMedia("(pointer: fine)").matches)).toBe(true);
      await expect(arrows(page)).toHaveCount(2);
    });

    test(`are gone at ${viewport.width} px on a touch screen`, async ({ browser }) => {
      const context = await browser.newContext({ viewport, hasTouch: true, colorScheme: "dark", storageState: emptyBrowser });
      const page = await context.newPage();
      await open(page);
      expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
      await expect(row(page)).toBeVisible();
      await expect(arrows(page)).toHaveCount(0);
      await context.close();
    });
  }
});

test("Home with type cards in its row has no serious accessibility finding", async ({ page }) => {
  await open(page);
  await expect(row(page).locator(".type-card__title").first()).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
});
