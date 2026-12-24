import { expect, type Page } from "@playwright/test";

export async function screenReady(page: Page, heading?: string) {
  const screen = heading === undefined
    ? page.getByRole("heading", { level: 1 }).first()
    : page.getByRole("heading", { level: 1, name: heading, exact: true });
  await expect(screen).toBeVisible();
}

// A tooltip, panel or notice scanned while it fades reads as faint text, so a scan waits until nothing is still fading.
// An animation with no end, such as a loader's turn, is not waited for.
export async function fadesEnded(page: Page) {
  await expect.poll(() => page.evaluate(() => document.getAnimations()
    .filter((animation) => animation.playState === "running" && Number.isFinite(animation.effect?.getComputedTiming().endTime))
    .length)).toBe(0);
}

export async function initialScreenReady(page: Page, heading?: string) {
  await screenReady(page, heading);
  await expect(page.locator("body")).toBeFocused();
}

// The band hides five seconds after the last pointer move, and a hidden control can be neither read nor pressed: moving
// the pointer over the player shows it again, and the caller waits until the player itself says it is there.
// A film opens through the O with the bar hidden: it has opened once its first frame is in and the O has gone. The
// player gives up on a start that makes no progress for 15 s, so this waits a little longer than that.
export async function filmOpened(page: Page) {
  const video = page.locator("video");
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.readyState), { timeout: 20_000 }).toBeGreaterThan(1);
  await expect(page.locator(".loader")).toHaveCount(0, { timeout: 20_000 });
}

export async function showTheBand(page: Page) {
  await page.mouse.move(1, 1);
  await page.mouse.move(120, 120);
  await expect(page.locator(".player")).toHaveAttribute("data-band", "shown");
}

// The words in their own font: until the web fonts arrive, text is laid out in the fallback's metrics, and a measure
// taken then reads a line that wraps otherwise. It returns on the first frame painted with them.
export async function wordsInFont(page: Page) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
