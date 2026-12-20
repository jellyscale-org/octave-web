import { expect, test } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { chooseOutcome, endAtServer, seedSignIn, signInButton, storedSignIn } from "./signIn.ts";

// Playwright turns Chrome's back-forward cache off by default; its Firefox never restores from it (tried 2026-12-02).
test.use({ storageState: emptyBrowser, launchOptions: { ignoreDefaultArgs: ["--disable-back-forward-cache"] } });

test("a page restored from the back-forward cache kept no picture of the person's page and asks the server before drawing again", async ({ page, request, browserName }) => {
  test.skip(browserName !== "chromium", "Only Chrome restores from the back-forward cache under Playwright");
  await page.addInitScript(() => {
    window.addEventListener("pageshow", (event) => {
      if (event.persisted) sessionStorage.setItem("restored-with", document.body.innerText);
    });
  });
  const seed = await seedSignIn(page, request);
  await page.goto(`${fakeServerAddress}#/films`);
  await screenReady(page, "Films");
  await page.goto(`${fakeServerAddress}fake/blank`);
  await endAtServer(request, seed);
  // Playwright's own goBack waits for a request a cached page never makes.
  await page.evaluate(() => history.back());
  await expect(signInButton(page)).toBeVisible();
  const restoredWith = await page.evaluate(() => sessionStorage.getItem("restored-with"));
  expect(restoredWith).not.toBeNull();
  expect(restoredWith).not.toContain("Films");
  await expect(page.getByRole("heading", { name: "This sign-in had already ended." })).toBeVisible();
  expect(await storedSignIn(page)).toBeNull();
});

test("a page restored while still signed in draws the person's page again once the server says so", async ({ page, request, browserName }) => {
  test.skip(browserName !== "chromium", "Only Chrome restores from the back-forward cache under Playwright");
  const restores: boolean[] = [];
  await page.exposeFunction("noteRestore", (persisted: boolean) => restores.push(persisted));
  await page.addInitScript(() => {
    window.addEventListener("pageshow", (event) => (window as unknown as { noteRestore: (persisted: boolean) => void }).noteRestore(event.persisted));
  });
  await seedSignIn(page, request);
  await page.goto(`${fakeServerAddress}#/films`);
  await screenReady(page, "Films");
  await page.goto(`${fakeServerAddress}fake/blank`);
  await page.evaluate(() => history.back());
  await screenReady(page, "Films");
  expect(restores).toContain(true);
});

test("coming back from the sign-in page by the back-forward cache clears this tab's 'signing in' mark", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "Only Chrome restores from the back-forward cache under Playwright");
  const restores: boolean[] = [];
  await page.exposeFunction("noteRestore", (persisted: boolean) => restores.push(persisted));
  await page.addInitScript(() => {
    window.addEventListener("pageshow", (event) => (window as unknown as { noteRestore: (persisted: boolean) => void }).noteRestore(event.persisted));
  });
  await chooseOutcome(context, "provider");
  await page.goto(fakeServerAddress);
  await expect(signInButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "Continue" })).toBeVisible();
  await page.evaluate(() => history.back());
  await expect(signInButton(page)).toBeFocused();
  expect(restores).toContain(true);
  const other = await context.newPage();
  await other.goto(fakeServerAddress);
  await expect(signInButton(other)).toBeFocused();
  await expect(other.getByText("Signing in is under way in another tab.")).toHaveCount(0);
});

test("a page restored after another tab switched profile draws nothing as the profile before, and opens Home as the new one", async ({ page, request, browserName }) => {
  test.skip(browserName !== "chromium", "Only Chrome restores from the back-forward cache under Playwright");
  await page.addInitScript(() => {
    window.addEventListener("pageshow", (event) => {
      if (!event.persisted) return;
      // Anything of the person drawn between the restore and the page loading afresh.
      new MutationObserver(() => {
        if (document.querySelector("[aria-label='Account']")) sessionStorage.setItem("drawn-after-restore", "yes");
      }).observe(document.body, { childList: true, subtree: true });
    });
  });
  await page.context().addCookies([{ name: "fake-profiles", value: "Maya,Sam", url: fakeServerAddress }]);
  const seed = await seedSignIn(page, request);
  await page.goto(`${fakeServerAddress}#/films`);
  await screenReady(page, "Films");
  await page.goto(`${fakeServerAddress}fake/blank`);
  // Another tab of this browser chooses Sam.
  await page.evaluate(async (key) => {
    const headers = { "Jellyscale-Page-Key": key, "Content-Type": "application/json" };
    const { profiles } = await (await fetch("/api/v1/profiles", { headers })).json() as { profiles: Array<{ id: string; name: string }> };
    const sam = profiles.find((profile) => profile.name === "Sam");
    await fetch("/api/v1/profiles/selected", { method: "PUT", headers, body: JSON.stringify({ profileId: sam?.id }) });
  }, seed.key);
  await page.evaluate(() => history.back());
  await screenReady(page, "Home");
  await expect(page.getByRole("button", { name: "Account", exact: true })).toHaveText("S");
  expect(await page.evaluate(() => sessionStorage.getItem("drawn-after-restore"))).toBeNull();
});
