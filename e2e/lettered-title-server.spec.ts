import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { brightLowLeft, expectArtInstead, expectTitlePrinted, failArt, holdArt, letteredPicture, printedTitle, serveArt } from "./lettered.ts";
import { brightBelow, faintWords, scrimRests } from "./paintedWords.ts";
import { black } from "./pictures.ts";
import { fadesEnded, screenReady, wordsInFont } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { changeTitle, doubleText, expectNoSidewaysScroll, openTitle, sidewaysPhones, widePicture, wordsBelowBar } from "./sideways.ts";
import { seedSignIn } from "./signIn.ts";

// A title's page over a wide picture whose own art shows the title, against the local fake of jellyscale: the page
// prints the title only while that picture isn't there, and still names itself to a screen reader.
test.use({ storageState: emptyBrowser });

// A test can end while the page still asks for a title that changeTitle answers.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const rooms = "film-rooms";
const harbour = "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11";
const longDescription = [
  "A keeper returns to a coast lashed by storms, where the lamp has been dark for a year and the village will not say why.",
  "She finds the logbook torn, the boats pulled high up the shingle, and a light in the old signal house that no one lit.",
  "As the weather closes in she learns what the village traded for its calm, and what it will cost her to leave.",
].join(" ");
const facts = { rating: 7.8, genres: ["Drama", "Mystery"], description: longDescription, widePicture: letteredPicture };
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const desktop = { width: 1440, height: 900 };

const heading = (page: Page) => page.getByRole("heading", { level: 1 });
const play = (page: Page) => page.locator(".title-card").getByRole("button", { name: /, (Play|Resume)/ });
const more = (page: Page) => page.getByRole("button", { name: "More of the description" });
const less = (page: Page) => page.getByRole("button", { name: "Less of the description" });

async function openRooms(page: Page, changes: Record<string, unknown> = {}) {
  await changeTitle(page, rooms, { ...facts, ...changes });
  await openTitle(page, rooms, typeof changes.name === "string" ? changes.name : "12 Rooms");
}

