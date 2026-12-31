import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fadesEnded, screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// Marking a title as watched, and taking it out of Continue watching, from its card's menu and from the lead's, against
// the local fake of jellyscale. The Harbour leads; its row holds The Quiet Coast, a film; Atlas, a show; a special of The
// Harbour; and 12 Rooms, a film.
test.use({ storageState: emptyBrowser, viewport: { width: 1440, height: 900 } });

const phone = { width: 390, height: 844 };
const removedWords = "Removed from Continue watching. Your place is kept.";

async function fakeCookie(page: Page, name: string, value: string) {
  await page.context().addCookies([{ name, value, url: fakeServerAddress }]);
}

async function open(page: Page) {
  await fakeCookie(page, "fake-continue", "yes");
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
  await expect(leadButton(page)).toBeVisible();
}

const lead = (page: Page) => page.locator(".lead");
const leadButton = (page: Page) => page.locator("[data-focus-key='lead/resume']");
const row = (page: Page) => page.getByRole("region", { name: "Continue watching" });
const card = (page: Page, name: RegExp) => row(page).getByRole("link", { name });
const more = (part: Locator, title: string) => part.getByRole("button", { name: `More for ${title}`, exact: true });
const item = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true });
const says = (page: Page, message: string) => expect(page.getByRole("status").filter({ hasText: message })).toBeVisible();

test("a film's and a show's card are marked and removed from the menu, and focus stays among the cards", async ({ page }) => {
  await open(page);
  const film = card(page, /^Resume The Quiet Coast/);
  await film.focus();
  await page.keyboard.press("Tab");
  const dots = more(row(page), "The Quiet Coast");
  await expect(dots).toBeFocused();
  await expect(dots).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem")).toHaveText(["Details", "Mark as watched", "Remove from Continue watching", "Open in new tab", "Resume"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await says(page, "Marked as watched.");
  await expect(film).toHaveCount(0);
  await expect(card(page, /^Play Atlas S2 E1/)).toBeFocused();

  // The show's card moves to its next episode, and its menu's button keeps focus.
  await more(row(page), "Atlas").click();
  await item(page, "Mark episode 1 as watched").click();
  await expect(card(page, /^Play Atlas S3 E1/)).toBeVisible();
  await expect(more(row(page), "Atlas")).toBeFocused();

  // Removing it takes out the whole show, not its episode alone.
  await card(page, /^Play Atlas S3 E1/).click({ button: "right" });
  await item(page, "Remove from Continue watching").click();
  await says(page, removedWords);
  await expect(card(page, /Atlas/)).toHaveCount(0);
  await expect(card(page, /^Resume The Harbour/)).toBeFocused();

  // The last card gone, focus goes to the one before it.
  await card(page, /^Resume 12 Rooms/).press("Shift+F10");
  await item(page, "Remove from Continue watching").click();
  await expect(card(page, /12 Rooms/)).toHaveCount(0);
  await expect(card(page, /^Resume The Harbour/)).toBeFocused();
});

test("a refused change leaves the card, says so in the open menu, and goes through when tried again", async ({ page }) => {
  await open(page);
  await fakeCookie(page, "fake-refuse-watching", "failed");
  await more(row(page), "The Quiet Coast").click();
  await item(page, "Mark as watched").click();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t mark it as watched. Try again.");
  await item(page, "Remove from Continue watching").click();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t remove it. Try again.");
  await expect(card(page, /^Resume The Quiet Coast/)).toBeVisible();
  await fadesEnded(page);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  await page.context().clearCookies({ name: "fake-refuse-watching" });
  await item(page, "Remove from Continue watching").click();
  await says(page, removedWords);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(card(page, /The Quiet Coast/)).toHaveCount(0);
});

test("the title Home leads with is marked and removed from its own button, down to a recently added title", async ({ page }) => {
  await open(page);
  await more(lead(page), "The Harbour").click();
  await item(page, "Mark episode 2 as watched").click();
  // The same show leads with its next episode.
  await expect(leadButton(page)).toHaveAccessibleName(/^Play episodes 4 and 5 The Harbour/);
  await expect(more(lead(page), "The Harbour")).toBeFocused();

  await leadButton(page).press("Shift+F10");
  await item(page, "Remove from Continue watching").click();
  await expect(leadButton(page)).toHaveAccessibleName(/^Resume The Quiet Coast/);
  await expect(leadButton(page)).toBeFocused();

  for (const next of ["Atlas", "The Harbour", "12 Rooms"]) {
    await lead(page).getByRole("heading").click({ button: "right" });
    await item(page, "Remove from Continue watching").click();
    await expect(more(lead(page), next)).toBeVisible();
    await expect(leadButton(page)).toBeFocused();
  }
  await expect(row(page)).toHaveCount(0);

  await more(lead(page), "12 Rooms").click();
  await item(page, "Mark as watched").click();
  await expect(leadButton(page)).toHaveAccessibleName(/^Play /);
  await expect(leadButton(page)).toBeFocused();
  await expect(lead(page).getByRole("button", { name: /^More for/ })).toHaveCount(0);
  await expect(lead(page).getByRole("link", { name: "Details", exact: true })).toBeVisible();
});

