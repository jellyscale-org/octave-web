// What a control shows while a mouse button or a finger holds it down, and what it doesn't leave behind.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { fadesEnded, filmOpened, screenReady, showTheBand } from "./ready.ts";
import { appAddress, emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

const phone = { width: 390, height: 844 };
const desktop = { width: 1440, height: 900 };
const recentlyAdded = (page: Page) => page.getByRole("region", { name: "Recently added" });

// How a control and all it holds are drawn, whatever draws it: compared between moments, never with a chosen value.
function look(control: Locator) {
  return control.evaluate((element) => {
    const drawn = (part: Element, pseudo?: string) => {
      const style = getComputedStyle(part, pseudo);
      return [style.backgroundColor, style.backgroundImage, style.color, style.filter, style.opacity].join(" ");
    };
    return [element, ...element.querySelectorAll("*")].map((part) => [drawn(part), drawn(part, "::before")].join(" / ")).join("\n");
  });
}

// Every fade that starts in a control from now on, by its length. A fade is too short to be caught by asking for it.
async function watchFades(control: Locator) {
  await control.evaluate((element) => {
    const lengths: number[] = [];
    element.addEventListener("transitionrun", (event) => {
      const running = event.target instanceof Element ? event.target.getAnimations({ subtree: true }) : [];
      lengths.push(...running.map((fade) => Number(fade.effect?.getComputedTiming().duration)));
    });
    Object.assign(element, { fadeLengths: lengths });
  });
  return () => control.evaluate((element) => (element as unknown as { fadeLengths: number[] }).fadeLengths);
}

async function middleOf(control: Locator) {
  await control.scrollIntoViewIfNeeded();
  const box = await control.boundingBox();
  if (!box) throw new Error("no control to press");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

// A title's page takes the color of its picture a moment after it opens, words included.
async function titleColorArrived(page: Page) {
  await expect(page.locator("html")).toHaveAttribute("data-title-color", /^\d+$/);
}

// The pointer rests on the control first, so its hover look is there before the press.
async function pointAt(page: Page, control: Locator) {
  const { x, y } = await middleOf(control);
  await page.mouse.move(x, y);
  await fadesEnded(page);
}

// Presses that are let go of on the control open nothing, so it can still be looked at.
async function openNothing(page: Page) {
  await page.evaluate(() => window.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopImmediatePropagation();
  }, { capture: true }));
}

// Lets go away from the control, so nothing opens and the control can still be looked at.
async function letGoOutside(page: Page) {
  await page.mouse.move(1, 1);
  await page.mouse.up();
}

type Control = { name: string; size: { width: number; height: number }; open: (page: Page) => Promise<Locator> };

