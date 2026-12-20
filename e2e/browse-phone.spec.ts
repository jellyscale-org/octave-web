import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress, emptyBrowser } from "./servers.ts";

const widths = [320, 360, 390];
const longTitle = "The Extraordinarily Long Road Home from the Lighthouse at the Very End of Winter";
const longMeta = "Season 12, episode 104, the one where everything happens";
const longTime = "11 h 59 min left, ends at 11:59 PM";

// The longest words a grid card can carry.
async function lengthenWords(page: Page) {
  await page.evaluate(({ title, meta, time }) => {
    const write = (selector: string, text: string) => {
      for (const element of document.querySelectorAll(`[role=grid] ${selector}`)) element.textContent = text;
    };
    write(".poster-card__title", title);
    write(".poster-card__meta", meta);
    write(".place__time", time);
  }, { title: longTitle, meta: longMeta, time: longTime });
}

// What a viewer would see go wrong: a card's words reaching past its card or into the row below, or cards over each other.
function findCollisions(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    const tolerance = 1;
    const rows = Array.from(document.querySelectorAll<HTMLElement>("[role=grid] [role=row]"));
    rows.forEach((row, rowIndex) => {
      const below = rows[rowIndex + 1]?.getBoundingClientRect().top ?? Infinity;
      const cells = Array.from(row.querySelectorAll<HTMLElement>("[role=gridcell]"));
      cells.forEach((cell, index) => {
        const card = cell.getBoundingClientRect();
        for (const part of cell.querySelectorAll<HTMLElement>("*")) {
          // What shows: the part's box, cut by any ancestor inside the card that clips its overflow.
          const box = { ...part.getBoundingClientRect().toJSON() };
          for (let parent = part.parentElement; parent && parent !== cell; parent = parent.parentElement) {
            if (getComputedStyle(parent).overflow === "visible") continue;
            const clip = parent.getBoundingClientRect();
            box.left = Math.max(box.left, clip.left);
            box.right = Math.min(box.right, clip.right);
            box.bottom = Math.min(box.bottom, clip.bottom);
          }
          if (box.right - box.left <= 0 || box.height === 0) continue;
          if (box.left < card.left - tolerance || box.right > card.right + tolerance) found.push(`row ${rowIndex} card ${index}: ${part.className || part.tagName} reaches outside its card`);
          if (box.bottom > below + tolerance) found.push(`row ${rowIndex} card ${index}: ${part.className || part.tagName} reaches into the next row`);
        }
        const next = cells[index + 1]?.getBoundingClientRect();
        if (next && next.left < card.right - tolerance) found.push(`row ${rowIndex} card ${index} overlaps the next`);
      });
    });
    return found;
  });
}

test("on a 390 px phone, the sort pill focused by keyboard shows its whole focus ring inside the window", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${appAddress}#/films`);
  await screenReady(page, "Films");
  const pill = page.getByRole("button", { name: /^Sort: / });
  // The pill comes last, after the grid and the letters, as it does on screen.
  await page.getByRole("grid", { name: "Films" }).getByRole("link").first().focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(pill).toBeFocused();

  const room = await pill.evaluate((element) => {
    const style = getComputedStyle(element);
    const ring = style.outlineStyle === "none" ? 0 : Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
    const box = element.getBoundingClientRect();
    return { ring, right: window.innerWidth - (box.right + ring), below: window.innerHeight - (box.bottom + ring) };
  });
  expect(room.ring).toBeGreaterThan(0);
  expect(room.right).toBeGreaterThanOrEqual(0);
  expect(room.below).toBeGreaterThanOrEqual(0);
});

test("on a 390 px phone, the sort pill floats over the strip the tab bar floats in, with nothing of it veiled", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${appAddress}#/films`);
  await screenReady(page, "Films");
  const pill = page.getByRole("button", { name: /^Sort: / });
  await expect(pill).toBeVisible();
  // Over the page's bare ground, the pill drawn with the tab bar and its strip and without them must be the same.
  await page.evaluate(() => {
    for (const part of document.querySelectorAll<HTMLElement>("main > *")) part.style.setProperty("visibility", "hidden");
    document.querySelector<HTMLElement>(".browse__pill")?.style.setProperty("visibility", "visible");
  });
  const box = await pill.boundingBox();
  if (!box) throw new Error("the pill is not drawn");
  const clip = { x: Math.floor(box.x) - 4, y: Math.floor(box.y) - 4, width: Math.ceil(box.width) + 8, height: Math.ceil(box.height) + 8 };
  const withStrip = await page.screenshot({ clip });
  await page.evaluate(() => document.querySelector<HTMLElement>(".header")?.style.setProperty("visibility", "hidden"));
  const without = await page.screenshot({ clip });
  // Blur and blending may differ by a shade; a veil over the pill's foot differs by far more.
  const mostDifferent = await page.evaluate(async ({ first, second }) => {
    const read = async (bytes: number[]) => {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("no canvas");
      context.drawImage(bitmap, 0, 0);
      return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    };
    const [before, after] = [await read(first), await read(second)];
    return before.reduce((most, value, at) => Math.max(most, Math.abs(value - (after[at] ?? 0))), 0);
  }, { first: [...withStrip], second: [...without] });
  expect(mostDifferent).toBeLessThanOrEqual(4);
});

for (const width of widths) {
  test(`on a ${width} px phone, every grid card keeps long words inside it`, async ({ browser, browserName }) => {
    const context = await browser.newContext({
      viewport: { width, height: 780 },
      hasTouch: true,
      isMobile: browserName === "chromium",
      locale: "en-GB",
      timezoneId: "UTC",
      storageState: emptyBrowser,
    });
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date("2026-12-01T21:10:00Z"));
    // Finish by on: the longest captions, a place line with when it ends.
    await page.goto(`${appAddress}#/films?finish=00:00`);
    await screenReady(page, "Films");
    await lengthenWords(page);
    expect(await findCollisions(page)).toEqual([]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await context.close();
  });
}

// A title too long for its card takes two lines, and the second line is drawn inside the card rather than cut.
for (const width of [320, 390]) {
  test(`at ${width} px, a long card title shows its second line inside its card`, async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width, height: 780 },
      hasTouch: true,
      locale: "en-GB",
      timezoneId: "UTC",
      storageState: emptyBrowser,
    });
    const page = await context.newPage();
    await page.goto(`${appAddress}#/shows`);
    await screenReady(page, "Shows");
    const card = page.getByRole("link", { name: /^The Cartographer’s Daughter/ });
    await expect(card).toBeVisible();
    const secondLine = await card.evaluate((element) => {
      const cardBox = element.getBoundingClientRect();
      const title = element.querySelector<HTMLElement>(".poster-card__title");
      if (!title) throw new Error("the card has no title");
      const line = Number.parseFloat(getComputedStyle(title).lineHeight);
      const box = title.getBoundingClientRect();
      return {
        lines: Math.round(box.height / line),
        insideCard: box.bottom <= cardBox.bottom + 1,
      };
    });
    expect(secondLine.lines).toBeGreaterThanOrEqual(2);
    expect(secondLine.insideCard).toBe(true);
    await context.close();
  });
}
