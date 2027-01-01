// What holds the player's bar up, and what lets it go: the pointer and the keyboard each on their own.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { appAddress } from "./servers.ts";

const film = `${appAddress}#/watch/glasshouse`;
// The sample's show has episodes to offer on; this one has another after it.
const episode = `${appAddress}#/watch/saltmarsh-radio?season=2&episode=4`;
// Longer than the 5 s the bar waits before it hides.
const pastHidingMs = 6_000;

const video = (page: Page) => page.locator("video");
const player = (page: Page) => page.locator(".player");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const pauseButton = (page: Page) => button(page, words["action.pause"]());
const howButton = (page: Page) => button(page, words["action.howItPlays"]());
const howMenu = (page: Page) => page.getByRole("dialog", { name: words["action.howItPlays"]() });
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const ringed = (control: Locator) => control.evaluate((element) => element.matches(":focus-visible"));

async function playing(page: Page) {
  await filmOpened(page);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await button(page, words["action.play"]()).click();
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0.5);
  await showTheBand(page);
}

async function open(page: Page, address = film) {
  await page.clock.install();
  await page.goto(address);
  await playing(page);
}

// The middle of the picture, where no control is.
async function pointerAway(page: Page) {
  const size = page.viewportSize() ?? { width: 0, height: 0 };
  await page.mouse.move(size.width / 2, size.height / 2);
}

// Tabbing back onto a control is the keyboard's own focus, so the browser rings it.
async function keyboardOnto(page: Page, control: Locator) {
  await control.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(control).toBeFocused();
  expect(await ringed(control)).toBe(true);
}

const focusAway = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

