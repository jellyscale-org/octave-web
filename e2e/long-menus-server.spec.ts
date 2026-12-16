import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale. Thirty Voices has thirty subtitles, so its Subtitles
// menus are longer than any window.
test.use({ storageState: emptyBrowser });

const titleVoices = `${fakeServerAddress}#/title/film-voices`;
const watchVoices = `${fakeServerAddress}#/watch/film-voices`;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const off = words["tracks.off"]();
// A pixel's rounding either way.
const slack = 1;

const pill = (page: Page) => page.getByRole("button", { name: new RegExp(`^${words["heading.subtitles"]()} `) });
const menu = (page: Page) => page.getByRole("menu", { name: words["heading.subtitles"]() });
// Not exact: the chosen row's name ends in its check.
const choice = (page: Page, name: string) => menu(page).getByRole("menuitemradio", { name });

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error("nothing to measure");
  return { top: found.y, bottom: found.y + found.height, left: found.x, right: found.x + found.width, height: found.height };
}

// Whether a press at the middle of the element lands on it, as a viewer's click would: nothing covers it.
function pressable(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => {
    const place = element.getBoundingClientRect();
    const hit = document.elementFromPoint(place.left + place.width / 2, place.top + place.height / 2);
    return hit !== null && element.contains(hit);
  });
}

// Whether the row shows whole inside the menu's scrolling list.
function wholeInList(row: Locator): Promise<boolean> {
  return row.evaluate((element) => {
    const list = element.closest("ul");
    if (!list) return false;
    const room = list.getBoundingClientRect();
    const place = element.getBoundingClientRect();
    return place.top >= room.top - 1 && place.bottom <= room.bottom + 1;
  });
}

async function openOnTitle(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await seedSignIn(page, page.request);
  await page.goto(titleVoices);
  await expect(page.getByRole("heading", { level: 1, name: "Thirty Voices" })).toBeVisible();
}

// The menu stands 8 from its button on one side, never over it, at most 360 tall, and 8 clear of the header and the
// window's edges.
async function expectClearOfButtonAndHeader(page: Page, size: { width: number; height: number }, opened = menu(page), opener = pill(page)) {
  const [shown, button, header] = [await box(opened), await box(opener), await box(page.locator(".header"))];
  return clearOf(shown, button, header, size);
}

function clearOf(opened: Awaited<ReturnType<typeof box>>, button: Awaited<ReturnType<typeof box>>, header: Awaited<ReturnType<typeof box>>, size: { width: number; height: number }) {
  const below = opened.top >= button.bottom;
  if (below) expect(opened.top - button.bottom).toBeCloseTo(8, 0);
  else expect(button.top - opened.bottom).toBeCloseTo(8, 0);
  expect(opened.height).toBeLessThanOrEqual(360 + slack);
  expect(opened.top).toBeGreaterThanOrEqual(Math.max(0, header.bottom) + 8 - slack);
  expect(opened.bottom).toBeLessThanOrEqual(size.height - 8 + slack);
  expect(opened.left).toBeGreaterThanOrEqual(8 - slack);
  expect(opened.right).toBeLessThanOrEqual(size.width - 8 + slack);
  return below;
}

