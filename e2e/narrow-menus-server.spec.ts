import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { moreButton, moreRow } from "./titleMore.ts";

// Under 600 px wide every menu opened from a button is the same bottom sheet: a dialog headed by the menu's name, with
// Close, over a shade that closes it too. A release build signed in to the local fake of jellyscale.
const phone = { width: 390, height: 844 };
test.use({ storageState: emptyBrowser, viewport: phone });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const off = words["tracks.off"]();

interface NarrowMenu {
  name: string;
  address: string;
  opener: string | RegExp;
  // More's row that opens it in place of the rows.
  row?: RegExp;
  inUse: string | RegExp;
  other: string | RegExp;
}

const subtitles: NarrowMenu = { name: "Subtitles", address: "title/film-voices", opener: /^More$/, row: /^Subtitles /, inUse: off, other: "Polish" };
const audioLanguage: NarrowMenu = { name: "Audio language", address: "settings", opener: /^Audio language: /, inUse: words["settings.filmsDefault"](), other: "French" };
const menus: readonly NarrowMenu[] = [
  subtitles,
  { name: "Audio", address: "title/film-rooms", opener: /^More$/, row: /^Audio /, inUse: "English 5.1, AAC", other: /^French/ },
  { name: "Seasons", address: "title/show-atlas/season/6", opener: /, 6 seasons$/, inUse: /^Season 6/, other: /^Season 2/ },
  audioLanguage,
  { name: "Subtitles", address: "settings", opener: /^Subtitles: /, inUse: off, other: "Always" },
];

const openerOf = (page: Page, menu: NarrowMenu) => page.getByRole("button", { name: menu.opener });
const sheetOf = (page: Page, menu: NarrowMenu) => page.getByRole("dialog", { name: menu.name, exact: true });
const closeOf = (sheet: Locator) => sheet.getByRole("button", { name: words["action.close"](), exact: true });
const rowOf = (sheet: Locator, name: string | RegExp) => sheet.getByRole("menuitemradio", { name, exact: typeof name === "string" });
const filterOf = (sheet: Locator) => sheet.getByRole("textbox");

