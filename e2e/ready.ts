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

// The band hides five seconds after the last pointer move, and a hidden control can be neither read nor pressed: moving
// the pointer over the player shows it again, and the caller waits until the player itself says it is there.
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
