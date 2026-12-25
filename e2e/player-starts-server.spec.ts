import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// Every start of a film opens through the O, wherever in the film it starts; what only starts another playback of a
// film already open does not. A release build signed in to the local fake of jellyscale, whose films run 30 s. As it is
// 12 Rooms comes as a file; in French, or with `fake-film=converted`, as a stream that starts 2 s into the film.
test.use({ storageState: emptyBrowser });

const rooms = "film-rooms";
// The Harbour's first episode, which harbour-1-2 follows.
const firstEpisode = "9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12";
const streamStartSeconds = 2;

const video = (page: Page) => page.locator("video");
const loader = (page: Page) => page.locator(".loader");
const controls = (page: Page) => page.locator(".player__controls");
const resumedLine = (page: Page) => page.getByText(/^Resumed at /);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const isPaused = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.paused);
const french = (page: Page) => page.getByRole("menuitemradio", { name: "French 5.1, Opus", exact: true });

interface Step {
  step: string | undefined;
  at: number;
  paused: boolean;
  time: number;
}

interface Starts {
  steps: Step[];
  playedAt: number[];
  // The frames of the player now on the page that could be seen, by their own times.
  seen: number[];
}

// Notes in the page, from before the player is there, each step of an opening, when a film plays, and every frame that
// could be seen.
async function watchStarts(page: Page) {
  await page.addInitScript(() => {
    const starts: Starts = { steps: [], playedAt: [], seen: [] };
    Object.assign(window, { starts });
    const presented = new WeakMap<HTMLVideoElement, number>();
    const followed = new WeakSet<HTMLVideoElement>();
    const follow = (film: HTMLVideoElement) => {
      if (followed.has(film)) return;
      followed.add(film);
      starts.seen.length = 0;
      const next = (_now: number, frame: { mediaTime: number }) => {
        presented.set(film, frame.mediaTime);
        film.requestVideoFrameCallback(next);
      };
      film.requestVideoFrameCallback(next);
      film.addEventListener("play", () => starts.playedAt.push(performance.now()));
      film.addEventListener("emptied", () => presented.delete(film));
    };
    const note = () => {
      const player = document.querySelector<HTMLElement>(".player");
      const film = document.querySelector("video");
      if (film) follow(film);
      if (!player) return;
      const step = player.dataset["opening"];
      if (starts.steps.length > 0 && starts.steps.at(-1)?.step === step) return;
      starts.steps.push({ step, at: performance.now(), paused: film?.paused ?? true, time: film?.currentTime ?? 0 });
    };
    new MutationObserver(note).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-opening"] });
    const look = () => {
      const film = document.querySelector("video");
      const frame = film ? presented.get(film) : undefined;
      if (film && frame !== undefined && Number(getComputedStyle(film).opacity) > 0) starts.seen.push(frame);
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}

const starts = (page: Page) => page.evaluate(() => (window as unknown as { starts: Starts }).starts);

// Forgets what was noted so far, so a test reads only what comes next.
const forgetStarts = (page: Page) => page.evaluate(() => {
  const { starts: noted } = window as unknown as { starts: Starts };
  noted.steps.length = 0;
  noted.playedAt.length = 0;
  noted.seen.length = 0;
});

async function opened(page: Page) {
  await expect.poll(async () => (await starts(page)).steps.at(-1)?.step ?? "opened", { timeout: 20_000 }).toBe("opened");
  await expect.poll(async () => (await starts(page)).steps.length, { timeout: 20_000 }).toBeGreaterThan(1);
  await expect(loader(page)).toHaveCount(0, { timeout: 20_000 });
}

// The O waited, turned rose with the film held at its place, and opened 1.8 s later as the film played; no frame from
// before the place could ever be seen.
async function expectOpenedInFull(page: Page, seconds: number) {
  await opened(page);
  const { steps, playedAt, seen } = await starts(page);
  expect(steps.map((each) => each.step).slice(-3)).toEqual(["waiting", "rose", undefined]);
  const [opening, done] = steps.slice(-2);
  expect(opening?.paused).toBe(true);
  expect(Math.abs((opening?.time ?? 0) - seconds)).toBeLessThan(0.1);
  // Each step is seen once the page has drawn it, a little after its timer started, so the gaps run a little short.
  expect((done?.at ?? 0) - (opening?.at ?? 0)).toBeGreaterThanOrEqual(1700);
  expect((playedAt.at(-1) ?? 0) - (opening?.at ?? 0)).toBeGreaterThanOrEqual(1700);
  // A frame's own time is where it begins, up to a frame before the place.
  expect(Math.min(...seen)).toBeGreaterThan(seconds - 0.1);
}

async function cookie(page: Page, name: string, value: string) {
  await page.context().addCookies([{ name, value, url: fakeServerAddress }]);
}

function isPlay(request: Request): boolean {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

// Signs in with the title left at this place, as another device would leave it.
async function signInWithPlace(page: Page, titleId: string, seconds: number) {
  const seed = await seedSignIn(page, page.request);
  const headers = { "jellyscale-page-key": seed.key };
  const device = {
    delivery: ["file", "hls"],
    file: { containers: ["mp4"] },
    video: [{ codec: "vp9", profiles: ["profile-0"], maxWidth: 1920, maxHeight: 1080 }],
    audio: [{ codec: "opus", maxChannels: 2 }],
  };
  const asked = await page.request.post(`${fakeServerAddress}api/v1/playbacks`, { headers, data: { titleId, device } });
  expect(asked.ok(), await asked.text()).toBe(true);
  const { id } = await asked.json() as { id: string };
  await page.request.post(`${fakeServerAddress}api/v1/playbacks/${id}/reports`, { headers, data: { positionMs: seconds * 1000, paused: true } });
  await page.request.delete(`${fakeServerAddress}api/v1/playbacks/${id}`, { headers });
  await watchStarts(page);
  return seed;
}

const watch = (page: Page, titleId: string) => page.goto(`${fakeServerAddress}#/watch/${titleId}`);

async function openAudio(page: Page) {
  await showTheBand(page);
  await button(page, words["action.subtitlesAndAudio"]()).click();
  await expect(french(page)).toBeVisible();
}

async function expectBarSaysResumed(page: Page, place: string) {
  await expect(controls(page)).toBeVisible();
  await expect(resumedLine(page)).toHaveText(words["player.resumedAt"]({ time: place }));
  await expect(resumedLine(page)).toBeVisible();
}

test("Play on a title page opens onto 0:00 with no bar", async ({ page }) => {
  await seedSignIn(page, page.request);
  await watchStarts(page);
  await page.goto(`${fakeServerAddress}#/title/${rooms}`);
  await page.getByRole("button", { name: /^12 Rooms, Play/ }).click();

  await expectOpenedInFull(page, 0);
  await expect(controls(page)).toBeHidden();
  await expect(resumedLine(page)).toHaveCount(0);
});

for (const [kind, film, inStream] of [["file", undefined, 0], ["stream", "converted", streamStartSeconds]] as const) {
  test(`a ${kind} resumed partway opens onto its place, then the bar says where it resumed until the bar hides`, async ({ page }) => {
    test.setTimeout(45_000);
    if (film) await cookie(page, "fake-film", film);
    await signInWithPlace(page, rooms, 7);
    await page.goto(`${fakeServerAddress}#/title/${rooms}`);
    await page.getByRole("button", { name: /^12 Rooms, Play/ }).click();

    await expectOpenedInFull(page, 7 - inStream);
    await expectBarSaysResumed(page, "0:07");
    expect(await isPaused(page)).toBe(false);

    // It hides by itself, and the bar the viewer brings back next has no such line.
    await expect(controls(page)).toBeHidden({ timeout: 10_000 });
    await showTheBand(page);
    await expect(resumedLine(page)).toHaveCount(0);
  });

  // Close to the first piece's own start, where a stream could show its first frame before it goes to the place.
  test(`a ${kind} resumed a moment in never shows a frame from before its place, with reduced motion too`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (film) await cookie(page, "fake-film", film);
    await signInWithPlace(page, rooms, 3.5);
    await watch(page, rooms);

    await opened(page);
    const { steps, seen } = await starts(page);
    expect(steps.map((each) => each.step).slice(-3)).toEqual(["waiting", "crossfade", undefined]);
    expect(Math.min(...seen)).toBeGreaterThan(3.5 - inStream - 0.1);
    await expectBarSaysResumed(page, "0:03");
  });
}

test("Resume on Home and a Continue watching card both open onto the server's place", async ({ page }) => {
  await cookie(page, "fake-continue", "yes");
  await signInWithPlace(page, rooms, 7);
  await page.goto(fakeServerAddress);
  await page.getByRole("region", { name: "The Harbour" }).getByRole("button", { name: /^Resume/ }).click();
  await expectOpenedInFull(page, 12);
  await expectBarSaysResumed(page, "0:12");

  await page.goBack();
  await forgetStarts(page);
  await page.getByRole("region", { name: "Continue watching" }).getByRole("link", { name: /^Resume 12 Rooms/ }).click();
  await expectOpenedInFull(page, 7);
  await expectBarSaysResumed(page, "0:07");
});

test("the next episode opens in full, onto its place where it was left partway", async ({ page }) => {
  await signInWithPlace(page, "harbour-1-2", 5);
  await watch(page, firstEpisode);
  await expectOpenedInFull(page, 0);
  await forgetStarts(page);

  await page.keyboard.press("Shift+N");
  await expect(page).toHaveURL(/harbour-1-2$/);
  await expectOpenedInFull(page, 5);
  await expectBarSaysResumed(page, "0:05");
});

test("Try again after Can't play opens in full onto the place", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  await cookie(page, "fake-play", "failed");
  await watch(page, rooms);
  await expect(page.getByRole("alert")).toBeVisible();
  await page.context().clearCookies({ name: "fake-play" });

  await button(page, words["action.tryAgain"]()).click();
  await expectOpenedInFull(page, 7);
  await expectBarSaysResumed(page, "0:07");
});

test("Play from the place on a stopped conversion opens in full onto that place", async ({ page }) => {
  test.setTimeout(45_000);
  await cookie(page, "fake-film", "converted");
  await cookie(page, "fake-report-every", "1000");
  await signInWithPlace(page, rooms, 7);
  await watch(page, rooms);
  await expectOpenedInFull(page, 7 - streamStartSeconds);
  await cookie(page, "fake-report-refusal", "conversion-stopped");
  const playFrom = page.getByRole("button", { name: /^Play from / });
  await expect(playFrom).toBeVisible();
  await page.context().clearCookies({ name: "fake-report-refusal" });
  const place = (await playFrom.textContent())?.match(/\d+:\d+/)?.[0] ?? "";
  await forgetStarts(page);

  const asked = page.waitForRequest(isPlay);
  await playFrom.click();
  const { startMs = 0 } = (await asked).postDataJSON() as { startMs?: number };
  await expectOpenedInFull(page, startMs / 1000 - streamStartSeconds);
  await expectBarSaysResumed(page, place);
});

test("another sound mid-film only fades the lights out, saying nothing of resuming", async ({ page }) => {
  await signInWithPlace(page, rooms, 0);
  await watch(page, rooms);
  await expectOpenedInFull(page, 0);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1.5);
  await openAudio(page);
  await forgetStarts(page);

  await french(page).click();
  await opened(page);
  expect((await starts(page)).steps.map((each) => each.step)).toEqual(["waiting", "fade", undefined]);
  await expect(resumedLine(page)).toHaveCount(0);
  await expect.poll(() => isPaused(page)).toBe(false);
});

test("a seek opens nothing", async ({ page }) => {
  await signInWithPlace(page, rooms, 0);
  await watch(page, rooms);
  await expectOpenedInFull(page, 0);
  await forgetStarts(page);

  await page.keyboard.press("ArrowRight");
  await expect.poll(() => currentTime(page)).toBeGreaterThan(9);
  expect((await starts(page)).steps).toEqual([]);
  await expect(resumedLine(page)).toHaveCount(0);
});

test("a film that comes back paused only fades the lights out, its bar with Play and no word of resuming", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  await watch(page, rooms);
  await expectOpenedInFull(page, 7);
  await expectBarSaysResumed(page, "0:07");

  // The page is left and brought back from the back-forward cache.
  await forgetStarts(page);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await opened(page);
  expect((await starts(page)).steps.map((each) => each.step).slice(-3)).toEqual(["waiting", "fade", undefined]);
  await expect(button(page, words["action.play"]())).toBeVisible();
  expect(await isPaused(page)).toBe(true);
  await expect(resumedLine(page)).toHaveCount(0);
});

