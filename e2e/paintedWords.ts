import type { Page } from "@playwright/test";
import { png } from "./pictures.ts";

// A picture white from `top` down, near its faded foot, where a wide stage's last words stand; black above.
export const brightBelow = (top: number) => png(1280, 720, (_, row) => (row > top ? [255, 255, 255] : [0, 0, 0]));

// The scrim has read its picture and holds one strength: longer unchanged than it waits after a change of size.
export async function scrimRests(page: Page) {
  await page.waitForFunction(() => {
    const shade = document.querySelector<HTMLElement>(".title-card__scrim");
    const now = shade ? getComputedStyle(shade).opacity : "";
    if (!shade || shade.style.opacity === "" || shade.dataset.seen !== now) {
      if (shade) shade.dataset.seen = now;
      if (shade) shade.dataset.since = String(performance.now());
      return false;
    }
    return performance.now() - Number(shade.dataset.since) > 600;
  });
}

// Something that must read over the picture: its color, its least contrast, and where it lies in the window.
interface Drawn { text: string; color: string; least: number; box: { x: number; y: number; width: number; height: number } }

// Every word in `root` under 4.5:1, and every round button's icon under 3:1, against the brightest pixel painted behind.
export async function faintWords(page: Page, root: string): Promise<string[]> {
  const words = await page.locator(root).evaluate((stage) => {
    const found: Drawn[] = [];
    const written: HTMLElement[] = [];
    for (const element of stage.querySelectorAll<HTMLElement>("*")) {
      const text = [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent ?? "").join("").trim();
      // The words' own box, inside any border and padding.
      const range = document.createRange();
      range.selectNodeContents(element);
      const box = range.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (text === "" || box.width <= 2 || style.visibility === "hidden" || element.closest(".visually-hidden")) continue;
      if (box.top < 0 || box.bottom > window.innerHeight) continue;
      // Words cut at the end of their line, or after their last line, paint only inside their element.
      const own = element.getBoundingClientRect();
      found.push({ text, color: style.color, least: 4.5, box: { x: box.x, y: box.y, width: Math.min(box.width, own.width), height: Math.min(box.height, own.height) } });
      written.push(element);
    }
    // Hidden only once all are read: words inside words take their color.
    for (const element of written) {
      element.style.transition = "none";
      element.style.color = "transparent";
    }
    for (const icon of stage.querySelectorAll<HTMLElement>(".icon-button .icon")) {
      const { x, y, width, height } = icon.getBoundingClientRect();
      if (y < 0 || y + height > window.innerHeight) continue;
      found.push({ text: "a button's icon", color: getComputedStyle(icon).backgroundColor, least: 3, box: { x, y, width, height } });
      icon.style.transition = "none";
      icon.style.backgroundColor = "transparent";
    }
    return found;
  });
  const faint = await tooFaint(page, words);
  // Drawn again: the app may measure them later. No fade back, which would be read as faint.
  await page.locator(root).evaluate(async (stage) => {
    const hidden = [...stage.querySelectorAll<HTMLElement>("*")].filter((element) => element.style.transition === "none");
    for (const property of ["color", "background-color"]) for (const element of hidden) element.style.removeProperty(property);
    await new Promise(requestAnimationFrame);
    for (const element of hidden) element.style.removeProperty("transition");
  });
  return faint;
}

// Every focus ring in `root`, wherever focus may go, under 3:1 against the brightest pixel painted where it is drawn.
export async function faintRings(page: Page, root: string): Promise<string[]> {
  const rings = await page.locator(root).evaluate((stage) => {
    const style = getComputedStyle(document.documentElement);
    const color = style.getPropertyValue("--sys-color-focus-ring");
    const [gap, wide] = ["--sys-focus-ring-offset", "--sys-focus-ring-width"].map((name) => Number.parseFloat(style.getPropertyValue(name)));
    if (!color || !gap || !wide) throw new Error("the focus ring has no color, gap or width");
    const reach = gap + wide;
    return [...stage.querySelectorAll<HTMLElement>("a[href], button")].flatMap((control): Drawn[] => {
      const { left, top, right, bottom, width, height } = control.getBoundingClientRect();
      const sides = [
        { x: left - reach, y: top - reach, width: width + 2 * reach, height: wide },
        { x: left - reach, y: bottom + gap, width: width + 2 * reach, height: wide },
        { x: left - reach, y: top - reach, width: wide, height: height + 2 * reach },
        { x: right + gap, y: top - reach, width: wide, height: height + 2 * reach },
      ];
      return sides.map((box) => ({ text: `the ring of ${control.getAttribute("aria-label") ?? control.textContent}`, color, least: 3, box }));
    });
  });
  if (rings.length === 0) throw new Error("no control to focus");
  return tooFaint(page, rings);
}

// Those of `drawn` under their least contrast, against the brightest pixel painted in their box.
async function tooFaint(page: Page, drawn: Drawn[]): Promise<string[]> {
  const shot = (await page.screenshot({ animations: "disabled" })).toString("base64");
  return page.evaluate(async ({ shot: encoded, drawn: measured }) => {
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
    return measured.flatMap(({ text, color, least }, index) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0] = canvas.getImageData(0, 0, 1, 1).data;
      const ratio = (luminance(red, green, blue) + 0.05) / ((behind[index] ?? 1) + 0.05);
      return ratio < least ? [`"${text}" at ${ratio.toFixed(2)}:1`] : [];
    });
  }, { shot, drawn });
}