// From its card among the films, which already tells the page of the picture.
async function openFromFilms(page: Page, beforeOpening = async () => {}) {
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    const body = await (await route.fetch()).json() as { films: Record<string, unknown>[] };
    await route.fulfill({ json: { ...body, films: body.films.map((film) => (film.id === rooms ? { ...film, widePicture: letteredPicture } : film)) } });
  });
  await changeTitle(page, rooms, facts);
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/films`);
  const card = page.getByRole("link", { name: /^12 Rooms, / });
  await expect(card).toBeVisible();
  await beforeOpening();
  await card.click();
}

async function topOf(page: Page, part = play(page)): Promise<number> {
  const box = await part.boundingBox();
  if (!box) throw new Error("the part is not drawn");
  return box.y;
}

test.describe("in a wide window", () => {
  test.use({ viewport: desktop });

  test("a picture slow to come has its title printed after a moment, then gives way to the picture with nothing moving", async ({ page }) => {
    const start = new Date("2026-06-01T20:00:00");
    await page.clock.install({ time: start });
    await page.clock.pauseAt(new Date(start.getTime() + 1000));
    const art = await holdArt(page);
    await changeTitle(page, rooms, facts);
    await seedSignIn(page, page.request);
    await page.goto(`${fakeServerAddress}#/title/${rooms}`);
    await art.asked;
    await expect(play(page)).toBeVisible();
    await screenReady(page, "12 Rooms");
    await expect(printedTitle(page)).toBeHidden();
    const first = await topOf(page);

    await page.clock.runFor(299);
    await expect(printedTitle(page)).toBeHidden();
    await page.clock.runFor(1);
    await expect(printedTitle(page)).toBeVisible();
    await expect(printedTitle(page)).toHaveText("12 Rooms");
    expect(await topOf(page)).toBe(first);

    art.arrive();
    await expectArtInstead(page);
    await screenReady(page, "12 Rooms");
    expect(await topOf(page)).toBe(first);
  });

  test("a picture that comes at once never has its title printed", async ({ page }) => {
    const start = new Date("2026-06-01T20:00:00");
    await page.clock.install({ time: start });
    await page.clock.pauseAt(new Date(start.getTime() + 1000));
    await serveArt(page, black);
    await changeTitle(page, rooms, facts);
    await seedSignIn(page, page.request);
    await page.goto(`${fakeServerAddress}#/title/${rooms}`);
    await expectArtInstead(page);
    await page.clock.runFor(1000);
    await expectArtInstead(page);
    await screenReady(page, "12 Rooms");
  });

  test("a picture that fails leaves the title printed, and one known to have failed prints it at once", async ({ page }) => {
    await failArt(page);
    await openRooms(page);
    await expect(printedTitle(page)).toBeVisible();
    await page.goto(`${fakeServerAddress}#/films`);
    await screenReady(page, "Films");
    // From here no timer runs, so only a title printed without waiting is seen.
    await page.clock.install();
    await page.clock.pauseAt(new Date(Date.now() + 60_000));
    await page.goBack();
    await expect(printedTitle(page)).toBeVisible();
    await screenReady(page, "12 Rooms");
  });

  test("the page opens with focus on its title, as any title's page does", async ({ page }) => {
    await serveArt(page, black);
    await openFromFilms(page);
    await expect(play(page)).toBeVisible();
    await expect(heading(page)).toHaveAccessibleName("12 Rooms");
    await expect(heading(page)).toBeFocused();
    await screenReady(page, "12 Rooms");
  });

  test("the moment before a slow picture's title is printed runs on as the page's details arrive", async ({ page }) => {
    const start = new Date("2026-06-01T20:00:00");
    await page.clock.install({ time: start });
    await holdArt(page);
    let tell = () => {};
    const told = new Promise<void>((resolve) => {
      tell = resolve;
    });
    await openFromFilms(page, async () => {
      await page.route(`**/api/v1/titles/${rooms}`, async (route) => {
        await told;
        await route.fallback();
      });
      await page.clock.pauseAt(new Date(start.getTime() + 60_000));
    });
    await expect(printedTitle(page)).toHaveCount(1);
    await page.clock.runFor(200);
    await expect(printedTitle(page)).toBeHidden();
    tell();
    await expect(play(page)).toBeVisible();
    await expect(printedTitle(page)).toBeHidden();
    await page.clock.runFor(100);
    await expect(printedTitle(page)).toBeVisible();
  });

  test("More opens a long description in place, Less closes it, and Play and the focus stay", async ({ page }) => {
    await serveArt(page, black);
    await openRooms(page);
    await expect(more(page)).toHaveAttribute("aria-expanded", "false");
    const description = page.locator(".title-card__description");
    const closed = await description.boundingBox();
    const before = await topOf(page);

    await more(page).focus();
    await page.keyboard.press("Enter");
    await expect(less(page)).toBeFocused();
    await expect(less(page)).toHaveAttribute("aria-expanded", "true");
    await fadesEnded(page);
    const open = await description.boundingBox();
    expect(open?.height).toBeGreaterThan((closed?.height ?? 0) * 2);
    expect(open?.y).toBeLessThan(closed?.y ?? 0);
    expect(await topOf(page)).toBe(before);

    await page.keyboard.press("Enter");
    await expect(more(page)).toBeFocused();
    await fadesEnded(page);
    expect((await description.boundingBox())?.height).toBe(closed?.height);
    expect(await topOf(page)).toBe(before);
  });

  test("a closing description keeps its whole text and its button until it has closed, and opens again if pressed on the way", async ({ page }) => {
    await serveArt(page, black);
    await openRooms(page);
    const description = page.locator(".title-card__description");
    const closed = await description.boundingBox();
    await more(page).click();
    await fadesEnded(page);
    const open = await description.boundingBox();
    const before = await topOf(page);

    // Pressed and held halfway: the page's own frames don't run between the two.
    const pressAndHold = () => less(page).evaluate((button: HTMLElement) => {
      button.click();
      for (const motion of document.getAnimations().filter((one) => !(one instanceof CSSTransition))) {
        motion.pause();
        motion.currentTime = 160;
      }
    });
    const letGo = () => page.evaluate(() => {
      for (const motion of document.getAnimations()) if (motion.playState === "paused") motion.play();
    });
    await less(page).focus();
    await pressAndHold();
    await expect(less(page)).toBeFocused();
    const half = await description.boundingBox();
    expect(half?.height).toBeGreaterThan(closed?.height ?? 0);
    expect(half?.height).toBeLessThan(open?.height ?? 0);
    expect(half?.y).toBeGreaterThan(open?.y ?? 0);
    expect(await description.evaluate((box) => box.scrollHeight)).toBe(open?.height);
    expect(await topOf(page)).toBe(before);
    await letGo();
    await expect(more(page)).toBeFocused();
    await fadesEnded(page);
    expect(await description.boundingBox()).toEqual(closed);

    await more(page).click();
    await fadesEnded(page);
    await pressAndHold();
    await less(page).evaluate((button: HTMLElement) => button.click());
    await letGo();
    await fadesEnded(page);
    await expect(less(page)).toHaveAttribute("aria-expanded", "true");
    expect(await description.boundingBox()).toEqual(open);
  });

  test("a description that fits on its line has no More, and a title with none leaves no gap for it", async ({ page }) => {
    await serveArt(page, black);
    await openRooms(page, { description: "A house with one room too many." });
    await expect(page.locator(".title-card__description")).toBeVisible();
    await expect(more(page)).toHaveCount(0);
    await changeTitle(page, rooms, { ...facts, description: null });
    await page.reload();
    await expect(play(page)).toBeVisible();
    await expect(page.locator(".title-card__description")).toHaveCount(0);
  });

  test("has no serious accessibility finding", async ({ page }) => {
    await serveArt(page, black);
    await openRooms(page);
    await expect(more(page)).toBeVisible();
    await fadesEnded(page);
    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
    expect(results.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical")).toEqual([]);
  });

  test("a show's page does the same over its seasons", async ({ page }) => {
    await serveArt(page, black);
    await changeTitle(page, harbour, { widePicture: letteredPicture });
    await openTitle(page, harbour, "The Harbour");
    await expectArtInstead(page);
    await expect(heading(page)).toHaveAccessibleName("The Harbour");
    await expect(play(page)).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("tab").first()).toBeAttached();
  });
});

