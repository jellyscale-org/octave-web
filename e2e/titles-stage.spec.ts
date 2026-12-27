import { expect, test, type Page } from "@playwright/test";
import { brightBelow, faintWords, scrimRests } from "./paintedWords.ts";
import { black, png, showWide, white } from "./pictures.ts";
import { appAddress, emptyBrowser } from "./servers.ts";

// A wide picture's stage: its scrim no stronger than the pixels under the words need.
test.use({ viewport: { width: 1440, height: 900 } });

// The read limit, after which a picture that can't be read has settled for good.
const settled = 2500;

function scrimStrength(page: Page): Promise<number> {
  return page.locator(".title-card__scrim").evaluate((scrim) => Number(getComputedStyle(scrim).opacity));
}

async function openOver(page: Page, picture: Buffer) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Leave first, so a second picture loads a fresh page rather than only changing the address's hash.
  await page.goto("about:blank");
  await page.unrouteAll();
  await showWide(page, "b-glasshouse", picture);
  await page.goto(`${appAddress}#/title/glasshouse`);
  await expect(page.getByRole("heading", { level: 1, name: "Glasshouse" })).toBeVisible();
}

// Over a picture white throughout, every word on the stage as drawn, against what lies behind it (the scrim over
// white, and a control's own see-through fill), and the focus ring: those under 4.5:1 and 3:1.
function belowContrast(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const resolve = (color: string): number[] => {
      if (!canvas) return [0, 0, 0, 0];
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      const [red = 0, green = 0, blue = 0, alpha = 0] = canvas.getImageData(0, 0, 1, 1).data;
      return [red, green, blue, alpha / 255];
    };
    const over = (top: number[], under: number[], share: number) => [0, 1, 2].map((at) => share * (top[at] ?? 0) + (1 - share) * (under[at] ?? 0));
    const linear = (value: number) => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
    const luminance = (color: number[]) => 0.2126 * linear(color[0] ?? 0) + 0.7152 * linear(color[1] ?? 0) + 0.0722 * linear(color[2] ?? 0);
    const ratio = (first: number[], second: number[]) => {
      const [light, dark] = [luminance(first), luminance(second)].sort((one, other) => other - one);
      return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
    };
    const scrim = document.querySelector(".title-card__scrim");
    const body = document.querySelector(".title-card__body");
    if (!scrim || !body) return ["no stage"];
    const behind = over(resolve(getComputedStyle(scrim).backgroundColor), [255, 255, 255], Number(getComputedStyle(scrim).opacity));
    const found: string[] = [];
    const ring = resolve(getComputedStyle(document.documentElement).getPropertyValue("--sys-color-focus-ring"));
    if (ratio(ring, behind) < 3) found.push(`the focus ring at ${ratio(ring, behind).toFixed(2)}:1`);
    for (const element of body.querySelectorAll<HTMLElement>("*")) {
      const words = [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "");
      if (!words || element.closest(".visually-hidden") || element.getBoundingClientRect().width === 0) continue;
      let ground = behind;
      for (let node: HTMLElement | null = element; node && node !== body; node = node.parentElement) {
        const fill = resolve(getComputedStyle(node).backgroundColor);
        if ((fill[3] ?? 0) === 0) continue;
        ground = over(fill, behind, fill[3] ?? 0);
        break;
      }
      const seen = ratio(resolve(getComputedStyle(element).color), ground);
      if (seen < 4.5) found.push(`"${element.textContent?.trim()}" at ${seen.toFixed(2)}:1`);
    }
    return found;
  });
}

test("over a black picture the scrim rests at its floor", async ({ page }) => {
  await openOver(page, black);
  await expect.poll(() => scrimStrength(page)).toBe(0.4);
});

// Glasshouse takes its color from its wide picture: white is neutral, and white with a blue block in the top corner,
// far from the words, gives it a blue ground, with secondary words in that hue's own gray.
const whiteWithBlue = png(1280, 720, (column, row) => (column > 800 && row < 360 ? [40, 80, 200] : [255, 255, 255]));

