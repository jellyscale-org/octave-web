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

const filterField = (page: Page) => page.getByRole("textbox", { name: "Find an audio language" });
const audioMenu = (page: Page) => page.getByRole("dialog", { name: "Audio language", exact: true });
const holdFirstSave = async (page: Page, answer?: { status: number; body: string }) => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let held = false;
  await page.route("**/api/v1/preferences/languages", async (route) => {
    if (route.request().method() !== "PUT" || held) return route.continue();
    held = true;
    await gate;
    if (answer) return route.fulfill({ status: answer.status, contentType: "application/json", body: answer.body });
    return route.continue();
  });
  return release;
};

test("a pick made while a save is out is sent after it, and the last pick stays", async ({ page }) => {
  await openSettings(page);
  const saves: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/preferences/languages")) saves.push(request.postData() ?? "");
  });
  const release = await holdFirstSave(page);

  await subtitlesRow(page, "Off").click();
  await page.getByRole("menuitemradio", { name: "Always" }).click();
  await subtitleLanguageRow(page, "English").click();
  await page.getByRole("menuitemradio", { name: "French" }).click();
  await expect(subtitleLanguageRow(page, "French")).toBeVisible();
  release();

  await expect.poll(() => saves.length).toBe(2);
  await page.reload();
  await screenReady(page, "Settings");
  await expect(subtitlesRow(page, "Always")).toBeVisible();
  await expect(subtitleLanguageRow(page, "French")).toBeVisible();
});

test("choosing the row already in use sends nothing", async ({ page }) => {
  await openSettings(page);
  const saves: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/preferences/languages")) saves.push(request.postData() ?? "");
  });
  await audioRow(page, filmsDefault).click();
  await page.getByRole("menuitemradio", { name: filmsDefault }).click();
  await audioRow(page, filmsDefault).click();
  await page.getByRole("menuitemradio", { name: "German" }).click();
  await expect(audioRow(page, "German")).toBeVisible();
  expect(saves).toHaveLength(1);
});

test("keys in an input method's window stay in the filter", async ({ page }) => {
  await openSettings(page);
  await audioRow(page, filmsDefault).click();
  await page.keyboard.type("x");
  const outcome = await filterField(page).evaluate((input: HTMLInputElement) => {
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    const down = new KeyboardEvent("keydown", { key: "ArrowDown", isComposing: true, bubbles: true, cancelable: true });
    const escape = new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true, cancelable: true });
    return { down: input.dispatchEvent(down), escape: input.dispatchEvent(escape), focused: document.activeElement === input, text: input.value };
  });
  expect(outcome).toEqual({ down: true, escape: true, focused: true, text: "x" });
});

test("a menu opened above its button stays by it as the filter narrows the rows, and loses its scroll fade", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 420 });
  await openSettings(page);
  const button = audioRow(page, filmsDefault);
  await button.click();
  const menu = audioMenu(page);
  await expect(menu).toHaveAttribute("data-scrolls", "");
  await page.keyboard.type("fren");
  await expect(menu).not.toHaveAttribute("data-scrolls", "");
  await expect(menu).not.toHaveAttribute("data-more-below", "");

  const [menuBox, buttonBox] = [await menu.boundingBox(), await button.boundingBox()];
  expect(menuBox).not.toBeNull();
  expect(buttonBox).not.toBeNull();
  const gap = Math.abs((menuBox?.y ?? 0) + (menuBox?.height ?? 0) - (buttonBox?.y ?? 0));
  const below = Math.abs((menuBox?.y ?? 0) - ((buttonBox?.y ?? 0) + (buttonBox?.height ?? 0)));
  expect(Math.min(gap, below)).toBeLessThanOrEqual(12);
});

test("Down from the filter lands on a row that shows, even when the language in use was scrolled to", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openSettings(page);
  await subtitlesRow(page, "Off").click();
  await page.getByRole("menuitemradio", { name: "Always" }).click();
  await subtitleLanguageRow(page, "English").click();
  await page.getByRole("textbox", { name: "Find a subtitle language" }).fill("belar");
  await page.getByRole("menuitemradio", { name: "Belarusian" }).click();
  await expect(subtitleLanguageRow(page, "Belarusian")).toBeVisible();

  await subtitleLanguageRow(page, "Belarusian").click();
  await page.keyboard.press("ArrowDown");
  const first = page.getByRole("menuitemradio").first();
  await expect(first).toBeFocused();
  const clipped = await first.evaluate((row) => {
    const list = row.closest(".menu__list")?.getBoundingClientRect();
    const place = row.getBoundingClientRect();
    return list === undefined || place.top < list.top || place.bottom > list.bottom;
  });
  expect(clipped).toBe(false);
});

test("Try again keeps focus on its button, also when the retry fails", async ({ page }) => {
  await openSettings(page, { "fake-languages-load": "no-answer" });
  const tryAgain = page.getByRole("button", { name: "Try again" });
  await tryAgain.focus();
  await page.keyboard.press("Enter");
  await expect(tryAgain).toBeFocused();
  await expect(page.getByText(words["error.loadLanguages"]())).toBeVisible();
});

test("a server that keeps no languages never shows the heading or the loading rows while it is asked", async ({ page }) => {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route(`${fakeServerAddress}api`, async (route) => {
    await gate;
    await route.continue();
  });
  await fakeCookies(page.context(), { "fake-identity": "no-languages" });
  await seedSignIn(page, page.request);
  await page.goto(settingsAddress);
  await expect(page.getByRole("heading", { name: "Settings", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Languages", exact: true })).toHaveCount(0);
  await expect(page.getByText("Audio", { exact: true })).toHaveCount(0);

  release();
  await screenReady(page, "Settings");
  await expect(page.getByRole("heading", { name: "Languages", exact: true })).toHaveCount(0);
});

test("a save is not sent under a key another tab signed in with", async ({ page }) => {
  await openSettings(page);
  const saves: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/preferences/languages")) saves.push(request.headers()["jellyscale-page-key"] ?? "");
  });
  const release = await holdFirstSave(page, { status: 401, body: JSON.stringify({ service: "jellyscale", reason: "not-signed-in", action: "sign-in" }) });

  await audioRow(page, filmsDefault).click();
  await page.getByRole("menuitemradio", { name: "German" }).click();
  await page.evaluate(() => {
    const name = "octave.web.sign-in";
    const stored = JSON.parse(localStorage.getItem(name) ?? "{}") as Record<string, unknown>;
    localStorage.setItem(name, JSON.stringify({ ...stored, key: "A".repeat(43) }));
  });
  release();

  await expect(page.getByRole("alert").filter({ hasText: notSaved })).toBeVisible();
  expect(saves).toHaveLength(1);
});