for (const size of [desktop, { width: 1024, height: 600 }]) {
  for (const [place, picture] of [["behind every word", brightLowLeft], ["behind the last of them", brightBelow(580)]] as const) {
    test(`in a ${size.width} by ${size.height} window every word and button reads over bright lettering ${place}, with the description closed and open`, async ({ page }) => {
      await page.setViewportSize(size);
      await serveArt(page, picture);
      await openRooms(page, { description: `${longDescription} ${longDescription}` });
      await expectArtInstead(page);
      await scrimRests(page);
      expect(await faintWords(page, ".title-card")).toEqual([]);
      await page.reload();
      await more(page).click();
      await expectArtInstead(page);
      await scrimRests(page);
      expect(await faintWords(page, ".title-card")).toEqual([]);
    });
  }
}

test("where there is no room above, an open description pushes the stage down and stays clear of the top bar", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 600 });
  await serveArt(page, black);
  await openRooms(page, { description: `${longDescription} ${longDescription} ${longDescription}` });
  await doubleText(page);
  await more(page).click();
  await fadesEnded(page);
  expect(await wordsBelowBar(page)).toBeGreaterThanOrEqual(8);
  await expectNoSidewaysScroll(page);
});

// Too narrow, too short, or a stage taller than the picture's shape, which cuts its sides: the lettering can't be counted on.
for (const size of [{ width: 390, height: 844 }, { width: 320, height: 700 }, ...sidewaysPhones, { width: 768, height: 1024 }]) {
  test(`in a ${size.width} by ${size.height} window the page prints its title, as over any picture`, async ({ page }) => {
    await page.setViewportSize(size);
    await serveArt(page, brightLowLeft);
    await openRooms(page);
    await expectTitlePrinted(page, heading(page));
    await expect(heading(page)).toBeInViewport({ ratio: 1 });
    await expect(play(page)).toBeInViewport({ ratio: 1 });
    await expectNoSidewaysScroll(page);
    await scrimRests(page);
    expect(await faintWords(page, ".title-card")).toEqual([]);
  });
}

