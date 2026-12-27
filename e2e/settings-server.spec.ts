import { expect, test } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { fakeServerAddress } from "./servers.ts";
import { seedSignIn, signInKey } from "./signIn.ts";

// Against the fake server, About names jellyscale's release and contract version, and Copy details
// carries those rows and nothing of the account or the address.
test("About shows the Jellyscale release and contract version, and Copy details excludes the account and address", async ({ page, browserName }) => {
  // Firefox has no clipboard permission to grant; there the copied confirmation is the evidence.
  if (browserName === "chromium") await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  const seed = await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/settings`);
  await screenReady(page, "Settings");

  await expect(page.getByRole("term").filter({ hasText: "Jellyscale" })).toBeVisible();
  await expect(page.getByRole("definition").filter({ hasText: /^1\.0\.0$/ })).toBeVisible();
  await expect(page.locator("dd").filter({ hasText: "version v1" })).toBeVisible();
  await expect(page.getByRole("switch", { name: "Autoplay next episode" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Account", exact: true })).toHaveCount(0);
  await expect(page.getByRole("radio", { name: "Ask each time" })).toHaveCount(0);

  await page.getByText("Licenses", { exact: true }).click();
  await expect(page.getByText(/React Aria Components — Apache License 2.0/)).toBeVisible();
  await page.getByText("Credits", { exact: true }).click();
  await expect(page.getByText("This product uses the TMDB API but is not endorsed or certified by TMDB.")).toBeVisible();

  // Nothing a viewer reads here calls it a server.
  await expect(page.locator("#content")).not.toContainText(/server/i);

  await page.getByRole("button", { name: "Copy details for support" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Details copied." })).toBeVisible();
  if (browserName !== "chromium") return;
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe("Octave: development\nJellyscale: 1.0.0\nContract: version v1");
  expect(copied).not.toContain(new URL(fakeServerAddress).host);
  expect(copied).not.toContain("This account");
  expect(copied).not.toContain(seed.key);
  expect(copied).not.toContain(seed.session);
  expect(await page.evaluate((key) => localStorage.getItem(key), signInKey)).not.toBeNull();
});
