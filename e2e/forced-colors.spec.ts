import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, screenReady, showTheBand } from "./ready.ts";
import { field, openAsOperator, openWindow } from "./rightFilm.ts";
import { appAddress, emptyBrowser, releaseAddress } from "./servers.ts";

// Under Windows high contrast the browser replaces the app's colors with the system's, and fills disappear: what
// a viewer there can still tell apart is edges, outlines and system colors. Each test asks for one of those edges
// to be there, at the width and with the color the design gives it, on the screens a viewer meets first.

const props = [
  "background-color",
  "background-image",
  "border-top-color",
  "border-top-width",
  "border-top-style",
  "color",
  "fill",
  "outline-color",
  "outline-style",
  "outline-width",
  "forced-color-adjust",
] as const;

type StyleProp = (typeof props)[number];

async function styleOf(page: Page, selector: string, pseudo = ""): Promise<Record<StyleProp, string>> {
  return page.evaluate(
    ([sel, ps, wanted]) => {
      const element = document.querySelector(sel);
      if (!element) throw new Error(`Nothing matches ${sel}`);
      const style = getComputedStyle(element, ps || undefined);
      return Object.fromEntries(wanted.map((prop) => [prop, style.getPropertyValue(prop)]));
    },
    [selector, pseudo, [...props]] as const,
  ) as Promise<Record<StyleProp, string>>;
}

// The same hue at full strength; a faded forced mapping (alpha under 1) is not the system's color.
function isOpaque(color: string): boolean {
  const match = /^rgba\(\d+, \d+, \d+, ([\d.]+)\)$/.exec(color);
  return !match || Number(match[1]) === 1;
}

function channels(color: string): [number, number, number] {
  const rgb = /^rgba?\((\d+), (\d+), (\d+)/.exec(color);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  const hex = /^#([0-9a-f]{6})/i.exec(color);
  if (hex) return [0, 2, 4].map((at) => Number.parseInt(hex[1]?.slice(at, at + 2) ?? "0", 16)) as [number, number, number];
  throw new Error(`No channels in ${color}`);
}

// A system color as the browser's own palette gives it, read off a canvas: the emulation's Highlight carries an
// alpha, so hue is compared by channel, never by string.
async function systemColor(page: Page, name: string): Promise<[number, number, number]> {
  const named = await page.evaluate((color) => {
    const context = document.createElement("canvas").getContext("2d");
    if (!context) throw new Error("No canvas context");
    context.fillStyle = color;
    return context.fillStyle;
  }, name);
  return channels(named);
}

const highlight = (page: Page) => systemColor(page, "Highlight");

function expectHighlight(actual: string, expected: [number, number, number]) {
  expect(channels(actual)).toEqual(expected);
}

async function canvasColor(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
}

// A programmatic focus is not the keyboard's, so step away and back to earn the focus-visible ring.
async function focusByKeyboard(page: Page, selector: string) {
  const control = page.locator(selector).first();
  await control.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(control).toBeFocused();
  expect(await control.evaluate((element) => element.matches(":focus-visible"))).toBe(true);
}

test.use({ forcedColors: "active" });
// Playwright emulates forced colors in Chromium alone; elsewhere the media never turns active.
test.beforeEach(({ browserName }) => {
  test.skip(browserName !== "chromium", "Only Chromium emulates forced colors");
});

test("the title page keeps its Play disc, its More's edge, the current tab's mark, its icons and the wordmark", async ({ page }) => {
  await page.goto(`${appAddress}#/title/glasshouse`);
  await screenReady(page);
  const canvas = await canvasColor(page);

  // The disc is the one filled thing on the button: in system colors it is Highlight with a HighlightText glyph,
  // and the ring round it keeps the place as a Highlight arc on the rest.
  const disc = await styleOf(page, ".play-button__disc");
  const button = await styleOf(page, ".play-button");
  expect(disc["background-color"]).not.toBe(button["background-color"]);
  expectHighlight(disc["background-color"], await highlight(page));
  expect(disc.color).not.toBe(disc["background-color"]);
  const discIcon = await styleOf(page, ".play-button__disc .icon");
  expect(discIcon["background-color"]).not.toBe(disc["background-color"]);

  // More is a disc of its own: with its fill gone it keeps a 1 px edge.
  const more = await styleOf(page, ".title-more .icon-button");
  expect(more["border-top-width"]).toBe("1px");
  expect(more["border-top-style"]).toBe("solid");
  expect(isOpaque(more["border-top-color"])).toBe(true);

  // The current tab is marked by its underline alone.
  const mark = await styleOf(page, ".nav__link--current", "::after");
  expect(mark["background-color"]).not.toBe(canvas);
  expectHighlight(mark["background-color"], await highlight(page));

  // The account button is the profile's disc: with its fill gone it keeps a 1 px edge, and its initial shows.
  const accountDisc = await styleOf(page, ".header__account .person-disc");
  expect(accountDisc["border-top-width"]).toBe("1px");
  expect(isOpaque(accountDisc["border-top-color"])).toBe(true);
  expect(accountDisc.color).not.toBe(canvas);
  const brand = await styleOf(page, ".header__brand");
  expect(brand["background-color"]).not.toBe(canvas);

  // Keyboard focus is the Highlight ring, at full strength.
  await focusByKeyboard(page, ".play-button");
  const focused = await styleOf(page, ".play-button");
  expect(focused["outline-width"]).toBe("3px");
  expect(focused["outline-style"]).toBe("solid");
  expectHighlight(focused["outline-color"], await highlight(page));

  // The search icon is drawn in the page, painted by its fill: the system's text color, which reads on its canvas.
  // Read on a light palette, where a gray meant for a dark ground would be lost.
  await page.emulateMedia({ colorScheme: "light" });
  const searchIcon = await styleOf(page, ".header__search .icon");
  expect(isOpaque(searchIcon.fill)).toBe(true);
  expect(channels(searchIcon.fill)).toEqual(await systemColor(page, "CanvasText"));
  expect(searchIcon["forced-color-adjust"]).toBe("none");
});

test("the match window's search icon takes the system's text color", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await openAsOperator(page);
  await openWindow(page);
  // The field is drawn only once the server has said what the title is matched to.
  await expect(field(page)).toBeVisible();
  const icon = await styleOf(page, ".match__field .icon");
  expect(channels(icon.fill)).toEqual(await systemColor(page, "CanvasText"));
});