const pressed: Control[] = [
  {
    name: "a quiet round or outlined button",
    size: desktop,
    open: async (page) => {
      await page.goto(`${appAddress}#/title/glasshouse`);
      await titleColorArrived(page);
      return page.getByRole("button", { name: words["action.more"]() }).first();
    },
  },
  {
    name: "a row of a menu",
    size: desktop,
    open: async (page) => {
      await page.goto(appAddress);
      await recentlyAdded(page).getByRole("link", { name: /^Signal Fires/ }).click({ button: "right" });
      return page.getByRole("menuitem", { name: "Details" });
    },
  },
  {
    name: "a season's tab",
    size: desktop,
    open: async (page) => {
      await page.goto(`${appAddress}#/title/saltmarsh-radio`);
      await titleColorArrived(page);
      return page.getByRole("tab", { selected: false }).first();
    },
  },
  {
    name: "the current tab of the tab bar",
    size: phone,
    open: async (page) => {
      await page.goto(appAddress);
      return page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home" });
    },
  },
  {
    name: "a letter down a narrow window's edge",
    size: phone,
    open: async (page) => {
      await page.goto(`${appAddress}#/films`);
      // The current one, which stays so when it is chosen again.
      return page.getByRole("navigation", { name: words["nav.letters"]() }).locator("button[aria-current=true]");
    },
  },
  {
    name: "a chosen choice, filled in rose",
    size: desktop,
    open: async (page) => {
      await page.goto(`${appAddress}#/settings`);
      return page.locator("label").filter({ has: page.getByRole("radio", { checked: true }) });
    },
  },
  {
    name: "a switch that is on",
    size: desktop,
    open: async (page) => {
      await page.goto(`${appAddress}#/settings`);
      return page.getByRole("switch", { checked: true }).first();
    },
  },
  {
    name: "a poster",
    size: desktop,
    open: async (page) => {
      await page.goto(appAddress);
      return recentlyAdded(page).getByRole("link", { name: /^Paper Lanterns/ });
    },
  },
  {
    name: "a link in words",
    size: desktop,
    open: async (page) => {
      await page.goto(appAddress);
      await screenReady(page, "Home");
      await page.keyboard.press("?");
      return page.getByRole("dialog").getByRole("link", { name: words["nav.settings"]() });
    },
  },
  {
    name: "a button of the player",
    size: desktop,
    open: async (page) => {
      await page.goto(`${appAddress}#/watch/glasshouse`);
      await filmOpened(page);
      await showTheBand(page);
      return page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true });
    },
  },
];

for (const { name, size, open } of pressed) {
  test(`${name} looks pressed at once while held, and fades back on release`, async ({ page }) => {
    await page.setViewportSize(size);
    const control = await open(page);
    await expect(control).toBeVisible();
    await page.mouse.move(1, 1);
    await fadesEnded(page);
    const atRest = await look(control);
    await pointAt(page, control);
    const hovered = await look(control);
    const box = await control.boundingBox();
    const fades = await watchFades(control);
    await openNothing(page);

    await page.mouse.down();
    const held = await look(control);
    expect(held).not.toBe(atRest);
    expect(held).not.toBe(hovered);
    expect(await fades()).toEqual([]);
    expect(await control.boundingBox()).toEqual(box);

    // Let go of on the control, so the fade is the pressed look's own and not its hover look's.
    await page.mouse.up();
    await expect.poll(fades).not.toEqual([]);
    await expect.poll(() => look(control)).toBe(hovered);
    await page.mouse.move(1, 1);
    await expect.poll(() => look(control)).toBe(atRest);
  });
}

test("with less motion asked for, the pressed look goes at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(desktop);
  await page.goto(appAddress);
  const poster = recentlyAdded(page).getByRole("link", { name: /^Paper Lanterns/ });
  const films = page.getByRole("link", { name: "Films", exact: true });
  for (const control of [poster, films]) {
    await middleOf(control);
    await page.mouse.move(1, 1);
    const atRest = await look(control);
    await pointAt(page, control);
    const fades = await watchFades(control);
    await page.mouse.down();
    expect(await look(control)).not.toBe(atRest);
    await letGoOutside(page);
    expect(await look(control)).toBe(atRest);
    expect(await fades()).toEqual([]);
  }
});

const unpressed: Control[] = [
  {
    name: "a control that can't be used",
    size: desktop,
    open: async (page) => {
      await page.goto(appAddress);
      return recentlyAdded(page).getByRole("button", { name: /^Scroll Recently added/, disabled: true });
    },
  },
  {
    name: "a row of the player's menu that can't be chosen",
    size: desktop,
    open: async (page) => {
      await page.context().addCookies([{ name: "fake-pick", value: "refused", url: fakeServerAddress }]);
      await seedSignIn(page, page.request);
      await page.goto(`${fakeServerAddress}#/watch/film-rooms`);
      await filmOpened(page);
      await showTheBand(page);
      await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
      const row = page.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name: "English", exact: true });
      await row.click();
      await expect(row).toHaveAttribute("aria-disabled", "true");
      return row;
    },
  },
  {
    name: "a text field",
    size: desktop,
    open: async (page) => {
      await page.goto(`${appAddress}#/search`);
      return page.getByRole("searchbox").first();
    },
  },
  {
    name: "the timeline",
    size: desktop,
    open: async (page) => {
      await page.goto(`${appAddress}#/watch/glasshouse`);
      await filmOpened(page);
      await showTheBand(page);
      return page.getByRole("slider", { name: words["player.timeline"]() });
    },
  },
];

