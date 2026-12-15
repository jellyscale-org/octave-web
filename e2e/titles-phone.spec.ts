import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress, goesStraightToRobin } from "./servers.ts";

const film = `${appAddress}#/title/the-long-quiet`;
const show = `${appAddress}#/title/saltmarsh-radio`;

function phone(browser: Browser, browserName: string, width: number): Promise<BrowserContext> {
  return browser.newContext({ viewport: { width, height: 780 }, deviceScaleFactor: 3, hasTouch: true, isMobile: browserName === "chromium", storageState: goesStraightToRobin });
}

// What a viewer would see go wrong: the page scrolling sideways, a part reaching outside the window or its episode card, or words cut off.
function findProblems(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    const tolerance = 1;
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > width) found.push("the page scrolls sideways");
    for (const part of document.querySelectorAll<HTMLElement>("main *")) {
      const box = part.getBoundingClientRect();
      // The picture is decoration, hidden from a reader and clipped by its box: it may bleed past the edge.
      if (box.width === 0 || part.closest(".visually-hidden") || part.closest("[aria-hidden='true']")) continue;
      if (box.left < -tolerance || box.right > width + tolerance) found.push(`${part.className || part.tagName} reaches outside the window`);
    }
    for (const row of document.querySelectorAll<HTMLElement>(".episode-card, .episode-row")) {
      const outer = row.getBoundingClientRect();
      for (const part of row.querySelectorAll<HTMLElement>("*")) {
        const box = part.getBoundingClientRect();
        if (box.width === 0 || part.closest(".visually-hidden")) continue;
        const outside = box.left < outer.left - tolerance || box.right > outer.right + tolerance || box.top < outer.top - tolerance || box.bottom > outer.bottom + tolerance;
        if (outside) found.push(`${part.className || part.tagName} reaches outside its episode card`);
      }
    }
    // Only words in a box that clips them can be cut.
    for (const words of document.querySelectorAll<HTMLElement>("main *")) {
      if (getComputedStyle(words).overflowY === "visible" || !words.textContent || words.closest(".visually-hidden")) continue;
      if (words.scrollHeight > words.clientHeight + tolerance) found.push(`${words.className || words.tagName} is cut`);
    }
    return found;
  });
}

for (const width of [320, 360, 390]) {
  for (const address of [film, show]) {
    test(`on a ${width} px phone, ${new URL(address).hash} keeps every word whole and inside its row`, async ({ browser, browserName }) => {
      const context = await phone(browser, browserName, width);
      const page = await context.newPage();
      await page.goto(address);
      await screenReady(page);
      expect(await findProblems(page)).toEqual([]);
      await context.close();
    });
  }
}

test("on a phone, Play and every choice are 44 px touch targets, reached in order from the title", async ({ browser, browserName }) => {
  const context = await phone(browser, browserName, 390);
  const page = await context.newPage();
  await page.goto(film);
  await screenReady(page);
  await page.getByRole("heading", { level: 1, name: "The Long Quiet" }).focus();
  for (const name of [/^The Long Quiet, Play/, "Audio Spanish 5.1", "Subtitles English"]) {
    await page.keyboard.press("Tab");
    const control = page.getByRole("button", { name, exact: typeof name === "string" });
    await expect(control).toBeFocused();
    await expect(control).toBeInViewport({ ratio: 1 });
    const box = await control.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  }
  await context.close();
});

for (const size of [{ width: 390, height: 844 }, { width: 375, height: 667 }]) {
  test(`on a ${size.width} by ${size.height} phone, Play is on the first screen under the longest description`, async ({ browser, browserName }) => {
    const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: browserName === "chromium", storageState: goesStraightToRobin });
    const page = await context.newPage();
    await page.goto(`${appAddress}#/title/paper-lanterns`);
    await screenReady(page);
    await expect(page.getByRole("button", { name: /^Paper Lanterns, Play/ })).toBeInViewport({ ratio: 1 });
    await context.close();
  });
}

test("on touch, season tabs are 48 px targets", async ({ browser, browserName }) => {
  const context = await phone(browser, browserName, 390);
  const page = await context.newPage();
  await page.goto(show);
  await screenReady(page);
  const heights = await page.getByRole("tab").evaluateAll((tabs) => tabs.map((tab) => tab.getBoundingClientRect().height));
  expect(heights.every((height) => height >= 48)).toBe(true);
  await context.close();
});
