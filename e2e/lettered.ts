import { expect, type Locator, type Page } from "@playwright/test";
import { png, white } from "./pictures.ts";
import { widePicture } from "./sideways.ts";

// A wide picture whose own art already shows the title.
export const letteredPicture = { ...widePicture, lettering: true };

// Bright lettering low on the leading side, where the words stand; dark elsewhere.
export const brightLowLeft = png(1280, 720, (column, row) => (column < 800 && row > 260 ? [255, 255, 255] : [12, 14, 20]));

// The title as printed for the eye while the picture that shows it isn't there. Its heading is another element.
export const printedTitle = (page: Page) => page.locator(".title-card__printed");

// The picture is in and shows the title, and nothing prints it a second time.
export async function expectArtInstead(page: Page) {
  const picture = page.locator(".title-card__picture, .stacked__place .picture__image");
  await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  await expect(printedTitle(page)).toHaveCount(1);
  await expect(printedTitle(page)).toBeHidden();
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

// Every word in `root` under 4.5:1 against the brightest pixel painted behind it.
export async function faintWords(page: Page, root: string): Promise<string[]> {
  const words = await page.locator(root).evaluate((stage) => {
    const found: { text: string; color: string; box: { x: number; y: number; width: number; height: number } }[] = [];
    for (const element of stage.querySelectorAll<HTMLElement>("*")) {
      const text = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent ?? "").join("").trim();
      // The words' own box, inside any border and padding.
      const range = document.createRange();
      range.selectNodeContents(element);
      const box = range.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (text === "" || box.width <= 2 || style.visibility === "hidden" || element.closest(".visually-hidden")) continue;
      if (box.top < 0 || box.bottom > window.innerHeight) continue;
      // Words cut at the end of their line paint only inside their element.
      const width = Math.min(box.width, element.getBoundingClientRect().width);
      found.push({ text, color: style.color, box: { x: box.x, y: box.y, width, height: box.height } });
      element.style.transition = "none";
      element.style.color = "transparent";
    }
    return found;
  });
  const shot = (await page.screenshot({ animations: "disabled" })).toString("base64");
  return page.evaluate(async ({ shot: encoded, words: measured }) => {
    const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d", { willReadFrequently: true });
    if (!canvas) return ["the screen could not be read"];
    canvas.drawImage(bitmap, 0, 0);
    const linear = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
    const luminance = (red: number, green: number, blue: number) => 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
    const brightestIn = (pixels: Uint8ClampedArray) => {
      let brightest = 0;
      for (let at = 0; at < pixels.length; at += 4) brightest = Math.max(brightest, luminance(pixels[at] ?? 0, pixels[at + 1] ?? 0, pixels[at + 2] ?? 0));
      return brightest;
    };
    const behind = measured.map(({ box }) => brightestIn(canvas.getImageData(Math.floor(box.x), Math.floor(box.y), Math.ceil(box.width), Math.ceil(box.height)).data));
    return measured.flatMap(({ text, color }, index) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0] = canvas.getImageData(0, 0, 1, 1).data;
      const ratio = (luminance(red, green, blue) + 0.05) / ((behind[index] ?? 1) + 0.05);
      return ratio < 4.5 ? [`"${text}" at ${ratio.toFixed(2)}:1`] : [];
    });
  }, { shot, words });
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
