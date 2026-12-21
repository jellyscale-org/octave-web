import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// 12 Rooms has several sounds and subtitles, and the window is short enough that its menu reaches the O at the middle of the picture.
test.use({ storageState: emptyBrowser });
const film = `${fakeServerAddress}#/watch/film-rooms`;

// The O never takes a press, so a press can't show which of two things is drawn on top. Letting the O take presses
// does: the thing under the pointer is the one on top. The point is where the O and the menu overlap.
async function topWhereTheOverlaps(page: Page): Promise<"menu" | "other"> {
  const onTop = await page.locator(".player-menu").evaluate((menu) => {
    const mark = document.querySelector(".loader__o");
    if (!mark) throw new Error("No O to look under");
    document.querySelectorAll<HTMLElement>(".loader").forEach((loader) => {
      loader.style.pointerEvents = "auto";
    });
    const menuBox = menu.getBoundingClientRect();
    const markBox = mark.getBoundingClientRect();
    const left = Math.max(menuBox.left, markBox.left);
    const right = Math.min(menuBox.right, markBox.right);
    const top = Math.max(menuBox.top, markBox.top);
    const bottom = Math.min(menuBox.bottom, markBox.bottom);
    if (right <= left || bottom <= top) throw new Error("The O and the menu do not overlap");
    return menu.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2));
  });
  return onTop ? "menu" : "other";
}

for (const size of [{ width: 1440, height: 720 }, { width: 390, height: 844 }]) {
  test(`at ${size.width} px wide a Subtitles and audio menu opened while the O opens is drawn above it`, async ({ page }) => {
    await page.setViewportSize(size);
    // Stop the clock so the opening stays open while the menu comes up.
    await page.clock.install({ time: new Date("2026-12-01T12:00:00Z") });
    await page.clock.pauseAt(new Date("2026-12-01T12:01:00Z"));
    await seedSignIn(page, page.request);
    await page.goto(film);
    // The opening is held at its first moment, where the O sits as it does when a viewer is quick enough to open the menu.
    await expect.poll(async () => {
      await page.clock.runFor(100);
      return page.evaluate(() => {
        const player = document.querySelector(".player[data-opening]");
        if (!player) return false;
        player.getAnimations({ subtree: true }).forEach((animation) => {
          animation.pause();
          animation.currentTime = 0;
        });
        return true;
      });
    }, { timeout: 20_000 }).toBe(true);

    // The page draws only as the stopped clock is moved on, so the pointer moves until the band is up.
    await expect.poll(async () => {
      await page.mouse.move(1, 1);
      await page.mouse.move(120, 120);
      await page.clock.runFor(50);
      return page.locator(".player").getAttribute("data-band");
    }).toBe("shown");
    await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
    await expect(page.locator(".player-menu")).toBeVisible();
    await expect(page.locator(".loader")).toHaveCount(1);

    expect(await topWhereTheOverlaps(page)).toBe("menu");
  });
}
