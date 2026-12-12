import { expect, test } from "@playwright/test";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { recordRequests, signInButton } from "./signIn.ts";

// A name for the local fake server that isn't the loopback address, so the browser treats its plain http as insecure.
const plainHost = "media.example.com";
const plainAddress = fakeServerAddress.replace("127.0.0.1", plainHost);

test.use({
  storageState: emptyBrowser,
  launchOptions: async ({ browserName }, use) => {
    if (browserName === "firefox") return use({ firefoxUserPrefs: { "network.dns.localDomains": plainHost } });
    return use({ args: [`--host-resolver-rules=MAP ${plainHost} 127.0.0.1`] });
  },
});

test("on plain http the page warns before Sign in, reads the warning with it, and asks nothing of anyone but this server", async ({ page }) => {
  const sent = recordRequests(page);
  await page.goto(plainAddress);
  await expect(page.getByRole("heading", { level: 2, name: "This server doesn’t use a secure connection" })).toBeVisible();
  await expect(page.getByText("Anyone on this network could see what you watch and copy your sign-in. Continue only if you trust everyone on it.")).toBeVisible();
  await expect(signInButton(page)).toBeFocused();
  await expect(signInButton(page)).toHaveAccessibleDescription(
    `${new URL(plainAddress).host} This server doesn’t use a secure connection Anyone on this network could see what you watch and copy your sign-in. Continue only if you trust everyone on it. Nobody is signed in here. You’ll sign in on your server’s sign-in page, then come back to your films and shows.`,
  );

  // Signing in hashes a new key, which a browser allows only over a secure connection: no trip starts, and it says so.
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 2, name: "Sign-in didn’t finish" })).toBeVisible();
  await expect(signInButton(page)).toBeFocused();
  expect(sent.filter((request) => new URL(request.url).pathname.startsWith("/api/v1/sign-in"))).toEqual([]);
  expect(sent.filter((request) => new URL(request.url).origin !== new URL(plainAddress).origin)).toEqual([]);
});