test("a film replaced while the O opens goes back to the turning lights, then opens in full onto its place and plays", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  await watch(page, rooms);
  await expect(video(page)).toBeAttached();
  // The menu is open before the film is ready, so the sound changes the moment the O turns rose.
  await openAudio(page);
  await page.evaluate(() => {
    const player = document.querySelector<HTMLElement>(".player");
    const rows = [...document.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
    const other = rows.find((row) => row.textContent?.includes("French 5.1"));
    if (!player || !other) throw new Error("No sound to choose");
    const choose = () => {
      if (player.dataset["opening"] !== "rose") return false;
      other.click();
      return true;
    };
    if (choose()) return;
    const observer = new MutationObserver(() => {
      if (choose()) observer.disconnect();
    });
    observer.observe(player, { attributes: true, attributeFilter: ["data-opening"] });
  });

  await expect.poll(async () => (await starts(page)).steps.map((each) => each.step), { timeout: 20_000 }).toEqual(expect.arrayContaining(["rose", undefined]));
  await expectOpenedInFull(page, 7 - streamStartSeconds);
  expect((await starts(page)).steps.map((each) => each.step).slice(-5)).toEqual(["waiting", "rose", "waiting", "rose", undefined]);
  await expect.poll(() => isPaused(page)).toBe(false);
  await expect(french(page)).toHaveAttribute("aria-checked", "true");
});

