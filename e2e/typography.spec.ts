import { expect, test, type Locator, type Page } from "@playwright/test";
import { screenReady, wordsInFont } from "./ready.ts";
import { appAddress, emptyBrowser } from "./servers.ts";

test.use({ storageState: emptyBrowser });

const longTitle = "The Extraordinarily Long Road Home from the Lighthouse at the Very End of Winter";
const longWord = "Pneumonoultramicroscopicsilicovolcanoconiosisandthensome";

interface Reading {
  lines: number;
  clipped: boolean;
  words: Record<string, number>;
  hyphens: string;
}

// How an element's words sit on its lines: each word's fragments, the box's line count and whether its end is cut.
function readTitle(locator: Locator): Promise<Reading> {
  return locator.evaluate((element) => {
    const node = element.firstChild;
    if (!(node instanceof Text)) throw new Error("the title is not one text run");
    const words: Record<string, number> = {};
    const text = node.textContent ?? "";
    for (const match of text.matchAll(/\S+/g)) {
      const range = document.createRange();
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      words[match[0]] = Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0).length;
    }
    const style = getComputedStyle(element);
    const lineHeight = Number.parseFloat(style.lineHeight);
    const box = element.getBoundingClientRect();
    return {
      lines: Math.round(box.height / lineHeight),
      clipped: element.scrollHeight > element.clientHeight + 1,
      words,
      hyphens: style.hyphens,
    };
  });
}

async function insideCard(caption: Locator) {
  return caption.evaluate((element) => {
    const card = element.closest(".poster-card");
    if (!card) return { inside: false, sideways: true };
    const box = element.getBoundingClientRect();
    const frame = card.getBoundingClientRect();
    return {
      inside: box.left >= frame.left - 1 && box.right <= frame.right + 1,
      sideways: element.scrollWidth > element.clientWidth + 1,
    };
  });
}

async function noSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1)).toBe(true);
}

test("the two named titles wrap by words on cards and their pages, without hyphenation", async ({ page }) => {
  for (const size of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await page.goto(appAddress);
    await screenReady(page, "Home");
    await wordsInFont(page);
    for (const name of ["The Cartographer’s Daughter", "The Understudies"]) {
      const caption = page.locator(".poster-card__title", { hasText: name }).first();
      await expect(caption).toHaveText(name);
      const reading = await readTitle(caption);
      expect(reading.lines).toBeLessThanOrEqual(2);
      expect(reading.hyphens, `${name} at ${size.width}`).not.toBe("auto");
      for (const [word, count] of Object.entries(reading.words)) {
        expect(count, `${name}: ${word} at ${size.width}`).toBe(1);
      }
      expect(await insideCard(caption)).toEqual({ inside: true, sideways: false });
    }
    await noSidewaysScroll(page);

    await page.goto(`${appAddress}#/shows`);
    await screenReady(page, "Shows");
    const showCard = page.locator(".poster-card__title", { hasText: "The Cartographer’s Daughter" }).first();
    const showReading = await readTitle(showCard);
    expect(showReading.lines).toBeLessThanOrEqual(2);
    expect(showReading.hyphens).not.toBe("auto");
    expect(await insideCard(showCard)).toEqual({ inside: true, sideways: false });

    await page.goto(`${appAddress}#/films`);
    await screenReady(page, "Films");
    const filmCard = page.locator(".poster-card__title", { hasText: "The Understudies" }).first();
    const filmReading = await readTitle(filmCard);
    expect(filmReading.lines).toBeLessThanOrEqual(2);
    expect(filmReading.hyphens).not.toBe("auto");
    expect(await insideCard(filmCard)).toEqual({ inside: true, sideways: false });
  }

  for (const [id, name] of [["the-cartographer", "The Cartographer’s Daughter"], ["the-understudies", "The Understudies"]]) {
    for (const size of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      // The wide and the phone title pages are separate trees, so a fresh load keeps the reading off a heading about to be replaced.
      await page.goto("about:blank");
      await page.goto(`${appAddress}#/title/${id}`);
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      const heading = page.locator(".title-card__name");
      const reading = await readTitle(heading);
      expect(reading.hyphens, `${name} at ${size.width}`).not.toBe("auto");
      for (const [word, count] of Object.entries(reading.words)) {
        expect(count, `${name}: ${word} at ${size.width}`).toBe(1);
      }
      await noSidewaysScroll(page);
    }
  }
});

