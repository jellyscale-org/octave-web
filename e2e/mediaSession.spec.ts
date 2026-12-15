import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { appAddress } from "./servers.ts";

const film = `${appAddress}#/watch/glasshouse`;
const backName = words["action.backToTitle"]({ title: "Glasshouse" });
const video = (page: Page) => page.locator("video");
const playbackState = (page: Page) => page.evaluate(() => navigator.mediaSession.playbackState);

async function startFilm(page: Page) {
  await filmOpened(page);
  await showTheBand(page);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) {
    await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  }
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.5);
  await showTheBand(page);
}

// A held first segment keeps the player in its starting state while the system's controls are already shown.
async function holdFirstFrame(page: Page): Promise<() => void> {
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/films/file/film.webm", async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

test("the system's playback state follows the player and clears when the player closes", async ({ page }) => {
  test.setTimeout(60_000);
  const state = () => playbackState(page);
  const release = await holdFirstFrame(page);
  await page.goto(film);
  await expect.poll(() => page.evaluate(() => navigator.mediaSession.metadata?.title ?? null)).toBe("Glasshouse");
  // Starting: the controls name the film, but nothing is playing yet.
  await expect.poll(state).toBe("none");

  release();
  await startFilm(page);
  await expect.poll(state).toBe("playing");

  await page.getByRole("button", { name: words["action.pause"](), exact: true }).click();
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
  await expect.poll(state).toBe("paused");

  // A stall while paused keeps the paused state, rather than letting the browser guess and flicker the button.
  await video(page).evaluate((element: HTMLVideoElement) => element.dispatchEvent(new Event("waiting")));
  await expect(page.locator(".loader")).toHaveCount(1);
  await expect.poll(state).toBe("paused");
  await video(page).evaluate((element: HTMLVideoElement) => element.dispatchEvent(new Event("pause")));
  await expect(page.locator(".loader")).toHaveCount(0);
  await expect.poll(state).toBe("paused");

  await showTheBand(page);
  await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  await expect.poll(state).toBe("playing");
  // A stall while playing keeps playing, with the loader showing until the picture moves again.
  await video(page).evaluate((element: HTMLVideoElement) => element.dispatchEvent(new Event("waiting")));
  await expect(page.locator(".loader")).toHaveCount(1);
  await expect.poll(state).toBe("playing");
  await video(page).evaluate((element: HTMLVideoElement) => element.dispatchEvent(new Event("playing")));
  await expect.poll(state).toBe("playing");

  // Seeking: the media element says it is seeking, as it does when the viewer scrubs the timeline.
  await video(page).evaluate((element: HTMLVideoElement) => {
    Object.defineProperty(element, "seeking", { configurable: true, value: true });
    element.dispatchEvent(new Event("seeking"));
  });
  await expect.poll(state).toBe("playing");
  await video(page).evaluate((element: HTMLVideoElement) => {
    Reflect.deleteProperty(element, "seeking");
    element.dispatchEvent(new Event("seeked"));
  });
  await expect.poll(state).toBe("playing");

  await showTheBand(page);
  await page.getByRole("button", { name: words["action.pause"](), exact: true }).click();
  await expect.poll(state).toBe("paused");
  // A seek while paused keeps paused, so the system does not offer Play mid-scrub.
  await video(page).evaluate((element: HTMLVideoElement) => {
    Object.defineProperty(element, "seeking", { configurable: true, value: true });
    element.dispatchEvent(new Event("seeking"));
  });
  await expect.poll(state).toBe("paused");
  await video(page).evaluate((element: HTMLVideoElement) => {
    Reflect.deleteProperty(element, "seeking");
    element.dispatchEvent(new Event("seeked"));
  });
  await expect.poll(state).toBe("paused");

  await page.getByRole("link", { name: backName }).click();
  await expect(page).toHaveURL(`${appAddress}#/title/glasshouse`);
  await expect.poll(() => page.evaluate(() => navigator.mediaSession.metadata === null)).toBe(true);
  await expect.poll(state).toBe("none");
});
