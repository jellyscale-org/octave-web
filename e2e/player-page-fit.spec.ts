import { expect, test, type Page } from "@playwright/test";
import { appAddress } from "./servers.ts";
import { filmOpened } from "./ready.ts";

// On a phone the page behind the player must not scroll: a drag on the picture would otherwise move the page, and
// the browser's toolbar with it, under the viewer. Only layout behavior is measured here, never a style value.
const film = `${appAddress}#/watch/glasshouse`;
const upright = { width: 390, height: 844 };

test.use({ hasTouch: true });

const heights = (page: Page) =>
  page.evaluate(() => ({
    document: document.scrollingElement?.scrollHeight ?? 0,
    window: window.innerHeight,
    scrolled: window.scrollY,
  }));

async function openFilm(page: Page) {
  await page.setViewportSize(upright);
  await page.goto(film);
  await filmOpened(page);
}

test("held upright, the page is no taller than the window under the player", async ({ page }) => {
  await openFilm(page);
  const measured = await heights(page);
  expect(measured.document).toBeLessThanOrEqual(measured.window);

  await page.evaluate(() => window.scrollTo(0, 100_000));
  expect((await heights(page)).scrolled).toBe(0);
});

// A phone's browser reports a window taller than the visible one while its toolbar shows, so the page can be taller
// than what the viewer sees. The test makes the page that much taller and moves the wheel over the picture.
test("where the page is taller than the window, moving over the picture does not scroll it", async ({ page }) => {
  await openFilm(page);
  await page.evaluate(() => {
    const toolbarHeight = 84;
    const spacer = document.createElement("div");
    spacer.style.blockSize = `${window.innerHeight + toolbarHeight}px`;
    document.body.append(spacer);
  });
  const before = await heights(page);
  expect(before.document).toBeGreaterThan(before.window);

  await page.mouse.move(upright.width / 2, upright.height / 2);
  await page.mouse.wheel(0, 400);
  await page.waitForTimeout(300);
  expect((await heights(page)).scrolled).toBe(0);
});