test.describe("on a title page in a wide window", () => {
  const size = { width: 1440, height: 1000 };

  test("a long Subtitles menu opens on the chosen track, clear of its button and the header, and Off stays one click away", async ({ page }) => {
    await openOnTitle(page, size);
    await pill(page).click();
    await choice(page, "Polish").click();
    await expect(pill(page)).toHaveAccessibleName(`${words["heading.subtitles"]()} Polish`);

    // Down opens the menu on the chosen track, scrolled into view; the page itself never scrolls.
    const scrolled = await page.evaluate(() => window.scrollY);
    await pill(page).focus();
    await page.keyboard.press("ArrowDown");
    await expect(choice(page, "Polish")).toBeFocused();
    expect(await wholeInList(choice(page, "Polish"))).toBe(true);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    // The pill sits low on the stage, with less than five rows' room below it, so the menu opens above, at full height.
    expect(await expectClearOfButtonAndHeader(page, size)).toBe(false);
    expect((await box(menu(page))).height).toBeCloseTo(360, 0);
    // Off is above the scrolled tracks, in reach of a pointer, and nothing covers it.
    expect(await pressable(choice(page, off))).toBe(true);

    // The keyboard keeps the focused track in view; Off stays where it was, still first for Home and Up.
    await page.keyboard.press("End");
    await expect(choice(page, "Ukrainian")).toBeFocused();
    expect(await wholeInList(choice(page, "Ukrainian"))).toBe(true);
    expect(await pressable(choice(page, off))).toBe(true);
    await page.keyboard.press("Home");
    await expect(choice(page, off)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(choice(page, "English")).toBeFocused();
    expect(await wholeInList(choice(page, "English"))).toBe(true);
    await page.keyboard.press("ArrowUp");
    await expect(choice(page, off)).toBeFocused();

    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
    expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

    // A click on Off turns subtitles off and closes the menu, back on its button.
    await page.keyboard.press("End");
    await choice(page, off).click();
    await expect(menu(page)).toHaveCount(0);
    await expect(pill(page)).toHaveAccessibleName(`${words["heading.subtitles"]()} ${off}`);
    await expect(pill(page)).toBeFocused();
  });

  test("with little room under its button, a long menu opens above it, capped and clear of the header", async ({ page }) => {
    const short = { width: 1440, height: 600 };
    await openOnTitle(page, short);
    await pill(page).click();
    await expect(choice(page, off)).toBeFocused();
    expect(await expectClearOfButtonAndHeader(page, short)).toBe(false);
    expect(await pressable(choice(page, off))).toBe(true);
    // Its last track scrolls into reach inside the menu.
    await page.keyboard.press("End");
    expect(await wholeInList(choice(page, "Ukrainian"))).toBe(true);
    await choice(page, "Ukrainian").click();
    await expect(pill(page)).toHaveAccessibleName(`${words["heading.subtitles"]()} Ukrainian`);
  });
});

test("from 600 px wide a long Subtitles menu is placed and capped, not a sheet", async ({ page }) => {
  const size = { width: 650, height: 900 };
  await openOnTitle(page, size);
  await pill(page).click();
  await expect(choice(page, off)).toBeFocused();
  await expectClearOfButtonAndHeader(page, size);
  expect(await pressable(choice(page, off))).toBe(true);
});

test("the Seasons menu keeps the same rules: clear of its button and the header, capped, on the open season", async ({ page }) => {
  const size = { width: 1440, height: 700 };
  await page.setViewportSize(size);
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/show-atlas/season/6`);
  const seasons = page.getByRole("button", { name: /^Season 6, / });
  await seasons.focus();
  await page.keyboard.press("ArrowDown");
  const opened = page.getByRole("menu", { name: words["heading.seasons"]() });
  await expect(opened.getByRole("menuitemradio", { name: /^Season 6/ })).toBeFocused();
  expect(await wholeInList(opened.getByRole("menuitemradio", { name: /^Season 6/ }))).toBe(true);
  await expectClearOfButtonAndHeader(page, size, opened, seasons);
  await page.keyboard.press("Escape");
  await expect(seasons).toBeFocused();
});

test("an open menu follows its button when the window resizes, staying clear of it and the header", async ({ page }) => {
  await openOnTitle(page, { width: 1440, height: 1000 });
  await pill(page).click();
  await expect(choice(page, off)).toBeFocused();
  const smaller = { width: 1440, height: 600 };
  await page.setViewportSize(smaller);
  // The pill moved up as the stage shrank; the menu went with it, still on the screen.
  await expect.poll(async () => (await box(menu(page))).bottom).toBeLessThanOrEqual(smaller.height - 8 + slack);
  await expectClearOfButtonAndHeader(page, smaller);
  expect(await pressable(choice(page, off))).toBe(true);
  await expect(choice(page, off)).toBeFocused();
});

// Crossing 600 px with a menu open, the page lays itself out again over the next frames; the menu lands by its button.
test.describe("an open menu widened from a sheet past 600 px lands by its button", () => {
  const narrow = { width: 390, height: 844 };

  test("Subtitles", async ({ page }) => {
    const wide = { width: 650, height: 900 };
    await openOnTitle(page, narrow);
    await pill(page).click();
    await expect(choice(page, off)).toBeFocused();
    await page.setViewportSize(wide);
    await expect(async () => {
      await expectClearOfButtonAndHeader(page, wide);
    }).toPass();
    expect(await pressable(choice(page, off))).toBe(true);
  });

  test("More", async ({ page }) => {
    const wide = { width: 650, height: 900 };
    await page.setViewportSize(narrow);
    await seedSignIn(page, page.request);
    await page.goto(`${fakeServerAddress}#/title/film-rooms`);
    const more = page.getByRole("button", { name: words["action.more"](), exact: true });
    await more.click();
    await page.setViewportSize(wide);
    const opened = page.getByRole("menu", { name: "12 Rooms" });
    await expect(opened.getByRole("menuitem").first()).toBeFocused();
    await expect(async () => {
      await expectClearOfButtonAndHeader(page, wide, opened, more);
    }).toPass();
  });

  test("Account", async ({ page }) => {
    const wide = { width: 650, height: 800 };
    await page.setViewportSize(narrow);
    await seedSignIn(page, page.request);
    await page.goto(fakeServerAddress);
    const account = page.getByRole("button", { name: words["nav.account"](), exact: true });
    await account.click();
    await page.setViewportSize(wide);
    const opened = page.getByRole("menu", { name: words["nav.account"]() });
    await expect(opened.getByRole("menuitem").first()).toBeFocused();
    await expect(async () => {
      const [shown, button, header] = [await box(opened), await box(account), await box(page.locator(".header"))];
      expect(shown.top).toBeGreaterThanOrEqual(header.bottom + 8 - slack);
      expect(shown.top).toBeGreaterThanOrEqual(button.bottom + 8 - slack);
      expect(shown.right).toBeCloseTo(button.right, 0);
    }).toPass();
    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
    expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
  });
});

