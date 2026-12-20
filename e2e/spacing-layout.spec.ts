import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress, emptyBrowser, fakeServerAddress } from "./servers.ts";

// The narrowest phones.
const windows = [
  { name: "a 320 px phone", width: 320, height: 640 },
  { name: "a 390 px phone", width: 390, height: 844 },
];

const screens = [
  { name: "Home", path: "#/", storageState: emptyBrowser },
  { name: "Films", path: "#/films", storageState: emptyBrowser },
  { name: "a film", path: "#/title/the-long-quiet", storageState: emptyBrowser },
  { name: "a show", path: "#/title/saltmarsh-radio", storageState: emptyBrowser },
  { name: "Settings", path: "#/settings", storageState: emptyBrowser },
  // Signed out of a real server: the sample build is always signed in.
  { name: "Sign in", path: "#/", storageState: emptyBrowser, address: fakeServerAddress },
];

// What a viewer would see go wrong: the page scrolling sideways, words or a control reaching past the window's edge, or words cut off.
function findProblems(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    const tolerance = 1;
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > width) found.push("the page scrolls sideways");
    // Rows that scroll sideways may run past the edge by design; what they hold is reached by scrolling them. A box
    // that only clips is no such row: what it cuts at the window's edge can't be reached.
    const scrolls = (style: CSSStyleDeclaration) => style.overflowX === "auto" || style.overflowX === "scroll";
    const scrollsSideways = (element: Element) => {
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (scrolls(getComputedStyle(parent))) return true;
      }
      return false;
    };
    const named = (element: Element) => (element as HTMLElement).className || element.tagName;
    for (const part of document.querySelectorAll("a, button, input, h1, h2, p")) {
      const box = part.getBoundingClientRect();
      if (box.width === 0 || part.closest(".visually-hidden") || scrollsSideways(part)) continue;
      if (box.left < -tolerance || box.right > width + tolerance) found.push(`${named(part)} reaches past the window's edge`);
    }
    // Only words in a box that clips them can be cut; a stage's description is clamped to two lines by design, with More,
    // and a phone's title page ends its teaser in an ellipsis with the whole description below.
    for (const words of document.querySelectorAll<HTMLElement>("h1, h2, p, button, a")) {
      if (getComputedStyle(words).overflowY === "visible" || !words.textContent || words.closest(".visually-hidden")) continue;
      if (words.classList.contains("card-description__text") || words.classList.contains("title-card__description")) continue;
      if (words.scrollHeight > words.clientHeight + tolerance) found.push(`${named(words)} is cut`);
    }
    return found;
  });
}

for (const size of windows) {
  for (const screen of screens) {
    test(`on ${size.name}, ${screen.name} keeps every word and control inside the window`, async ({ browser }) => {
      const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, storageState: screen.storageState });
      const page = await context.newPage();
      await page.goto(`${screen.address ?? appAddress}${screen.path}`);
      await screenReady(page);

      await expect.poll(() => findProblems(page)).toEqual([]);
      await context.close();
    });
  }
}
