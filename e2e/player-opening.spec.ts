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
}

// Notes, in the page, each step of the opening as it begins, with the film's state then, and when the film is played.
async function watchOpening(page: Page) {
  await page.evaluate(() => {
    const player = document.querySelector<HTMLElement>(".player");
    const film = document.querySelector("video");
    if (!player || !film) throw new Error("No player to watch");
    const watched: Watched = { steps: [], playedAt: [] };
    Object.assign(window, { watched });
    const note = () => {
      const step = player.dataset["opening"];
      if (watched.steps.at(-1)?.step === step && watched.steps.length > 0) return;
      watched.steps.push({ step, at: performance.now(), paused: film.paused, time: film.currentTime });
    };
    new MutationObserver(note).observe(player, { attributes: true, attributeFilter: ["data-opening"] });
    film.addEventListener("play", () => watched.playedAt.push(performance.now()));
    note();
  });
}

const watched = (page: Page) => page.evaluate(() => (window as unknown as { watched: Watched }).watched);

// The film opened through the O onto its first frame, held there: it plays only as the O begins to grow, 400 ms in,
// and the opening ends about 800 ms in.
async function expectHeldOpening(page: Page) {
  const seen = await watched(page);
  expect(seen.steps.map((each) => each.step)).toEqual(["waiting", "s3", undefined]);
  const [, opening, opened] = seen.steps;
  expect(opening?.paused).toBe(true);
  expect(opening?.time).toBe(0);
  expect(seen.playedAt).toHaveLength(1);
  // Each step is seen once the page has drawn it, a little after its timer started, so the gaps run a little short.
  expect((seen.playedAt[0] ?? 0) - (opening?.at ?? 0)).toBeGreaterThanOrEqual(300);
  expect((opened?.at ?? 0) - (opening?.at ?? 0)).toBeGreaterThanOrEqual(700);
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