// The clock jumps, but the film plays in real time: it has to move on before each jump, or the player takes the jumps
// for a film that has stopped.
async function waitOut(page: Page) {
  const from = await currentTime(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(from);
  await page.clock.runFor(pastHidingMs);
}

// A browser says what has come under a resting pointer a frame or more later, so it is waited out again in case the
// wait began after the first jump. The film must still be playing: a paused one keeps its bar whatever holds it.
async function barStays(page: Page) {
  await waitOut(page);
  await waitOut(page);
  await expect(player(page)).toHaveAttribute("data-band", "shown");
  expect(await video(page).evaluate((element: HTMLVideoElement) => element.paused)).toBe(false);
}

async function barHides(page: Page) {
  await expect.poll(async () => {
    await waitOut(page);
    return player(page).getAttribute("data-band");
  }).toBe("hidden");
}

async function failTheFilm(page: Page) {
  await video(page).evaluate((element: HTMLVideoElement) => {
    element.src = "data:video/webm,";
  });
  await expect(button(page, words["action.tryAgain"]())).toBeVisible();
}

async function tryAgain(page: Page) {
  await button(page, words["action.tryAgain"]()).click();
  await playing(page);
  await pointerAway(page);
}

test("with the keyboard on a control, the pointer crossing the bar and leaving it leaves the bar showing", async ({ page }) => {
  await open(page);
  await keyboardOnto(page, pauseButton(page));
  await howButton(page).hover();
  await pointerAway(page);
  await barStays(page);

  await focusAway(page);
  await barHides(page);
});

// The bar redraws as the film plays, and the keyboard can move on between a redraw and what the player does after it.
test("the keyboard moving on just as the bar redraws leaves the bar showing", async ({ page }) => {
  await open(page);
  await keyboardOnto(page, pauseButton(page));
  await page.keyboard.press("Tab");
  await expect(pauseButton(page)).not.toBeFocused();
  const timeline = page.getByRole("slider", { name: words["player.timeline"]() });
  const pause = await pauseButton(page).elementHandle();
  await timeline.evaluate((element, control) => new Promise<void>((resolve) => {
    const redraws = new MutationObserver(() => {
      redraws.disconnect();
      (control as HTMLElement | null)?.focus();
      resolve();
    });
    redraws.observe(element, { attributes: true });
  }), pause);
  expect(await ringed(pauseButton(page))).toBe(true);
  await barStays(page);

  await focusAway(page);
  await barHides(page);
});

test("after a click on the control the keyboard is on, the bar stays for as long as the ring does", async ({ page }) => {
  await open(page);
  const skipBack = button(page, words["action.skipBack"]({ count: 10 }));
  await keyboardOnto(page, skipBack);
  await skipBack.click();
  await pointerAway(page);

  if (await ringed(skipBack)) {
    await barStays(page);
    await focusAway(page);
  }
  await barHides(page);
});

// Nothing in the player moves a control today. It is the one way found to take the focus, and the ring with it, with no
// blur from a control that stays in the page: Firefox and WebKit say nothing of it.
test("a control that loses the focus with no blur lets the bar go", async ({ page }) => {
  await open(page);
  await keyboardOnto(page, howButton(page));
  await howButton(page).evaluate((element) => element.parentElement?.append(element));
  await expect(howButton(page)).not.toBeFocused();
  await barHides(page);
});

test("after Escape closes a menu the pointer opened, the bar hides unless the keyboard still rings its button", async ({ page }) => {
  await open(page);
  await howButton(page).click();
  await expect(howMenu(page)).toBeVisible();
  await pointerAway(page);
  await page.keyboard.press("Escape");
  await expect(howButton(page)).toBeFocused();

  // Browsers differ on whether focus that comes back this way shows its ring; the ring is what holds.
  if (await ringed(howButton(page))) {
    await barStays(page);
    await focusAway(page);
  }
  await barHides(page);
});

test("after Escape with the pointer still on the menu's button, the pointer holds the bar until it leaves", async ({ page }) => {
  await open(page);
  await howButton(page).click();
  await expect(howMenu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(howButton(page)).toBeFocused();
  await barStays(page);
  await focusAway(page);
  await barStays(page);

  await pointerAway(page);
  await barHides(page);
});

test("a control that moves from under a resting pointer lets the bar go", async ({ page }) => {
  await open(page);
  await howButton(page).hover();
  await barStays(page);

  await page.setViewportSize({ width: 1500, height: 900 });
  await barHides(page);
});

test("a film that fails with the keyboard on the bar leaves nothing holding it when it is tried again", async ({ page }) => {
  await open(page);
  await keyboardOnto(page, howButton(page));
  await failTheFilm(page);
  await tryAgain(page);
  await barHides(page);
});

test("the offer of the next episode leaving from under the keyboard lets the bar go", async ({ page }) => {
  await open(page, episode);
  const timeline = page.getByRole("slider", { name: words["player.timeline"]() });
  const length = Number(await timeline.getAttribute("max"));
  await timeline.fill(String(length - 12));
  await focusAway(page);
  await pointerAway(page);
  const playNow = button(page, words["action.playNow"]());
  await keyboardOnto(page, playNow);

  await video(page).evaluate((element: HTMLVideoElement) => {
    element.currentTime = 2;
  });
  await expect(playNow).toHaveCount(0);
  await barHides(page);
});

test.describe("with a touch screen and a mouse", () => {
  test.use({ hasTouch: true });

  test("a tap on the picture lets go of a mouse left resting on the bar", async ({ page }) => {
    await open(page);
    await pauseButton(page).hover();
    await barStays(page);

    const size = page.viewportSize() ?? { width: 0, height: 0 };
    await page.touchscreen.tap(size.width / 2, size.height / 2);
    await expect(player(page)).toHaveAttribute("data-band", "hidden");
  });
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test.skip(({ browserName }) => browserName === "firefox", "Firefox switches no pointer media query for a touch screen, so it is never a phone");

  test("a double-tap on a side of the picture skips and leaves the bar, and a single tap still shows and hides it", async ({ page }) => {
    await open(page);
    // Stopped here, only runFor moves the app's timers, so the host's load never turns a double-tap into two taps.
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
    const tap = (x: number) => page.touchscreen.tap(x, 422);
    const [left, middle, right] = [40, 195, 350];
    const arrow = page.locator(".skip-arrow");
    const shown = (state: "shown" | "hidden") => expect(player(page)).toHaveAttribute("data-band", state);
    const at = async (seconds: number) => {
      await expect.poll(() => currentTime(page)).toBeGreaterThanOrEqual(seconds);
      expect(await currentTime(page)).toBeLessThan(seconds + 4);
    };

    await tap(middle);
    await shown("hidden");
    await video(page).evaluate((element: HTMLVideoElement) => {
      element.currentTime = 5;
    });

    await tap(right);
    await tap(right);
    await expect(arrow).toHaveText("10");
    await at(15);
    await tap(right);
    await expect(arrow).toHaveText("20");
    await at(25);
    await tap(left);
    await tap(left);
    await expect(arrow).toHaveText("10");
    await expect(arrow).toHaveAttribute("data-side", "back");
    await at(15);
    await shown("hidden");

    await expect.poll(async () => {
      await page.clock.runFor(500);
      return arrow.count();
    }).toBe(0);

    // On a side, one tap waits for a second before it brings the bar.
    await tap(right);
    await page.clock.runFor(200);
    await shown("hidden");
    await page.clock.runFor(100);
    await shown("shown");

    // The skip buttons are still there for the keyboard, which shows the one it is on.
    const skipBack = button(page, words["action.skipBack"]({ count: 10 }));
    await expect(skipBack).toHaveCSS("opacity", "0");
    await keyboardOnto(page, skipBack);
    await expect(skipBack).toHaveCSS("opacity", "1");
  });

  test("a skip the stream is slow to follow shows the arrow loading, and paused the loader, until the film is back", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Every segment from 6 s on, so the skip lands in one that has not come.
    await page.route(/\/films\/hls\/video\/seg([3-9]|\d\d)\.m4s/, async (route) => {
      await held;
      await route.continue();
    });
    // The show's last episode: nothing is offered after it, so no offer brings the bar up mid-skip.
    await page.goto(`${appAddress}#/watch/saltmarsh-radio?season=3&episode=1`);
    await playing(page);
    await page.touchscreen.tap(195, 422);
    await expect(player(page)).toHaveAttribute("data-band", "hidden");

    await page.touchscreen.tap(350, 422);
    await page.touchscreen.tap(350, 422);
    await expect(page.locator(".skip-arrow")).toHaveAttribute("data-loading");
    await expect(page.getByRole("status").filter({ hasText: words["player.loading"]() })).toHaveCount(1);

    // Paused, the bar is up, and the O is the loader.
    await page.keyboard.press("k");
    await expect(page.locator(".loader")).toBeVisible();
    await expect(page.locator(".skip-arrow")).toHaveCount(0);

    release();
    await expect(page.locator(".loader")).toHaveCount(0);
    await expect(page.locator(".skip-arrow")).toHaveCount(0);
  });

  test("a tap on a side just as the bar hides itself leaves it hidden", async ({ page }) => {
    await open(page);
    await page.touchscreen.tap(195, 422);
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
    await page.touchscreen.tap(195, 422);
    await expect(player(page)).toHaveAttribute("data-band", "shown");
    await page.clock.runFor(4_900);
    await page.touchscreen.tap(350, 422);
    await page.clock.runFor(100);
    await expect(player(page)).toHaveAttribute("data-band", "hidden");
    await page.clock.runFor(200);
    await expect(player(page)).toHaveAttribute("data-band", "hidden");
  });

  test("a double-tap on the next episode's card does not skip", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await page.goto(episode);
    await playing(page);
    // Paused, so the count stands still.
    await video(page).evaluate((element: HTMLVideoElement) => {
      element.pause();
      element.currentTime = element.duration - 9;
    });
    const card = await page.getByRole("group", { name: words["action.nextEpisode"]() }).boundingBox();
    if (!card) throw new Error("No offer to tap");
    const from = await currentTime(page);
    // A blank part of the card, over the picture's right third.
    const [x, y] = [card.x + card.width - 100, card.y + 8];
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
    await expect(page.locator(".skip-arrow")).toHaveCount(0);
    expect(await currentTime(page)).toBeLessThan(from + 1);
    await expect(page).toHaveURL(episode);
  });
});