for (const { name, size, open } of unpressed) {
  test(`${name} never looks pressed`, async ({ page }) => {
    await page.setViewportSize(size);
    const control = await open(page);
    await expect(control).toBeVisible();
    await pointAt(page, control);
    const hovered = await look(control);
    await page.mouse.down();
    expect(await look(control)).toBe(hovered);
    await page.mouse.up();
  });
}

test("pressing a wide card's name leaves its picture alone, and pressing the picture leaves the name", async ({ page, request }) => {
  await page.setViewportSize(desktop);
  await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
  await seedSignIn(page, request);
  await page.goto(fakeServerAddress);
  const card = page.getByRole("region", { name: "Continue watching" }).getByRole("listitem").first();
  const picture = card.getByRole("link").first();
  const name = card.getByRole("link").last();
  await expect(name).toBeVisible();
  const pictureAtRest = await look(picture);
  const nameAtRest = await look(name);

  await pointAt(page, name);
  await page.mouse.down();
  expect(await look(name)).not.toBe(nameAtRest);
  expect(await look(picture)).toBe(pictureAtRest);
  await letGoOutside(page);
  await fadesEnded(page);

  await pointAt(page, picture);
  await page.mouse.down();
  expect(await look(picture)).not.toBe(pictureAtRest);
  expect(await look(name)).toBe(nameAtRest);
  await letGoOutside(page);
});

test("a key that presses a control leaves its focus ring as it was", async ({ page }) => {
  await page.setViewportSize(desktop);
  await page.goto(`${appAddress}#/films`);
  const sort = page.getByRole("button", { name: /^Sort by/ });
  await sort.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(sort).toBeFocused();
  const ring = () => sort.evaluate((element) => {
    const { outline, outlineOffset, borderRadius, boxShadow } = getComputedStyle(element);
    return { shown: element.matches(":focus-visible"), outline, outlineOffset, borderRadius, boxShadow };
  });
  const before = await ring();
  expect(before.shown).toBe(true);
  await page.keyboard.down("Space");
  expect(await ring()).toEqual(before);
  await page.keyboard.up("Space");
});

test("under forced colors, which take fills away, a held control still looks held", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.setViewportSize(desktop);
  await page.goto(`${appAddress}#/films`);
  const sort = page.getByRole("button", { name: /^Sort by/ });
  await pointAt(page, sort);
  const opacity = () => sort.evaluate((element) => getComputedStyle(element).opacity);
  const atRest = await opacity();
  await page.mouse.down();
  expect(await opacity()).not.toBe(atRest);
  await letGoOutside(page);
  await expect.poll(opacity).toBe(atRest);
});

test("a letter whose pointer is taken from the strip is let go of, and the grid goes back", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(`${appAddress}#/films`);
  const strip = page.getByRole("navigation", { name: words["nav.letters"]() });
  const letter = strip.getByRole("button", { name: words["a11y.jumpToLetter"]({ letter: "M" }) });
  await expect(letter).toBeVisible();
  const atRest = await look(letter);
  await strip.evaluate((element: HTMLElement) => element.addEventListener("pointerdown", (event) => {
    element.dataset["pointer"] = String(event.pointerId);
  }));
  await pointAt(page, letter);
  const { x, y } = await middleOf(letter);
  await page.mouse.down();
  // The strip holds the pointer only once it moves.
  await page.mouse.move(x, y + 1);
  expect(await look(letter)).not.toBe(atRest);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

  await strip.evaluate((element: HTMLElement) => element.releasePointerCapture(Number(element.dataset["pointer"])));
  await page.mouse.move(1, 1);
  await expect.poll(() => look(letter)).toBe(atRest);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.mouse.up();
});

