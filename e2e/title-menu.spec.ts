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
    const card = page.getByRole("link", { name: "The Long Quiet", exact: true });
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

test("removing the lead takes the show off Continue watching everywhere on Home", async ({ page }) => {
  await page.goto(appAddress);
  await page.getByRole("button", { name: "Play Saltmarsh Radio" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove from Continue watching" }).click();
  await expect(page.getByRole("region", { name: "Continue watching" }).getByRole("link", { name: /Saltmarsh Radio/ })).toHaveCount(0);
  // The next title takes the lead.
  await expect(page.getByRole("button", { name: /Saltmarsh Radio$/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Play The Long Quiet" })).toBeVisible();
});

test("a show with no season list is not offered a film's mark", async ({ page }) => {
  await page.goto(appAddress);
  await page.getByRole("link", { name: /^Moon Through Cloud/ }).click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveText(["Details", "Open in new tab", "Play"]);
});

test("a cleared place leaves the lead, its name and the show's page", async ({ page }) => {
  await page.goto(appAddress);
  await page.getByRole("button", { name: "Play Saltmarsh Radio" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Clear your place" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Clear your place" }).click();

  const lead = page.getByRole("region", { name: "Saltmarsh Radio" });
  await expect(lead.getByRole("button", { name: "Play Saltmarsh Radio" })).toBeVisible();
  // The lead keeps its title, its note, its button and Details; it carries no fact line.
  await expect(lead.locator(".title-card__facts, .title-card__label")).toHaveCount(0);
  await expect(lead.getByRole("progressbar")).toHaveCount(0);
  await lead.getByRole("link", { name: "Details" }).click();
  await expect(page.getByRole("button", { name: /Saltmarsh Radio, Play episode 1/ })).toBeVisible();
  await expect(page.getByText(/38 min left/)).toHaveCount(0);
});

for (const button of ["left", "right"] as const) {
  test(`a ${button} press on another card only closes the open menu`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(appAddress);
    await page.getByRole("link", { name: /^Northbound/ }).click({ button: "right" });
    const other = page.getByRole("link", { name: /^Blue Hour/ });
    await other.click({ button, position: { x: 10, y: 10 } });
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(page).toHaveURL(appAddress);
    // A later activation with no press of its own, as assistive technology sends it.
    await page.getByRole("link", { name: /^Northbound/ }).dispatchEvent("click");
    await expect(page.getByRole("heading", { level: 1, name: "Northbound" })).toBeVisible();
    await page.goBack();
    await other.click({ button: "right" });
    await expect(page.getByRole("menu", { name: /Blue Hour/ })).toBeVisible();
  });
}

test("a show's lead marks its episode, and unmarks it", async ({ page }) => {
  await page.goto(appAddress);
  const card = page.getByRole("button", { name: /^(Resume|Play) Saltmarsh Radio(,|$)/ });
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mark as watched" }).click();
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mark as not watched" }).click();
  await card.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Mark as watched" })).toBeVisible();
});

test("a show's poster anywhere else is not offered its episode's mark", async ({ page }) => {
  await page.goto(appAddress);
  await page.getByRole("region", { name: "Recently added" }).getByRole("link", { name: /^Signal Fires/ }).click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Details" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /^Mark as/ })).toHaveCount(0);
});
