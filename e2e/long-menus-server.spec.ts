import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { expectNoSidewaysScroll, setTextSize, sidewaysPhones } from "./sideways.ts";
import { expectInUse, moreButton, moreRow, openList } from "./titleMore.ts";

// A release build signed in to the local fake of jellyscale. Thirty Voices has thirty subtitles, so its Subtitles
// menus are longer than any window.
test.use({ storageState: emptyBrowser });

const titleVoices = `${fakeServerAddress}#/title/film-voices`;
const watchVoices = `${fakeServerAddress}#/watch/film-voices`;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const off = words["tracks.off"]();
// A pixel's rounding either way.
const slack = 1;

const subtitlesRow = new RegExp(`^${words["heading.subtitles"]()} `);
const inUse = (name: string) => `${words["heading.subtitles"]()} ${name}`;
// The panel by the button, which holds the menu.
const panel = (page: Page) => page.locator(".menu:popover-open");
const menu = (page: Page) => page.getByRole("menu", { name: words["heading.subtitles"]() });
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

// How many lines a word of the element's text is drawn on: more than one where it breaks inside.
function linesOf(element: Locator, word: string): Promise<number> {
  return element.evaluate((shown, wanted) => {
    const text = shown.firstChild;
    const start = text?.textContent?.indexOf(wanted) ?? -1;
    if (!text || start < 0) throw new Error(`"${wanted}" is not shown`);
    const range = document.createRange();
    range.setStart(text, start);
    range.setEnd(text, start + wanted.length);
    return range.getClientRects().length;
  }, word);
}

async function openOnTitle(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await seedSignIn(page, page.request);
  await page.goto(titleVoices);
  await expect(page.getByRole("heading", { level: 1, name: "Thirty Voices" })).toBeVisible();
}

// The menu stands 8 from its button on one side, never over it, at most 360 tall, and 8 clear of the header and the
// window's edges.
async function expectClearOfButtonAndHeader(page: Page, size: { width: number; height: number }, opened = panel(page), opener = moreButton(page)) {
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
    await openList(page, subtitlesRow);
    await choice(page, "Polish").click();

    // The list opens on the chosen track, scrolled into view; the page itself never scrolls.
    const scrolled = await page.evaluate(() => window.scrollY);
    await moreButton(page).focus();
    await page.keyboard.press("ArrowDown");
    await moreRow(page, inUse("Polish")).press("Enter");
    await expect(choice(page, "Polish")).toBeFocused();
    expect(await wholeInList(choice(page, "Polish"))).toBe(true);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    // More sits low on the stage, with less than five rows' room below it, so the menu opens above, at full height.
    expect(await expectClearOfButtonAndHeader(page, size)).toBe(false);
    expect((await box(panel(page))).height).toBeCloseTo(360, 0);
    // Off is above the scrolled tracks, in reach of a pointer, and nothing covers it.
    expect(await pressable(choice(page, off))).toBe(true);

    // The keyboard keeps the focused track in view; Back and Off stay where they were, still first for Home and Up.
    await page.keyboard.press("End");
    await expect(choice(page, "Ukrainian")).toBeFocused();
    expect(await wholeInList(choice(page, "Ukrainian"))).toBe(true);
    expect(await pressable(choice(page, off))).toBe(true);
    await page.keyboard.press("Home");
    await expect(moreRow(page, words["action.back"]())).toBeFocused();
    await page.keyboard.press("ArrowDown");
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
    await expect(moreButton(page)).toBeFocused();
    await expectInUse(page, inUse(off));
  });

  test("with little room under its button, a long menu opens above it, capped and clear of the header", async ({ page }) => {
    const short = { width: 1440, height: 600 };
    await openOnTitle(page, short);
    await openList(page, subtitlesRow);
    await expect(choice(page, off)).toBeFocused();
    expect(await expectClearOfButtonAndHeader(page, short)).toBe(false);
    expect(await pressable(choice(page, off))).toBe(true);
    // Its last track scrolls into reach inside the menu.
    await page.keyboard.press("End");
    expect(await wholeInList(choice(page, "Ukrainian"))).toBe(true);
    await choice(page, "Ukrainian").click();
    await expectInUse(page, inUse("Ukrainian"));
  });
});

test("from 600 px wide a long Subtitles menu is placed and capped, not a sheet", async ({ page }) => {
  const size = { width: 650, height: 900 };
  await openOnTitle(page, size);
  await openList(page, subtitlesRow);
  await expect(choice(page, off)).toBeFocused();
  await expectClearOfButtonAndHeader(page, size);
  expect(await pressable(choice(page, off))).toBe(true);
});

