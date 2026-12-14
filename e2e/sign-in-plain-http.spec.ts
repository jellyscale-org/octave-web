import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { recordRequests, signInButton } from "./signIn.ts";

// A name for the local fake server that isn't the loopback address, so the browser treats its plain http as insecure.
const plainHost = "media.example.com";
const plainAddress = fakeServerAddress.replace("127.0.0.1", plainHost);
const httpsAddress = plainAddress.replace(/^http:/, "https:");
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test.use({
  storageState: emptyBrowser,
  launchOptions: async ({ browserName }, use) => {
    if (browserName === "firefox") return use({ firefoxUserPrefs: { "network.dns.localDomains": plainHost } });
    return use({ args: [`--host-resolver-rules=MAP ${plainHost} 127.0.0.1`] });
  },
});

test("on plain http the page says why sign-in cannot start and offers only the https address", async ({ page }) => {
  const sent = recordRequests(page);
  await page.goto(plainAddress);
  const host = new URL(plainAddress).host;

  await expect(page.getByRole("heading", { level: 1, name: "Sign in needs a secure connection" })).toBeVisible();
  await expect(page.getByText(host, { exact: true })).toBeVisible();
  await expect(page.getByText("This page was opened with http://, so Octave can’t sign you in here. Open it with https:// instead:", { exact: true })).toBeVisible();
  await expect(page.getByText("If that address doesn’t open, ask whoever runs your server to turn on https.", { exact: true })).toBeVisible();
  const link = page.getByRole("link", { name: httpsAddress });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", httpsAddress);
  await expect(link).toBeFocused();
  expect(await link.evaluate((element) => element.matches(":focus-visible"))).toBe(false);
  await expect(page.getByRole("button")).toHaveCount(0);
  await expect(page.getByRole("link")).toHaveCount(1);
  expect(sent.filter((request) => new URL(request.url).origin !== new URL(plainAddress).origin)).toEqual([]);

  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  // The one action goes to that address in this tab.
  await page.route(/^https:\/\/media\.example\.com/, (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>https</title>" }));
  await link.click();
  await expect(page).toHaveURL(httpsAddress);
});

test("a loopback name keeps the ordinary sign-in", async ({ page }) => {
  await page.goto(fakeServerAddress.replace("127.0.0.1", "localhost"));
  await expect(signInButton(page)).toBeFocused();
  await expect(page.getByRole("heading", { level: 1, name: "Sign in needs a secure connection" })).toHaveCount(0);
});
