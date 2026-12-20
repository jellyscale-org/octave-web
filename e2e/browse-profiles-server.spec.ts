import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn, signInButton } from "./signIn.ts";

// A release build signed in to the fake server, whose account has the profiles named here. How Films and Shows are
// listed belongs to the profile that chose it, in this browser; the skip step belongs to the browser.
test.use({ storageState: emptyBrowser });

const choicesKey = "octave.web.browse-choices";
const films = `${fakeServerAddress}#/films`;
const settings = `${fakeServerAddress}#/settings`;

async function signedInWith(page: Page, names: readonly string[]) {
  await page.context().addCookies([{ name: "fake-profiles", value: names.map(encodeURIComponent).join(","), url: fakeServerAddress }]);
  await seedSignIn(page, page.request);
}

const sortButton = (page: Page) => page.getByRole("button", { name: /^Sort by/ });

async function sortBy(page: Page, order: string) {
  await sortButton(page).click();
  await page.getByRole("menuitemradio", { name: order }).click();
  await expect(sortButton(page)).toContainText(order);
}

async function switchTo(page: Page, name: string) {
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Switch profile/ }).click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
  await screenReady(page, "Home");
}

async function openFilms(page: Page) {
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Films", exact: true }).click();
  await screenReady(page, "Films");
}

test("each profile lists Films as it chose, a reload keeps it, and the skip step stays the browser's", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"]);
  await page.goto(films);
  await screenReady(page, "Films");
  await expect(sortButton(page)).toContainText("Title, A to Z");
  await sortBy(page, "Newest added");

  await page.goto(settings);
  await page.getByRole("radio", { name: "30 seconds" }).click();

  // Another profile starts from the defaults, and its own choice stays its own.
  await switchTo(page, "Sam");
  await openFilms(page);
  await expect(sortButton(page)).toContainText("Title, A to Z");
  await sortBy(page, "Title, Z to A");
  await page.reload();
  await screenReady(page, "Films");
  await expect(sortButton(page)).toContainText("Title, Z to A");
  await page.goto(settings);
  await expect(page.getByRole("radio", { name: "30 seconds" })).toBeChecked();

  // Back to the first, which finds its own again, and a reload keeps them.
  await switchTo(page, "Maya");
  await openFilms(page);
  await expect(sortButton(page)).toContainText("Newest added");
  await page.reload();
  await screenReady(page, "Films");
  await expect(sortButton(page)).toContainText("Newest added");
  await page.goto(settings);
  await expect(page.getByRole("radio", { name: "30 seconds" })).toBeChecked();
});

test("signing out forgets every profile's choices, and the next sign-in starts from the defaults", async ({ page }) => {
  await signedInWith(page, ["Maya"]);
  await page.goto(films);
  await screenReady(page, "Films");
  await sortBy(page, "Newest added");
  expect(await page.evaluate((key) => localStorage.getItem(key), choicesKey)).not.toBeNull();

  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.getByRole("dialog", { name: "Sign out?" }).getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(signInButton(page)).toBeVisible();
  expect(await page.evaluate((key) => localStorage.getItem(key), choicesKey)).toBeNull();

  await page.goto(films);
  await expect(signInButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await screenReady(page, "Films");
  await expect(sortButton(page)).toContainText("Title, A to Z");
});
