import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { fakeServerAddress } from "./servers.ts";
import { seedSignIn, signInButton, signInKey } from "./signIn.ts";

// A release build signed in to the fake server: both account actions end the sign-in only when the
// server confirms it. On a failed answer the browser stays signed in, with Try again where it tried.
async function openMenu(page: Page) {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/films`);
  await screenReady(page, "Films");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  return page.getByRole("menu", { name: "Account", exact: true });
}

function failSignOut(page: Page) {
  const state = { failing: true };
  page.route("**/api/v1/sign-out", async (route) => {
    if (state.failing) await route.fulfill({ status: 503, body: "not a contract answer" });
    else await route.continue();
  });
  return state;
}

async function storedKey(page: Page) {
  return page.evaluate((key) => localStorage.getItem(key), signInKey);
}

test("Use another server, confirmed, opens the address step with an empty field", async ({ page }) => {
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: "Use another server" }).click();

  await expect(page.getByRole("heading", { level: 1, name: "Where is your server?" })).toBeVisible();
  const field = page.getByRole("textbox", { name: "Server address" });
  await expect(field).toHaveValue("");
  await expect(field).toBeFocused();
  await expect(signInButton(page)).toHaveCount(0);
  expect(await storedKey(page)).toBeNull();

  const host = new URL(fakeServerAddress).host;
  await field.fill(`http://${host}`);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(signInButton(page)).toBeVisible();
});

test("Sign out, confirmed, clears the page key and shows Sign in", async ({ page }) => {
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: "Sign out" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out", exact: true }).click();

  await expect(signInButton(page)).toBeVisible();
  expect(await storedKey(page)).toBeNull();
});

for (const action of ["Sign out", "Use another server"] as const) {
  test(`${action} unconfirmed keeps the sign-in and the page key, and Try again completes it`, async ({ page }) => {
    const state = failSignOut(page);
    const menu = await openMenu(page);
    await menu.getByRole("menuitem", { name: action }).click();
    if (action === "Sign out") {
      await page.getByRole("dialog").getByRole("button", { name: "Sign out", exact: true }).click();
    }

    const failed = page.getByRole("dialog");
    await expect(failed.getByText("Something went wrong in Octave.")).toBeVisible();
    await expect(failed.getByRole("button", { name: "Try again" })).toBeFocused();
    expect(await storedKey(page)).not.toBeNull();
    await expect(signInButton(page)).toHaveCount(0);

    state.failing = false;
    await failed.getByRole("button", { name: "Try again" }).click();
    if (action === "Sign out") {
      await expect(signInButton(page)).toBeVisible();
    } else {
      await expect(page.getByRole("heading", { level: 1, name: "Where is your server?" })).toBeVisible();
    }
    expect(await storedKey(page)).toBeNull();
  });
}
