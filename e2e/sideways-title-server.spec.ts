import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { screenReady, wordsInFont } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import {
  changeTitle, doubleText, expectNoSidewaysScroll, expectOnFirstScreen, expectPosterWhole, lineCount, openTitle, sidewaysPhones, twoLineName, widePicture, wordsBelowBar,
} from "./sideways.ts";
import { seedSignIn } from "./signIn.ts";

// A title's page on a phone held sideways, against the local fake of jellyscale: at least 600 px wide and under 500 px
// tall, Play comes straight after the title, on the first screen, and the rest of the words follow it.
test.use({ storageState: emptyBrowser });

// A test can end while the page still asks for a title that changeTitle answers.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const harbour = "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11";
const rooms = "film-rooms";
const description = "A keeper returns to a coast lashed by storms, where the lamp has been dark for a year and the village will not say why.";
// 12 Rooms has two versions, so More stands beside Play, and several sounds and subtitles.
const everything = { rating: 7.8, genres: ["Drama", "Mystery"], description, widePicture };

function heading(page: Page) {
  return page.getByRole("heading", { level: 1 });
}

function play(page: Page) {
  return page.locator(".title-card").getByRole("button", { name: /, (Play|Resume)/ });
}

function more(page: Page) {
  return page.getByRole("button", { name: "More", exact: true });
}

function audio(page: Page) {
  return page.getByRole("button", { name: /^Audio / });
}

async function openRooms(page: Page, changes: Record<string, unknown> = {}) {
  await changeTitle(page, rooms, { ...everything, ...changes });
  await openTitle(page, rooms, typeof changes.name === "string" ? changes.name : "12 Rooms");
}

async function withSavedPlaces(page: Page) {
  await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
}

