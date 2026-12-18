import { expect, test, type Page } from "@playwright/test";
import { filmOpened, showTheBand } from "./ready.ts";
import { appAddress } from "./servers.ts";

// With no caption style set on the device, subtitles take Octave's own look: the text tone, edged dark with no box
// behind the line, so they stay readable over a white picture. A caption style a viewer sets on their device is
// applied by the browser over the page's, so it needs nothing from the page. Playwright's Chrome has none, which
// makes it the viewer who has set none.
//
// The browser draws a cue inside the video, where the page cannot read what it looks like, so this reads the
// picture itself: one paused frame with the subtitle on and again with it off, and what differs is the subtitle.

const textTone = [236, 232, 225];

async function cueCount(page: Page): Promise<number> {
  return page.locator("video").evaluate((video: HTMLVideoElement) => {
    const showing = [...video.textTracks].find((track) => track.mode === "showing");
    return showing?.activeCues?.length ?? 0;
  });
}

async function pausedAtFirstCue(page: Page) {
  await page.goto(`${appAddress}#/watch/glasshouse`);
  await filmOpened(page);
  await showTheBand(page);
  await page.keyboard.press("k");
  await page.locator("video").evaluate(
    (video: HTMLVideoElement) =>
      new Promise<void>((resolve) => {
        video.addEventListener("seeked", () => resolve(), { once: true });
        video.currentTime = 0.5;
      }),
  );
}

// The lower half of the picture, where subtitles sit, as the pixels the viewer sees.
async function lowerHalf(page: Page): Promise<{ width: number; data: number[] }> {
  const box = await page.locator("video").boundingBox();
  if (!box) throw new Error("The picture has no box");
  const shot = await page.screenshot({ clip: { x: box.x, y: box.y + box.height / 2, width: box.width, height: box.height / 2 } });
  // The app's own policy refuses to fetch a picture from a data address, so a blank page reads it.
  const reader = await page.context().newPage();
  try {
    return await reader.evaluate(async (base64) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
      const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
      if (!context) throw new Error("No canvas context");
      context.drawImage(bitmap, 0, 0);
      return { width: bitmap.width, data: [...context.getImageData(0, 0, bitmap.width, bitmap.height).data] };
    }, shot.toString("base64"));
  } finally {
    await reader.close();
  }
}

test("subtitles take the outline look: the text tone, with the picture showing between the letters", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Only Chrome is read here; the other browsers draw cues their own way");
  await pausedAtFirstCue(page);

  await page.keyboard.press("c");
  await expect.poll(() => cueCount(page)).toBeGreaterThan(0);
  await page.waitForTimeout(600);
  const withSubtitle = await lowerHalf(page);

  await page.keyboard.press("c");
  await expect.poll(() => cueCount(page)).toBe(0);
  await page.waitForTimeout(600);
  const without = await lowerHalf(page);

  const pixels = withSubtitle.data.length / 4;
  const bounds = { left: Infinity, right: -1, top: Infinity, bottom: -1 };
  let changed = 0;
  let toneCount = 0;
  for (let at = 0; at < pixels; at += 1) {
    const color = withSubtitle.data.slice(at * 4, at * 4 + 3);
    if (color.every((value, channel) => Math.abs(value - (textTone[channel] ?? 0)) < 4)) toneCount += 1;
    if (color.every((value, channel) => value === without.data[at * 4 + channel])) continue;
    changed += 1;
    const column = at % withSubtitle.width;
    const row = Math.floor(at / withSubtitle.width);
    bounds.left = Math.min(bounds.left, column);
    bounds.right = Math.max(bounds.right, column);
    bounds.top = Math.min(bounds.top, row);
    bounds.bottom = Math.max(bounds.bottom, row);
  }

  // The line is in the text tone, not pure white.
  expect(toneCount).toBeGreaterThan(200);

  // Its lettering fills well under the rectangle around it; a box would fill all of it.
  const area = (bounds.right - bounds.left + 1) * (bounds.bottom - bounds.top + 1);
  expect(changed / area).toBeLessThan(0.7);
});
