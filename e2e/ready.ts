import { expect, type Page } from "@playwright/test";

export async function screenReady(page: Page, heading?: string) {
  const screen = heading === undefined
    ? page.getByRole("heading", { level: 1 }).first()
    : page.getByRole("heading", { level: 1, name: heading, exact: true });
  await expect(screen).toBeVisible();
}

export async function initialScreenReady(page: Page, heading?: string) {
  await screenReady(page, heading);
  await expect(page.locator("body")).toBeFocused();
}

// The words in their own font: until the web fonts arrive, text is laid out in the fallback's metrics, and a measure
// taken then reads a line that wraps otherwise. It returns on the first frame painted with them.
export async function wordsInFont(page: Page) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}
