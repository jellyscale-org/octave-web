import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { fakeServerAddress } from "./servers.ts";
import { seedSignIn, signInButton, signInKey } from "./signIn.ts";

const host = new URL(fakeServerAddress).host;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function seriousFindings(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
}

// A release build signed in to the fake server: both account actions end the sign-in only when the
// server answers 204. Anything else keeps the sign-in and its key, and the dialog says why.
async function openMenu(page: Page) {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/films`);
  await screenReady(page, "Films");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  return page.getByRole("menu", { name: "Account", exact: true });
}

const signOutDialog = (page: Page) => page.getByRole("dialog", { name: "Sign out?" });
const tryAgain = (page: Page) => page.getByRole("button", { name: "Try again", exact: true });
const cancel = (page: Page) => page.getByRole("button", { name: "Cancel", exact: true });

function unavailable(page: Page) {
  return page.route("**/api/v1/sign-out", (route) => route.fulfill({
    status: 503,
    contentType: "application/json",
    body: JSON.stringify({ service: "jellyscale", reason: "unavailable", action: "retry" }),
  }));
}

async function storedKey(page: Page) {
  return page.evaluate((key) => localStorage.getItem(key), signInKey);
}

async function failed(page: Page, sentence: string) {
  const dialog = signOutDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveText(sentence);
  await expect(tryAgain(page)).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  await expect(page.getByText(/signed out/i)).toHaveCount(0);
  await expect(signInButton(page)).toHaveCount(0);
  expect(await storedKey(page)).not.toBeNull();
  return dialog;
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

  await field.fill(`http://${host}`);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(signInButton(page)).toBeVisible();
});

test("Sign out, confirmed, clears the page key and shows Sign in", async ({ page }) => {
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: "Sign out" }).click();
  const dialog = signOutDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await dialog.getByRole("button", { name: "Sign out", exact: true }).click();

  await expect(dialog).toHaveCount(0);
  await expect(signInButton(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "You’re signed out" })).toBeVisible();
  await expect(page.getByText("This sign-in had already ended.")).toHaveCount(0);
  expect(await storedKey(page)).toBeNull();
});

for (const action of ["Sign out", "Use another server"] as const) {
  test(`${action}, answered 401, clears the sign-in and says it had already ended`, async ({ page }) => {
    await page.route("**/api/v1/sign-out", (route) => route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ service: "jellyscale", reason: "not-signed-in", action: "sign-in" }),
    }));
    const menu = await openMenu(page);
    await menu.getByRole("menuitem", { name: action }).click();
    if (action === "Sign out") await signOutDialog(page).getByRole("button", { name: "Sign out", exact: true }).click();

    if (action === "Sign out") {
      await expect(page.getByRole("heading", { level: 1, name: "Sign in", exact: true })).toBeVisible();
      await expect(signInButton(page)).toBeVisible();
    } else {
      await expect(page.getByRole("heading", { level: 1, name: "Where is your server?" })).toBeVisible();
      await expect(signInButton(page)).toHaveCount(0);
    }
    await expect(page.getByRole("heading", { name: "This sign-in had already ended." })).toBeVisible();
    await expect(page.getByText("You’re signed out", { exact: true })).toHaveCount(0);
    await expect(page.getByText("You’ve been signed out.", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await storedKey(page)).toBeNull();
  });
}

test("while signing out the dialog stays with Signing out… focused, and Cancel stops waiting", async ({ page }) => {
  const held: Parameters<Parameters<Page["route"]>[1]>[0][] = [];
  await page.route("**/api/v1/sign-out", (route) => {
    held.push(route);
  });
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: "Sign out" }).click();
  const dialog = signOutDialog(page);
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();

  // The keyboard reaches Sign out from Cancel and submits it.
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Sign out", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => held.length).toBe(1);
  const signingOut = dialog.getByRole("button", { name: "Signing out…", exact: true });
  await expect(signingOut).toBeFocused();
  await expect(signingOut).toHaveAttribute("aria-disabled", "true");
  await expect(dialog.getByRole("alert")).toHaveCount(0);

  // Cancel is still reachable and stops waiting; the late answer changes nothing.
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await held[0]?.abort().catch(() => undefined);
  await page.unroute("**/api/v1/sign-out");
  await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Account", exact: true })).toBeFocused();
  expect(await storedKey(page)).not.toBeNull();
});

test("a 202 answer is not a confirmed sign-out, and the dialog says why with Try again over Cancel", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.route("**/api/v1/sign-out", (route) => route.fulfill({ status: 202, body: "" }));
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: "Sign out" }).click();
  await signOutDialog(page).getByRole("button", { name: "Sign out", exact: true }).click();

  const dialog = await failed(page, "Couldn’t sign out, so this browser is still signed in.");
  await expect(dialog.getByRole("button", { name: "Try again", exact: true })).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeVisible();
  expect(await dialog.getByRole("button").allTextContents()).toEqual(["Try again", "Cancel"]);
  expect(await seriousFindings(page)).toEqual([]);

  // Tab reaches Cancel; Escape closes the dialog and returns focus to the account button.
  await page.keyboard.press("Tab");
  await expect(cancel(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Account", exact: true })).toBeFocused();
  expect(await storedKey(page)).not.toBeNull();
});