test("a picture wider than the stage's shape has its sides cut, so the title is printed", async ({ page }) => {
  await page.setViewportSize(desktop);
  await serveArt(page, black);
  await openRooms(page, { widePicture: { ...letteredPicture, width: 2560, height: 1080 } });
  await expectTitlePrinted(page, heading(page));
});

test("opening the description never brings the title back, and making the window narrower does, until it is wide again", async ({ page }) => {
  await page.setViewportSize(desktop);
  await serveArt(page, black);
  await openRooms(page, { description: Array.from({ length: 8 }, () => longDescription).join(" ") });
  const stage = page.locator(".title-card");
  const picture = await page.locator(".title-card__art").boundingBox();
  // The narrowest window that shows the whole of a picture this tall.
  const least = Math.ceil((picture?.height ?? 0) * letteredPicture.width / letteredPicture.height);
  await page.setViewportSize({ ...desktop, width: least });
  await expectArtInstead(page);
  const closed = await stage.boundingBox();

  await more(page).click();
  await fadesEnded(page);
  expect((await stage.boundingBox())?.height).toBeGreaterThan(closed?.height ?? 0);
  await expectArtInstead(page);
  await expect(less(page)).toBeFocused();

  await page.setViewportSize({ ...desktop, width: least - 16 });
  await expectTitlePrinted(page, heading(page));
  await expect(heading(page)).toBeFocused();

  await page.setViewportSize({ ...desktop, width: least });
  await expectArtInstead(page);
  await expect(more(page)).toHaveAttribute("aria-expanded", "false");
  await expect(heading(page)).toBeFocused();
});

test("focus on More goes to the title when a wider window has room for the whole description", async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 500 });
  await serveArt(page, black);
  await openRooms(page, {
    description: "A keeper returns to a coast lashed by storms where the lamp went dark.",
    widePicture: { ...letteredPicture, width: 1050, height: 1000 },
  });
  await expectArtInstead(page);
  await more(page).focus();

  await page.setViewportSize({ width: 700, height: 500 });
  await expect(more(page)).toHaveCount(0);
  await expectArtInstead(page);
  await expect(heading(page)).toBeFocused();
});

test("leaving the page with focus on More never moves focus to the title being left", async ({ page }) => {
  await page.setViewportSize(desktop);
  await serveArt(page, black);
  await openFromFilms(page);
  await more(page).focus();
  await heading(page).evaluate((title) => {
    title.addEventListener("focus", () => document.body.setAttribute("data-left-title-focused", ""));
  });
  await page.goBack();
  await screenReady(page, "Films");
  await expect(page.locator("body")).not.toHaveAttribute("data-left-title-focused");
});

test("a picture without lettering keeps the title printed as the page's heading", async ({ page }) => {
  await openRooms(page, { widePicture });
  await expect(printedTitle(page)).toHaveCount(0);
  await expect(more(page)).toHaveCount(0);
  expect((await heading(page).boundingBox())?.height).toBeGreaterThan(40);
  await wordsInFont(page);
});
