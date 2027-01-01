import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { appAddress } from "./servers.ts";
import { filmOpened, showTheBand } from "./ready.ts";

// A phone or tablet browser: Play goes full screen and asks for landscape. Where the lock is refused, the player
// plays upright, Back and the names at the top and the times and the row at the foot, the picture clear between.
const filmPage = `${appAddress}#/title/glasshouse`;
const showPage = `${appAddress}#/title/saltmarsh-radio`;
const upright = { width: 390, height: 844 };
const sideways = { width: 844, height: 390 };

declare global {
  interface Window {
    orientationCalls: string[];
  }
}

// The browser grants or refuses the lock as the test says; every call is noted.
function answerLock(page: Page, answer: "grant" | "refuse") {
  return page.addInitScript((granted) => {
    window.orientationCalls = [];
    screen.orientation.lock = (orientation) => {
      window.orientationCalls.push(`lock ${orientation}`);
      if (granted) return Promise.resolve();
      return Promise.reject(new DOMException("The lock is refused.", "NotSupportedError"));
    };
    screen.orientation.unlock = () => {
      window.orientationCalls.push("unlock");
    };
  }, answer === "grant");
}

const orientationCalls = (page: Page) => page.evaluate(() => window.orientationCalls);
const fullScreenElement = (page: Page) => page.evaluate(() => document.fullscreenElement?.tagName ?? null);
const video = (page: Page) => page.locator("video");
const isPaused = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.paused);
const playedTo = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

// Where the browser will not start a film with sound, the player waits on Play, tapped as on a phone.
async function startPlaying(page: Page) {
  const play = button(page, words["action.play"]());
  await filmOpened(page);
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThan(0);
  if (await isPaused(page)) await play.tap();
  await expect.poll(() => playedTo(page)).toBeGreaterThan(0.5);
}

// Paused, the controls stay showing to be measured.
async function pauseWithControlsShown(page: Page) {
  await page.keyboard.press("k");
  await expect.poll(() => isPaused(page)).toBe(true);
  await expect(page.locator(".player")).toHaveAttribute("data-band", "shown");
  // The button's own label follows the pause a moment later.
  await expect(button(page, words["action.play"]())).toBeVisible();
}

