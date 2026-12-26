import { expect, test as base } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress } from "./servers.ts";

// Some touch screen phones say that a finger can hover. Only the browser's own settings can state that pair, as each
// browser starts, so this case has its own file.
const test = base.extend({
  launchOptions: [async ({ browserName, launchOptions }, use) => {
    await use(browserName === "firefox"
      ? { ...launchOptions, firefoxUserPrefs: { "ui.primaryPointerCapabilities": 5, "ui.allPointerCapabilities": 5 } }
      : { ...launchOptions, args: ["--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=2,availablePointerTypes=2"] });
  }, { scope: "worker" }],
});

test("a row has no arrows on a touch screen that says a finger can hover, and its cards are still reached", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  expect(await page.evaluate(() => matchMedia("(hover: hover) and (pointer: coarse)").matches)).toBe(true);
  const recent = page.getByRole("region", { name: "Recently added" });
  await expect(recent.getByRole("button", { name: /^Scroll Recently added/ })).toHaveCount(0);

  await recent.getByRole("link").first().focus();
  await page.keyboard.press("End");
  await expect(recent.getByRole("link").last()).toBeFocused();
  await expect(recent.getByRole("link").last()).toBeInViewport({ ratio: 1 });
});