async function openPage(page: Page, menu: NarrowMenu) {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/${menu.address}`);
  await expect(openerOf(page, menu)).toBeVisible();
}

async function openMenu(page: Page, menu: NarrowMenu) {
  await openerOf(page, menu).click();
  if (menu.row) await moreRow(page, menu.row).click();
}

// Escape goes back to the row that opened a list before it closes the menu.
async function escape(page: Page, menu: NarrowMenu) {
  if (menu.row) {
    await page.keyboard.press("Escape");
    await expect(moreRow(page, menu.row)).toBeFocused();
  }
  await page.keyboard.press("Escape");
}

async function openSheet(page: Page, menu: NarrowMenu) {
  await openPage(page, menu);
  await openMenu(page, menu);
  const sheet = sheetOf(page, menu);
  await expect(sheet.getByRole("heading", { name: menu.name, exact: true })).toBeVisible();
  return sheet;
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error("nothing to measure");
  return { top: box.y, bottom: box.y + box.height, height: box.height };
}

// Whether a press at the middle of the element lands on it: nothing covers or cuts it.
function pressable(locator: Locator): Promise<boolean> {
  return locator.evaluate((element) => {
    const place = element.getBoundingClientRect();
    const hit = document.elementFromPoint(place.left + place.width / 2, place.top + place.height / 2);
    return hit !== null && element.contains(hit);
  });
}

for (const menu of menus) {
  const where = `${menu.name} on ${menu.address.split("/")[0]}`;

  test(`${where} opens as a sheet on the row in use, and choosing a row closes it back to its button`, async ({ page }) => {
    const sheet = await openSheet(page, menu);
    await expect(rowOf(sheet, menu.inUse)).toBeFocused();
    await expect(sheet.getByRole("menu", { name: menu.name, exact: true }).getByRole("menuitemradio", { checked: true })).toHaveAccessibleName(menu.inUse);
    await rowOf(sheet, menu.other).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(openerOf(page, menu)).toBeFocused();
    await openMenu(page, menu);
    await expect(rowOf(sheet, menu.other)).toBeFocused();
    await expect(rowOf(sheet, menu.other)).toHaveAttribute("aria-checked", "true");
  });

  test(`${where} closes on Escape, on Close and on a tap beside it, back to its button, changing nothing`, async ({ page }) => {
    const sheet = await openSheet(page, menu);
    const opener = openerOf(page, menu);
    const ways = [
      () => escape(page, menu),
      () => closeOf(sheet).click(),
      () => page.mouse.click(phone.width / 2, 20),
    ];
    const address = page.url();
    for (const [index, dismiss] of ways.entries()) {
      if (index > 0) await openMenu(page, menu);
      await expect(rowOf(sheet, menu.inUse)).toBeFocused();
      await dismiss();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(opener).toBeFocused();
    }
    expect(page.url()).toBe(address);
  });
}

test("Tab goes round Close and the rows, which are one stop, and never leaves the sheet", async ({ page }) => {
  const sheet = await openSheet(page, subtitles);
  await rowOf(sheet, "Polish").click();
  await openMenu(page, subtitles);
  await expect(rowOf(sheet, "Polish")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(closeOf(sheet)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(rowOf(sheet, "Polish")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(closeOf(sheet)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(rowOf(sheet, "Polish")).toBeFocused();
});

test("a sheet with a filter opens on the language in use, with the field a stop of its own", async ({ page }) => {
  const sheet = await openSheet(page, audioLanguage);
  await expect(rowOf(sheet, audioLanguage.inUse)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(closeOf(sheet)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(filterOf(sheet)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(rowOf(sheet, audioLanguage.inUse)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(filterOf(sheet)).toBeFocused();
});

test("filtering narrows the rows without moving the sheet, says when none match, and Escape clears before it closes", async ({ page }) => {
  const sheet = await openSheet(page, audioLanguage);
  const before = await boxOf(filterOf(sheet));
  await filterOf(sheet).fill("fren");
  await expect(sheet.getByRole("menuitemradio")).toHaveText(["French"]);
  expect(await boxOf(filterOf(sheet))).toEqual(before);
  await filterOf(sheet).fill("zzz");
  await expect(sheet.getByRole("menuitemradio")).toHaveCount(0);
  await expect(sheet.getByRole("status")).toHaveText(words["settings.noLanguageCalled"]({ text: "zzz" }));
  expect(await boxOf(filterOf(sheet))).toEqual(before);
  // With no row left, Tab still goes round what there is.
  await page.keyboard.press("Tab");
  await expect(closeOf(sheet)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(filterOf(sheet)).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(filterOf(sheet)).toHaveValue("");
  await expect(rowOf(sheet, audioLanguage.inUse)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(openerOf(page, audioLanguage)).toBeFocused();
});

test("a press that starts or ends inside the sheet leaves it open, as when selecting text out past the field", async ({ page }) => {
  const sheet = await openSheet(page, audioLanguage);
  await filterOf(sheet).fill("fren");
  const field = await boxOf(filterOf(sheet));
  const inside = { x: phone.width / 2, y: (field.top + field.bottom) / 2 };
  const shade = { x: phone.width / 2, y: 20 };
  for (const [from, to] of [[inside, shade], [shade, inside]] as const) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await expect(filterOf(sheet)).toHaveValue("fren");
    await expect(sheet).toBeVisible();
  }
  await page.mouse.click(shade.x, shade.y);
  await expect(sheet).toHaveCount(0);
});

test("with the on-screen keyboard up, the field, Close and some rows stay in view above it", async ({ page }) => {
  const sheet = await openSheet(page, audioLanguage);
  await filterOf(sheet).click();
  // A touch screen's keyboard shrinks the visual viewport alone; this one leaves the top 400 px showing.
  const keyboardTop = 400;
  await page.evaluate((top) => {
    const view = window.visualViewport;
    if (!view) throw new Error("no visual viewport");
    Object.defineProperty(view, "height", { configurable: true, value: top });
    view.dispatchEvent(new Event("resize"));
  }, keyboardTop);
  await expect.poll(async () => (await boxOf(sheet)).bottom).toBeLessThanOrEqual(keyboardTop);
  for (const part of [closeOf(sheet), filterOf(sheet), sheet.getByRole("menuitemradio").nth(1)]) {
    const box = await boxOf(part);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(keyboardTop);
    expect(await pressable(part)).toBe(true);
  }
  // The last language still scrolls into reach above the keyboard.
  const last = sheet.getByRole("menuitemradio").last();
  await last.scrollIntoViewIfNeeded();
  expect(await pressable(last)).toBe(true);
  expect((await boxOf(last)).bottom).toBeLessThanOrEqual(keyboardTop);
});

test("a long list scrolls inside the sheet under Off, and the page beneath stays still", async ({ page }) => {
  const sheet = await openSheet(page, subtitles);
  const place = await page.evaluate(() => window.scrollY);
  const list = await boxOf(sheet);
  await page.mouse.move(phone.width / 2, (list.top + list.bottom) / 2);
  await page.mouse.wheel(0, 5000);
  const last = sheet.getByRole("menuitemradio").last();
  await expect.poll(() => pressable(last)).toBe(true);
  expect(await pressable(rowOf(sheet, off))).toBe(true);
  expect(await pressable(closeOf(sheet))).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(place);
});

for (const menu of [subtitles, audioLanguage]) {
  test(`a long ${menu.name} sheet opens with a row running past its foot, and its last row scrolls clear of it`, async ({ page }) => {
    for (const height of [844, 800, 740, 667]) {
      await page.setViewportSize({ width: phone.width, height });
      const sheet = await openSheet(page, menu);
      const places = await Promise.all((await sheet.getByRole("menuitemradio").all()).map(boxOf));
      const running = places.find((place) => place.top < height && place.bottom > height);
      if (!running) throw new Error(`no row runs past the foot at ${height}`);
      expect((height - running.top) / running.height).toBeGreaterThan(0.5);
      await page.keyboard.press("End");
      const last = sheet.getByRole("menuitemradio").last();
      await expect(last).toBeFocused();
      await sheet.getByRole("menu").locator("ul").last().evaluate((list) => list.scrollTo({ top: list.scrollHeight, behavior: "instant" }));
      expect((await boxOf(last)).bottom).toBeLessThan(height);
      expect(await pressable(last)).toBe(true);
      await escape(page, menu);
      await expect(sheet).toHaveCount(0);
    }
  });
}

test("a sheet is marked as having more below only while part of a row is past its foot", async ({ page }) => {
  const sheet = await openSheet(page, subtitles);
  const list = sheet.getByRole("menu").locator("ul").last();
  const last = sheet.getByRole("menuitemradio").last();
  // Scrolls the list until its last row stands this far past the sheet's foot.
  const standPast = async (distance: number) => {
    const past = (await boxOf(last)).bottom - phone.height;
    await list.evaluate((element, top) => element.scrollBy({ top, behavior: "instant" }), past - distance);
  };
  const marked = sheet.locator("[data-more-below]");
  await expect(marked).toHaveCount(1);
  await standPast(-2);
  await expect(marked).toHaveCount(0);
  await standPast(10);
  await expect(marked).toHaveCount(1);
});

for (const size of [{ width: 320, height: 256 }, { width: 599, height: 300 }]) {
  test(`in a ${size.width} by ${size.height} window the keyboard still brings every row into view`, async ({ page }) => {
    await page.setViewportSize(size);
    const sheet = await openSheet(page, subtitles);
    const rows = sheet.getByRole("menuitemradio");
    const count = await rows.count();
    for (let index = 0; index < count; index += 1) {
      await expect(rows.nth(index)).toBeFocused();
      await expect(rows.nth(index)).toBeInViewport({ ratio: 0.99 });
      expect(await pressable(rows.nth(index))).toBe(true);
      await page.keyboard.press("ArrowDown");
    }
    await page.keyboard.press("Tab");
    await expect(closeOf(sheet)).toBeInViewport({ ratio: 0.99 });
  });
}

test("More steps from Version to its versions in one sheet, and Escape steps back before it closes", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  const more = moreButton(page);
  await more.click();
  // Named after the title, then after the list one of its rows opened.
  const sheet = page.getByRole("dialog");
  await expect(sheet).toHaveAccessibleName("12 Rooms");
  const first = moreRow(page, "Mark as watched");
  const version = moreRow(page, "Version 4K");
  await expect(first).toBeFocused();
  await version.press("Enter");
  await expect(sheet).toHaveAccessibleName("Version");
  await expect(rowOf(sheet, "4K")).toBeFocused();
  await expect(rowOf(sheet, "4K")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(version).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(more).toBeFocused();
  for (const dismiss of [() => closeOf(sheet).click(), () => page.mouse.click(phone.width / 2, 20)]) {
    await more.click();
    await expect(first).toBeFocused();
    await dismiss();
    await expect(sheet).toHaveCount(0);
    await expect(more).toBeFocused();
  }
  await more.click();
  await version.click();
  await rowOf(sheet, "1080p").click();
  await expect(sheet).toHaveCount(0);
  await expect(more).toBeFocused();
  await more.click();
  await expect(moreRow(page, "Version 1080p")).toBeVisible();
});

test("a window widened and narrowed again keeps the menu open, with its filter and the focus where they were", async ({ page }) => {
  const sheet = await openSheet(page, audioLanguage);
  await filterOf(sheet).fill("an");
  await filterOf(sheet).press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const row = sheet.getByRole("menuitemradio").nth(1);
  const language = await row.innerText();
  await expect(row).toBeFocused();
  for (const width of [800, phone.width]) {
    await page.setViewportSize({ width, height: phone.height });
    await expect(closeOf(page.getByRole("dialog"))).toHaveCount(width < 600 ? 1 : 0);
    await expect(filterOf(page.getByRole("dialog"))).toHaveValue("an");
    await expect(rowOf(page.getByRole("dialog"), language)).toBeFocused();
  }
  await filterOf(sheet).focus();
  await page.setViewportSize({ width: 800, height: phone.height });
  await expect(closeOf(page.getByRole("dialog"))).toHaveCount(0);
  await expect(filterOf(page.getByRole("dialog"))).toBeFocused();
});

test("at 600 px wide a menu is still the small one by its button, with no sheet", async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 844 });
  await openPage(page, subtitles);
  await openMenu(page, subtitles);
  await expect(page.getByRole("menu", { name: subtitles.name }).getByRole("menuitemradio", { name: off })).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await escape(page, subtitles);
  await expect(openerOf(page, subtitles)).toBeFocused();
});

for (const menu of [subtitles, audioLanguage]) {
  test(`at 320 px wide the open ${menu.name} sheet fits, with no serious accessibility finding`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const sheet = await openSheet(page, menu);
    expect(await sheet.evaluate((element) => [element, ...element.querySelectorAll("*")].every((part) => part.scrollWidth <= part.clientWidth + 1 || getComputedStyle(part).overflowX === "visible"))).toBe(true);
    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
    expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
  });
}
