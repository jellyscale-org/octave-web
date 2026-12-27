import { expect, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { showTheBand } from "./ready.ts";
import { fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// What the specs of a film's start share: how each start is watched, and a film left partway. They run a release build
// signed in to the local fake of jellyscale, whose films run 30 s. As it is 12 Rooms comes as a file; in French, or with
// `fake-film=converted`, as a stream that starts 2 s into the film.
export const rooms = "film-rooms";
export const streamStartSeconds = 2;

export const video = (page: Page) => page.locator("video");
export const loader = (page: Page) => page.locator(".loader");
export const controls = (page: Page) => page.locator(".player__controls");
export const resumedLine = (page: Page) => page.getByText(/^Resumed at /);
export const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
export const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
export const isPaused = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.paused);
export const french = (page: Page) => page.getByRole("menuitemradio", { name: "French 5.1, Opus", exact: true });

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
export async function watchStarts(page: Page) {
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
      // On a busy computer the frame at a paused film's new place can be drawn without being told of. Once the seek is
      // over it is the one on the page, so an earlier frame told of before no longer counts.
      film.addEventListener("seeked", () => presented.set(film, film.currentTime));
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

export const starts = (page: Page) => page.evaluate(() => (window as unknown as { starts: Starts }).starts);

// Forgets what was noted so far, so a test reads only what comes next.
export const forgetStarts = (page: Page) => page.evaluate(() => {
  const { starts: noted } = window as unknown as { starts: Starts };
  noted.steps.length = 0;
  noted.playedAt.length = 0;
  noted.seen.length = 0;
});

export async function opened(page: Page) {
  await expect.poll(async () => (await starts(page)).steps.at(-1)?.step ?? "opened", { timeout: 20_000 }).toBe("opened");
  await expect.poll(async () => (await starts(page)).steps.length, { timeout: 20_000 }).toBeGreaterThan(1);
  await expect(loader(page)).toHaveCount(0, { timeout: 20_000 });
}

// The O waited, turned rose with the film held at its place, and opened 1.8 s later as the film played; no frame from
// before the place could ever be seen.
export async function expectOpenedInFull(page: Page, seconds: number) {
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

export async function cookie(page: Page, name: string, value: string) {
  await page.context().addCookies([{ name, value, url: fakeServerAddress }]);
}

// Signs in with the title left at this place, as another device would leave it.
export async function signInWithPlace(page: Page, titleId: string, seconds: number) {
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

export const watch = (page: Page, titleId: string) => page.goto(`${fakeServerAddress}#/watch/${titleId}`);

export async function openAudio(page: Page) {
  await showTheBand(page);
  await button(page, words["action.subtitlesAndAudio"]()).click();
  await expect(french(page)).toBeVisible();
}

// Keeps the film's first frame from coming until the function it gives is called.
export async function holdFilm(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/stream/**", async (route) => {
    await held;
    await route.continue();
  });
  return () => release();
}

// The film has a first frame but says it is still fetching its way to its place, until the function it gives is called.
export async function holdPlace(page: Page): Promise<() => Promise<void>> {
  await page.addInitScript(() => {
    const film = HTMLMediaElement.prototype;
    const native = (name: "seeking" | "networkState") => Object.getOwnPropertyDescriptor(film, name)?.get;
    const seeking = native("seeking");
    const networkState = native("networkState");
    let looking = true;
    Object.defineProperty(film, "seeking", { configurable: true, get() { return looking || seeking?.call(this); } });
    Object.defineProperty(film, "networkState", { configurable: true, get() { return looking ? HTMLMediaElement.NETWORK_LOADING : networkState?.call(this); } });
    Object.assign(window, { arrive: () => {
      looking = false;
      document.querySelector("video")?.dispatchEvent(new Event("seeked"));
    } });
  });
  return () => page.evaluate(() => (window as unknown as { arrive: () => void }).arrive());
}

export async function expectBarSaysResumed(page: Page, place: string) {
  await expect(controls(page)).toBeVisible();
  await expect(resumedLine(page)).toHaveText(words["player.resumedAt"]({ time: place }));
  await expect(resumedLine(page)).toBeVisible();
}