test("the player keeps a surface behind its words, a seek bar whose place can be told, and a readable cue", async ({ page }) => {
  await page.goto(`${appAddress}#/watch/glasshouse`);
  await filmOpened(page);
  await showTheBand(page);
  await page.keyboard.press("k");
  await expect.poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.paused)).toBe(true);

  // The panel is a surface over the picture: opaque Canvas with a CanvasText edge, whatever the film shows.
  const panel = await styleOf(page, ".player-panel");
  expect(isOpaque(panel["background-color"])).toBe(true);
  expect(panel["border-top-width"]).toBe("1px");
  expect(panel["border-top-style"]).toBe("solid");

  // Back stands over the picture on its own disc: opaque, with a ButtonText edge.
  const back = await styleOf(page, ".player-icon--back");
  expect(isOpaque(back["background-color"])).toBe(true);
  expect(back["border-top-width"]).toBe("1px");

  // Masked player glyphs keep their currentColor.
  const glyph = await styleOf(page, ".player__controls .player-icon__glyph");
  expect(glyph["background-color"]).not.toBe(await canvasColor(page));

  // The seek bar: a CanvasText-outlined track, the played part in Highlight, the knob in CanvasText.
  const track = await styleOf(page, ".timeline__track");
  const fill = await styleOf(page, ".timeline__fill");
  const knob = await styleOf(page, ".timeline__knob");
  expect(track["border-top-width"]).toBe("1px");
  expect(track["border-top-style"]).toBe("solid");
  expect(fill["background-color"]).not.toBe(track["background-color"]);
  expectHighlight(fill["background-color"], await highlight(page));
  expect(knob["background-color"]).not.toBe(track["background-color"]);
  expect(knob["background-color"]).not.toBe(fill["background-color"]);

  // The volume's place is its thumb on its track; the pseudo-element's computed read does not show the
  // thumb the browser draws, so the capture carries that one.

  // The focused seek bar wears the Highlight ring.
  await focusByKeyboard(page, ".timeline__slider");
  const slider = await styleOf(page, ".timeline__slider");
  expect(slider["outline-width"]).toBe("3px");
  expectHighlight(slider["outline-color"], await highlight(page));

  // The film itself keeps its own colors.
  const picture = await styleOf(page, ".player__picture");
  expect(picture["forced-color-adjust"]).toBe("none");

  // A cue sits on its own Canvas backplate in CanvasText, over any frame.
  await page.keyboard.press("c");
  await expect.poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => {
    const showing = [...video.textTracks].find((track) => track.mode === "showing");
    const cue = showing?.activeCues?.[0];
    return cue instanceof VTTCue ? cue.text : "";
  })).toContain("subtitle");
  const cue = await styleOf(page, "video", "::cue");
  expect(cue["forced-color-adjust"]).toBe("none");
  // The plate is drawn by the browser inside the video, where a computed read cannot fully see it; the rule
  // that puts the plate on Canvas is the guard here, and the capture shows the plate itself.
  expect(cue.color).not.toBe("rgba(0, 0, 0, 0)");
});