test.describe("on a touch screen", () => {
  // Only Chrome's own protocol can move a finger.
  test.skip(({ browserName }) => browserName !== "chromium", "touches that move need Chrome's protocol");
  test.use({ hasTouch: true, viewport: phone, storageState: emptyBrowser });

  // A finger that lands on a control, goes along the given way in small steps, and lifts.
  async function swipe(page: Page, control: Locator, way: { x: number; y: number }) {
    const from = await middleOf(control);
    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    for (let step = 1; step <= 10; step += 1) {
      const point = { x: from.x + (way.x * step) / 10, y: from.y + (way.y * step) / 10 };
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [point] });
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await touch.detach();
  }

  async function tap(page: Page, control: Locator) {
    const { x, y } = await middleOf(control);
    await page.touchscreen.tap(x, y);
  }

  test("the browser draws no tap highlight of its own on anything", async ({ page }) => {
    for (const address of [appAddress, `${appAddress}#/films`, `${appAddress}#/title/glasshouse`, `${appAddress}#/settings`]) {
      await page.goto(address);
      await screenReady(page);
      const highlights = await page.evaluate(() => [...new Set([...document.querySelectorAll("*")]
        .map((element) => getComputedStyle(element).getPropertyValue("-webkit-tap-highlight-color")))]);
      expect(highlights).toEqual(["rgba(0, 0, 0, 0)"]);
    }
  });

  test("a quick tap on a pill shows and fades, and leaves no hover look behind", async ({ page }) => {
    await page.goto(`${appAddress}#/films`);
    const pill = page.getByRole("button", { name: "Sort: Title, A to Z" });
    const atRest = await look(pill);
    const fades = await watchFades(pill);
    await tap(page, pill);
    await expect.poll(fades).not.toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect.poll(() => look(pill)).toBe(atRest);
  });

  test("a swipe that starts on a poster scrolls the row and presses nothing", async ({ page }) => {
    await page.goto(appAddress);
    const poster = recentlyAdded(page).getByRole("link").first();
    const startsAt = (await middleOf(poster)).x;
    const fades = await watchFades(poster);
    await swipe(page, poster, { x: -120, y: 0 });
    await expect.poll(async () => (await poster.boundingBox())?.x).toBeLessThan(startsAt - 100);
    expect(await fades()).toEqual([]);
  });

  test("a swipe that starts on a row of a sheet presses nothing", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 360 });
    await page.goto(`${appAddress}#/films`);
    await page.getByRole("button", { name: "Sort: Title, A to Z" }).click();
    const row = page.getByRole("dialog").getByRole("menuitemradio", { checked: false }).last();
    const fades = await watchFades(row);
    await swipe(page, row, { x: 0, y: -80 });
    expect(await fades()).toEqual([]);
    await tap(page, row);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("sliding along the letters leaves the first one, and only the letter under the finger looks pressed", async ({ page }) => {
    await page.goto(`${appAddress}#/films`);
    const letters = page.getByRole("navigation", { name: words["nav.letters"]() });
    const first = letters.getByRole("button", { name: words["a11y.jumpToLetter"]({ letter: "C" }) });
    const next = letters.getByRole("button", { name: words["a11y.jumpToLetter"]({ letter: "M" }) });
    const firstAtRest = await look(first);
    const nextAtRest = await look(next);
    const touch = await page.context().newCDPSession(page);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await middleOf(first)] });
    await expect.poll(() => look(first)).not.toBe(firstAtRest);
    await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [await middleOf(next)] });
    await expect.poll(() => look(first)).toBe(firstAtRest);
    expect(await look(next)).not.toBe(nextAtRest);
    await touch.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
    await expect.poll(() => look(next)).toBe(nextAtRest);
  });
});
