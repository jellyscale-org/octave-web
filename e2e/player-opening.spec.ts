import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { appAddress, emptyBrowser } from "./servers.ts";
import { choose, putTabAway } from "./who.ts";

// A film starting: its first segment is held, so the player waits on the O until the test lets it go.
const stream = `${appAddress}#/watch/saltmarsh-radio`;
const firstSegment = "**/films/hls/video/seg0.m4s";

const video = (page: Page) => page.locator("video");
const loader = (page: Page) => page.locator(".loader");
const controls = (page: Page) => page.locator(".player__controls");
const said = (page: Page) => page.getByRole("status").filter({ hasText: words["player.loading"]() });
const turning = (page: Page) =>
  page.locator(".loader__turn").evaluate((lights) => lights.getAnimations().some((animation) => animation.playState === "running"));

async function holdFirstSegment(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(firstSegment, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

interface Step {
  step: string | undefined;
  at: number;
  paused: boolean;
  time: number;
}

interface Watched {
  steps: Step[];
  playedAt: number[];
  bandShown: boolean;
}

// Notes, in the page, each step of the opening as it begins, with the film's state then, when the film is played, and
// whether the bar ever shows.
async function watchOpening(page: Page) {
  await page.evaluate(() => {
    const player = document.querySelector<HTMLElement>(".player");
    const film = document.querySelector("video");
    if (!player || !film) throw new Error("No player to watch");
    const watched: Watched = { steps: [], playedAt: [], bandShown: false };
    Object.assign(window, { watched });
    const note = () => {
      const step = player.dataset["opening"];
      if (watched.steps.at(-1)?.step === step && watched.steps.length > 0) return;
      watched.steps.push({ step, at: performance.now(), paused: film.paused, time: film.currentTime });
    };
    new MutationObserver(note).observe(player, { attributes: true, attributeFilter: ["data-opening"] });
    new MutationObserver(() => {
      if (player.dataset["band"] === "shown") watched.bandShown = true;
    }).observe(player, { attributes: true, attributeFilter: ["data-band"] });
    film.addEventListener("play", () => watched.playedAt.push(performance.now()));
    note();
  });
}

const watched = (page: Page) => page.evaluate(() => (window as unknown as { watched: Watched }).watched);

// The O turned rose and opened onto the film's first frame, held there: it plays only once the O has opened, 1.8 s
// in, and the bar never shows between the two.
async function expectHeldOpening(page: Page) {
  const seen = await watched(page);
  expect(seen.steps.map((each) => each.step)).toEqual(["waiting", "rose", undefined]);
  const [, opening, opened] = seen.steps;
  expect(opening?.paused).toBe(true);
  expect(opening?.time).toBe(0);
  expect(seen.playedAt).toHaveLength(1);
  // Each step is seen once the page has drawn it, a little after its timer started, so the gaps run a little short.
  expect((seen.playedAt[0] ?? 0) - (opening?.at ?? 0)).toBeGreaterThanOrEqual(1700);
  expect((opened?.at ?? 0) - (opening?.at ?? 0)).toBeGreaterThanOrEqual(1700);
  expect(seen.bandShown).toBe(false);
}

test("a film starts under the O on black, said once, and opens onto its held first frame with the bar hidden", async ({ page }) => {
  test.setTimeout(45_000);
  const release = await holdFirstSegment(page);
  await page.goto(stream);
  await expect(loader(page)).toBeVisible();
  await expect(said(page)).toHaveCount(1);
  expect(await turning(page)).toBe(true);
  await expect(controls(page)).toBeHidden();
  await watchOpening(page);

  release();
  await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
  await expectHeldOpening(page);
  await expect(said(page)).toHaveCount(0);

  // The film runs on, and no bar comes with the start.
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.5);
  await expect(page.locator(".player")).toHaveAttribute("data-band", "hidden");
  await expect(controls(page)).toBeHidden();
});

interface Moment {
  atMs: number;
  filled: number;
  grown: number;
  coverGrown: number;
  covered: number;
  film: number;
  glowing: boolean;
  lightsShown: boolean;
}

// Freezes the rose opening as it begins and reads what it shows at each moment, the lights left turning: how far the
// rose has filled the O, how far the O has grown, how far the black around its counter and the film have come in, and
// whether the glow and the lights show.
function openingMoments(page: Page, times: number[]) {
  return page.evaluate(
    (atTimes) =>
      new Promise<{ turning: boolean; reach: number; coverUnderGlow: boolean; moments: Moment[] }>((resolve) => {
        const player = document.querySelector<HTMLElement>(".player");
        if (!player) throw new Error("No player to watch");
        const observer = new MutationObserver(() => {
          const mark = player.querySelector<SVGSVGElement>(".loader__o");
          const solid = player.querySelector(".loader__solid");
          const cover = player.querySelector(".loader__cover");
          const coverDrawing = cover?.closest("svg");
          const lights = player.querySelector(".loader__lights");
          const turn = player.querySelector(".loader__turn");
          const film = player.querySelector("video");
          if (player.dataset["opening"] !== "rose" || !mark || !solid || !cover || !coverDrawing || !lights || !turn || !film) return;
          observer.disconnect();
          const opening = player
            .getAnimations({ subtree: true })
            .filter((animation) => animation instanceof CSSAnimation && animation.animationName !== "loader-turn");
          opening.forEach((animation) => animation.pause());
          const look = (element: Element) => getComputedStyle(element);
          const moments = atTimes.map((atMs) => {
            opening.forEach((animation) => {
              animation.currentTime = atMs;
            });
            return {
              atMs,
              filled: Number(look(solid).opacity),
              grown: new DOMMatrix(look(mark).transform).a,
              coverGrown: new DOMMatrix(look(coverDrawing).transform).a,
              covered: Number(look(cover).opacity),
              film: Number(look(film).opacity),
              glowing: look(mark).filter.includes("drop-shadow"),
              lightsShown: look(lights).opacity === "1",
            };
          });
          const turning = turn.getAnimations().some((animation) => animation.playState === "running");
          // The black is drawn apart from the glowing O and before it, so the glow paints over the black.
          const coverUnderGlow = coverDrawing !== mark && Boolean(coverDrawing.compareDocumentPosition(mark) & Node.DOCUMENT_POSITION_FOLLOWING);
          resolve({ turning, reach: Number(getComputedStyle(mark).getPropertyValue("--loader-grow")), coverUnderGlow, moments });
        });
        observer.observe(player, { attributes: true, attributeFilter: ["data-opening"] });
      }),
    times,
  );
}

// How far an even ease, cubic-bezier(.55, 0, .35, 1), has gone a quarter, half and three quarters of the way in.
const evenEase = { quarter: 0.101, half: 0.591, threeQuarters: 0.934 };

test("the O fills rose over the turning lights, holds, then grows past the edges on an even ease as the film fades in and its glow fades", async ({ page }) => {
  test.setTimeout(45_000);
  const release = await holdFirstSegment(page);
  await page.goto(stream);
  await expect(loader(page)).toBeVisible();
  const sampling = openingMoments(page, [0, 300, 600, 840, 850, 875, 899, 925, 955, 1125, 1350, 1450, 1575, 1800]);
  release();
  const { turning, reach, coverUnderGlow, moments } = await sampling;
  const at = (atMs: number) => {
    const moment = moments.find((each) => each.atMs === atMs);
    if (!moment) throw new Error(`Nothing read at ${atMs} ms`);
    return moment;
  };
  const grownBy = (atMs: number) => (at(atMs).grown - 1) / (reach - 1);

  // The rose fills the O over 600 ms while the lights keep turning beneath it, glowing, the film not yet shown.
  expect(turning).toBe(true);
  expect(at(0).filled).toBe(0);
  expect(at(300).filled).toBeGreaterThan(0.1);
  expect(at(300).filled).toBeLessThan(0.9);
  expect(at(600).filled).toBe(1);
  // It holds until 900 ms, not grown, the film still behind it until 850 ms.
  for (const atMs of [0, 300, 600, 840, 850, 875, 899]) {
    expect(at(atMs).grown).toBe(1);
    expect(at(atMs).glowing).toBe(true);
    expect(at(atMs).lightsShown).toBe(true);
  }
  for (const atMs of [0, 300, 600, 840]) expect(at(atMs).film).toBe(0);
  // From 850 ms to 950 ms, as the growth begins, the film fades in evenly inside the counter, the black already
  // around it, so none of the film shows outside the O.
  expect(at(850).covered).toBe(1);
  expect(at(850).film).toBeCloseTo(0, 1);
  expect(at(875).film).toBeCloseTo(0.25, 1);
  expect(at(899).film).toBeCloseTo(0.49, 1);
  expect(at(925).film).toBeCloseTo(0.75, 1);
  expect(at(955).film).toBe(1);
  // Then it grows over 900 ms on the even ease, the film in its counter, the glow gone 500 ms in.
  expect(reach).toBeGreaterThan(10);
  expect(grownBy(1125)).toBeCloseTo(evenEase.quarter, 1);
  expect(grownBy(1350)).toBeCloseTo(evenEase.half, 1);
  expect(grownBy(1575)).toBeCloseTo(evenEase.threeQuarters, 1);
  expect(at(1350).film).toBe(1);
  expect(at(1450).glowing).toBe(false);
  // The black around the counter grows with the O, beneath its glow, so the glow shows over the black as it fades.
  expect(coverUnderGlow).toBe(true);
  for (const moment of moments) expect(moment.coverGrown).toBeCloseTo(moment.grown, 2);
  // By 1.8 s its counter has cleared every corner of the player.
  expect(at(1800).grown).toBeCloseTo(reach, 1);
  expect(at(1800).filled).toBe(1);
});

test("with reduced motion the lights still turn, and the start is a 200 ms crossfade that plays at once", async ({ page }) => {
  test.setTimeout(45_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const release = await holdFirstSegment(page);
  await page.goto(stream);
  await expect(loader(page)).toBeVisible();
  expect(await turning(page)).toBe(true);
  await watchOpening(page);

  release();
  await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
  const seen = await watched(page);
  expect(seen.steps.map((each) => each.step)).toEqual(["waiting", "crossfade", undefined]);
  // The film plays as the crossfade begins, well inside its 200 ms, and the crossfade takes about 200 ms.
  const [, opening, opened] = seen.steps;
  expect(seen.playedAt).toHaveLength(1);
  expect((seen.playedAt[0] ?? Infinity) - (opening?.at ?? 0)).toBeLessThan(100);
  expect((opened?.at ?? 0) - (opening?.at ?? 0)).toBeGreaterThanOrEqual(150);
});

test("a film the viewer plays while the O opens still finishes opening", async ({ page }) => {
  test.setTimeout(45_000);
  const release = await holdFirstSegment(page);
  await page.goto(stream);
  await expect(loader(page)).toBeVisible();
  // Played the moment the O turns rose, as a click on the picture would.
  await page.evaluate(() => {
    const player = document.querySelector<HTMLElement>(".player");
    const film = document.querySelector("video");
    if (!player || !film) throw new Error("No player to watch");
    const observer = new MutationObserver(() => {
      if (player.dataset["opening"] !== "rose") return;
      observer.disconnect();
      film.play().catch(() => undefined);
    });
    observer.observe(player, { attributes: true, attributeFilter: ["data-opening"] });
  });

  release();
  await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(".player")).not.toHaveAttribute("data-opening");
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.5);
});