test("Play pressed while a resumed film is on its way still opens in full, onto its place", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/stream/**", async (route) => {
    await held;
    await route.continue();
  });
  await watch(page, rooms);
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.src)).not.toBe("");
  await page.keyboard.press("Space");
  expect(await isPaused(page)).toBe(false);
  release();

  await expectOpenedInFull(page, 7);
  expect(await isPaused(page)).toBe(false);
});

test("a browser that refuses to play a resumed film opens onto its place, the bar with Play and where it resumed, and another sound leaves it waiting", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  await page.addInitScript(() => {
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = () => {
      HTMLMediaElement.prototype.play = play;
      return Promise.reject(new DOMException("Refused", "NotAllowedError"));
    };
  });
  await watch(page, rooms);
  await opened(page);
  expect(await isPaused(page)).toBe(true);
  expect(await currentTime(page)).toBeCloseTo(7, 1);
  await expect(button(page, words["action.play"]())).toBeVisible();
  await expectBarSaysResumed(page, "0:07");

  await openAudio(page);
  await forgetStarts(page);
  await french(page).click();
  await opened(page);
  expect((await starts(page)).steps.map((each) => each.step)).toEqual(["waiting", "fade", undefined]);
  expect(await isPaused(page)).toBe(true);
});

// The server gives a place past the film's end as its end, where playing would take a stream back to its beginning.
test("a stream resumed at its very end never goes back to its beginning", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  await cookie(page, "fake-continue", "yes");
  await seedSignIn(page, page.request);
  await watchStarts(page);
  await watch(page, rooms);
  await opened(page);
  // Chrome keeps the last frame, with Play; Firefox says the film ended, which closes the player to the film's page.
  const closed = page.getByRole("button", { name: /^12 Rooms, Play/ });
  await expect(button(page, words["action.play"]()).or(closed)).toBeVisible();
  expect(Math.min(...(await starts(page)).seen)).toBeGreaterThan(27);
});

test("an episode resumed near its end opens before it offers the next one", async ({ page }) => {
  await signInWithPlace(page, firstEpisode, 25);
  await watch(page, firstEpisode);
  const offer = page.getByRole("group", { name: words["action.nextEpisode"]() });
  await expect(page.locator(".player[data-opening=rose]")).toBeVisible({ timeout: 20_000 });
  await expect(offer).toHaveCount(0);
  await expect(controls(page)).toBeHidden();
  await expectOpenedInFull(page, 25);
  await expect(offer).toBeVisible();
});

test("until its length is known the timeline has no place and no fill, and claims no length", async ({ page }) => {
  await cookie(page, "fake-length", "0");
  await signInWithPlace(page, rooms, 0);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/stream/**", async (route) => {
    await held;
    await route.continue();
  });
  await watch(page, rooms);
  await expect(video(page)).toBeAttached();
  await showTheBand(page);
  const marks = page.locator(".timeline__fill, .timeline__knob");
  await expect(page.locator(".timeline__track")).toBeVisible();
  await expect(marks).toHaveCount(0);
  const timeLeft = page.locator(".timeline__remaining");
  const slider = page.locator(".timeline__slider");
  await expect(timeLeft).toBeHidden();
  await expect(slider).toHaveAttribute("aria-valuetext", "0 seconds");

  release();
  await expect(marks).toHaveCount(2, { timeout: 20_000 });
  await expect(timeLeft).toBeVisible();
  await expect(slider).toHaveAttribute("aria-valuetext", /^\d+ seconds? of 30 seconds$/);
});