test("the Seasons menu keeps the same rules: clear of its button and the header, capped, on the open season, one line each, no name broken inside at large text", async ({ page }) => {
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

  // Each season is one line, its episode count after its name. The counts line up, beside the check and a long name too.
  const openCount = await box(opened.getByRole("menuitemradio", { name: "Season 6", exact: true }).getByText("1 episode"));
  for (const number of [2, 3, 4, 5, 6]) {
    const row = opened.getByRole("menuitemradio", { name: `Season ${number}`, exact: true });
    const [name, count] = [await box(row.getByText(`Season ${number}`)), await box(row.getByText("1 episode"))];
    expect((await box(row)).height).toBeCloseTo(44, 0);
    expect(count.left).toBeGreaterThanOrEqual(name.right);
    expect(count.right).toBeCloseTo(openCount.right, 0);
  }
  // A name too long for the line wraps inside it, clear of its count.
  const long = opened.getByRole("menuitemradio", { name: /Donaudampfschifffahrt/ });
  const [longName, longCount] = [await box(long.getByText(/Donaudampfschifffahrt/)), await box(long.getByText("1 episode"))];
  expect(longName.height).toBeGreaterThan(longCount.height * 2);
  expect(longName.right).toBeLessThanOrEqual(longCount.left);
  expect(longCount.right).toBeCloseTo(openCount.right, 0);

  await page.keyboard.press("Escape");
  await expect(seasons).toBeFocused();

  // At twice the text size no "Season" breaks inside the word, and the larger check stays inside its row.
  await setTextSize(page, 200);
  await seasons.press("ArrowDown");
  const openRow = opened.getByRole("menuitemradio", { name: "Season 6", exact: true });
  expect((await box(openRow.locator(".icon"))).right).toBeLessThanOrEqual((await box(openRow)).right);
  for (const number of [2, 3, 4, 5, 6]) {
    expect(await linesOf(opened.getByText(`Season ${number}`, { exact: true }), "Season")).toBe(1);
  }
});

test("an open menu follows its button when the window resizes, staying clear of it and the header", async ({ page }) => {
  await openOnTitle(page, { width: 1440, height: 1000 });
  await openList(page, subtitlesRow);
  await expect(choice(page, off)).toBeFocused();
  const smaller = { width: 1440, height: 600 };
  await page.setViewportSize(smaller);
  // More moved up as the stage shrank; the menu went with it, still on the screen.
  await expect.poll(async () => (await box(panel(page))).bottom).toBeLessThanOrEqual(smaller.height - 8 + slack);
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
    await openList(page, subtitlesRow);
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
    await moreButton(page).click();
    await page.setViewportSize(wide);
    await expect(page.getByRole("menu", { name: "12 Rooms" }).getByRole("menuitem").first()).toBeFocused();
    await expect(async () => {
      await expectClearOfButtonAndHeader(page, wide);
    }).toPass();
  });
});

// Goes down a list from its first stop to its last with the keyboard. Each is whole in the window, with nothing over it.
async function expectEachReached(page: Page, stops: Locator) {
  await expect(stops.first()).toBeVisible();
  await page.keyboard.press("Home");
  for (const stop of await stops.all()) {
    await expect(stop).toBeFocused();
    await expect(stop).toBeInViewport({ ratio: 0.99 });
    expect(await pressable(stop)).toBe(true);
    await page.keyboard.press("ArrowDown");
  }
}

// In the shortest window a row of double-sized text is taller than the room, so none shows whole.
const fitsARow = (size: { height: number }, text: number) => size.height > 300 || text === 100;

for (const size of [{ width: 320, height: 700 }, ...sidewaysPhones]) {
  for (const text of [100, 200].filter((percent) => fitsARow(size, percent))) {
    test(`at ${size.width} by ${size.height} and ${text}% text, the keyboard reaches every row of More and every picture limit`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
      await seedSignIn(page, page.request);
      await page.goto(`${fakeServerAddress}#/title/film-rooms`);
      await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
      await setTextSize(page, text);
      await moreButton(page).press("Enter");
      await expectEachReached(page, page.getByRole("menuitem"));
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("menuitemradio", { checked: true })).toBeInViewport({ ratio: 0.99 });
      await expectEachReached(page, page.getByRole("menuitem").or(page.getByRole("menuitemradio")));
      await expectNoSidewaysScroll(page);
    });
  }
}

test("with the room for it, More's picture limits all show at once, clear of its button", async ({ page }) => {
  await openOnTitle(page, { width: 1440, height: 1000 });
  await openList(page, new RegExp(`^${words["limit.name"]()}`));
  for (const limit of await page.getByRole("menuitemradio").all()) expect(await pressable(limit)).toBe(true);
  const [shown, button] = [await box(panel(page)), await box(moreButton(page))];
  expect(button.top - shown.bottom).toBeCloseTo(8, 0);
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
  await openList(page, subtitlesRow);
  await choice(page, "Polish").click();
  await openList(page, subtitlesRow);
  await expect(choice(page, "Polish")).toBeFocused();
  expect(await wholeInList(choice(page, "Polish"))).toBe(true);
  const sheet = await box(page.getByRole("dialog", { name: words["heading.subtitles"]() }));
  expect(sheet.bottom).toBeCloseTo(844, 0);
  expect(sheet.left).toBeCloseTo(0, 0);
  expect(sheet.right).toBeCloseTo(390, 0);
  await page.keyboard.press("End");
  expect(await wholeInList(choice(page, "Ukrainian"))).toBe(true);
  expect(await pressable(choice(page, off))).toBe(true);
  await choice(page, off).click();
  await expectInUse(page, inUse(off));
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
