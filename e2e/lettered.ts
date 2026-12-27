import { expect, type Locator, type Page } from "@playwright/test";
import { png, white } from "./pictures.ts";
import { widePicture } from "./sideways.ts";

// A wide picture whose own art already shows the title.
export const letteredPicture = { ...widePicture, lettering: true };

// Bright lettering low on the leading side, where the words stand; dark elsewhere.
export const brightLowLeft = png(1280, 720, (column, row) => (column < 800 && row > 260 ? [255, 255, 255] : [12, 14, 20]));

// The title as printed for the eye while the picture that shows it isn't there. Its heading is another element.
export const printedTitle = (page: Page) => page.locator(".title-card__printed");

async function expectDrawn(picture: Locator) {
  await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
}

// The picture is in and shows the title, and nothing prints it a second time.
export async function expectArtInstead(page: Page) {
  await expectDrawn(page.locator(".title-card__picture"));
  await expect(printedTitle(page)).toHaveCount(1);
  await expect(printedTitle(page)).toBeHidden();
}

// The picture is in, on a stage that is an ordinary one: its heading is there to read, once, with the usual description.
export async function expectTitlePrinted(page: Page, heading: Locator) {
  await expectDrawn(page.locator(".title-card__picture, .stacked__place .picture__image"));
  await expect.poll(async () => (await heading.boundingBox())?.height ?? 0).toBeGreaterThan(20);
  await expect(printedTitle(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /of the description$/ })).toHaveCount(0);
}

export interface ArtRequests {
  arrive: () => void;
  asked: Promise<void>;
}

// Holds the wide picture until `arrive`, as a slow connection would.
export async function holdArt(page: Page, picture: Buffer = white): Promise<ArtRequests> {
  let arrive = () => {};
  let noteAsked = () => {};
  const held = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  const asked = new Promise<void>((resolve) => {
    noteAsked = resolve;
  });
  await page.route((address) => address.pathname === letteredPicture.link, async (route) => {
    noteAsked();
    await held;
    await route.fulfill({ body: picture, contentType: "image/png" });
  });
  return { arrive, asked };
}

export async function serveArt(page: Page, picture: Buffer) {
  await page.route((address) => address.pathname === letteredPicture.link, (route) => route.fulfill({ body: picture, contentType: "image/png" }));
}

// A refusal that no retry mends: the server has no such picture.
export async function failArt(page: Page) {
  await page.route((address) => address.pathname === letteredPicture.link, (route) => route.fulfill({
    status: 404,
    json: { reason: "picture-not-found", action: "none" },
  }));
}

// The contrast of one line of words as it is painted, its brightest pixel against its darkest: anything drawn over it
// counts, which its own color wouldn't tell.
export async function paintedContrast(line: Locator): Promise<number> {
  const shot = (await line.screenshot({ animations: "disabled" })).toString("base64");
  return line.page().evaluate(async (encoded) => {
    const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
    if (!canvas) return 0;
    canvas.drawImage(bitmap, 0, 0);
    const { data } = canvas.getImageData(0, 0, bitmap.width, bitmap.height);
    const linear = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
    // The least of each row of letters, so words fading out toward their foot are caught.
    const rows = Array.from({ length: bitmap.height }, (_, row) => {
      const lights: number[] = [];
      for (let at = row * bitmap.width * 4; at < (row + 1) * bitmap.width * 4; at += 4) {
        lights.push(0.2126 * linear(data[at] ?? 0) + 0.7152 * linear(data[at + 1] ?? 0) + 0.0722 * linear(data[at + 2] ?? 0));
      }
      return (Math.max(...lights) + 0.05) / (Math.min(...lights) + 0.05);
    });
    const middle = rows.slice(Math.round(rows.length * 0.4), Math.round(rows.length * 0.65));
    return Math.min(...middle);
  }, shot);
}
