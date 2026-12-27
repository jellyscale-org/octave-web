import { createHash } from "node:crypto";
import { expect, type Locator, type Page, type Route } from "@playwright/test";
import { screenReady, wordsInFont } from "./ready.ts";
import { fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A phone held sideways: the least room its browser leaves under its own bars, and a whole phone's window.
export const sidewaysPhones = [{ width: 782, height: 269 }, { width: 844, height: 390 }];

export const twoLineName = "The Lighthouse at the End of Every Long and Bitter Northern Winter";

const wideAddress = `/api/stream/v1/pictures/film-1/poster/${createHash("sha256").update("birch").digest("base64url")}`;
export const widePicture = { link: wideAddress, width: 1280, height: 720, lettering: false };

// The fake's answer for one title, with some of its facts changed.
export async function changeTitle(page: Page, id: string, changes: Record<string, unknown>) {
  await page.route(`**/api/v1/titles/${id}`, async (route: Route) => {
    const body = await (await route.fetch()).json();
    await route.fulfill({ status: 200, json: { ...body, ...changes } });
  });
}

export async function openTitle(page: Page, id: string, name: string) {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${id}`);
  await screenReady(page, name);
  await wordsInFont(page);
}

// A browser set to another text size, as its own setting does it: every size in rem follows.
export async function setTextSize(page: Page, percent: number) {
  await page.evaluate((size) => {
    document.documentElement.style.fontSize = `${size}%`;
  }, percent);
  await wordsInFont(page);
}

export const doubleText = (page: Page) => setTextSize(page, 200);

async function boxOf(part: Locator) {
  const box = await part.boundingBox();
  if (!box) throw new Error("a part of the stage is not drawn");
  return box;
}

export async function footOf(part: Locator): Promise<number> {
  const box = await boxOf(part);
  return box.y + box.height;
}

// How far under the top bar the stage's first words start, the rating's own shape included.
export async function wordsBelowBar(page: Page): Promise<number> {
  const bar = await boxOf(page.getByRole("banner"));
  const tops = await page.locator(".title-card__intro *").evaluateAll((parts) => parts.map((part) => part.getBoundingClientRect().top));
  return Math.min(...tops) - (bar.y + bar.height);
}

export async function lineCount(title: Locator): Promise<number> {
  return title.evaluate((element) => Math.round(element.clientHeight / Number.parseFloat(getComputedStyle(element).lineHeight)));
}

export async function expectNoSidewaysScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

// With the page at its top: the words clear of the bar, and the title and Play whole in the window.
export async function expectOnFirstScreen(page: Page, title: Locator, play: Locator) {
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  expect(await wordsBelowBar(page)).toBeGreaterThanOrEqual(8);
  await expect(title).toBeInViewport({ ratio: 1 });
  await expect(play).toBeInViewport({ ratio: 1 });
  await expectNoSidewaysScroll(page);
}

// The poster beside the words, whole between the bar and the window's foot, inside the page's margin, and clear of the
// words and of what follows the stage.
export async function expectPosterWhole(page: Page) {
  const bar = await boxOf(page.getByRole("banner"));
  const poster = await boxOf(page.locator(".title-card__poster .picture"));
  const words = await boxOf(page.locator(".title-card__body"));
  const stage = await boxOf(page.locator(".title-card"));
  const window = page.viewportSize() ?? { width: 0, height: 0 };
  expect(poster.y - (bar.y + bar.height)).toBeGreaterThanOrEqual(8);
  expect(window.height - (poster.y + poster.height)).toBeGreaterThanOrEqual(8);
  expect(stage.y + stage.height - (poster.y + poster.height)).toBeGreaterThanOrEqual(8);
  expect(window.width - (poster.x + poster.width)).toBeGreaterThanOrEqual(16);
  expect(poster.x - (words.x + words.width)).toBeGreaterThanOrEqual(16);
  expect(poster.width / poster.height).toBeCloseTo(2 / 3, 1);
}
