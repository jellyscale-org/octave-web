import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress, emptyBrowser } from "./servers.ts";
import { moreButton, moreRow } from "./titleMore.ts";

const film = `${appAddress}#/title/the-long-quiet`;
const show = `${appAddress}#/title/saltmarsh-radio`;

function phone(browser: Browser, browserName: string, width: number): Promise<BrowserContext> {
  return browser.newContext({ viewport: { width, height: 780 }, deviceScaleFactor: 3, hasTouch: true, isMobile: browserName === "chromium", storageState: emptyBrowser });
}

// What a viewer would see go wrong: the page scrolling sideways, a part reaching outside the window or its episode card, or words cut off.
function findProblems(page: Page) {
  return page.evaluate(() => {
    const found: string[] = [];
    const tolerance = 1;
    const width = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth > width) found.push("the page scrolls sideways");
    // A row the viewer swipes sideways may hold parts past the window's edge; the row itself must stay inside.
    const inSwipeRow = (part: HTMLElement) => {
      for (let parent = part.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
        if (["auto", "scroll"].includes(getComputedStyle(parent).overflowX)) return true;
      }
      return false;
    };
    for (const part of document.querySelectorAll<HTMLElement>("main *")) {
      const box = part.getBoundingClientRect();
      // The picture is decoration, hidden from a reader and clipped by its box: it may bleed past the edge.
      if (box.width === 0 || part.closest(".visually-hidden") || part.closest("[aria-hidden='true']") || inSwipeRow(part)) continue;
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
    // Only words in a box that clips them can be cut; the hero's two-line description ends in an ellipsis, and its whole
    // copy stands below.
    for (const words of document.querySelectorAll<HTMLElement>("main *")) {
      if (getComputedStyle(words).overflowY === "visible" || !words.textContent || words.closest(".visually-hidden")) continue;
      if (words.matches(".title-card__description")) continue;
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

test("on a phone, Play, More and every row of its menu are 44 px touch targets, reached in order from the title", async ({ browser, browserName }) => {
  const context = await phone(browser, browserName, 390);
  const page = await context.newPage();
  await page.goto(film);
  await screenReady(page);
  await page.getByRole("heading", { level: 1, name: "The Long Quiet" }).focus();
  const expectReached = async (control: Locator) => {
    await expect(control).toBeFocused();
    await expect(control).toBeInViewport({ ratio: 1 });
    const box = await control.boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box?.width).toBeGreaterThanOrEqual(44);
  };
  await page.keyboard.press("Tab");
  await expectReached(page.getByRole("button", { name: /^The Long Quiet, Play/ }));
  await page.keyboard.press("Tab");
  await expectReached(moreButton(page));
  await page.keyboard.press("Enter");
  await expect(moreRow(page, "Audio Spanish 5.1, Dolby Digital Plus")).toBeVisible();
  await expect(moreRow(page, "Subtitles English")).toBeVisible();
  for (const row of await page.getByRole("menuitem").all()) {
    await expectReached(row);
    await page.keyboard.press("ArrowDown");
  }
  await context.close();
});

for (const size of [{ width: 390, height: 844 }, { width: 375, height: 667 }]) {
  test(`on a ${size.width} by ${size.height} phone, Play is on the first screen under the longest description`, async ({ browser, browserName }) => {
    const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: browserName === "chromium", storageState: emptyBrowser });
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

// The bar holds the title, and shows only once the picture has scrolled away from behind Back.
test("on a phone, a solid bar with the title comes in behind Back once the picture has scrolled away", async ({ browser, browserName }) => {
  const context = await phone(browser, browserName, 390);
  const page = await context.newPage();
  await page.goto(`${appAddress}#/title/glasshouse`);
  await screenReady(page, "Glasshouse");
  const bar = page.locator(".title-bar");
  const back = page.getByRole("link", { name: "Back to Films", exact: true });
  await expect(bar).toBeHidden();

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(bar).toBeVisible();
  await expect(bar).toHaveText("Glasshouse");
  // It spans the window, so nothing of the page shows beside it.
  const barBox = await bar.boundingBox();
  expect([barBox?.x, barBox?.width]).toEqual([0, 390]);
  // Back stays on top, with the bar and no words beneath it.
  const backBox = await back.boundingBox();
  if (!backBox) throw new Error("Back is not drawn");
  const under = await page.evaluate(({ x, y }) => {
    const [top, ...rest] = document.elementsFromPoint(x, y);
    const beneath = rest.find((element) => !element.closest("a"));
    return { onBack: Boolean(top?.closest("a")?.matches("[aria-label='Back to Films']")), beneathIsBar: Boolean(beneath?.closest("[aria-hidden='true']")?.textContent === "Glasshouse") };
  }, { x: backBox.x + backBox.width / 2, y: backBox.y + backBox.height / 2 });
  expect(under).toEqual({ onBack: true, beneathIsBar: true });

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(bar).toBeHidden();
  await context.close();
});

test("on a phone, the keyboard scrolls Cast & Crew sideways to its last person, and Details, under its heading, pairs each label with its value", async ({ browser, browserName }) => {
  const context = await phone(browser, browserName, 390);
  const page = await context.newPage();
  await page.goto(`${appAddress}#/title/glasshouse`);
  await screenReady(page, "Glasshouse");
  const row = page.getByRole("list", { name: "Cast & Crew" });
  const last = row.getByRole("listitem").last();
  await expect(last).not.toBeInViewport({ ratio: 1 });
  await row.focus();
  await expect(row).toBeFocused();
  await expect.poll(async () => {
    await page.keyboard.press("ArrowRight");
    return last.evaluate((element) => {
      const box = element.getBoundingClientRect();
      return box.left >= 0 && box.right <= window.innerWidth;
    });
  }).toBe(true);

  const details = page.getByRole("region", { name: "Details" });
  await expect(details.getByRole("term")).toHaveText(["Directed by", "Studio"]);
  await expect(details.getByRole("definition")).toHaveCount(2);
  for (const value of await details.getByRole("definition").all()) await expect(value).not.toBeEmpty();
  await context.close();
});

// Walking back up from the foot, the solid bar is shown, and no control the keyboard reaches may sit under it.
test("on a phone, Shift+Tab up from the foot of a title page keeps every control clear of the bar", async ({ browser, browserName }) => {
  const context = await phone(browser, browserName, 390);
  const page = await context.newPage();
  await page.goto(`${appAddress}#/title/glasshouse`);
  await screenReady(page, "Glasshouse");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.getByRole("list", { name: "Cast & Crew" }).focus();
  const reached: string[] = [];
  for (let press = 0; press < 8 && !reached.includes("Back to Films"); press += 1) {
    await page.keyboard.press("Shift+Tab");
    const name = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent ?? "");
    reached.push(name);
    // Once any scroll that focus starts has settled.
    await expect.poll(() => page.evaluate(() => {
      const element = document.activeElement as HTMLElement;
      const box = element.getBoundingClientRect();
      const middle = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + 2);
      return [middle, top].every((hit) => hit !== null && (element.contains(hit) || hit.contains(element)));
    }), { message: name }).toBe(true);
  }
  expect(reached).toEqual(expect.arrayContaining(["More", "Back to Films"]));
  await context.close();
});
