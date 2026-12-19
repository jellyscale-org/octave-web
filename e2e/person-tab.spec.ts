import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress, emptyBrowser } from "./servers.ts";
import { choose, putTabAway, question } from "./who.ts";

const phone = { width: 390, height: 844 };
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

async function seriousFindings(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
}

function tabs(page: Page) {
  return page.getByRole("navigation", { name: "Main" });
}

function personTab(page: Page, name: string) {
  return tabs(page).getByRole("link", { name, exact: true });
}

// Presses Tab until the control has focus, failing if a dozen presses never reach it.
async function tabUntilFocused(page: Page, control: Locator) {
  for (let press = 0; press < 12; press += 1) {
    await page.keyboard.press("Tab");
    if (await control.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error("Tab never reached the control");
}

test("under 600 px the person is the bar's fourth tab and Home has no account button; at 600 px the account button is back", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await expect(tabs(page).getByRole("link")).toHaveText(["Home", "Films", "Shows", /Robin$/]);
  await expect(page.getByRole("button", { name: "Account", exact: true })).toHaveCount(0);

  await page.setViewportSize({ width: 600, height: 844 });
  await expect(tabs(page).getByRole("link")).toHaveText(["Home", "Films", "Shows"]);
  await expect(page.getByRole("button", { name: "Account", exact: true })).toBeVisible();
});

test("an open account menu closes when the window narrows under 600 px, and focus goes to the page", async ({ page }) => {
  await page.setViewportSize({ width: 650, height: 844 });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  const menu = page.getByRole("menu", { name: "Account", exact: true });
  await expect(menu).toBeVisible();

  await page.setViewportSize(phone);
  await expect(menu).toHaveCount(0);
  await expect(page.locator("#content")).toBeFocused();
  await expect(personTab(page, "Robin")).toBeVisible();
});

test("the person's page holds Switch profile, Settings, Use another address and Sign out, and Settings' Back returns to it", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await personTab(page, "Robin").click();

  await screenReady(page, "Robin");
  await expect(personTab(page, "Robin")).toHaveAttribute("aria-current", "page");
  const content = page.locator("#content");
  await expect(content.getByRole("button", { name: "Switch profile", exact: true })).toBeVisible();
  await expect(content.getByRole("button", { name: "Use another address", exact: true })).toBeVisible();
  await expect(content.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  await expect(content).not.toContainText(/server/i);
  await expect(content).not.toContainText("Switch account");
  expect(await seriousFindings(page)).toEqual([]);

  await content.getByRole("link", { name: "Settings", exact: true }).click();
  await screenReady(page, "Settings");
  await expect(personTab(page, "Robin")).toHaveAttribute("aria-current", "page");
  const back = page.getByRole("link", { name: "Back to Robin", exact: true });
  await expect(back).toBeVisible();
  expect(await seriousFindings(page)).toEqual([]);
  await back.click();
  await screenReady(page, "Robin");
  await expect(content.getByRole("link", { name: "Settings", exact: true })).toBeFocused();
  // Back went back, leaving no entry for Settings in front of the page.
  await page.goBack();
  await screenReady(page, "Home");
});

test("every control on the person's page is reached and used with the keyboard alone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto(`${appAddress}#/account`);
  await screenReady(page, "Robin");
  const content = page.locator("#content");
  const inOrder = [
    tabs(page).getByRole("link", { name: "Robin" }),
    content.getByRole("button", { name: "Switch profile", exact: true }),
    content.getByRole("link", { name: "Settings", exact: true }),
    content.getByRole("button", { name: "Use another address", exact: true }),
    content.getByRole("button", { name: "Sign out", exact: true }),
  ];
  for (const control of inOrder) {
    await tabUntilFocused(page, control);
    await expect(control).toBeInViewport({ ratio: 1 });
  }
  await page.locator("#content").getByRole("link", { name: "Settings", exact: true }).focus();
  await page.keyboard.press("Enter");
  await screenReady(page, "Settings");
  await page.getByRole("link", { name: "Back to Robin", exact: true }).focus();
  await page.keyboard.press("Enter");
  await screenReady(page, "Robin");
  // The keyboard carries on from the control it left by.
  await expect(content.getByRole("link", { name: "Settings", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(content.getByRole("button", { name: "Switch profile", exact: true })).toBeFocused();
});

test("Settings opened from a shared link goes Back to the person's page in its place", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(`${appAddress}#/settings`);
  await screenReady(page, "Settings");
  await page.getByRole("link", { name: "Back to Robin", exact: true }).click();
  await screenReady(page, "Robin");
  expect(new URL(page.url()).hash).toBe("#/account");
  await expect(page.getByRole("heading", { level: 1, name: "Robin" })).toBeFocused();
});

test("Sign out on the person's page asks first, and Cancel returns focus to it", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(`${appAddress}#/account`);
  await screenReady(page, "Robin");
  const signOut = page.locator("#content").getByRole("button", { name: "Sign out", exact: true });
  await signOut.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(signOut).toBeFocused();
});

test.describe("on a browser three people share", () => {
  test.use({ storageState: emptyBrowser });

  test("Switch profile names the others and opens Who's watching?, where another person is chosen", async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto(`${appAddress}?people=3`);
    await choose(page, "Robin");
    await screenReady(page, "Home");
    await personTab(page, "Robin").click();
    await screenReady(page, "Robin");

    const switchProfile = page.locator("#content").getByRole("button", { name: "Switch profile", exact: true });
    await expect(switchProfile).toHaveAccessibleDescription("Sam, نور");
    await switchProfile.click();
    await expect(question(page)).toBeVisible();
    await choose(page, "Sam");
    await screenReady(page, "Home");
    await expect(tabs(page).getByRole("link")).toHaveText(["Home", "Films", "Shows", /Sam$/]);
  });

  test("after the question comes back over Settings, its Back goes where it says: to the person's page", async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto(`${appAddress}?people=3`);
    await choose(page, "Robin");
    await screenReady(page, "Home");
    await personTab(page, "Robin").click();
    await screenReady(page, "Robin");
    await page.locator("#content").getByRole("link", { name: "Settings", exact: true }).click();
    await screenReady(page, "Settings");

    await putTabAway(page);
    await choose(page, "Robin");
    await screenReady(page, "Settings");
    await page.getByRole("link", { name: "Back to Robin", exact: true }).click();
    await screenReady(page, "Robin");
    expect(new URL(page.url()).hash).toBe("#/account");
  });
});

