import { expect, test, type Locator, type Page } from "@playwright/test";
import { filmOpened, screenReady, showTheBand } from "./ready.ts";
import { appAddress } from "./servers.ts";

// An iPhone's own insets: upright, the status bar and the home indicator; on its side, the notch and rounded corners at
// both sides and the home indicator.
const upright = { size: { width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } };
const onItsSide = { size: { width: 844, height: 390 }, insets: { top: 0, bottom: 21, left: 47, right: 47 } };

// Only Chromium can stand in for a device's insets.
test.skip(({ browserName }) => browserName !== "chromium", "Only Chromium emulates the device's safe-area insets");

async function asPhone(page: Page, phone: typeof upright) {
  await page.setViewportSize(phone.size);
  const session = await page.context().newCDPSession(page);
  // A phone reports the largest inset too, which stays put as the browser's own bars come and go.
  const { top, bottom, left, right } = phone.insets;
  const insets = { ...phone.insets, topMax: top, bottomMax: bottom, leftMax: left, rightMax: right };
  await session.send("Emulation.setSafeAreaInsetsOverride", { insets });
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error("not drawn");
  return { left: found.x, top: found.y, right: found.x + found.width, bottom: found.y + found.height };
}

// Wholly inside the part of the window the device leaves clear.
async function expectInsideSafeArea(locator: Locator, phone: typeof upright) {
  const { size, insets } = phone;
  const drawn = await box(locator);
  expect(drawn.left).toBeGreaterThanOrEqual(insets.left);
  expect(drawn.top).toBeGreaterThanOrEqual(insets.top);
  expect(drawn.right).toBeLessThanOrEqual(size.width - insets.right);
  expect(drawn.bottom).toBeLessThanOrEqual(size.height - insets.bottom);
}

function tabs(page: Page) {
  return page.getByRole("navigation", { name: "Main" });
}

test("upright, the tab bar clears the home indicator, and Settings' Back and the person's page clear the status bar", async ({ page }) => {
  await asPhone(page, upright);
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const bar = await box(tabs(page));
  expect(bar.bottom).toBe(upright.size.height - upright.insets.bottom - 16);
  await expectInsideSafeArea(tabs(page).getByRole("link", { name: "Robin" }), upright);

  await page.goto(`${appAddress}#/settings`);
  await screenReady(page, "Settings");
  const back = page.getByRole("link", { name: "Back to Robin", exact: true });
  expect((await box(back)).top).toBe(upright.insets.top + 16);
  await expectInsideSafeArea(back, upright);

  // Skip to content stays out of sight above the status bar until the keyboard reaches it, then shows below it.
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).not.toBeInViewport();
  await page.locator("body").focus();
  await page.keyboard.press("Tab");
  await expect(skip).toBeFocused();
  await expectInsideSafeArea(skip, upright);

  // The person's page starts 16 below the status bar.
  await tabs(page).getByRole("link", { name: "Robin" }).click();
  await screenReady(page, "Robin");
  expect((await box(page.getByRole("main").locator(":scope > *").first())).top).toBe(upright.insets.top + 16);
});

test("upright, Films' heading clears the status bar and its pill and last card stay above the bar", async ({ page }) => {
  await asPhone(page, upright);
  await page.goto(`${appAddress}#/films`);
  await screenReady(page, "Films");
  await expectInsideSafeArea(page.getByRole("heading", { level: 1, name: "Films" }), upright);
  const pill = page.getByRole("button", { name: /^Sort: / });
  const bar = await box(tabs(page));
  expect((await box(pill)).bottom).toBe(bar.top - 8);

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const lastCard = page.locator("#browse-grid [role=gridcell]").last();
  await expect(lastCard).toBeInViewport();
  expect((await box(lastCard)).bottom).toBeLessThanOrEqual((await box(pill)).top);
});

test("upright, a bottom sheet's last row clears the home indicator", async ({ page }) => {
  await asPhone(page, upright);
  await page.goto(`${appAddress}#/films`);
  await screenReady(page, "Films");
  await page.getByRole("button", { name: /^Sort: / }).click();
  const sheet = page.getByRole("dialog", { name: "Sort by" });
  await expect(sheet).toBeVisible();
  const last = sheet.getByRole("menuitemradio", { name: "Oldest added" });
  await last.scrollIntoViewIfNeeded();
  await expectInsideSafeArea(last, upright);
});

test("on its side, the top bar, Films and a title page keep clear of the notch", async ({ page }) => {
  await asPhone(page, onItsSide);
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await expectInsideSafeArea(page.getByRole("link", { name: "Octave" }), onItsSide);
  await expectInsideSafeArea(page.getByRole("button", { name: "Account" }), onItsSide);

  await tabs(page).getByRole("link", { name: "Films" }).click();
  await screenReady(page, "Films");
  await expectInsideSafeArea(page.getByRole("heading", { level: 1, name: "Films" }), onItsSide);
  // A poster taller than the window keeps clear of the notch at each side.
  const firstPoster = await box(page.locator("#browse-grid [role=gridcell]").first());
  expect(firstPoster.left).toBeGreaterThanOrEqual(onItsSide.insets.left);
  const index = await box(page.getByRole("navigation", { name: "Letters" }));
  expect(index.right).toBeLessThanOrEqual(onItsSide.size.width - onItsSide.insets.right);

  await page.goto(`${appAddress}#/title/glasshouse`);
  await screenReady(page, "Glasshouse");
  await expectInsideSafeArea(page.getByRole("heading", { level: 1, name: "Glasshouse" }), onItsSide);
});

test("on its side, the player's Back and its controls keep clear of the notch and the home indicator", async ({ page }) => {
  await asPhone(page, onItsSide);
  await page.goto(`${appAddress}#/watch/glasshouse`);
  // The bar stays hidden as the film starts; movement brings it.
  await filmOpened(page);
  await showTheBand(page);
  const back = page.getByRole("link", { name: /^Back/ });
  await expect(back).toBeVisible();
  await expectInsideSafeArea(back, onItsSide);
  const playOrPause = page.getByRole("button", { name: "Play", exact: true }).or(page.getByRole("button", { name: "Pause", exact: true }));
  await expect(playOrPause).toBeVisible();
  await expectInsideSafeArea(playOrPause, onItsSide);
});