interface OpeningColors {
  solid: string;
  rose: string;
  magenta: string;
  track: string;
  cover: string;
  ground: string;
  glows: [number, number, number][];
}

// Holds the film's first segment until the page is watching, then freezes the rose opening while the O holds,
// filled, and reads the colors its parts are drawn in.
async function roseOpeningColors(page: Page): Promise<OpeningColors> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/films/hls/video/seg0.m4s", async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`${appAddress}#/watch/saltmarsh-radio`);
  await expect(page.locator(".loader")).toBeVisible();
  const reading = page.evaluate(
    () =>
      new Promise<OpeningColors>((resolve) => {
        const player = document.querySelector<HTMLElement>(".player");
        if (!player) throw new Error("No player to watch");
        const observer = new MutationObserver(() => {
          if (player.dataset["opening"] !== "rose") return;
          observer.disconnect();
          player.getAnimations({ subtree: true }).forEach((animation) => {
            animation.pause();
            animation.currentTime = 750;
          });
          const look = (selector: string) => {
            const element = player.querySelector(selector);
            if (!element) throw new Error(`Nothing matches ${selector}`);
            return getComputedStyle(element);
          };
          // A glow's color is mixed with transparent and may be given in any color space: painted at full strength,
          // its hue reads in plain channels.
          const painted = (color: string): [number, number, number] => {
            const canvas = document.createElement("canvas");
            canvas.width = 1;
            canvas.height = 1;
            const context = canvas.getContext("2d");
            if (!context) throw new Error("No canvas context");
            context.fillStyle = color.replace(/\s*\/[^)]*\)$/, ")");
            context.fillRect(0, 0, 1, 1);
            const [red = 0, green = 0, blue = 0] = context.getImageData(0, 0, 1, 1).data;
            return [red, green, blue];
          };
          const glows = look(".loader__o").filter.match(/(?<=drop-shadow\()[a-z]+\([^)]*\)/g) ?? [];
          resolve({
            solid: look(".loader__solid").fill,
            rose: look(".loader__rose").fill,
            magenta: look(".loader__magenta").fill,
            track: look(".loader__track").fill,
            cover: look(".loader__cover").fill,
            ground: getComputedStyle(player).backgroundColor,
            glows: glows.map(painted),
          });
        });
        observer.observe(player, { attributes: true, attributeFilter: ["data-opening"] });
      }),
  );
  release();
  return reading;
}

// A light palette, where the player's ground is no longer black.
test.describe("on a light high-contrast palette", () => {
  test.use({ colorScheme: "light" });

  test("the loader's lights are one Highlight light on a CanvasText track, and the O fills Highlight as the film opens", async ({ page }) => {
    test.setTimeout(45_000);
    const colors = await roseOpeningColors(page);
    const highlighted = await highlight(page);

    expectHighlight(colors.solid, highlighted);
    expectHighlight(colors.rose, highlighted);
    expectHighlight(colors.magenta, highlighted);
    expect(channels(colors.track)).toEqual(await systemColor(page, "CanvasText"));
    // The glow round the filled O is Highlight too, with no rose or magenta left in it.
    expect(colors.glows).toHaveLength(2);
    for (const glow of colors.glows) {
      glow.forEach((channel, index) => expect(Math.abs(channel - (highlighted[index] ?? 0))).toBeLessThanOrEqual(1));
    }
    // Around the counter, the O opens onto the ground the player stands on, not a black one.
    expect(channels(colors.cover)).toEqual(channels(colors.ground));
    expect(channels(colors.ground)).toEqual(await systemColor(page, "Canvas"));

    // The film keeps its own colors, so it opens in the counter as it always does.
    const picture = await styleOf(page, ".player__picture");
    expect(picture["forced-color-adjust"]).toBe("none");
  });
});