test("a second press before the server answers asks nothing more", async ({ page }) => {
  await open(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  let asked = 0;
  await page.route("**/api/v1/continue-watching/*", async (route) => {
    asked += 1;
    await held;
    await route.continue();
  });
  await more(row(page), "The Quiet Coast").click();
  await item(page, "Remove from Continue watching").dblclick();
  release();
  // The row is asked for again only after the answer, so a second request would have been counted by now.
  await expect(card(page, /The Quiet Coast/)).toHaveCount(0);
  expect(asked).toBe(1);
});

test("the lead's dots match Details beside them, and a tooltip inside the window names them", async ({ page }) => {
  await open(page);
  const dots = more(lead(page), "The Harbour");
  const details = lead(page).getByRole("link", { name: "Details", exact: true });
  const tip = lead(page).getByText("More", { exact: true });
  const [dotsBox, detailsBox] = [await dots.boundingBox(), await details.boundingBox()];
  expect([dotsBox?.width, dotsBox?.height, dotsBox?.y]).toEqual([detailsBox?.width, detailsBox?.height, detailsBox?.y]);

  await details.focus();
  await expect(tip).toBeHidden();
  await page.keyboard.press("Tab");
  await expect(dots).toBeFocused();
  await expect(tip).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(tip).toBeHidden();

  // On the narrowest window the dots end the line.
  await page.setViewportSize({ width: 320, height: 780 });
  await dots.hover();
  await expect(tip).toBeVisible();
  const box = await tip.boundingBox();
  if (!box) throw new Error("no tooltip to measure");
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(320);

  await page.setViewportSize({ width: 1440, height: 900 });
  await dots.click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(tip).toBeHidden();
});

test("an answer that comes once a switch of profile has begun says nothing and moves nothing", async ({ page }) => {
  await fakeCookie(page, "fake-profiles", "Maya,Sam");
  await open(page);
  const held = new Map<string, () => void>();
  for (const address of ["**/api/v1/continue-watching/*", "**/api/v1/profiles/selected"]) {
    await page.route(address, async (route) => {
      const response = await route.fetch();
      await new Promise<void>((release) => held.set(address, release));
      await route.fulfill({ response });
    });
  }
  const answered = page.waitForResponse("**/api/v1/continue-watching/*");
  await more(row(page), "The Quiet Coast").click();
  await item(page, "Remove from Continue watching").click();
  await expect.poll(() => held.size).toBe(1);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitemradio", { name: "Sam" }).click();
  await expect.poll(() => held.size).toBe(2);

  held.get("**/api/v1/continue-watching/*")?.();
  await answered;
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  // Read once: waiting for no message would also pass once a message had come and gone.
  expect(await page.getByText(removedWords).count()).toBe(0);
  await expect(card(page, /^Resume The Quiet Coast/)).toBeVisible();

  held.get("**/api/v1/profiles/selected")?.();
  await expect(page.getByRole("button", { name: "Account", exact: true })).toHaveText("S");
  await screenReady(page, "Home");
  await expect(leadButton(page)).toBeVisible();
  await expect(page.getByText(removedWords)).toHaveCount(0);
});

test("on a phone the menu is a sheet, which holds the lead's Details, and a failure stays above its rows", async ({ browser }) => {
  const context = await browser.newContext({ viewport: phone, hasTouch: true, isMobile: true, colorScheme: "dark", storageState: emptyBrowser });
  const page = await context.newPage();
  await open(page);
  await expect(lead(page).getByRole("link", { name: "Details", exact: true })).toHaveCount(0);
  await more(lead(page), "The Harbour").tap();
  const sheet = page.getByRole("dialog", { name: "The Harbour", exact: true });
  await expect(sheet).toBeVisible();
  await expect(lead(page).getByText("More", { exact: true })).not.toBeVisible();
  await expect(sheet.getByRole("menuitem")).toHaveText(["Details", "Mark episode 2 as watched", "Remove from Continue watching", "Open in new tab", /^Resume .*Low Tide/]);
  await fakeCookie(page, "fake-refuse-watching", "failed");
  await item(page, "Remove from Continue watching").tap();
  await expect(sheet.getByRole("alert")).toHaveText("Couldn’t remove it. Try again.");
  await page.context().clearCookies({ name: "fake-refuse-watching" });
  await item(page, "Remove from Continue watching").tap();
  await expect(sheet).toHaveCount(0);
  await expect(leadButton(page)).toHaveAccessibleName(/^Resume The Quiet Coast/);
  await expect(leadButton(page)).toBeFocused();
  await context.close();
});

test("on a phone a card has no button for its menu, and holding a finger on it opens the sheet", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "held touches need Chromium");
  const context = await browser.newContext({ viewport: phone, hasTouch: true, isMobile: true, colorScheme: "dark", storageState: emptyBrowser });
  const page = await context.newPage();
  await open(page);
  const film = card(page, /^Resume 12 Rooms/);
  await film.scrollIntoViewIfNeeded();
  await expect(row(page).getByRole("button", { name: /^More for/ })).toHaveCount(0);
  const box = await film.boundingBox();
  if (!box) throw new Error("no card to hold");
  const touch = await context.newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 40, y: box.y + 40 }] });
  await expect(page.getByRole("dialog", { name: "12 Rooms", exact: true })).toBeVisible();
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await item(page, "Details").tap();
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
  await context.close();
});
