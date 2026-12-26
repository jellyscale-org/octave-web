import { expect, test, type Page } from "@playwright/test";
import { appAddress } from "./servers.ts";

// Title pages here are in the narrow layout, under 600 px wide; the compact stage is in titles-compact.spec.ts, the
// wide stage in titles-card.spec.ts.
test.use({ viewport: { width: 599, height: 800 } });

async function expectInsideWindow(page: Page) {
  const box = await page.getByRole("menu").boundingBox();
  const size = page.viewportSize();
  if (!box || !size) throw new Error("no menu or window to measure");
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(size.width);
  expect(box.y + box.height).toBeLessThanOrEqual(size.height);
}

for (const size of [{ width: 1440, height: 900 }, { width: 800, height: 260 }, { width: 390, height: 740 }]) {
  test(`a card's menu stays inside a ${size.width} by ${size.height} window`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(appAddress);
    const card = page.getByRole("link", { name: "Paper Lanterns 1 h 47 min", exact: true });
    await card.scrollIntoViewIfNeeded();
    const box = await card.boundingBox();
    if (!box) throw new Error("no card to press");
    await card.click({ button: "right", position: { x: box.width - 2, y: box.height - 2 } });
    await expectInsideWindow(page);
    await page.keyboard.press("End");
    await expect(page.getByRole("menuitem").last()).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await card.press("Shift+F10");
    await expectInsideWindow(page);
  });
}

test("a show with no season list is not offered a film's mark", async ({ page }) => {
  await page.goto(appAddress);
  await page.getByRole("link", { name: /^Moon Through Cloud/ }).click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveText(["Details", "Open in new tab", "Play"]);
});

for (const button of ["left", "right"] as const) {
  test(`a ${button} press on another card only closes the open menu`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(appAddress);
    await page.getByRole("link", { name: /^Paper Lanterns/ }).click({ button: "right" });
    const other = page.getByRole("link", { name: /^Blue Hour/ });
    await other.click({ button, position: { x: 10, y: 10 } });
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page).toHaveURL(appAddress);
    // A later activation with no press of its own, as assistive technology sends it.
    await page.getByRole("link", { name: /^Paper Lanterns/ }).dispatchEvent("click");
    await expect(page.getByRole("heading", { level: 1, name: "Paper Lanterns" })).toBeVisible();
    await page.goBack();
    await other.click({ button: "right" });
    await expect(page.getByRole("menu", { name: /Blue Hour/ })).toBeVisible();
  });
}

test("a card's menu offers its page and its play, and no watched control", async ({ page }) => {
  await page.goto(appAddress);
  await page.getByRole("region", { name: "Recently added" }).getByRole("link", { name: /^Signal Fires/ }).click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveText(["Details", "Open in new tab", "Play"]);
  await expect(page.getByRole("menuitem", { name: /Mark as|Continue watching|Clear your place|Start over/ })).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 740 } });

  test("a card's menu is a sheet headed by the title, and Close, a tap beside it or Escape leads back to the card", async ({ page }) => {
    await page.goto(appAddress);
    const card = page.getByRole("link", { name: /^Paper Lanterns/ });
    const sheet = page.getByRole("dialog", { name: "Paper Lanterns", exact: true });
    const ways = [
      () => sheet.getByRole("button", { name: "Close", exact: true }).click(),
      () => page.mouse.click(195, 20),
      () => page.keyboard.press("Escape"),
    ];
    for (const dismiss of ways) {
      await card.press("Shift+F10");
      await expect(sheet.getByRole("menuitem").first()).toBeFocused();
      await dismiss();
      await expect(sheet).toHaveCount(0);
      await expect(card).toBeFocused();
    }
    await expect(page).toHaveURL(appAddress);

    await card.press("Shift+F10");
    // Pressed again on a row, the key leaves the open menu as it is, still leading back to the card.
    await sheet.getByRole("menuitem").nth(1).press("Shift+F10");
    await expect(sheet).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(card).toBeFocused();

    await card.press("Shift+F10");
    await sheet.getByRole("menuitem", { name: "Details" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Paper Lanterns" })).toBeFocused();
  });

  test("a finger held on a card opens its sheet, and lifting it chooses nothing, opens nothing and leaves the sheet open", async ({ browser, browserName }) => {
    // Only Chromium takes touches from a test, through its DevTools protocol.
    test.skip(browserName !== "chromium", "held touches need Chromium");
    const context = await browser.newContext({ viewport: { width: 390, height: 740 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await page.goto(appAddress);
    const card = page.getByRole("link", { name: /^Paper Lanterns/ });
    const sheet = page.getByRole("dialog", { name: "Paper Lanterns", exact: true });
    const touch = await context.newCDPSession(page);
    // Held where a row of the sheet comes up under the finger, then where only the shade does.
    for (const block of ["end", "start"] as const) {
      await card.evaluate((element, place) => element.scrollIntoView({ block: place, behavior: "instant" }), block);
      const box = await card.boundingBox();
      if (!box) throw new Error("no card to hold");
      const point = { x: box.x + box.width / 2, y: Math.min(700, Math.max(40, box.y + box.height / 2)) };
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
      await expect(sheet).toBeVisible();
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      // A click made from the lift would come within this time.
      await page.waitForTimeout(400);
      await expect(sheet).toBeVisible();
      await expect(page).toHaveURL(appAddress);
      // The next tap is the viewer's own.
      await sheet.getByRole("button", { name: "Close", exact: true }).tap();
      await expect(sheet).toHaveCount(0);
      await expect(card).toBeFocused();
    }
    await context.close();
  });
});
