import { createHash } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { white } from "./pictures.ts";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// The phone title page at its hardest: a three-line title, a cut label, four genres, a long description and three
// choices, over a picture white throughout, in the small windows a phone has.
test.use({ storageState: emptyBrowser, hasTouch: true });

const servedWide = `/api/stream/v1/pictures/film-1/poster/${createHash("sha256").update("birch").digest("base64url")}`;
const name = "The Lighthouse at the End of Every Winter";
const description = "A keeper returns to a coast lashed by storms, where the lamp has been dark for a year and the village will not say why. She finds the logbook torn and the boats pulled high up the shingle.";
const windows = [{ width: 390, height: 730 }, { width: 360, height: 640 }, { width: 390, height: 580 }, { width: 320, height: 568 }];

async function openHardest(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route(`**${servedWide}`, (route) => route.fulfill({ status: 200, contentType: "image/png", body: white }));
  await page.route("**/api/v1/titles/film-rooms", async (route) => {
    const body = await (await route.fetch()).json();
    await route.fulfill({ status: 200, json: { ...body, name, genres: ["Science Fiction", "Adventure", "Drama", "Mystery"], description, widePicture: { link: servedWide, width: 1280, height: 720, lettering: false } } });
  });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  await screenReady(page, name);
  const picture = page.locator(".title-card__picture");
  await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
}

// Whole in the window, and what a finger would meet at its middle is the control, not the tab bar over it.
async function expectUncovered(control: Locator) {
  await expect(control).toBeInViewport({ ratio: 1 });
  const box = await control.boundingBox();
  if (!box) throw new Error("the control is not drawn");
  const touches = await control.evaluate((element, point) => element.contains(document.elementFromPoint(point.x, point.y)), { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  expect(touches).toBe(true);
}

interface Reading {
  words: string;
  least: number;
  needs: number;
}

// The title's words with their own color taken away and the page drawn: the brightest thing behind each is the picture
// and the scrim the page puts over it. Its contrast against the words' own color, the least over the words.
async function readContrast(page: Page): Promise<Reading[]> {
  const parts = await page.evaluate(() => {
    const found = [".title-card__name", ".title-card__label", ".title-card__facts", ".title-card__description"].flatMap((selector) => {
      const element = document.querySelector<HTMLElement>(selector);
      if (!element || element.getBoundingClientRect().width === 0) return [];
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return [{ words: selector, color: style.color, size: Number.parseFloat(style.fontSize), x: box.x, y: box.y, width: box.width, height: box.height, element }];
    });
    for (const part of found) part.element.style.setProperty("color", "transparent", "important");
    return found.map(({ words, color, size, x, y, width, height }) => ({ words, color, size, x, y, width, height }));
  });
  await page.evaluate(() => new Promise((settled) => requestAnimationFrame(() => requestAnimationFrame(settled))));
  const shot = await page.screenshot();
  return page.evaluate(async ({ bytes, parts: boxes }) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("no canvas");
    context.drawImage(bitmap, 0, 0);
    const scale = bitmap.width / window.innerWidth;
    const linear = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
    const luminance = (red: number, green: number, blue: number) => 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
    return boxes.map((box) => {
      const [red = 0, green = 0, blue = 0] = (box.color.match(/\d+(\.\d+)?/g) ?? []).map(Number);
      const text = luminance(red, green, blue);
      const left = Math.max(0, Math.floor(box.x * scale));
      const top = Math.max(0, Math.floor(box.y * scale));
      const width = Math.min(bitmap.width - left, Math.ceil(box.width * scale));
      const height = Math.min(bitmap.height - top, Math.ceil(box.height * scale));
      const data = context.getImageData(left, top, width, height).data;
      let brightest = 0;
      for (let at = 0; at < data.length; at += 4) brightest = Math.max(brightest, luminance(data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0));
      return { words: box.words, least: (Math.max(text, brightest) + 0.05) / (Math.min(text, brightest) + 0.05), needs: box.size >= 24 ? 3 : 4.5 };
    });
  }, { bytes: [...shot], parts });
}

for (const size of windows) {
  test.describe(`in a ${size.width} by ${size.height} window`, () => {
    test.use({ viewport: size });

    // Only Play is promised never to be under the tab bar. In the smallest window the check and More stand under Play and
    // push Subtitles beneath the bar, so it has to be reached by scrolling.
    const scrolledTo = size.width === 320 ? "Subtitles" : undefined;
    const choicesShown = scrolledTo ? "Audio whole above the tab bar, with Subtitles reached by scrolling" : "every choice are whole and above the tab bar";

    test(`the title stands clear of Back, with Play, the check, More and ${choicesShown}`, async ({ page }) => {
      await openHardest(page);
      const back = await page.getByRole("link", { name: "Back to Films", exact: true }).boundingBox();
      const title = await page.getByRole("heading", { level: 1, name }).boundingBox();
      if (!back || !title) throw new Error("Back or the title is not drawn");
      expect(title.y).toBeGreaterThanOrEqual(back.y + back.height);

      await expectUncovered(page.getByRole("button", { name: /, Play/ }));
      await expectUncovered(page.getByRole("button", { name: "Mark as watched", exact: true }));
      // More is a round button of 56.
      const more = page.getByRole("button", { name: "More", exact: true });
      await expectUncovered(more);
      const moreBox = await more.boundingBox();
      expect([moreBox?.width, moreBox?.height]).toEqual([56, 56]);
      const choices = page.locator(".card-choices button");
      expect(await choices.count()).toBeGreaterThanOrEqual(2);
      // The one scrolled to comes last, so the others are judged with the page at its top.
      for (const choice of await choices.all()) {
        if (scrolledTo && (await choice.innerText()).startsWith(scrolledTo)) await choice.evaluate((element) => element.scrollIntoView({ block: "center" }));
        await expectUncovered(choice);
      }
    });

    test("over a white picture, the title and its words keep their contrast", async ({ page }) => {
      await openHardest(page);
      // The scrim rests at its safe strength until the picture has been read, then no stronger than the picture needs.
      await expect.poll(() => page.locator(".title-card__scrim").evaluate((scrim) => Number(getComputedStyle(scrim).opacity))).toBeLessThan(0.94);
      const readings = await readContrast(page);
      expect(readings.length).toBeGreaterThanOrEqual(3);
      for (const reading of readings) expect(reading.least, reading.words).toBeGreaterThanOrEqual(reading.needs);
    });
  });
}