test("a film the viewer plays and pauses while the O opens stays paused once it has opened", async ({ page }) => {
  test.setTimeout(45_000);
  const release = await holdFirstSegment(page);
  await page.goto(stream);
  await expect(loader(page)).toBeVisible();
  await watchOpening(page);
  // Played the moment the O turns rose, then paused a moment later, as two clicks on the picture would.
  await page.evaluate(() => {
    const player = document.querySelector<HTMLElement>(".player");
    const film = document.querySelector("video");
    if (!player || !film) throw new Error("No player to watch");
    const observer = new MutationObserver(() => {
      if (player.dataset["opening"] !== "rose") return;
      observer.disconnect();
      film.play().catch(() => undefined);
      window.setTimeout(() => film.pause(), 200);
    });
    observer.observe(player, { attributes: true, attributeFilter: ["data-opening"] });
  });

  release();
  await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(".player")).not.toHaveAttribute("data-opening");
  const pausedAt = await video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
  await page.waitForTimeout(1_000);
  expect(await video(page).evaluate((element: HTMLVideoElement) => [element.paused, element.currentTime])).toEqual([true, pausedAt]);
  // Played once, by the viewer: the opening never plays it again.
  expect((await watched(page)).playedAt).toHaveLength(1);
});

test("a browser that refuses to play the film still opens onto it, paused, with the bar and Play", async ({ page }) => {
  test.setTimeout(45_000);
  // As a browser does that won't start a film with sound by itself.
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException("Refused", "NotAllowedError"));
  });
  await page.goto(stream);
  await expect(loader(page)).toBeVisible();
  await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(page.locator(".player")).not.toHaveAttribute("data-opening");
  expect(await video(page).evaluate((element: HTMLVideoElement) => [element.paused, element.currentTime])).toEqual([true, 0]);
  await expect(controls(page)).toBeVisible();
  await expect(page.getByRole("button", { name: words["action.play"](), exact: true })).toBeVisible();
});