test("a long caption keeps two lines and is cut at its end on a phone and a desktop", async ({ page }) => {
  for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 1000 }]) {
    await page.setViewportSize(size);
    await page.goto(appAddress);
    await screenReady(page, "Home");
    await wordsInFont(page);
    const caption = page.locator(".shelf--poster .poster-card__title").first();
    await caption.evaluate((element, text) => { element.textContent = text; }, longTitle);
    const reading = await readTitle(caption);
    expect(reading.lines, `${size.width} px`).toBe(2);
    expect(reading.clipped, `${size.width} px`).toBe(true);
    expect(reading.hyphens, `${size.width} px`).not.toBe("auto");
    expect(await insideCard(caption)).toEqual({ inside: true, sideways: false });
    await noSidewaysScroll(page);
  }
});

test("a word too long for its caption breaks at the line end and is cut with the caption's ellipsis", async ({ page }) => {
  for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 1000 }]) {
    await page.setViewportSize(size);
    await page.goto(appAddress);
    await screenReady(page, "Home");
    await wordsInFont(page);
    const caption = page.locator(".shelf--poster .poster-card__title").first();
    await caption.evaluate((element, text) => { element.textContent = text; }, longWord);
    const reading = await readTitle(caption);
    expect(reading.lines, `${size.width} px`).toBe(2);
    expect(reading.clipped, `${size.width} px`).toBe(true);
    expect(reading.words[longWord], `${size.width} px`).toBeGreaterThan(1);
    expect(reading.hyphens, `${size.width} px`).not.toBe("auto");
    expect(await insideCard(caption)).toEqual({ inside: true, sideways: false });
    await noSidewaysScroll(page);
  }
});

test("a stage title and an episode title wrap by words, and an oversized word breaks at the line end", async ({ page }) => {
  for (const size of [{ width: 390, height: 844 }, { width: 1440, height: 1000 }]) {
    await page.setViewportSize(size);
    await page.goto(`${appAddress}#/title/the-understudies`);
    await screenReady(page, "The Understudies");
    await wordsInFont(page);
    const heading = page.locator(".title-card__name");
    await heading.evaluate((element, text) => { element.textContent = text; }, "The Extraordinary Cartographer’s Daughter of the Northern Shore");
    const words = await readTitle(heading);
    expect(words.hyphens, `${size.width} px`).not.toBe("auto");
    for (const [word, count] of Object.entries(words.words)) {
      expect(count, `${word} at ${size.width}`).toBe(1);
    }
    expect(words.lines, `${size.width} px`).toBeGreaterThan(1);
    await noSidewaysScroll(page);

    await heading.evaluate((element, text) => { element.textContent = text; }, longWord);
    const oversized = await readTitle(heading);
    expect(oversized.words[longWord], `${size.width} px`).toBeGreaterThan(1);
    expect(oversized.hyphens, `${size.width} px`).not.toBe("auto");
    await noSidewaysScroll(page);

    await page.goto(`${appAddress}#/title/saltmarsh-radio/season/2`);
    await screenReady(page);
    const episode = page.locator(".episode-card__name [aria-hidden='true']").first();
    await expect(episode).toBeVisible();
    await episode.evaluate((element, text) => { element.textContent = text; }, "The Extraordinarily Long Night Frequency");
    const episodeReading = await readTitle(episode);
    expect(episodeReading.hyphens, `${size.width} px`).not.toBe("auto");
    for (const [word, count] of Object.entries(episodeReading.words)) {
      expect(count, `${word} at ${size.width}`).toBe(1);
    }
    await noSidewaysScroll(page);
  }
});