// The stage's parts by name, in the order the page holds them, which is the order a screen reader takes them in.
async function partsInOrder(page: Page): Promise<string[]> {
  const parts = { facts: ".title-card__meta", title: "h1", label: ".title-card__label", play: ".play-button", genres: ".genre-chips", description: ".title-card__description", choices: ".card-choices" };
  return page.locator(".title-card__body").evaluate((body, selectors) => {
    const found = Object.entries(selectors).flatMap(([name, selector]) => {
      const element = body.querySelector(selector);
      return element ? [{ name, element }] : [];
    });
    return found
      .sort((first, second) => (first.element.compareDocumentPosition(second.element) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
      .map((part) => part.name);
  }, parts);
}

async function expectDrawnInOrder(parts: Locator[]) {
  const boxes = await Promise.all(parts.map((part) => part.boundingBox()));
  const edges = boxes.flatMap((box) => (box ? [box.y, box.y + box.height] : [Number.NaN]));
  expect(edges).toEqual([...edges].sort((first, second) => first - second));
}

for (const size of sidewaysPhones) {
  test.describe(`in a ${size.width} by ${size.height} window`, () => {
    test.use({ viewport: size });

    for (const [lines, name] of [[1, "12 Rooms"], [2, twoLineName]] as const) {
      test(`a film's title of ${lines === 1 ? "one line" : "two lines"} and its Play are whole on the first screen`, async ({ page }) => {
        await openRooms(page, { name });
        expect(await lineCount(heading(page))).toBe(lines);
        await expectOnFirstScreen(page, heading(page), play(page));
        await expect(more(page)).toBeInViewport({ ratio: 1 });
      });
    }

    test("a film's, a show's and an episode's Resume, under a title of two lines, are whole on the first screen", async ({ page }) => {
      await withSavedPlaces(page);
      for (const id of [quietCoast, harbour]) await changeTitle(page, id, { ...everything, name: twoLineName });
      // An episode's own address shows its show's page, at its season.
      for (const id of [quietCoast, harbour, "harbour-1-2"]) {
        await openTitle(page, id, twoLineName);
        await expect(play(page)).toHaveAccessibleName(/, Resume/);
        expect(await lineCount(heading(page))).toBe(2);
        await expectOnFirstScreen(page, heading(page), play(page));
      }
    });

    test("with only a poster, it stands whole beside the words, and a title of two lines keeps to two", async ({ page }) => {
      await openTitle(page, harbour, "The Harbour");
      await expectPosterWhole(page);
      await changeTitle(page, harbour, { name: twoLineName });
      await openTitle(page, harbour, twoLineName);
      expect(await lineCount(heading(page))).toBe(2);
      await expectPosterWhole(page);
      await expectOnFirstScreen(page, heading(page), play(page));
    });

    test("with no picture, and with nothing known but its name and year, the title and Play are whole on the first screen", async ({ page }) => {
      await openRooms(page, { widePicture: null });
      await expectOnFirstScreen(page, heading(page), play(page));
      await openTitle(page, "show-atlas", "Atlas");
      await expectOnFirstScreen(page, heading(page), play(page));
    });

    for (const [kind, name] of [
      ["a very long title", `${twoLineName}, and What the Keeper Found There When the Sea at Last Went Quiet and the Lamps Were Lit Again`],
      ["one long word", "Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft"],
      ["a right-to-left title", "המגדלור בקצה כל חורף צפוני ארוך ומר, ומה שמצא שם השומר"],
    ] as const) {
      test(`${kind} starts below the bar, grows the stage downward, and keeps to the window's width`, async ({ page }) => {
        await openRooms(page, { name });
        expect(await wordsBelowBar(page)).toBeGreaterThanOrEqual(8);
        await expectDrawnInOrder([page.locator(".title-card__meta"), heading(page), play(page), page.getByRole("list", { name: "Genres" })]);
        await expectNoSidewaysScroll(page);
      });
    }

    test("at twice the text size the words still start below the bar, in the same order", async ({ page }) => {
      await openRooms(page, { name: twoLineName });
      await doubleText(page);
      expect(await wordsBelowBar(page)).toBeGreaterThanOrEqual(8);
      await expectDrawnInOrder([heading(page), play(page), page.getByRole("list", { name: "Genres" })]);
      await expectNoSidewaysScroll(page);
    });

    test("Play comes straight after the title on the screen, for a screen reader and for Tab", async ({ page }) => {
      await openRooms(page);
      expect(await partsInOrder(page)).toEqual(["facts", "title", "play", "label", "genres", "description", "choices"]);
      const genres = page.getByRole("list", { name: "Genres" });
      const words = page.locator(".title-card__description");
      await expectDrawnInOrder([page.locator(".title-card__meta"), heading(page), play(page), page.locator(".title-card__label"), genres, words, audio(page)]);

      await heading(page).focus();
      for (const next of [play(page), page.getByRole("button", { name: "Mark as watched" }), more(page), audio(page), page.getByRole("button", { name: /^Subtitles / })]) {
        await page.keyboard.press("Tab");
        await expect(next).toBeFocused();
        // Nothing the keyboard reaches is under the bar, or cut by the window's edge.
        await expect(next).toBeInViewport({ ratio: 1 });
        const reached = await next.evaluate((element) => {
          const box = element.getBoundingClientRect();
          return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + 2));
        });
        expect(reached).toBe(true);
      }
    });

    test("has no serious accessibility finding", async ({ page }) => {
      await openRooms(page);
      const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
      expect(results.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical")).toEqual([]);
    });

    test("the title and Play stay where the waiting page drew them", async ({ page }) => {
      let release = () => {};
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route("**/api/v1/titles/*", async (route) => {
        await held;
        const body = await (await route.fetch()).json();
        await route.fulfill({ status: 200, json: { ...body, ...everything } });
      });
      await seedSignIn(page, page.request);
      await page.goto(`${fakeServerAddress}#/films`);
      await page.getByRole("link", { name: /^Amber 1, / }).click();
      await screenReady(page, "Amber 1");
      await wordsInFont(page);
      const waiting = await heading(page).boundingBox();
      const waitingPlay = await page.locator(".title-card .placeholder--play").boundingBox();
      release();
      await expect(page.locator(".title-card__description")).toBeVisible();
      expect((await heading(page).boundingBox())?.y).toBeCloseTo(waiting?.y ?? Number.NaN, 0);
      expect((await play(page).boundingBox())?.y).toBeCloseTo(waitingPlay?.y ?? Number.NaN, 0);
      await expectOnFirstScreen(page, heading(page), play(page));
    });
  });
}

test("only a window at least 600 px wide and under 500 px tall puts Play before the genres and description", async ({ page }) => {
  await openRooms(page);
  const usual = ["facts", "title", "label", "genres", "description", "play", "choices"];
  const sideways = ["facts", "title", "play", "label", "genres", "description", "choices"];
  for (const [width, height, order] of [
    [600, 499, sideways],
    [1280, 499, sideways],
    [600, 500, usual],
    [1280, 500, usual],
    // Under 600 px wide it is the phone's own page, whatever its height: no facts over the title, and no chips.
    [599, 499, ["title", "label", "description", "play", "choices"]],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => partsInOrder(page), `${width}x${height}`).toEqual(order);
  }
});

test("beside a very long title, and in the narrowest sideways window, the poster is whole and clear of the words", async ({ page }) => {
  await changeTitle(page, harbour, { name: `${twoLineName}, and What the Keeper Found There When the Sea at Last Went Quiet` });
  for (const size of [{ width: 782, height: 269 }, { width: 600, height: 499 }, { width: 600, height: 300 }]) {
    await page.setViewportSize(size);
    await openTitle(page, harbour, `${twoLineName}, and What the Keeper Found There When the Sea at Last Went Quiet`);
    await expectPosterWhole(page);
    await expectNoSidewaysScroll(page);
  }
});

test("a title of two lines that mixes writing directions keeps to two beside a poster", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const mixedName = "The Lighthouse אור at the End of Long and Bitter אור Northern Winter";
  await changeTitle(page, harbour, { name: mixedName });
  await openTitle(page, harbour, mixedName);
  expect(await lineCount(heading(page))).toBe(2);
  await expectPosterWhole(page);
});