for (const { picture, kind, hued } of [{ picture: white, kind: "neutral", hued: false }, { picture: whiteWithBlue, kind: "blue", hued: true }]) {
  test(`over white, every word on a ${kind} title's stage keeps 4.5:1 and the focus ring 3:1, short of the safe scrim`, async ({ page }) => {
    await openOver(page, picture);
    if (hued) await expect(page.locator("html")).toHaveAttribute("data-title-color", /^\d+$/);
    else await expect(page.locator("html")).not.toHaveAttribute("data-title-color");
    await expect.poll(() => scrimStrength(page)).toBeLessThan(0.94);
    await expect.poll(() => belowContrast(page)).toEqual([]);
  });
}

for (const size of [{ width: 1440, height: 900 }, { width: 1024, height: 600 }]) {
  test(`in a ${size.width} by ${size.height} window every word keeps 4.5:1 over a picture bright only at its foot`, async ({ page }) => {
    await page.setViewportSize(size);
    await openOver(page, brightBelow(480));
    await scrimRests(page);
    await expect(page.locator(".title-card__description")).toBeInViewport({ ratio: 1 });
    expect(await faintWords(page, ".title-card")).toEqual([]);
  });
}

test("a picture whose pixels can't be read keeps the safe scrim", async ({ page }) => {
  await page.addInitScript(() => {
    OffscreenCanvasRenderingContext2D.prototype.getImageData = () => {
      throw new DOMException("The canvas has been tainted by cross-origin data.", "SecurityError");
    };
  });
  await openOver(page, black);
  await page.waitForTimeout(settled);
  expect(await scrimStrength(page)).toBe(0.94);
});

test("with more contrast asked for, the scrim keeps the safe strength over any picture", async ({ page }) => {
  await page.emulateMedia({ contrast: "more" });
  await openOver(page, black);
  await page.waitForTimeout(settled);
  expect(await scrimStrength(page)).toBe(0.94);
});

// The scrim's strength in the frame that first draws the page at `size`: read a frame later, once it has painted.
async function strengthAfterResize(page: Page, size: { width: number; height: number }): Promise<number> {
  await page.setViewportSize(size);
  return page.evaluate(() => new Promise<number>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const scrim = document.querySelector(".title-card__scrim");
      resolve(scrim ? Number(getComputedStyle(scrim).opacity) : Number.NaN);
    }));
  }));
}

test("words a resize moves onto a brighter part raise the scrim in the same frame, and it lowers only once the size holds still", async ({ page }) => {
  // White above, black below: in a tall window the words sit on the black; a shorter one lifts them into the white.
  await page.setViewportSize({ width: 2560, height: 1440 });
  await openOver(page, png(1280, 720, (_, row) => (row < 300 ? [255, 255, 255] : [0, 0, 0])));
  await expect.poll(() => scrimStrength(page)).toBe(0.4);

  const raised = await strengthAfterResize(page, { width: 2560, height: 1000 });
  expect(raised).toBeGreaterThan(0.5);

  // A dwell long enough that the frame after the resize is read well inside it.
  await page.evaluate(() => document.documentElement.style.setProperty("--sys-motion-duration-dwell", "1s"));
  expect(await strengthAfterResize(page, { width: 2560, height: 1440 })).toBe(raised);
  await expect.poll(() => scrimStrength(page)).toBe(0.4);
});

// Black, with a one-pixel white line every sixth row: detail that reading too coarsely averages away.
const fineLines = png(1920, 1080, (_, row) => (row % 6 === 0 ? [255, 255, 255] : [0, 0, 0]));

test("a picture drawn finer than its screen alone would suggest is read as finely as it is drawn", async ({ browser }) => {
  const strengthOn = async (screen: { width: number; height: number }) => {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, screen, storageState: emptyBrowser });
    const page = await context.newPage();
    await openOver(page, fineLines);
    await expect.poll(() => scrimStrength(page)).toBeLessThan(0.94);
    const found = await scrimStrength(page);
    await context.close();
    return found;
  };
  // On a screen a third the picture's size, a picture covering the whole screen would be drawn at a third of its
  // pixels; this stage draws it at three quarters, as a picture covering a 1440 by 810 screen would be.
  expect(await strengthOn({ width: 640, height: 360 })).toBe(await strengthOn({ width: 1440, height: 810 }));
});