test("a sign-out that times out keeps the dialog and says the server didn’t answer", async ({ page }) => {
  await page.route("**/api/v1/sign-out", (route) => route.abort("timedout"));
  const menu = await openMenu(page);
  await menu.getByRole("menuitem", { name: "Sign out" }).click();
  await signOutDialog(page).getByRole("button", { name: "Sign out", exact: true }).click();

  const dialog = await failed(page, "The server didn’t answer, so this browser is still signed in.");
  await cancel(page).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeVisible();
  expect(await storedKey(page)).not.toBeNull();
});

test("a sign-out with no connection says this device is offline, and Try again completes it once it answers", async ({ page }) => {
  const menu = await openMenu(page);
  await page.context().setOffline(true);
  await menu.getByRole("menuitem", { name: "Sign out" }).click();
  await signOutDialog(page).getByRole("button", { name: "Sign out", exact: true }).click();

  await failed(page, "This device is offline, so this browser is still signed in.");
  await page.context().setOffline(false);
  await tryAgain(page).click();
  await expect(signInButton(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "You’re signed out" })).toBeVisible();
  expect(await storedKey(page)).toBeNull();
});

test("Use another server still lands on the empty address step when session storage rejects writes", async ({ page }) => {
  const menu = await openMenu(page);
  await page.evaluate(() => {
    window.sessionStorage.setItem = () => {
      throw new DOMException("Storage is full", "QuotaExceededError");
    };
  });
  await menu.getByRole("menuitem", { name: "Use another server" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Where is your server?" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Server address" })).toHaveValue("");
  expect(await storedKey(page)).toBeNull();
});

test("Who’s watching Sign out unconfirmed shows the busy sentence, and Cancel closes and leaves them signed in", async ({ page }) => {
  await unavailable(page);
  await seedSignIn(page, page.request, { goStraight: false });
  await page.goto(fakeServerAddress);
  const options = page.getByRole("button", { name: "Options for this account" });
  await options.click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  const dialog = signOutDialog(page);
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await dialog.getByRole("button", { name: "Sign out", exact: true }).click();

  await failed(page, `${host} is busy right now, so this browser is still signed in.`);
  await cancel(page).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Who’s watching?" })).toBeVisible();
  await expect(options).toBeFocused();
  expect(await storedKey(page)).not.toBeNull();
});

for (const action of ["Sign out", "Use another server"] as const) {
  test(`${action} unconfirmed keeps the sign-in and the page key, and Try again completes it`, async ({ page }) => {
    let failing = true;
    await page.route("**/api/v1/sign-out", (route) => {
      if (!failing) return route.continue();
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ service: "jellyscale", reason: "unavailable", action: "retry" }),
      });
    });
    const menu = await openMenu(page);
    await menu.getByRole("menuitem", { name: action }).click();
    if (action === "Sign out") {
      await expect(signOutDialog(page).getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
      await signOutDialog(page).getByRole("button", { name: "Sign out", exact: true }).click();
    }

    await failed(page, `${host} is busy right now, so this browser is still signed in.`);
    failing = false;
    await tryAgain(page).click();
    if (action === "Sign out") {
      await expect(signInButton(page)).toBeVisible();
    } else {
      await expect(page.getByRole("heading", { level: 1, name: "Where is your server?" })).toBeVisible();
    }
    expect(await storedKey(page)).toBeNull();
  });
}

test("at 390 wide a failed sign-out keeps its sentence and both actions in view, with no serious accessibility finding", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await unavailable(page);
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/`);
  await screenReady(page, "Home");
  // A sign-in with no named person: its tab reads Account, and its page says This account and gives the address.
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Account", exact: true }).click();
  await screenReady(page, "This account");
  await expect(page.getByRole("main").getByText(host, { exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByText(/server/i)).toHaveCount(0);
  const signOutRow = page.getByRole("main").getByRole("button", { name: "Sign out", exact: true });
  await signOutRow.click();
  await signOutDialog(page).getByRole("button", { name: "Sign out", exact: true }).click();

  const dialog = await failed(page, `${host} is busy right now, so this browser is still signed in.`);
  const retry = tryAgain(page);
  const cancelButton = dialog.getByRole("button", { name: "Cancel", exact: true });
  await expect(retry).toBeFocused();
  await expect(retry).toBeInViewport({ ratio: 1 });
  await expect(cancelButton).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Tab");
  await expect(cancelButton).toBeFocused();
  await expect(cancelButton).toBeInViewport({ ratio: 1 });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(await seriousFindings(page)).toEqual([]);

  // Pointer: Cancel closes it and the Sign out row takes focus back.
  await cancelButton.click();
  await expect(dialog).toHaveCount(0);
  await expect(signOutRow).toBeFocused();
  expect(await storedKey(page)).not.toBeNull();
});