test("a title that needs three lines beside any poster gets the smallest one, half the height of the largest", async ({ page }) => {
  await page.setViewportSize({ width: 782, height: 269 });
  const posterHeight = async () => (await page.locator(".title-card__poster .picture").boundingBox())?.height ?? 0;
  await openTitle(page, harbour, "The Harbour");
  const largest = await posterHeight();
  const longName = `${twoLineName}, and What the Keeper Found There`;
  await changeTitle(page, harbour, { name: longName });
  await openTitle(page, harbour, longName);
  expect(await lineCount(heading(page))).toBe(3);
  expect(await posterHeight()).toBeCloseTo(largest / 2, 0);
  await expectPosterWhole(page);
});

// Turned: an upright phone to a sideways one and back.
const upright = { width: 390, height: 844 };
const onSide = { width: 844, height: 390 };

async function turn(page: Page, size: typeof upright) {
  await page.setViewportSize(size);
  const first = size === onSide ? /^facts,title,play/ : /^title,label,description,play/;
  await expect.poll(async () => (await partsInOrder(page)).join()).toMatch(first);
}

test("turning the phone keeps the focus on the title, on Play, on More and on a choice", async ({ page }) => {
  await page.setViewportSize(upright);
  await openRooms(page);
  for (const part of [heading(page), play(page), more(page), audio(page)]) {
    await part.focus();
    await turn(page, onSide);
    await expect(part).toBeFocused();
    await turn(page, upright);
    await expect(part).toBeFocused();
  }
});

test("turning the phone keeps an open picker open, with its focus, and what is picked there holds", async ({ page }) => {
  await page.setViewportSize(upright);
  await openRooms(page);
  await audio(page).click();
  const french = page.getByRole("menuitemradio", { name: /^French/ });
  await french.focus();
  await turn(page, onSide);
  await expect(french).toBeFocused();
  await expect(french).toBeInViewport({ ratio: 1 });
  await turn(page, upright);
  await expect(french).toBeFocused();
  await french.press("Enter");
  await expect(audio(page)).toHaveAccessibleName(/French/);
  await turn(page, onSide);
  await expect(audio(page)).toHaveAccessibleName(/French/);
  await expect(audio(page)).toBeFocused();
});