async function playFirstEpisode(page: Page) {
  await page.goto(showPage);
  // A finger, as on a phone: a mouse left resting over the player would hold its controls.
  await page.getByRole("button", { name: /^Saltmarsh Radio, Play episode 1/ }).tap();
  await expect(page).toHaveURL(/#\/watch\//);
  await startPlaying(page);
}

interface Box {
  name: string;
  top: number;
  bottom: number;
  left: number;
  right: number;
}

// Every control and word the player draws, and where the picture itself is drawn inside the video element.
function drawn(page: Page): Promise<{ things: Box[]; picture: Box }> {
  return page.evaluate(() => {
    const place = (element: Element, name: string) => {
      const box = element.getBoundingClientRect();
      return { name, top: box.top, bottom: box.bottom, left: box.left, right: box.right };
    };
    const things = [...document.querySelectorAll(".player__controls :is(a, button, input, h1, p, .timeline__ends, .timeline__time, .timeline__remaining)")]
      .filter((element) => element.checkVisibility())
      .map((element) => place(element, element.getAttribute("aria-label") ?? element.textContent?.trim() ?? ""));
    const element = document.querySelector("video");
    if (!element) throw new Error("No video");
    const box = element.getBoundingClientRect();
    const scale = Math.min(box.width / element.videoWidth, box.height / element.videoHeight);
    const width = element.videoWidth * scale;
    const height = element.videoHeight * scale;
    const left = box.left + (box.width - width) / 2;
    const top = box.top + (box.height - height) / 2;
    return { things, picture: { name: "picture", top, bottom: top + height, left, right: left + width } };
  });
}

test.describe("on a phone", () => {
  test.use({ hasTouch: true });
  test.skip(({ browserName }) => browserName !== "chromium", "Firefox resizes the window to the screen in full screen, and WebKit's page has none on a phone");

  test("Play goes full screen and asks for landscape with no words; the next episode keeps both and Back releases them", async ({ page }) => {
    await answerLock(page, "grant");
    await page.setViewportSize(upright);
    await playFirstEpisode(page);

    await expect.poll(() => fullScreenElement(page)).toBe("HTML");
    expect(await orientationCalls(page)).toEqual(["lock landscape"]);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);

    await pauseWithControlsShown(page);
    // The full-screen button shows the state Play left the page in.
    await expect(button(page, words["action.exitFullScreen"]())).toBeVisible();
    await button(page, words["action.nextEpisode"]()).click();
    await expect(page).toHaveURL(/saltmarsh-radio@1\.2/);
    expect(await fullScreenElement(page)).toBe("HTML");
    expect(await orientationCalls(page)).toEqual(["lock landscape"]);

    await page.getByRole("link", { name: words["action.backToTitle"]({ title: "Saltmarsh Radio" }) }).click();
    await expect(page).toHaveURL(/#\/title\/saltmarsh-radio/);
    await expect.poll(() => fullScreenElement(page)).toBeNull();
    expect(await orientationCalls(page)).toEqual(["lock landscape", "unlock"]);
  });

  test("a click that opens the episode in another tab or window leaves this page out of full screen and unlocked", async ({ page }) => {
    await answerLock(page, "grant");
    await page.setViewportSize(upright);
    await page.goto(showPage);
    const episodeLink = page.locator(".episode-card__play, .episode-row__play").first();
    await expect(episodeLink).toBeVisible();

    const opened = page.context().waitForEvent("page");
    await episodeLink.click({ modifiers: ["ControlOrMeta"] });
    await (await opened).close();

    // A middle click opens a new tab too; browsers send it as auxclick, so this page never asks for full screen.
    await episodeLink.click({ button: "middle" });
    await page.waitForTimeout(500);

    await expect(page).toHaveURL(/#\/title\/saltmarsh-radio/);
    expect(await fullScreenElement(page)).toBeNull();
    expect(await orientationCalls(page)).toEqual([]);
  });

  test("the title menu's Play goes full screen only when it plays in this tab", async ({ page }) => {
    await answerLock(page, "grant");
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(appAddress);
    const card = page.getByRole("link", { name: /^Moon Through Cloud/ });
    const play = page.getByRole("menuitem", { name: words["action.play"](), exact: true });

    await card.click({ button: "right" });
    const opened = page.context().waitForEvent("page");
    await play.click({ modifiers: ["ControlOrMeta"] });
    await (await opened).close();
    await page.waitForTimeout(500);
    expect(await fullScreenElement(page)).toBeNull();
    expect(await orientationCalls(page)).toEqual([]);

    await card.click({ button: "right" });
    await play.click();
    await expect(page).toHaveURL(/#\/watch\//);
    await expect.poll(() => fullScreenElement(page)).toBe("HTML");
    await expect.poll(() => orientationCalls(page)).toEqual(["lock landscape"]);
  });

  test("held sideways under 500 px tall, the short bands leave out Mute, the volume and picture in picture", async ({ page }) => {
    await answerLock(page, "grant");
    await page.setViewportSize(sideways);
    await playFirstEpisode(page);
    await pauseWithControlsShown(page);
    await expect(page.locator(".player-panel--short")).toBeVisible();
    await expect(button(page, words["action.mute"]())).toHaveCount(0);
    await expect(page.getByRole("slider", { name: words["player.volume"]() })).toHaveCount(0);
    await expect(button(page, words["action.pictureInPicture"]())).toHaveCount(0);
  });

  test("Back and then Play at once still opens the new player sideways, however slowly the old full screen ends", async ({ page }) => {
    await answerLock(page, "grant");
    // The browser takes its time to leave full screen, as a phone's may.
    await page.addInitScript(() => {
      const leave = Document.prototype.exitFullscreen;
      Document.prototype.exitFullscreen = function () {
        return new Promise((resolve) => setTimeout(resolve, 400)).then(() => leave.call(this));
      };
    });
    await page.setViewportSize(upright);
    await playFirstEpisode(page);
    await expect.poll(() => fullScreenElement(page)).toBe("HTML");

    await showTheBand(page);
    await page.getByRole("link", { name: words["action.backToTitle"]({ title: "Saltmarsh Radio" }) }).click();
    await page.getByRole("button", { name: /^Saltmarsh Radio, Play episode 1/ }).tap();
    await expect(page).toHaveURL(/#\/watch\//);

    await expect.poll(() => orientationCalls(page)).toEqual(["lock landscape", "unlock", "lock landscape"]);
    await page.waitForTimeout(800);
    expect(await fullScreenElement(page)).toBe("HTML");
  });

  // 360×500 and 360×499 are short enough that the row wraps and the window is under 500 px tall: still upright.
  for (const size of [upright, { width: 360, height: 500 }, { width: 360, height: 499 }]) {
    test(`at ${size.width}×${size.height}, where the lock is refused, the player plays upright with the picture clear, and no Mute or picture in picture`, async ({ page }) => {
      await answerLock(page, "refuse");
      await page.setViewportSize(size);
      await playFirstEpisode(page);
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await pauseWithControlsShown(page);

      await expect(button(page, words["action.mute"]())).toHaveCount(0);
      await expect(page.getByRole("slider", { name: words["player.volume"]() })).toHaveCount(0);
      await expect(button(page, words["action.pictureInPicture"]())).toHaveCount(0);

      const { things, picture } = await drawn(page);
      // Clear of the picture by a focus ring's reach, 5 px, too. The two skip buttons are the exception: unseen
      // until the keyboard reaches them, they sit over the picture's sides.
      const ring = 5;
      const skips = [words["action.skipBack"]({ count: 10 }), words["action.skipForward"]({ count: 10 })];
      const over = things.filter((thing) => !skips.includes(thing.name) && thing.bottom + ring > picture.top && thing.top - ring < picture.bottom);
      expect(over).toEqual([]);
      const above = things.filter((thing) => thing.bottom <= picture.top).map((thing) => thing.name);
      expect(above).toEqual([words["action.backToTitle"]({ title: "Saltmarsh Radio" }), "Saltmarsh Radio", expect.stringMatching(/^Season 1, episode 1/)]);

      // Under the picture: the times either side of the timeline on one line, "Ends at" under them at the trailing
      // edge, then the row, in the approved order.
      const timeline = await page.getByRole("slider", { name: words["player.timeline"]() }).boundingBox();
      const ends = await page.getByText(/^Ends at /).boundingBox();
      if (!timeline || !ends) throw new Error("Nothing to measure");
      expect(ends.y).toBeGreaterThanOrEqual(timeline.y + timeline.height - 1);
      expect(size.width - (ends.x + ends.width)).toBeLessThan(size.width / 4);
      const row = await page.locator(".player-row button").evaluateAll((elements) => elements.map((element) => element.getAttribute("aria-label")));
      expect(row).toEqual([
        words["action.skipBack"]({ count: 10 }),
        words["action.play"](),
        words["action.skipForward"]({ count: 10 }),
        words["action.subtitlesAndAudio"](),
        words["action.nextEpisode"](),
        words["action.howItPlays"](),
        words["action.exitFullScreen"](),
      ]);

      // Playing, a tap on the picture hides the title and the controls together, leaving only the picture.
      await page.keyboard.press("k");
      await expect.poll(() => isPaused(page)).toBe(false);
      await page.touchscreen.tap(size.width / 2, size.height / 2);
      await expect(page.locator(".player")).toHaveAttribute("data-band", "hidden");
      await expect(page.getByRole("heading", { level: 1 })).toBeHidden();
      await expect(page.getByRole("link", { name: words["action.backToTitle"]({ title: "Saltmarsh Radio" }) })).toBeHidden();
    });
  }

  test("upright, the screen passes the automated accessibility check", async ({ page }) => {
    await answerLock(page, "refuse");
    await page.setViewportSize(upright);
    await playFirstEpisode(page);
    await pauseWithControlsShown(page);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);
  });

  test("turning the phone sideways switches to the short bands and playback goes on", async ({ page }) => {
    await answerLock(page, "refuse");
    await page.setViewportSize(upright);
    await playFirstEpisode(page);
    await video(page).evaluate((element) => element.setAttribute("data-before-turning", ""));

    await page.setViewportSize(sideways);
    const before = await playedTo(page);
    await expect.poll(() => playedTo(page)).toBeGreaterThan(before + 0.5);
    await expect(page.locator("video[data-before-turning]")).toHaveCount(1);
    expect(await isPaused(page)).toBe(false);

    // Sideways, "Ends at" joins Back in the top band; the row still leaves the volume and picture in picture to the
    // phone, and its full-screen button still shows the page in full screen.
    await pauseWithControlsShown(page);
    const back = await page.getByRole("link", { name: words["action.backToTitle"]({ title: "Saltmarsh Radio" }) }).boundingBox();
    const ends = await page.getByText(/^Ends at /).boundingBox();
    if (!back || !ends) throw new Error("Nothing to measure");
    expect(ends.y + ends.height).toBeLessThanOrEqual(back.y + back.height + 1);
    await expect(button(page, words["action.mute"]())).toHaveCount(0);
    await expect(button(page, words["action.pictureInPicture"]())).toHaveCount(0);
    await expect(button(page, words["action.exitFullScreen"]())).toBeVisible();
  });

  test("a tablet held sideways, taller than 500 px, keeps the regular bar with no Mute or picture in picture", async ({ page }) => {
    await answerLock(page, "grant");
    await page.setViewportSize({ width: 1024, height: 768 });
    await playFirstEpisode(page);
    await pauseWithControlsShown(page);

    // The title stays with the bar at the foot, below Back.
    const back = await page.getByRole("link", { name: words["action.backToTitle"]({ title: "Saltmarsh Radio" }) }).boundingBox();
    const heading = await page.getByRole("heading", { level: 1 }).boundingBox();
    if (!back || !heading) throw new Error("Nothing to measure");
    expect(heading.y).toBeGreaterThan(back.y + back.height);
    await expect(button(page, words["action.mute"]())).toHaveCount(0);
    await expect(page.getByRole("slider", { name: words["player.volume"]() })).toHaveCount(0);
    await expect(button(page, words["action.pictureInPicture"]())).toHaveCount(0);
  });

  // The row's buttons, in order, and how many lines they take. The skip buttons take no room in it.
  const rowShape = (page: Page) => page.locator(".player-row button").evaluateAll((elements, skips) => {
    const placed = elements.filter((element) => !skips.includes(element.getAttribute("aria-label") ?? ""));
    return {
      names: placed.map((element) => element.getAttribute("aria-label")),
      lines: new Set(placed.map((element) => Math.round(element.getBoundingClientRect().top))).size,
    };
  }, [words["action.skipBack"]({ count: 10 }), words["action.skipForward"]({ count: 10 })]);

  test("upright at 360 px wide an episode's five buttons keep to one row", async ({ page }) => {
    await answerLock(page, "refuse");
    await page.setViewportSize({ width: 360, height: 500 });
    await playFirstEpisode(page);
    await pauseWithControlsShown(page);
    const shape = await rowShape(page);
    expect(shape.names).toHaveLength(5);
    expect(shape.names).toContain(words["action.nextEpisode"]());
    expect(shape.lines).toBe(1);
  });

  test("upright at 320 px wide an episode's row keeps Next episode, its five on one line", async ({ page }) => {
    await answerLock(page, "refuse");
    await page.setViewportSize({ width: 320, height: 700 });
    await playFirstEpisode(page);
    await pauseWithControlsShown(page);
    const shape = await rowShape(page);
    expect(shape.names).toEqual([
      words["action.play"](),
      words["action.subtitlesAndAudio"](),
      words["action.nextEpisode"](),
      words["action.howItPlays"](),
      words["action.exitFullScreen"](),
    ]);
    expect(shape.lines).toBe(1);

    // Shift+N plays it too.
    await page.keyboard.press("Shift+N");
    await expect(page).toHaveURL(/saltmarsh-radio@1\.2/);
  });

  // 360×400 is too short for the bands to keep off the picture, so they draw over its foot while they show.
  for (const size of [upright, { width: 360, height: 400 }]) {
    test(`upright at ${size.width}×${size.height} the picture neither moves nor shrinks as the controls show and hide`, async ({ page }) => {
      await answerLock(page, "refuse");
      await page.setViewportSize(size);
      await playFirstEpisode(page);
      await pauseWithControlsShown(page);
      const shown = (await drawn(page)).picture;
      expect(shown.right - shown.left).toBeCloseTo(size.width, 0);

      await page.keyboard.press("k");
      await expect.poll(() => isPaused(page)).toBe(false);
      await page.touchscreen.tap(size.width / 2, size.height / 2);
      await expect(page.locator(".player")).toHaveAttribute("data-band", "hidden");
      expect((await drawn(page)).picture).toEqual(shown);
    });
  }

  test("upright at 320 px wide, the keyboard reaches every control the row keeps, each in the window", async ({ page }) => {
    await answerLock(page, "refuse");
    await page.setViewportSize({ width: 320, height: 700 });
    await playFirstEpisode(page);
    await pauseWithControlsShown(page);

    const expected = [
      words["action.backToTitle"]({ title: "Saltmarsh Radio" }),
      words["player.timeline"](),
      words["action.skipBack"]({ count: 10 }),
      words["action.play"](),
      words["action.skipForward"]({ count: 10 }),
      words["action.subtitlesAndAudio"](),
      words["action.nextEpisode"](),
      words["action.howItPlays"](),
      words["action.exitFullScreen"](),
    ];
    await page.getByRole("link", { name: expected[0] }).focus();
    const reached: string[] = [];
    for (const [index] of expected.entries()) {
      if (index > 0) await page.keyboard.press("Tab");
      const place = await page.locator(":focus").evaluate((element) => {
        const box = element.getBoundingClientRect();
        const inside = box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= window.innerHeight;
        return { name: element.getAttribute("aria-label") ?? "", inside };
      });
      reached.push(place.name);
      expect(place.inside, place.name).toBe(true);
    }
    expect(reached).toEqual(expected);
  });
});

test("with a mouse in a window as tall as a phone, Play stays in the page and the bar keeps Mute", async ({ page }) => {
  await answerLock(page, "grant");
  await page.setViewportSize(upright);
  await page.goto(filmPage);
  await page.getByRole("button", { name: /^Glasshouse, Play/ }).click();
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThan(0);

  expect(await fullScreenElement(page)).toBeNull();
  expect(await orientationCalls(page)).toEqual([]);
  await showTheBand(page);
  await expect(button(page, words["action.mute"]())).toBeVisible();
});

test("with a mouse in a window under 500 px tall, the short bands keep Mute, the volume and picture in picture", async ({ page }) => {
  await page.setViewportSize(sideways);
  await page.goto(`${appAddress}#/watch/saltmarsh-radio?season=1&episode=1`);
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThan(0);
  await page.keyboard.press("k");
  await expect(page.locator(".player-panel--short")).toBeVisible();
  await expect(button(page, words["action.mute"]()).or(button(page, words["action.unmute"]()))).toBeVisible();
  await expect(page.getByRole("slider", { name: words["player.volume"]() })).toBeVisible();
  const offered = await page.evaluate(() => document.pictureInPictureEnabled);
  await expect(button(page, words["action.pictureInPicture"]())).toHaveCount(offered ? 1 : 0);
});
