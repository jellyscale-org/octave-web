import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress, goesStraightToRobin } from "./servers.ts";

const widths = [320, 360, 375, 412, 430];

// What a viewer would see go wrong: a card's parts reaching past its card, cards over each other, or a type card's words under the play mark.
function findCollisions(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    const tolerance = 1;
    for (const track of document.querySelectorAll<HTMLElement>("[data-title-row] ul")) {
      const items = Array.from(track.children);
      items.forEach((item, index) => {
        const card = item.getBoundingClientRect();
        for (const part of item.querySelectorAll<HTMLElement>("*")) {
          // What shows: the part's box, cut by any ancestor inside the card that clips its overflow.
          const box = { ...part.getBoundingClientRect().toJSON() };
          for (let parent = part.parentElement; parent && parent !== item; parent = parent.parentElement) {
            if (getComputedStyle(parent).overflowX === "visible") continue;
            const clip = parent.getBoundingClientRect();
            box.left = Math.max(box.left, clip.left);
            box.right = Math.min(box.right, clip.right);
          }
          if (box.right - box.left <= 0 || box.height === 0) continue;
          if (box.left < card.left - tolerance || box.right > card.right + tolerance) {
            found.push(`${track.dataset.scrollKey} card ${index}: ${part.className || part.tagName} reaches outside its card`);
          }
        }
        const next = items[index + 1]?.getBoundingClientRect();
        if (next && next.left < card.right - tolerance) found.push(`${track.dataset.scrollKey} card ${index} overlaps the next`);

        const words = item.querySelector(".type-card__title");
        const mark = item.querySelector(".wide-card__play");
        if (!words || !mark || getComputedStyle(words).display === "none") return;
        const wordsBox = words.getBoundingClientRect();
        const markBox = mark.getBoundingClientRect();
        const apart = wordsBox.right <= markBox.left || markBox.right <= wordsBox.left || wordsBox.bottom <= markBox.top || markBox.bottom <= wordsBox.top;
        if (!apart) found.push(`${track.dataset.scrollKey} card ${index}: the type card's title is under the play mark`);
      });
    }
    return found;
  });
}

for (const width of widths) {
  for (const scale of [2, 3]) {
    test(`on a ${width} px phone at ${scale}x, every card keeps its words inside it`, async ({ browser, browserName }) => {
      const context = await browser.newContext({
        viewport: { width, height: 780 },
        deviceScaleFactor: scale,
        hasTouch: true,
        isMobile: browserName === "chromium",
        storageState: goesStraightToRobin,
      });
      const page = await context.newPage();
      await page.goto(appAddress);
      await screenReady(page, "Home");
      expect(await findCollisions(page)).toEqual([]);
      await context.close();
    });
  }
}

test("on a phone, a Recently added title keeps a 48 px touch target", async ({ browser, browserName }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 3, hasTouch: true, isMobile: browserName === "chromium", storageState: goesStraightToRobin });
  const page = await context.newPage();
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const title = page.getByRole("region", { name: "Recently added" }).getByRole("link", { name: "Paper Lanterns 1 h 47 min", exact: true });
  await title.scrollIntoViewIfNeeded();
  const reached = await title.evaluate((link) => {
    const words = link.firstElementChild?.getBoundingClientRect() ?? link.getBoundingClientRect();
    const across = words.left + Math.min(words.width / 2, 12);
    const center = words.top + words.height / 2;
    // A finger anywhere in the 48 px around the words reaches the link.
    return [-23, -12, 0, 12, 23].every((offset) => document.elementFromPoint(across, center + offset)?.closest("a") === link);
  });
  expect(reached).toBe(true);
  await context.close();
});