// Past the time the player asks whether the browser is still fetching, while it still is.
test("a slow start still holds the first frame until the O opens, and plays no earlier", async ({ page }) => {
  test.setTimeout(45_000);
  const release = await holdFirstSegment(page);
  await page.goto(stream);
  await expect(loader(page)).toBeVisible();
  await watchOpening(page);
  await page.waitForTimeout(5_500);
  expect((await watched(page)).playedAt).toEqual([]);

  release();
  await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
  await expectHeldOpening(page);
});

// The film is held, never played, while it waits to open, so the player's own rule ends the start, not a stalled play.
// Until then only the O shows, and screen readers hear only "Loading". The episode is named under its show and place,
// and the player says it couldn't tell why. A first frame that comes after that changes nothing: the film stays
// stopped behind the error.
test("a start whose first frame never comes says it isn't starting, and a late frame never plays", async ({ page }) => {
  test.setTimeout(45_000);
  const release = await holdFirstSegment(page);
  await page.goto(stream);
  await expect(loader(page)).toBeVisible();
  await watchOpening(page);
  await page.waitForTimeout(10_000);
  await expect(loader(page)).toBeVisible();
  await expect(said(page)).toHaveCount(1);
  await expect(controls(page)).toBeHidden();
  const alert = page.getByRole("alert");
  await expect(alert).toHaveCount(0);

  await expect(alert.getByRole("heading")).toHaveText(
    words["reason.octave.not-starting.title"]({ kind: "episode", titleNamed: "yes", title: "Storm Signal" }),
    { timeout: 15_000 },
  );
  await expect(alert).toContainText(words["format.factPair"]({ first: "Saltmarsh Radio", rest: words["format.seasonEpisode"]({ season: 2, episode: 4 }) }));
  await expect(alert).toContainText(words["player.cause.unknown"]());
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeFocused();
  await expect(page.getByRole("link", { name: words["action.backToTitle"]({ title: "Saltmarsh Radio" }) })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
  await expect(loader(page)).toHaveCount(0);
  await expect(said(page)).toHaveCount(0);
  expect((await watched(page)).playedAt).toEqual([]);

  release();
  await page.waitForTimeout(2_000);
  expect((await watched(page)).playedAt).toEqual([]);
  expect(await video(page).evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
  await expect(alert).toBeVisible();
});

// Who's watching? came back: the film waits paused where it was, with Play, as long as the viewer does.
test.describe("a start that waits paused", () => {
  test.use({ storageState: emptyBrowser });

  test("keeps its Play and never gives up on a first frame that doesn't come", async ({ page }) => {
    test.setTimeout(60_000);
    let holding = false;
    // Routed from the start, so the browser's cache can't answer the second load.
    await page.route("**/films/file/film.webm", async (route) => {
      if (!holding) return route.continue();
    });
    await page.goto(appAddress);
    await choose(page, "Robin");
    await page.getByRole("button", { name: /^Play Glasshouse/ }).click();
    await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => !element.paused && element.currentTime > 0.5)).toBe(true);
    await putTabAway(page);
    holding = true;

    await choose(page, "Robin");
    await expect(page).toHaveURL(`${appAddress}#/watch/glasshouse`);
    const play = page.getByRole("button", { name: words["action.play"](), exact: true });
    await expect(play).toBeVisible();
    await page.waitForTimeout(17_000);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(play).toBeVisible();
    expect(await video(page).evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
  });
});

test("pointer movement, a key or Tab shows the bar while the film starts, with the O still there", async ({ page }) => {
  test.setTimeout(45_000);
  const release = await holdFirstSegment(page);
  await page.goto(stream);
  await expect(loader(page)).toBeVisible();
  await expect(controls(page)).toBeHidden();

  await page.mouse.move(100, 100);
  await page.mouse.move(140, 140);
  await expect(controls(page)).toBeVisible();
  await expect(loader(page)).toBeVisible();

  // Hidden again by Escape, a key brings it back.
  await page.keyboard.press("Escape");
  await expect(controls(page)).toBeHidden();
  await page.keyboard.press("Shift");
  await expect(controls(page)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(controls(page)).toBeHidden();
  await page.keyboard.press("Tab");
  await expect(page.locator(".player-top").getByRole("link")).toBeFocused();
  await expect(controls(page)).toBeVisible();
  release();
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  test("a touch shows the bar while the film starts", async ({ page }) => {
    test.setTimeout(45_000);
    const release = await holdFirstSegment(page);
    await page.goto(stream);
    await expect(loader(page)).toBeVisible();
    await expect(controls(page)).toBeHidden();

    await video(page).tap();
    await expect(controls(page)).toBeVisible();
    await expect(loader(page)).toBeVisible();
    release();
  });
});