test("an open menu follows its button as the page scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 600 });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/films`);
  const sort = page.getByRole("button", { name: /^Sort by / });
  await sort.click();
  const opened = page.getByRole("menu", { name: words["action.sortBy"]() });
  await expect(opened).toBeVisible();
  const gap = async () => {
    const [shown, button] = [await box(opened), await box(sort)];
    return shown.top >= button.bottom ? shown.top - button.bottom : button.top - shown.bottom;
  };
  expect(await gap()).toBeCloseTo(8, 0);
  const before = (await box(sort)).top;
  await page.evaluate(() => window.scrollBy(0, 120));
  await expect.poll(async () => (await box(sort)).top).toBeLessThan(before);
  await expect.poll(gap).toBeCloseTo(8, 0);
});

test("the account menu hangs under its button, 8 clear of the header's foot", async ({ page }) => {
  await openOnTitle(page, { width: 1440, height: 1000 });
  const account = page.getByRole("button", { name: words["nav.account"](), exact: true });
  await account.click();
  const opened = page.getByRole("menu", { name: words["nav.account"]() });
  await expect(opened).toBeVisible();
  const [shown, button, header] = [await box(opened), await box(account), await box(page.locator(".header"))];
  expect(shown.top).toBeGreaterThanOrEqual(header.bottom + 8 - slack);
  expect(shown.top).toBeGreaterThanOrEqual(button.bottom + 8 - slack);
  expect(shown.right).toBeCloseTo(button.right, 0);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
});

test("under 600 px wide a long Subtitles menu is a sheet at the foot, on the chosen track, with Off still in reach", async ({ page }) => {
  await openOnTitle(page, { width: 390, height: 844 });
  await pill(page).click();
  await choice(page, "Polish").click();
  await pill(page).click();
  await expect(choice(page, "Polish")).toBeFocused();
  expect(await wholeInList(choice(page, "Polish"))).toBe(true);
  const sheet = await box(menu(page));
  expect(sheet.bottom).toBeCloseTo(844, 0);
  expect(sheet.left).toBeCloseTo(0, 0);
  expect(sheet.right).toBeCloseTo(390, 0);
  await page.keyboard.press("End");
  expect(await wholeInList(choice(page, "Ukrainian"))).toBe(true);
  expect(await pressable(choice(page, off))).toBe(true);
  await choice(page, off).click();
  await expect(pill(page)).toHaveAccessibleName(`${words["heading.subtitles"]()} ${off}`);
});

for (const [shape, size] of [["menu", { width: 1440, height: 1000 }], ["sheet", { width: 390, height: 844 }]] as const) {
  test(`in the player's ${shape}, an overflowing Subtitles list keeps Off at its top as the tracks scroll`, async ({ page }) => {
    await playerSubtitles(page, size);
  });
}

async function playerSubtitles(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await seedSignIn(page, page.request);
  await page.goto(watchVoices);
  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  const column = page.getByRole("group", { name: words["heading.subtitles"]() });
  const row = (name: string) => column.getByRole("menuitemradio", { name });
  await expect(row(off)).toBeFocused();

  // The heading scrolls away and Off stays at the menu's top, with the last track whole below it.
  await page.keyboard.press("End");
  await expect(row("Ukrainian")).toBeFocused();
  const panel = await box(page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() }));
  const pinned = await box(row(off));
  expect(pinned.top).toBeCloseTo(panel.top, 0);
  expect(await pressable(row(off))).toBe(true);
  expect(await pressable(row("Ukrainian"))).toBe(true);

  // Moving up never hides the focused track under Off.
  for (let step = 0; step < 20; step += 1) await page.keyboard.press("ArrowUp");
  const focused = column.locator(":focus");
  expect((await box(focused)).top).toBeGreaterThanOrEqual(pinned.bottom);
  expect(await pressable(focused)).toBe(true);
  await page.keyboard.press("Home");
  await expect(row(off)).toBeFocused();
}
