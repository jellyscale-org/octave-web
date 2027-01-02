import AxeBuilder from "@axe-core/playwright";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { untrusted } from "../src/data/untrusted.ts";
import { words } from "../src/words.ts";
import { filmOpened, initialScreenReady, screenReady, showTheBand } from "./ready.ts";
import { fakeServerAddress } from "./servers.ts";
import { doubleText, expectNoSidewaysScroll } from "./sideways.ts";
import { seedSignIn, signInButton } from "./signIn.ts";

// The sign-in button takes focus once the page is ready; a key pressed before then goes nowhere.
async function pressEnterOnSignIn(page: Page) {
  await expect(signInButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
}

// A release build signed in to the fake server, whose account has the profiles named here, oldest first. The fake
// gives Continue watching to the first profile only, so a switch shows on Home.

const phone = { width: 390, height: 844 };
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function seriousFindings(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
}

async function fakeCookies(context: BrowserContext, values: Record<string, string>) {
  await context.addCookies(Object.entries(values).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
}

async function signedInWith(page: Page, names: readonly string[], more: Record<string, string> = {}) {
  await fakeCookies(page.context(), { "fake-profiles": names.map(encodeURIComponent).join(","), "fake-continue": "yes", ...more });
  await seedSignIn(page, page.request);
}

const accountButton = (page: Page) => page.getByRole("button", { name: "Account", exact: true });
const accountMenu = (page: Page) => page.getByRole("menu", { name: "Account", exact: true });
const switchMenu = (page: Page) => page.getByRole("menu", { name: "Switch profile", exact: true });
const continueRow = (page: Page) => page.getByRole("region", { name: "Continue watching" });
const addDialog = (page: Page) => page.getByRole("dialog", { name: "Add a profile" });
const tabs = (page: Page) => page.getByRole("navigation", { name: "Main" });

async function openAccountMenu(page: Page) {
  await accountButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(accountMenu(page)).toBeVisible();
}

test("with two profiles the menu switches to the other, and Home shows its own Continue watching without a new sign-in", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"]);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await expect(continueRow(page)).toBeVisible();
  await expect(accountButton(page)).toHaveText("M");

  await openAccountMenu(page);
  const menu = accountMenu(page);
  await expect(menu.getByText("Maya", { exact: true })).toBeVisible();
  const switchRow = menu.getByRole("menuitem", { name: "Switch profile, 2 profiles" });
  await expect(switchRow).toBeFocused();
  await expect(menu.getByRole("menuitem")).toHaveText([/Switch profile/, "Settings", "Use another address", "Sign out"]);

  await page.keyboard.press("Enter");
  const profiles = switchMenu(page).getByRole("menuitemradio");
  await expect(profiles).toHaveCount(2);
  await expect(profiles.nth(0)).toHaveAccessibleName("Maya");
  await expect(profiles.nth(1)).toHaveAccessibleName("Sam");
  await expect(profiles.nth(0)).toHaveAttribute("aria-checked", "true");
  await expect(profiles.nth(1)).toHaveAttribute("aria-checked", "false");
  await expect(profiles.nth(0)).toBeFocused();
  expect(await seriousFindings(page)).toEqual([]);

  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await screenReady(page, "Home");
  await expect(accountButton(page)).toHaveText("S");
  await expect(continueRow(page)).toHaveCount(0);
  await expect(signInButton(page)).toHaveCount(0);

  // The server keeps the choice for this browser: a reload stays the profile chosen.
  await page.reload();
  await screenReady(page, "Home");
  await expect(accountButton(page)).toHaveText("S");
});

test("Escape in Switch profile goes back to the account's rows on Switch profile, and Escape again closes on the button", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam", "Leo"]);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await openAccountMenu(page);
  await page.keyboard.press("Enter");
  await expect(switchMenu(page)).toBeVisible();
  await page.keyboard.press("End");
  await expect(switchMenu(page).getByRole("menuitem", { name: "Add a profile" })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(accountMenu(page).getByRole("menuitem", { name: "Switch profile, 3 profiles" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(accountMenu(page)).toHaveCount(0);
  await expect(accountButton(page)).toBeFocused();
});

test("choosing the profile in use closes the menu and changes nothing", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"]);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await openAccountMenu(page);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(switchMenu(page)).toHaveCount(0);
  await expect(accountButton(page)).toBeFocused();
  await expect(continueRow(page)).toBeVisible();
});

test("a switch that fails says so, and the menu stays open to try again", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"], { "fake-select-profile": "no-answer" });
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await openAccountMenu(page);
  await page.keyboard.press("Enter");
  await switchMenu(page).getByRole("menuitemradio", { name: "Sam" }).click();
  await expect(page.getByRole("status")).toHaveText("Couldn’t switch profile right now.");
  await expect(switchMenu(page)).toBeVisible();
  await expect(accountButton(page)).toHaveText("M");

  await page.context().clearCookies({ name: "fake-select-profile" });
  await switchMenu(page).getByRole("menuitemradio", { name: "Sam" }).click();
  await screenReady(page, "Home");
  await expect(accountButton(page)).toHaveText("S");
});

test("with one profile the menu's first row adds a profile; the new one is offered in Switch profile and the viewer stays who they were", async ({ page }) => {
  await signedInWith(page, ["Maya"]);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await openAccountMenu(page);
  await expect(accountMenu(page).getByRole("menuitem")).toHaveText(["Add a profile", "Settings", "Use another address", "Sign out"]);
  await page.keyboard.press("Enter");

  const dialog = addDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Anyone using this account can choose them.");
  const field = dialog.getByRole("textbox", { name: "Name" });
  await expect(field).toBeFocused();
  expect(await seriousFindings(page)).toEqual([]);
  await field.fill("Sam");
  await page.keyboard.press("Enter");

  await expect(dialog).toHaveCount(0);
  const added = switchMenu(page).getByRole("menuitemradio", { name: "Sam" });
  await expect(added).toBeFocused();
  await expect(added).toHaveAttribute("aria-checked", "false");
  await expect(switchMenu(page).getByRole("menuitemradio", { name: "Maya" })).toHaveAttribute("aria-checked", "true");
  await expect(accountButton(page)).toHaveText("M");
});

test("Cancel in Add a profile goes back to the row that opened it", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"]);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await openAccountMenu(page);
  await page.keyboard.press("Enter");
  await switchMenu(page).getByRole("menuitem", { name: "Add a profile" }).click();
  await addDialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(switchMenu(page).getByRole("menuitem", { name: "Add a profile" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(addDialog(page)).toHaveCount(0);
  await expect(switchMenu(page).getByRole("menuitem", { name: "Add a profile" })).toBeFocused();
});

const refusals = [
  { name: "", cookies: {}, sentence: "Enter a name." },
  { name: "maya", cookies: {}, sentence: "Someone here is already called maya." },
  { name: "Leo", cookies: { "fake-profile-limit": "2" }, sentence: "This account has as many profiles as it can." },
  { name: "Leo", cookies: { "fake-add-profile": "no-answer" }, sentence: "Couldn’t add a profile right now." },
] as const;

for (const refusal of refusals) {
  test(`Add a profile refused says "${refusal.sentence}" on the field, keeps the name, and Add tries again`, async ({ page }) => {
    await signedInWith(page, ["Maya", "Sam"], refusal.cookies);
    await page.goto(fakeServerAddress);
    await screenReady(page, "Home");
    await openAccountMenu(page);
    await page.keyboard.press("Enter");
    await switchMenu(page).getByRole("menuitem", { name: "Add a profile" }).click();
    const dialog = addDialog(page);
    const field = dialog.getByRole("textbox", { name: "Name" });
    await field.fill(refusal.name);
    await dialog.getByRole("button", { name: "Add", exact: true }).click();

    await expect(dialog.getByRole("alert")).toHaveText(refusal.sentence);
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(refusal.sentence);
    await expect(field).toHaveValue(refusal.name);
    await expect(field).toBeFocused();
    await expect(dialog.getByRole("button", { name: /remove/i })).toHaveCount(0);

    await page.context().clearCookies({ name: "fake-add-profile" });
    await page.context().clearCookies({ name: "fake-profile-limit" });
    await field.fill("Noor");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(switchMenu(page).getByRole("menuitemradio", { name: "Noor" })).toBeFocused();
  });
}

test("a new sign-in to an account with two profiles asks who's watching first, and the one chosen opens Home", async ({ page }) => {
  await fakeCookies(page.context(), { "fake-profiles": "Maya,Sam", "fake-continue": "yes" });
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(signInButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await screenReady(page, "Who’s watching?");
  await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
  const who = page.getByRole("main");
  await expect(who.getByRole("button")).toHaveText(["MMaya", "SSam", "Add a profile"]);
  expect(await seriousFindings(page)).toEqual([]);

  await who.getByRole("button", { name: "Sam" }).click();
  await screenReady(page, "Home");
  await expect(accountButton(page)).toHaveText("S");
  await expect(continueRow(page)).toHaveCount(0);
});

test("choosing the profile in use on Who's watching opens Home as it, and a reload asks no more", async ({ page }) => {
  await fakeCookies(page.context(), { "fake-profiles": "Maya,Sam", "fake-continue": "yes" });
  await page.goto(fakeServerAddress);
  await pressEnterOnSignIn(page);
  await screenReady(page, "Who’s watching?");
  await page.getByRole("main").getByRole("button", { name: "Maya" }).click();
  await screenReady(page, "Home");
  await expect(continueRow(page)).toBeVisible();
  await page.reload();
  await screenReady(page, "Home");
});

test("a new sign-in to an account with one profile goes straight to the page asked for", async ({ page }) => {
  await fakeCookies(page.context(), { "fake-profiles": "Maya" });
  await page.goto(`${fakeServerAddress}#/films`);
  await pressEnterOnSignIn(page);
  await initialScreenReady(page, "Films");
});

test("a profile added on Who's watching takes its place before Add a profile, with focus", async ({ page }) => {
  await fakeCookies(page.context(), { "fake-profiles": "Maya,Sam" });
  await page.goto(fakeServerAddress);
  await pressEnterOnSignIn(page);
  await screenReady(page, "Who’s watching?");
  const who = page.getByRole("main");
  await who.getByRole("button", { name: "Add a profile" }).click();
  await addDialog(page).getByRole("textbox", { name: "Name" }).fill("Noor");
  await page.keyboard.press("Enter");
  await expect(who.getByRole("button", { name: "Noor" })).toBeFocused();
  await expect(who.getByRole("button")).toHaveText(["MMaya", "SSam", "NNoor", "Add a profile"]);
});

test("under 600 px the person's page names the other profiles, and Switch profile opens Who's watching with Back to it", async ({ page }) => {
  await page.setViewportSize(phone);
  await signedInWith(page, ["Maya", "Sam", "نور"]);
  await page.goto(`${fakeServerAddress}#/account`);
  await screenReady(page, "Maya");
  await expect(tabs(page).getByRole("link", { name: "Maya" })).toHaveAttribute("aria-current", "page");
  const content = page.locator("#content");
  const switchRow = content.getByRole("link", { name: "Switch profile", exact: true });
  await expect(switchRow).toHaveAccessibleDescription("Sam, نور");

  await switchRow.focus();
  await page.keyboard.press("Enter");
  await screenReady(page, "Who’s watching?");
  await expect(tabs(page).getByRole("link", { name: "Maya" })).toHaveAttribute("aria-current", "page");
  expect(await seriousFindings(page)).toEqual([]);
  await page.getByRole("link", { name: "Back to Maya", exact: true }).click();
  await screenReady(page, "Maya");
  await expect(switchRow).toBeFocused();

  await switchRow.click();
  await screenReady(page, "Who’s watching?");
  await content.getByRole("button", { name: "Sam" }).click();
  await screenReady(page, "Home");
  await expect(tabs(page).getByRole("link")).toHaveText(["Home", "Films", "Shows", /Sam$/]);
});

test("under 600 px with one profile, Switch profile names no one", async ({ page }) => {
  await page.setViewportSize(phone);
  await signedInWith(page, ["Maya"]);
  await page.goto(`${fakeServerAddress}#/account`);
  await screenReady(page, "Maya");
  await expect(page.locator("#content").getByRole("link", { name: "Switch profile", exact: true })).toHaveAccessibleDescription("");
});

test("the account's own name stands for a profile with none, by its initial too, and the line under it is the address alone", async ({ page }) => {
  await signedInWith(page, [""], { "fake-account-name": encodeURIComponent("Maya André") });
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await expect(accountButton(page)).toHaveText("M");
  await openAccountMenu(page);
  const host = new URL(fakeServerAddress).host;
  await expect(accountMenu(page).getByText("Maya André", { exact: true })).toBeVisible();
  await expect(accountMenu(page).getByText(host, { exact: true })).toBeVisible();
});

test("a named profile on a named account gives the account's name and the address under its own", async ({ page }) => {
  await signedInWith(page, ["Sam"], { "fake-account-name": encodeURIComponent("Maya André") });
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await openAccountMenu(page);
  const host = new URL(fakeServerAddress).host;
  await expect(accountMenu(page).getByText("Sam", { exact: true })).toBeVisible();
  await expect(accountMenu(page).getByText(`Maya André · ${host}`, { exact: true })).toBeVisible();
});

test("with no name for the account, the line says the address and the day this browser signed in", async ({ page }) => {
  await signedInWith(page, ["Maya"]);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await openAccountMenu(page);
  const host = new URL(fakeServerAddress).host;
  const day = await page.evaluate(() => new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" }).format(Date.now()));
  await expect(accountMenu(page).getByText(`${host} · signed in on ${day}`, { exact: true })).toBeVisible();
});

test("Settings renames the profile in use, and a refusal keeps the name typed for Rename to try again", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"]);
  await page.goto(`${fakeServerAddress}#/settings`);
  await screenReady(page, "Settings");
  const field = page.getByRole("textbox", { name: "Name" });
  await expect(field).toHaveValue("Maya");
  const rename = page.getByRole("button", { name: "Rename", exact: true });

  await field.fill("sam");
  await rename.click();
  await expect(page.getByRole("alert")).toHaveText("Someone here is already called sam.");
  await expect(field).toHaveValue("sam");
  await expect(field).toHaveAccessibleDescription("Someone here is already called sam.");

  await fakeCookies(page.context(), { "fake-rename-profile": "no-answer" });
  await field.fill("Mia");
  await rename.click();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t rename this profile right now.");

  await page.context().clearCookies({ name: "fake-rename-profile" });
  await rename.click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(accountButton(page)).toHaveText("M");
  await openAccountMenu(page);
  await expect(accountMenu(page).getByText("Mia", { exact: true })).toBeVisible();
});

test("another tab's switch shows here when this tab comes back into view, as Home", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"]);
  await page.goto(`${fakeServerAddress}#/films`);
  await screenReady(page, "Films");

  const other = await page.context().newPage();
  await other.goto(fakeServerAddress);
  await screenReady(other, "Home");
  await openAccountMenu(other);
  await other.keyboard.press("Enter");
  await switchMenu(other).getByRole("menuitemradio", { name: "Sam" }).click();
  await screenReady(other, "Home");
  await expect(accountButton(other)).toHaveText("S");
  await other.close();

  await page.bringToFront();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await screenReady(page, "Home");
  await expect(accountButton(page)).toHaveText("S");
});

test("a tab playing a film keeps its profile while another tab switches, and opens Home as the new one when the film is left", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"]);
  // Nothing to continue: the film's button plays it from the start.
  await page.context().clearCookies({ name: "fake-continue" });
  await page.goto(`${fakeServerAddress}#/title/5eb97db7-0e14-4f7e-a883-38f7173f875f`);
  await page.getByRole("button", { name: /^The Quiet Coast, Play/ }).click();
  await filmOpened(page);

  const other = await page.context().newPage();
  await other.goto(fakeServerAddress);
  await screenReady(other, "Home");
  await openAccountMenu(other);
  await other.keyboard.press("Enter");
  await switchMenu(other).getByRole("menuitemradio", { name: "Sam" }).click();
  await screenReady(other, "Home");
  await other.close();

  await page.bringToFront();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.locator("video")).toBeVisible();
  expect(new URL(page.url()).hash).toMatch(/^#\/watch\//);

  await showTheBand(page);
  await page.getByRole("link", { name: words["action.backToTitle"]({ title: untrusted("The Quiet Coast") ?? "" }) }).click();
  await screenReady(page, "Home");
  await expect(accountButton(page)).toHaveText("S");
});

test("on Who's watching a switch that fails says so and stays, and the keyboard alone chooses again", async ({ page }) => {
  await fakeCookies(page.context(), { "fake-profiles": "Maya,Sam", "fake-select-profile": "no-answer" });
  await page.goto(fakeServerAddress);
  await pressEnterOnSignIn(page);
  await screenReady(page, "Who’s watching?");
  const who = page.getByRole("main");
  await page.keyboard.press("Tab");
  await expect(who.getByRole("button", { name: "Maya" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(who.getByRole("button", { name: "Sam" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toHaveText("Couldn’t switch profile right now.");
  await expect(page.getByRole("heading", { level: 1, name: "Who’s watching?" })).toBeVisible();
  await expect(who.getByRole("button", { name: "Sam" })).toBeFocused();

  await page.context().clearCookies({ name: "fake-select-profile" });
  await page.keyboard.press("Enter");
  await screenReady(page, "Home");
  await expect(accountButton(page)).toHaveText("S");
});

test("on the person's page Switch profile comes before Settings for the keyboard", async ({ page }) => {
  await page.setViewportSize(phone);
  await signedInWith(page, ["Maya", "Sam"]);
  await page.goto(`${fakeServerAddress}#/account`);
  await screenReady(page, "Maya");
  const content = page.locator("#content");
  await content.getByRole("link", { name: "Switch profile", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(content.getByRole("link", { name: "Settings", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await screenReady(page, "Who’s watching?");
  await expect(page.getByRole("heading", { level: 1, name: "Who’s watching?" })).toBeFocused();
});

// How far across the window the element's words reach.
function wordsAcross(element: Element) {
  const range = document.createRange();
  range.selectNodeContents(element);
  const lines = [...range.getClientRects()];
  return { left: Math.min(...lines.map((line) => line.left)), right: Math.max(...lines.map((line) => line.right)) };
}

// The element's words as its lines hold them, top to bottom.
function paintedLines(element: Element) {
  const lines = new Map<number, string>();
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    for (let at = 0; at < text.length; at += 1) {
      range.setStart(text, at);
      range.setEnd(text, at + 1);
      const top = Math.round(range.getBoundingClientRect().top);
      lines.set(top, (lines.get(top) ?? "") + text.data[at]);
    }
  }
  return [...lines.values()].map((line) => line.trim());
}

test.describe("on a phone at large text", () => {
  // Touch makes Back larger, which leaves the heading less room.
  test.use({ hasTouch: true });

  for (const width of [390, 320]) {
    for (const afterSignIn of [true, false]) {
      const opened = afterSignIn ? "after a sign-in" : "from the person's page";
      test(`at ${width} px and twice the text size Who's watching ${opened} shows every word inside the window`, async ({ page }) => {
        const names = ["Bartholomew Montgomery-Featherstonehaugh", "Wolfeschlegelsteinhausenbergerdorff", "Leo"];
        await page.setViewportSize({ width, height: 844 });
        if (afterSignIn) {
          await fakeCookies(page.context(), { "fake-profiles": names.map(encodeURIComponent).join(",") });
          await page.goto(fakeServerAddress);
          await pressEnterOnSignIn(page);
        } else {
          await signedInWith(page, names);
          await page.goto(`${fakeServerAddress}#/profiles`);
        }
        await screenReady(page, "Who’s watching?");
        await doubleText(page);

        const who = page.getByRole("main");
        const heading = who.getByRole("heading", { name: "Who’s watching?" });
        for (const part of [heading, ...[...names, "Add a profile"].map((name) => who.getByRole("button", { name }))]) {
          const across = await part.evaluate(wordsAcross);
          expect(across.left).toBeGreaterThanOrEqual(0);
          expect(across.right).toBeLessThanOrEqual(width);
        }
        await expectNoSidewaysScroll(page);
      });
    }
  }

  test("a name on Who's watching breaks between words and after a hyphen, and inside a word only when the page is narrower than it", async ({ page }) => {
    const tooLong = "Wolfeschlegelsteinhausenbergerdorff";
    await page.setViewportSize(phone);
    await signedInWith(page, ["Maximiliana Theodora Konstantinopoulos", "Bartholomew Montgomery-Featherstone", tooLong]);
    await page.goto(`${fakeServerAddress}#/profiles`);
    await screenReady(page, "Who’s watching?");
    await doubleText(page);

    const linesOf = (name: string) => page.getByRole("main").getByText(name, { exact: true }).evaluate(paintedLines);
    expect(await linesOf("Maximiliana Theodora Konstantinopoulos")).toEqual(["Maximiliana", "Theodora", "Konstantinopoulos"]);
    expect(await linesOf("Bartholomew Montgomery-Featherstone")).toEqual(["Bartholomew", "Montgomery-", "Featherstone"]);
    const broken = await linesOf(tooLong);
    expect(broken).toHaveLength(2);
    expect(broken.join("")).toBe(tooLong);
    await expectNoSidewaysScroll(page);
  });
});

// Reflow at 320 px: long names wrap inside each control, and nothing scrolls sideways.
test.describe("at 320 wide with long names", () => {
  const first = "Maximiliana-Theodora";
  const taken = "Bartholomew Fitzgerald-Okonkwo";
  const long = [first, taken, "Leo"];

  async function fits(page: Page, controls: readonly import("@playwright/test").Locator[]) {
    for (const control of controls) {
      await control.scrollIntoViewIfNeeded();
      await expect(control).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  }

  test("Who's watching and the person's page fit", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await fakeCookies(page.context(), { "fake-profiles": long.map(encodeURIComponent).join(",") });
    await page.goto(fakeServerAddress);
    await pressEnterOnSignIn(page);
    await screenReady(page, "Who’s watching?");
    const who = page.getByRole("main");
    await fits(page, [...long.map((name) => who.getByRole("button", { name })), who.getByRole("button", { name: "Add a profile" })]);
    await who.getByRole("button", { name: first }).click();
    await screenReady(page, "Home");

    await page.goto(`${fakeServerAddress}#/account`);
    await screenReady(page, first);
    const content = page.locator("#content");
    await fits(page, [content.getByRole("link", { name: "Switch profile", exact: true }), content.getByRole("button", { name: "Sign out", exact: true })]);
  });

  test("Add a profile with its refusal, and the Settings name, fit", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await signedInWith(page, long);
    await page.goto(`${fakeServerAddress}#/profiles`);
    await screenReady(page, "Who’s watching?");
    await page.getByRole("main").getByRole("button", { name: "Add a profile" }).click();
    const dialog = addDialog(page);
    await dialog.getByRole("textbox", { name: "Name" }).fill(taken);
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await fits(page, [dialog.getByRole("textbox", { name: "Name" }), dialog.getByRole("alert"), dialog.getByRole("button", { name: "Add", exact: true }), dialog.getByRole("button", { name: "Cancel" })]);
    await page.keyboard.press("Escape");

    await page.goto(`${fakeServerAddress}#/settings`);
    await screenReady(page, "Settings");
    await fits(page, [page.getByRole("textbox", { name: "Name" }), page.getByRole("button", { name: "Rename", exact: true })]);
  });
});
