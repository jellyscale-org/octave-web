import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { captionBox, captionBoxes } from "./captionBoxes.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { appAddress } from "./servers.ts";

// A 16:9 film with English subtitles.
const film = `${appAddress}#/watch/glasshouse`;
const upright = { width: 390, height: 844 };
const sideways = { width: 844, height: 390 };

const video = (page: Page) => page.locator("video");

// English subtitles on and the picture paused, so the caption stays to be measured.
async function pausedWithSubtitles(page: Page) {
  await page.goto(film);
  await filmOpened(page);
  // Where the browser will not start a film with sound, the player waits on Play.
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) {
    await showTheBand(page);
    await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  }
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.5);
  await page.keyboard.press("c");
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => [...element.textTracks].some((track) => track.mode === "showing" && track.activeCues?.length))).toBe(true);
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
}

// Chrome's drawn caption is read through its DevTools protocol; Firefox's is out of reach, and says its size itself.
async function captionSize(page: Page, browserName: string) {
  if (browserName === "chromium") return (await captionBox(page))?.size;
  return video(page).evaluate((element) => parseFloat(getComputedStyle(element, "::cue").fontSize));
}

test("a phone's subtitles are sized from the picture, not from the black around it, upright and sideways", async ({ page, browserName }) => {
  await page.setViewportSize(upright);
  await pausedWithSubtitles(page);
  await expect.poll(() => captionSize(page, browserName)).toBe(16);

  await page.setViewportSize(sideways);
  await expect.poll(() => captionSize(page, browserName)).toBeCloseTo(390 * 0.044, 1);
});

test("a caption size the viewer set in the browser still wins", async ({ browserName }, testInfo) => {
  test.skip(browserName !== "chromium", "Only Chrome has a caption size setting of its own");
  const profile = testInfo.outputPath("profile");
  mkdirSync(join(profile, "Default"), { recursive: true });
  writeFileSync(join(profile, "Default", "Preferences"), JSON.stringify({ accessibility: { captions: { text_size: "150%" } } }));
  const context = await chromium.launchPersistentContext(profile, { channel: "chrome", viewport: upright });
  const page = await context.newPage();
  await pausedWithSubtitles(page);

  // Half as large again as the browser's own size for this window, a twentieth of its width.
  await expect.poll(() => captionSize(page, browserName)).toBeCloseTo(390 * 0.05 * 1.5, 1);
  await context.close();
});

test("a line the file puts two lines down starts where a two-line caption above it ends", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Only Chrome's DevTools protocol reaches the caption's drawn box");
  await page.setViewportSize(upright);
  await pausedWithSubtitles(page);
  await video(page).evaluate((element: HTMLVideoElement) => {
    const showing = [...element.textTracks].find((track) => track.mode === "showing");
    for (const [text, line] of [["At the top\nin two lines", 0], ["Two lines down", 2]] as const) {
      const cue = new VTTCue(0, 30, text);
      cue.line = line;
      showing?.addCue(cue);
    }
    for (const cue of [...(showing?.activeCues ?? [])]) {
      if (cue instanceof VTTCue && cue.line === "auto") showing?.removeCue(cue);
    }
  });

  await expect.poll(async () => {
    const [higher, lower, ...rest] = await captionBoxes(page);
    if (!higher || !lower || rest.length) return Number.POSITIVE_INFINITY;
    return Math.abs(lower.top - higher.bottom);
  }).toBeLessThan(3);
});
