import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { screenReady } from "./ready.ts";
import { fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A browser signed in to the fake server, which keeps each profile's languages. Settings shows them in the profile's
// own group, and a pick is kept by the server, not by this browser.

const settingsAddress = `${fakeServerAddress}#/settings`;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function seriousFindings(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
}

async function fakeCookies(context: BrowserContext, values: Record<string, string>) {
  await context.addCookies(Object.entries(values).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
}

async function openSettings(page: Page, cookies: Record<string, string> = {}) {
  await fakeCookies(page.context(), cookies);
  await seedSignIn(page, page.request);
  await page.goto(settingsAddress);
  await screenReady(page, "Settings");
}

const audioRow = (page: Page, value: string) => page.getByRole("button", { name: `Audio language: ${value}` });
const subtitlesRow = (page: Page, value: string) => page.getByRole("button", { name: `Subtitles: ${value}` });
const subtitleLanguageRow = (page: Page, value: string) => page.getByRole("button", { name: `Subtitle language: ${value}` });
const filmsDefault = words["settings.filmsDefault"]();
const notSaved = words["settings.languagesNotSaved"]();

test("a language picked in Settings is kept by the server, and shows again on a reload and in another tab", async ({ page }) => {
  await openSettings(page);
  await expect(page.getByRole("heading", { name: "Languages", exact: true })).toBeVisible();
  await expect(audioRow(page, filmsDefault)).toBeVisible();
  await expect(subtitlesRow(page, "Off")).toBeVisible();
  await expect(page.getByText("Subtitle language", { exact: true })).toHaveCount(0);

  await audioRow(page, filmsDefault).click();
  await page.getByRole("textbox", { name: "Find an audio language" }).fill("fren");
  await page.getByRole("menuitemradio", { name: "French" }).click();
  await expect(audioRow(page, "French")).toBeVisible();

  await subtitlesRow(page, "Off").click();
  await page.getByRole("menuitemradio", { name: "Always" }).click();
  await expect(subtitleLanguageRow(page, "English")).toBeVisible();

  await page.reload();
  await screenReady(page, "Settings");
  await expect(audioRow(page, "French")).toBeVisible();
  await expect(subtitlesRow(page, "Always")).toBeVisible();

  const another = await page.context().newPage();
  await another.goto(settingsAddress);
  await screenReady(another, "Settings");
  await expect(audioRow(another, "French")).toBeVisible();
  await expect(another.getByText(/’s own, on every device where .* is chosen\./)).toBeVisible();
});

test("another profile of the account sees its own languages", async ({ page }) => {
  await openSettings(page, { "fake-profiles": "Maya,Sam" });
  await audioRow(page, filmsDefault).click();
  await page.getByRole("menuitemradio", { name: "Spanish" }).click();
  await expect(audioRow(page, "Spanish")).toBeVisible();

  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Switch profile, 2 profiles" }).click();
  await page.getByRole("menuitemradio", { name: "Sam" }).click();
  await screenReady(page, "Home");
  await page.goto(settingsAddress);
  await screenReady(page, "Settings");
  await expect(audioRow(page, filmsDefault)).toBeVisible();
  await expect(page.getByText(words["settings.languagesOwn"]({ name: "Sam" }))).toBeVisible();
});

test("the menu filter takes focus, says when nothing matches, and Escape clears before it closes", async ({ page }) => {
  await openSettings(page);
  await audioRow(page, filmsDefault).focus();
  await page.keyboard.press("Enter");
  const filter = page.getByRole("textbox", { name: "Find an audio language" });
  await expect(filter).toBeFocused();
  expect(await seriousFindings(page)).toEqual([]);

  await page.keyboard.type("zzz");
  await expect(page.getByText("No language called zzz")).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: filmsDefault })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(filter).toHaveValue("");
  await page.keyboard.press("Escape");
  await expect(filter).toHaveCount(0);
  await expect(audioRow(page, filmsDefault)).toBeFocused();
});

test("when the languages can't load, Try again loads them", async ({ page }) => {
  await openSettings(page, { "fake-languages-load": "no-answer" });
  await expect(page.getByText(words["error.loadLanguages"]())).toBeVisible();
  await expect(audioRow(page, filmsDefault)).toHaveCount(0);

  await page.context().clearCookies({ name: "fake-languages-load" });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(audioRow(page, filmsDefault)).toBeVisible();
});

test("skeleton rows hold the place while the languages load", async ({ page }) => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/v1/preferences/languages", async (route) => {
    await held;
    await route.continue();
  });
  await seedSignIn(page, page.request);
  await page.goto(settingsAddress);
  await screenReady(page, "Settings");
  await expect(page.getByRole("heading", { name: "Languages", exact: true })).toBeVisible();
  await expect(page.getByText("Audio", { exact: true })).toBeVisible();
  await expect(page.getByText("Subtitles", { exact: true })).toBeVisible();
  await expect(page.locator(".languages__skeleton-row")).toHaveCount(2);
  await expect(audioRow(page, filmsDefault)).toHaveCount(0);

  release();
  await expect(audioRow(page, filmsDefault)).toBeVisible();
  await expect(page.locator(".languages__skeleton-row")).toHaveCount(0);
});

test("a save that fails returns the row to its earlier choice and says so", async ({ page }) => {
  await openSettings(page, { "fake-languages-save": "no-answer" });
  await audioRow(page, filmsDefault).click();
  await page.getByRole("menuitemradio", { name: "German" }).click();

  await expect(page.getByRole("alert").filter({ hasText: notSaved })).toBeVisible();
  await expect(audioRow(page, filmsDefault)).toBeVisible();
});

test("a server that keeps no languages shows no Languages section", async ({ page }) => {
  await openSettings(page, { "fake-identity": "no-languages" });
  await expect(page.getByRole("heading", { name: "Name", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Languages", exact: true })).toHaveCount(0);
});

test("every row is reached by keyboard, and the screen holds at 320 px with no serious finding", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openSettings(page);
  await subtitlesRow(page, "Off").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(subtitlesRow(page, "Always")).toBeFocused();
  await expect(subtitleLanguageRow(page, "English")).toBeVisible();

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  expect(await seriousFindings(page)).toEqual([]);
});