test("the Subtitles and audio menu keeps its edge, its chosen row's border and check, and the focus ring", async ({ page }) => {
  await page.goto(`${appAddress}#/watch/saltmarsh-radio`);
  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  const menu = page.getByRole("menu", { name: words["heading.subtitlesAndAudio"]() });
  await expect(menu).toBeVisible();

  const box = await styleOf(page, ".player-menu");
  expect(box["border-top-width"]).toBe("1px");
  expect(box["border-top-style"]).toBe("solid");
  expect(isOpaque(box["border-top-color"])).toBe(true);

  // The choice in use: a 2 px Highlight border, and its check kept.
  const chosen = page.locator(".player-choice[aria-checked='true']").first();
  await expect(chosen).toBeVisible();
  const chosenStyle = await styleOf(page, ".player-choice[aria-checked='true']");
  expect(chosenStyle["border-top-width"]).toBe("2px");
  expect(chosenStyle["border-top-style"]).toBe("solid");
  expectHighlight(chosenStyle["border-top-color"], await highlight(page));
  const check = await styleOf(page, ".player-choice[aria-checked='true']", "::after");
  expect(check["background-color"]).not.toBe(box["background-color"]);
  expect(check["forced-color-adjust"]).toBe("none");

  // The row the keyboard moves to wears the ring.
  await page.keyboard.press("ArrowDown");
  const focusedStyle = await page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement)) throw new Error("Nothing focused");
    const style = getComputedStyle(element);
    return { className: element.className, width: style.outlineWidth, kind: style.outlineStyle, color: style.outlineColor, visible: element.matches(":focus-visible") };
  });
  expect(focusedStyle.className).toContain("player-choice");
  expect(focusedStyle.width).toBe("3px");
  expect(focusedStyle.kind).toBe("solid");
  expectHighlight(focusedStyle.color, await highlight(page));
});

test.describe("sign-in", () => {
  test.use({ storageState: emptyBrowser });

  test("sign-in keeps the wordmark, and its button wears the focus ring", async ({ page }) => {
    await page.goto(`${releaseAddress}#/films`);
    const signIn = page.getByRole("button", { name: "Sign in", exact: true });
    await expect(signIn).toBeVisible();
    const canvas = await canvasColor(page);

    const wordmark = await styleOf(page, ".faint-wordmark");
    expect(wordmark["background-color"]).not.toBe(canvas);
    expect(wordmark["forced-color-adjust"]).toBe("none");

    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect(signIn).toBeFocused();
    const button = await styleOf(page, ".signed-out__button");
    expect(button["outline-width"]).toBe("3px");
    expect(button["outline-style"]).toBe("solid");
    expectHighlight(button["outline-color"], await highlight(page));
    // The button keeps its ButtonText edge once its fill is gone.
    expect(button["border-top-style"]).toBe("solid");
    expect(button["border-top-color"]).not.toBe(canvas);
  });

  test("the server address field shows its focus at 2 px and full strength", async ({ page }) => {
    await page.goto(`${releaseAddress}#/films`);
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await page.evaluate(() => history.replaceState({ octaveAddressStep: true }, "", location.href));
    await page.reload();
    const field = page.locator(".signed-out__field");
    await expect(field).toBeVisible();
    await focusByKeyboard(page, ".signed-out__field");
    const style = await styleOf(page, ".signed-out__field");
    // The field's focus sign is its 2 px edge; forced to the system's color it must be there and opaque.
    expect(Number.parseFloat(style["border-top-width"])).toBeGreaterThanOrEqual(2);
    expect(style["border-top-style"]).toBe("solid");
    expectHighlight(style["border-top-color"], await highlight(page));
  });
});
