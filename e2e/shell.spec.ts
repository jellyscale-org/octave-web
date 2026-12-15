import { expect, test } from "@playwright/test";
import { appAddress, prefixedAddress } from "./servers.ts";
import { watchPolicy } from "./violations.ts";

for (const address of [appAddress, prefixedAddress]) {
  test(`the app opens at ${new URL(address).pathname} with nothing refused or missing`, async ({ page }) => {
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    page.on("response", (response) => {
      if (!response.ok()) failures.push(`${response.status()} ${response.url()}`);
    });
    const violations = await watchPolicy(page);

    await page.goto(address, { waitUntil: "networkidle" });

    await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
    expect(await violations()).toEqual([]);
    expect(failures).toEqual([]);
  });
}
