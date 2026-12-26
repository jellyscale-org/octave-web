import { expect, test, type Locator, type Page } from "@playwright/test";
import { screenReady, wordsInFont } from "./ready.ts";
import { appAddress, fakeServerAddress } from "./servers.ts";
import { doubleText } from "./sideways.ts";
import { seedSignIn } from "./signIn.ts";

const widths = [390, 320];
const longName = "Bartholomew Montgomery-Featherstonehaugh";
const unbrokenName = "Wolfeschlegelsteinhausenbergerdorff";

function tabs(page: Page) {
  return page.getByRole("navigation", { name: "Main" });
}

function tab(page: Page, index: number): Locator {
  return tabs(page).getByRole("link").nth(index);
}

// The name a long press shows over a tab; screen readers have the tab's own.
function tipOf(link: Locator): Locator {
  return link.locator(".tip");
}

// Whether the browser may open its own menu for the link: a long touch or the mouse's other button asks for it.
function opensBrowserMenu(link: Locator): Promise<boolean> {
  return link.evaluate((element) => element.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
}

interface TabName {
  words: string;
  drawn: boolean;
  cut: boolean;
  left: number;
  right: number;
}

// Each tab's name as the viewer sees it: whether its words are drawn, whether an ellipsis ends them, and where they start
// and end. Words that are only there for screen readers are not what lies at their own middle.
function tabNames(page: Page): Promise<TabName[]> {
  return tabs(page).getByRole("link").evaluateAll((links) => links.map((link) => {
    const walker = document.createTreeWalker(link, NodeFilter.SHOW_TEXT, (node) =>
      node.parentElement?.closest("[aria-hidden=true]") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
    const text = walker.nextNode();
    if (!text?.parentElement) throw new Error("a tab has no name");
    const range = document.createRange();
    range.selectNodeContents(text);
    const whole = range.getBoundingClientRect();
    const holder = text.parentElement.closest("span") ?? text.parentElement;
    const frame = holder.getBoundingClientRect();
    const clips = getComputedStyle(holder).overflowX !== "visible";
    const left = clips ? Math.max(whole.left, frame.left) : whole.left;
    const right = clips ? Math.min(whole.right, frame.right) : whole.right;
    const hit = document.elementFromPoint((left + right) / 2, (whole.top + whole.bottom) / 2);
    return { words: text.textContent ?? "", drawn: holder.contains(hit), cut: clips && whole.right > frame.right + 1, left, right };
  }));
}

async function expectNamesShown(page: Page) {
  const names = await tabNames(page);
  expect(names.map(({ drawn }) => drawn)).toEqual([true, true, true, true]);
  expectApart(names);
}

async function expectNamesHidden(page: Page) {
  expect((await tabNames(page)).map(({ drawn }) => drawn)).toEqual([false, false, false, false]);
}

function expectApart(names: TabName[]) {
  names.slice(1).forEach((name, index) => {
    expect(name.left, `${names[index]?.words} runs into ${name.words}`).toBeGreaterThanOrEqual(names[index]?.right ?? 0);
  });
}

async function expectAccessibleNames(page: Page, person: string) {
  const links = tabs(page).getByRole("link");
  for (const [index, name] of ["Home", "Films", "Shows", person].entries()) {
    await expect(links.nth(index)).toHaveAccessibleName(name);
  }
}

async function barHeight(page: Page): Promise<number> {
  return (await tabs(page).boundingBox())?.height ?? 0;
}

async function setTextSize(page: Page, percent: number) {
  await page.evaluate((size) => {
    document.documentElement.style.fontSize = `${size}%`;
  }, percent);
  await wordsInFont(page);
}

async function openHome(page: Page, width: number) {
  await page.setViewportSize({ width, height: 844 });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await wordsInFont(page);
}

async function openHomeAs(page: Page, profiles: string[], width: number) {
  await page.context().addCookies([{ name: "fake-profiles", value: profiles.map(encodeURIComponent).join(","), url: fakeServerAddress }]);
  await seedSignIn(page, page.request);
  await page.setViewportSize({ width, height: 844 });
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await wordsInFont(page);
}

for (const width of widths) {
  test(`at ${width} px the tabs show their names, and at twice the text size all four hide while the bar keeps its height`, async ({ page }) => {
    await openHome(page, width);
    await expectNamesShown(page);
    await expectAccessibleNames(page, "Robin");
    const height = await barHeight(page);

    await doubleText(page);
    await expectNamesHidden(page);
    await expectAccessibleNames(page, "Robin");
    expect(await barHeight(page)).toBe(height);
  });

  test(`at ${width} px the names go together as the text grows, and come back at the same size as it shrinks`, async ({ page }) => {
    await openHome(page, width);
    const height = await barHeight(page);
    const sizes = [100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200];
    const drawnAt = async (size: number) => {
      await setTextSize(page, size);
      const names = await tabNames(page);
      const drawn = names.filter((name) => name.drawn);
      expect([0, 4]).toContain(drawn.length);
      expectApart(drawn);
      expect(await barHeight(page)).toBe(height);
      return drawn.length;
    };
    const growing: number[] = [];
    for (const size of sizes) growing.push(await drawnAt(size));
    const shrinking: number[] = [];
    for (const size of sizes.toReversed()) shrinking.push(await drawnAt(size));
    expect(growing[0]).toBe(4);
    expect(growing.at(-1)).toBe(0);
    expect(shrinking.toReversed()).toEqual(growing);
  });

  test(`at ${width} px a long person's name ends with an ellipsis and hides no other name`, async ({ page }) => {
    await openHomeAs(page, [longName], width);
    await expectNamesShown(page);
    expect((await tabNames(page)).map(({ cut }) => cut)).toEqual([false, false, false, true]);
    await expectAccessibleNames(page, longName);

    await doubleText(page);
    await expectNamesHidden(page);
    await expectAccessibleNames(page, longName);
  });
}

test("a page opened at twice the text size never draws a tab's name", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const doubleRoot = () => {
      if (document.documentElement) document.documentElement.style.fontSize = "200%";
    };
    doubleRoot();
    new MutationObserver(doubleRoot).observe(document, { childList: true });
    const seen = { frames: 0, drawn: 0 };
    Object.assign(window, { tabNamesSeen: seen });
    const look = () => {
      const films = document.querySelector("nav a[href$='/films'], nav a[href*='/films?']");
      if (films) {
        const range = document.createRange();
        range.selectNodeContents(films);
        const words = range.getBoundingClientRect();
        const hit = document.elementFromPoint(words.left + words.width / 2, words.bottom - 4);
        const name = films.lastChild instanceof Element ? films.lastChild : films;
        seen.frames += 1;
        if (name.contains(hit)) seen.drawn += 1;
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await wordsInFont(page);
  const seen = await page.evaluate(() => (window as unknown as { tabNamesSeen: { frames: number; drawn: number } }).tabNamesSeen);
  expect(seen.frames).toBeGreaterThan(0);
  expect(seen.drawn).toBe(0);
  await expectNamesHidden(page);
});

test("at twice the text size the top bar's names show at 600 px, and the tab bar's hide again under it", async ({ page }) => {
  await openHome(page, 600);
  await doubleText(page);
  const drawn = async () => (await tabNames(page)).map((name) => name.drawn);
  expect(await drawn()).toEqual([true, true, true]);
  await page.setViewportSize({ width: 599, height: 844 });
  await expect.poll(drawn).toEqual([false, false, false, false]);
  await page.setViewportSize({ width: 600, height: 844 });
  await expect.poll(drawn).toEqual([true, true, true]);
});

test("the names fit the text size of the moment when the viewer comes back from Search", async ({ page }) => {
  await openHome(page, 390);
  await doubleText(page);
  await page.getByRole("link", { name: "Search", exact: true }).click();
  await page.getByRole("link", { name: "Back to Home", exact: true }).click();
  await screenReady(page, "Home");
  await expectNamesHidden(page);

  await page.getByRole("link", { name: "Search", exact: true }).click();
  await expect(page.getByRole("searchbox")).toBeVisible();
  await setTextSize(page, 100);
  await page.getByRole("link", { name: "Back to Home", exact: true }).click();
  await screenReady(page, "Home");
  await expectNamesShown(page);
});

test("a switch to a profile with a long name leaves the other names as they were", async ({ page }) => {
  await openHomeAs(page, ["Maya", longName], 390);
  await expectNamesShown(page);
  await tabs(page).getByRole("link", { name: "Maya", exact: true }).click();
  await screenReady(page, "Maya");
  await page.locator("#content").getByRole("link", { name: /^Switch profile/ }).click();
  await page.locator("#content").getByRole("button", { name: longName }).click();
  await screenReady(page, "Home");
  await expectAccessibleNames(page, longName);
  await expectNamesShown(page);

  await doubleText(page);
  await expectNamesHidden(page);
});

test("with the names hidden the keyboard and the mouse show no name over a tab, and still open it", async ({ page }) => {
  await openHome(page, 390);
  await doubleText(page);
  const films = tab(page, 1);
  await films.hover();
  await expect(tipOf(films)).toBeHidden();
  await films.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(films).toBeFocused();
  await expect(tipOf(films)).toBeHidden();
  expect(await opensBrowserMenu(films)).toBe(true);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/films/);
});

test.describe("a long press on a tab", () => {
  // Only Chrome's own protocol can hold, move and cancel a finger.
  test.skip(({ browserName }) => browserName !== "chromium", "touches that are held need Chrome's protocol");
  test.use({ hasTouch: true });

  const settings = `${fakeServerAddress}#/settings`;
  // Past the moment a held finger brings the name.
  const pastLongPress = 700;

  interface Point { x: number; y: number }

  async function middleOf(link: Locator): Promise<Point> {
    const box = await link.boundingBox();
    if (!box) throw new Error("a tab is not drawn");
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  async function fingers(page: Page) {
    const session = await page.context().newCDPSession(page);
    const send = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", points: Point[], firstId = 0) =>
      session.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((point, index) => ({ ...point, id: firstId + index })) });
    return {
      down: (...points: Point[]) => send("touchStart", points),
      move: (...points: Point[]) => send("touchMove", points),
      lift: () => send("touchEnd", []),
      liftSecond: (point: Point) => send("touchEnd", [point], 1),
      cancel: () => send("touchCancel", []),
    };
  }

  // The browser sends its click just after the finger lifts.
  async function expectStillOn(page: Page, address: string) {
    await page.waitForTimeout(300);
    expect(page.url()).toBe(address);
  }

  async function expectInsideWindow(page: Page, tip: Locator) {
    const box = await tip.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const words = range.getBoundingClientRect();
      const frame = element.getBoundingClientRect();
      return { left: Math.min(words.left, frame.left), right: Math.max(words.right, frame.right), top: frame.top };
    });
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
    expect(box.top).toBeGreaterThanOrEqual(0);
  }

  for (const width of widths) {
    for (const person of [longName, unbrokenName]) {
      test(`at ${width} px it shows each hidden name whole, ${person} included, and only a tap opens the tab`, async ({ page }) => {
        await openHomeAs(page, [person], width);
        // None of the four tabs opens Settings, so opening any of them shows.
        await page.goto(settings);
        await screenReady(page, "Settings");
        await doubleText(page);
        const finger = await fingers(page);
        for (const [index, name] of ["Home", "Films", "Shows", person].entries()) {
          const link = tab(page, index);
          await finger.down(await middleOf(link));
          await expect(tipOf(link)).toBeVisible();
          await expect(tipOf(link)).toHaveText(name);
          await expectAccessibleNames(page, person);
          await expectInsideWindow(page, tipOf(link));
          expect(await opensBrowserMenu(link)).toBe(false);
          await finger.lift();
          await expect(tipOf(link)).toBeHidden();
          await expectStillOn(page, settings);
        }
        await expectAccessibleNames(page, person);

        const { x, y } = await middleOf(tab(page, 1));
        await page.touchscreen.tap(x, y);
        await expect(page).toHaveURL(/#\/films/);
      });
    }
  }

  test("while the names show it stays the browser's own", async ({ page }) => {
    await openHome(page, 390);
    const films = tab(page, 1);
    const finger = await fingers(page);
    await finger.down(await middleOf(films));
    await page.waitForTimeout(pastLongPress);
    await expect(tipOf(films)).toBeHidden();
    expect(await opensBrowserMenu(films)).toBe(true);
    // The names give way under the finger: the press is still the browser's.
    await doubleText(page);
    await expectNamesHidden(page);
    await expect(tipOf(films)).toBeHidden();
    expect(await opensBrowserMenu(films)).toBe(true);
    await finger.cancel();
  });

  for (const blurred of [false, true]) {
    const after = blurred ? ", after the focus leaves too" : "";
    test(`names that come back before the long press give it back to the browser, and the release opens the tab${after}`, async ({ page }) => {
      await openHome(page, 390);
      await doubleText(page);
      await expectNamesHidden(page);
      const films = tab(page, 1);
      await films.focus();
      // The names come back as the finger lands, long before a held finger brings one.
      await films.evaluate((link) => link.addEventListener("pointerdown", () => {
        document.documentElement.style.fontSize = "100%";
      }, { once: true }));
      const finger = await fingers(page);
      await finger.down(await middleOf(films));
      await page.waitForTimeout(pastLongPress);
      await expectNamesShown(page);
      await expect(tipOf(films)).toBeHidden();
      expect(await opensBrowserMenu(films)).toBe(true);
      if (blurred) await films.blur();
      await finger.lift();
      await expect(page).toHaveURL(/#\/films/);
    });
  }

  test("a finger that moves away shows no name, takes back one that shows, and opens nothing", async ({ page }) => {
    await openHome(page, 390);
    await doubleText(page);
    const films = tab(page, 1);
    const from = await middleOf(films);
    const finger = await fingers(page);
    const home = page.url();
    for (const way of [{ x: 0, y: -12 }, { x: 12, y: 0 }]) {
      const slide = async () => {
        for (let step = 1; step <= 10; step += 1) await finger.move({ x: from.x + way.x * step, y: from.y + way.y * step });
      };
      await finger.down(from);
      await slide();
      await page.waitForTimeout(pastLongPress);
      await expect(tipOf(films)).toBeHidden();
      await finger.lift();

      await finger.down(from);
      await expect(tipOf(films)).toBeVisible();
      await slide();
      await expect(tipOf(films)).toBeHidden();
      await finger.lift();
      await expectStillOn(page, home);
    }
  });

  test("one the browser cancels swallows neither the next tap nor the next key press", async ({ page }) => {
    await openHome(page, 390);
    await doubleText(page);
    const films = tab(page, 1);
    const at = await middleOf(films);
    const finger = await fingers(page);
    const canceled = async () => {
      await finger.down(at);
      await expect(tipOf(films)).toBeVisible();
      await finger.cancel();
      await expect(tipOf(films)).toBeHidden();
    };
    await canceled();
    await page.touchscreen.tap(at.x, at.y);
    await expect(page).toHaveURL(/#\/films/);

    await tab(page, 0).click();
    await expect(page).not.toHaveURL(/#\/films/);
    await canceled();
    await films.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#\/films/);
  });

  test("a second finger names nothing, and the first keeps its name until it lifts", async ({ page }) => {
    await openHome(page, 390);
    await doubleText(page);
    const films = tab(page, 1);
    const shows = tab(page, 2);
    const first = await middleOf(films);
    const finger = await fingers(page);
    const home = page.url();
    for (const second of [await middleOf(shows), { x: first.x + 6, y: first.y + 6 }]) {
      await finger.down(first);
      await expect(tipOf(films)).toBeVisible();
      await finger.down(first, second);
      await page.waitForTimeout(pastLongPress);
      await expect(tipOf(shows)).toBeHidden();
      await expect(tipOf(films)).toBeVisible();
      await finger.liftSecond(second);
      // Longer than a name takes to fade.
      await page.waitForTimeout(400);
      await expect(tipOf(films)).toBeVisible();
      await finger.lift();
      await expect(tipOf(films)).toBeHidden();
      await expectStillOn(page, home);
    }
  });

  test("the name follows the text size under the finger, and goes once the tabs' own names are back", async ({ page }) => {
    await openHome(page, 320);
    await page.goto(`${appAddress}#/films`);
    await screenReady(page, "Films");
    await setTextSize(page, 190);
    await expectNamesHidden(page);
    // Nearest the window's edge, so its name reaches the edge first.
    const home = tab(page, 0);
    const address = page.url();
    const finger = await fingers(page);
    await finger.down(await middleOf(home));
    await expect(tipOf(home)).toBeVisible();
    await setTextSize(page, 300);
    await expect(() => expectInsideWindow(page, tipOf(home))).toPass({ timeout: 5000 });
    await setTextSize(page, 100);
    await expectNamesShown(page);
    await expect(tipOf(home)).toBeHidden();
    await finger.lift();
    await expectStillOn(page, address);
  });
});
