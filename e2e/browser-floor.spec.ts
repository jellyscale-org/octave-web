import { expect, test } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress } from "./servers.ts";

test("the app opens in a browser inside the floor", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto(appAddress);
  await screenReady(page, "Home");

  // The sign-in client uses this API; a browser below the floor would fail here.
  expect(await page.evaluate(() => typeof AbortSignal.any)).toBe("function");
  expect(errors).toEqual([]);
});