test("on a browser that goes straight, Switch profile still opens Who's watching?, and choosing the same person returns to their page", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(`${appAddress}#/account`);
  await screenReady(page, "Robin");
  const switchProfile = page.locator("#content").getByRole("button", { name: "Switch profile", exact: true });
  // One person: no others to name.
  await expect(switchProfile).toHaveAccessibleDescription("");
  await switchProfile.click();
  await choose(page, "Robin");
  await screenReady(page, "Robin");

  // It still goes straight on the next load.
  await page.goto(appAddress);
  await page.reload();
  await screenReady(page, "Home");
});

test("on a browser that goes straight, choosing the same person after Switch profile keeps the pages behind for Back", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(appAddress);
  await screenReady(page, "Home");
  await tabs(page).getByRole("link", { name: "Films", exact: true }).click();
  await screenReady(page, "Films");
  await personTab(page, "Robin").click();
  await screenReady(page, "Robin");
  await page.locator("#content").getByRole("button", { name: "Switch profile", exact: true }).click();
  await choose(page, "Robin");
  await screenReady(page, "Robin");

  await page.goBack();
  await screenReady(page, "Films");
});

test("Search's round back button returns to the person's tab the viewer came from, to the Search button", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(`${appAddress}#/account`);
  await screenReady(page, "Robin");
  await page.getByRole("link", { name: "Search", exact: true }).click();
  const back = page.getByRole("link", { name: "Back to Robin", exact: true });
  await expect(back).toBeVisible();
  await back.click();
  await screenReady(page, "Robin");
  await expect(page.getByRole("link", { name: "Search", exact: true })).toBeFocused();
});

// Scrolled to its foot, each page's last item ends at least 16 px above the floating tab bar.
for (const { name, address } of [
  { name: "Home", address: "" },
  { name: "Settings", address: "#/settings" },
]) {
  test(`on a phone, the foot of ${name} clears the tab bar by 16 px`, async ({ page }) => {
    await page.setViewportSize(phone);
    await page.goto(`${appAddress}${address}`);
    await screenReady(page, name);
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    await expect.poll(() => page.evaluate(() => {
      const main = document.querySelector("main") as HTMLElement;
      const parts = Array.from(main.querySelectorAll<HTMLElement>("*")).filter((part) => part.checkVisibility() && getComputedStyle(part).position !== "fixed");
      const foot = Math.max(...parts.map((part) => part.getBoundingClientRect().bottom));
      const bar = document.querySelector("nav[aria-label='Main']") as HTMLElement;
      return Math.round(bar.getBoundingClientRect().top - foot);
    })).toBeGreaterThanOrEqual(16);
  });
}

test.describe("on a touch-only phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: phone });

  test("Settings leaves out the Keyboard section", async ({ page }) => {
    await page.goto(`${appAddress}#/settings`);
    await screenReady(page, "Settings");
    expect(await page.evaluate(() => matchMedia("(pointer: coarse) and (not (any-pointer: fine))").matches)).toBe(true);
    await expect(page.getByRole("heading", { name: "Playback" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Keyboard" })).toHaveCount(0);
    await expect(page.getByRole("switch", { name: "Single-key shortcuts" })).toHaveCount(0);
  });
});

test("a narrow window with a mouse keeps the Keyboard section in Settings", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(`${appAddress}#/settings`);
  await screenReady(page, "Settings");
  await expect(page.getByRole("switch", { name: "Single-key shortcuts" })).toBeVisible();
});

// Walking back up from Settings' foot, no control the keyboard reaches may sit under its top bar.
test("on a phone, Shift+Tab up from the foot of Settings keeps every control clear of its bar", async ({ page }) => {
  await page.setViewportSize(phone);
  await page.goto(`${appAddress}#/settings`);
  await screenReady(page, "Settings");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.locator("#content").getByRole("button").last().focus();
  const reached: string[] = [];
  for (let press = 0; press < 20 && !reached.includes("Back to Robin"); press += 1) {
    await page.keyboard.press("Shift+Tab");
    const name = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent ?? "");
    reached.push(name);
    // Once any scroll that focus starts has settled.
    await expect.poll(() => page.evaluate(() => {
      const element = document.activeElement as HTMLElement;
      const box = element.getBoundingClientRect();
      const middle = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + 2);
      return [middle, top].every((hit) => hit !== null && (element.contains(hit) || hit.contains(element)));
    }), { message: name }).toBe(true);
  }
  expect(reached).toContain("Back to Robin");
});
