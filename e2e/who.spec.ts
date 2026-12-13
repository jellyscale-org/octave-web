import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress, emptyBrowser } from "./servers.ts";
import { choose, openAccountMenu, putTabAway, question, recordScreens, robinsHistory, seenScreens } from "./who.ts";

// A browser nobody has answered for is shared: it asks who's watching each time.
test.use({ storageState: emptyBrowser });

const storageKey = "octave.web.preferences";
const playLead = /^Play/;

test("a link opened on a shared browser shows only the question, named Octave, then Home", async ({ page }) => {
  await recordScreens(page);
  await page.goto(`${appAddress}#/title/the-long-quiet`);
  await expect(question(page)).toBeFocused();
  await expect(page).toHaveURL(`${appAddress}#/who`);
  const before = await seenScreens(page);
  expect(before.length).toBeGreaterThan(0);
  for (const screen of before) {
    expect(screen.text).not.toMatch(robinsHistory);
    expect(screen.text).not.toContain("Paper Lanterns");
    expect(screen.title).toBe("Octave");
  }

  await choose(page, "Robin");
  await screenReady(page, "Home");
  await expect(page).toHaveURL(`${appAddress}#/`);
  await expect(page.getByRole("button", { name: playLead }).first()).toBeVisible();
  await expect(page).toHaveTitle("Octave");
});

test("a reload or a second tab asks again and never draws the page first", async ({ page, context }) => {
  await recordScreens(page);
  await page.goto(appAddress);
  await choose(page, "Robin");
  await page.getByRole("link", { name: /^Paper Lanterns/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Paper Lanterns" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Paper Lanterns, Play/ })).toBeVisible();
  await seenScreens(page);

  await page.reload();
  await expect(question(page)).toBeFocused();
  for (const screen of await seenScreens(page)) {
    expect(screen.text).not.toContain("Paper Lanterns");
    expect(screen.title).toBe("Octave");
  }

  const second = await context.newPage();
  await recordScreens(second);
  await second.goto(`${appAddress}#/title/the-long-quiet`);
  await expect(question(second)).toBeVisible();
  for (const screen of await seenScreens(second)) expect(screen.text).not.toMatch(robinsHistory);
});

test("Back and Forward never draw a page from an earlier choice", async ({ page }) => {
  await recordScreens(page);
  await page.goto(`${appAddress}?people=2`);
  await choose(page, "Robin");
  await page.getByRole("link", { name: /^Paper Lanterns/ }).click();
  await expect(page.getByRole("button", { name: /^Paper Lanterns, Play/ })).toBeVisible();
  await page.getByRole("link", { name: "Films", exact: true }).click();
  await screenReady(page, "Films");
  const menu = await openAccountMenu(page);
  await menu.getByRole("menuitem", { name: /^Switch profile/ }).click();
  await expect(question(page)).toBeFocused();
  await expect(page).toHaveURL(`${appAddress}?people=2#/who`);

  await choose(page, "Sam");
  await screenReady(page, "Home");
  await page.evaluate(() => {
    window.seenScreens = [];
  });
  await page.goBack();
  await screenReady(page, "Home");
  await expect(page).toHaveURL(`${appAddress}?people=2#/`);
  await page.goForward();
  await screenReady(page, "Home");
  const screens = await page.evaluate(() => window.seenScreens);
  for (const screen of screens) {
    // Robin's title page is never drawn again; Home itself, the same page for everyone, may name a library title, but
    // the page's own description never appears.
    expect(screen.text).not.toContain("A lantern maker’s three grown children");
    expect(screen.text).not.toMatch(robinsHistory);
  }
});

test("putting the tab away pauses the film and clears the screen; the same person returns to it, paused", async ({ page }) => {
  await page.goto(appAddress);
  await choose(page, "Robin");
  await page.getByRole("button", { name: /^Play Glasshouse/ }).click();
  const video = page.locator("video");
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => !element.paused && element.currentTime > 0.5)).toBe(true);

  const away = await putTabAway(page);
  expect(away).toMatchObject({ videos: 0, paused: true, heading: "Who’s watching?", address: "#/who" });
  expect(away.text).not.toContain("Glasshouse");
  const awayTime = away.time ?? 0;
  expect(awayTime).toBeGreaterThan(0.5);

  await choose(page, "Robin");
  await expect(page).toHaveURL(`${appAddress}#/watch/glasshouse`);
  // The player moves to the place once the first picture is in.
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeCloseTo(awayTime, 0);
  expect(await video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
});

test("hiding history reaches every tab; showing it again changes only its own", async ({ context }) => {
  const first = await context.newPage();
  const second = await context.newPage();
  for (const page of [first, second]) {
    await page.goto(appAddress);
    await choose(page, "Robin");
    await expect(page.getByRole("button", { name: playLead }).first()).toBeVisible();
  }

  const menu = await openAccountMenu(first);
  await menu.getByRole("menuitem", { name: /^Watch with others/ }).click();
  for (const page of [first, second]) {
    await expect(page.getByRole("button", { name: /^Watching with others as/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Account: Robin, watching with others" })).toBeVisible();
    await expect(page.getByRole("button", { name: playLead })).toHaveCount(1);
  }

  const hidden = await openAccountMenu(first);
  const items = hidden.getByRole("menuitem");
  await expect(items.nth(0)).toHaveAccessibleName(/^Switch profile/);
  await expect(items.nth(1)).toHaveAccessibleName(/^Stop watching with others/);
  await items.nth(1).click();
  await expect(first.getByRole("button", { name: playLead }).first()).toBeVisible();
  await expect(first.getByRole("button", { name: "Account: Robin" })).toBeFocused();
  await second.waitForTimeout(500);
  await expect(second.getByRole("button", { name: playLead })).toHaveCount(1);

  const again = await openAccountMenu(first);
  await again.getByRole("menuitem", { name: /^Switch profile/ }).click();
  await expect(question(first)).toBeVisible();
  await expect(question(second)).toBeVisible();
});

test("posters' colors are kept once they load, and go from every tab when the question comes back", async ({ context }) => {
  const keptColors = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("octave.web.colours") ?? "[]").length as number);
  const first = await context.newPage();
  const second = await context.newPage();
  for (const page of [first, second]) {
    await page.goto(appAddress);
    await choose(page, "Robin");
    await screenReady(page, "Home");
  }
  await expect.poll(() => keptColors(first)).toBeGreaterThan(0);

  const menu = await openAccountMenu(second);
  await menu.getByRole("menuitem", { name: /^Switch profile/ }).click();
  await expect(question(first)).toBeVisible();
  await expect(question(second)).toBeVisible();
  expect(await keptColors(first)).toBe(0);
});

test("a stored choice that can't be read, or more than one person signed in, means the browser asks", async ({ page }) => {
  await page.goto(appAddress);
  await expect(question(page)).toBeVisible();
  for (const stored of ["{not json", JSON.stringify({ goStraight: "Robin’s library" }), JSON.stringify({ goStraight: 7 })]) {
    await page.evaluate(({ key, value }) => localStorage.setItem(key, value), { key: storageKey, value: stored });
    await page.reload();
    await expect(question(page)).toBeVisible();
  }
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ goStraight: "robin" })), storageKey);
  await page.goto(`${appAddress}?people=2`);
  await expect(question(page)).toBeVisible();
});

test("a held finger opens a name's menu, and lifting it chooses nothing", async ({ page }) => {
  await page.goto(appAddress);
  const menu = page.getByRole("menu", { name: "Options for Robin" });
  // On the name's words: Playwright's Firefox crashes on a made-up touch sent to the button itself.
  const words = page.getByRole("list", { name: "Who’s watching?" }).getByText("Robin");
  await words.dispatchEvent("pointerdown", { pointerType: "touch", clientX: 100, clientY: 100, bubbles: true });
  await page.waitForTimeout(600);
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await words.dispatchEvent("pointerup", { pointerType: "touch", clientX: 100, clientY: 100, bubbles: true });
  await words.dispatchEvent("click", { detail: 1, bubbles: true });
  await expect(menu).toBeVisible();
  await expect(question(page)).toBeVisible();
  // A key is never the finger's release.
  await page.keyboard.press("Enter");
  await screenReady(page, "Home");
});

test("a name's menu opens from Options, right-click and the menu key, and opening it chooses nothing", async ({ page }) => {
  await page.goto(appAddress);
  const options = page.getByRole("button", { name: "Options for Robin" });
  const name = page.getByRole("list", { name: "Who’s watching?" }).getByRole("button", { name: "Robin", exact: true });
  const menu = page.getByRole("menu", { name: "Options for Robin" });

  await options.click();
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await expect(menu.getByRole("menuitem").first()).toHaveAccessibleName(/^Watch with others/);
  await expect(page).toHaveURL(`${appAddress}#/who`);
  await page.keyboard.press("Escape");
  await expect(options).toBeFocused();

  await name.click({ button: "right" });
  await expect(menu).toBeVisible();
  await question(page).click();
  await expect(menu).toHaveCount(0);
  await expect(question(page)).toBeVisible();

  await name.focus();
  await page.keyboard.press("Shift+F10");
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(name).toBeFocused();

  await options.click();
  await page.keyboard.press("Enter");
  await screenReady(page, "Home");
  await expect(page.getByRole("button", { name: "Account: Robin, watching with others" })).toBeVisible();
  await expect(page.getByRole("button", { name: playLead })).toHaveCount(1);
  await expect(page.getByRole("link", { name: /^Paper Lanterns/ })).toBeVisible();
});

test("going straight asks first, keeps only the id, and never asks again until asked to", async ({ page }) => {
  await page.goto(appAddress);
  const options = page.getByRole("button", { name: "Options for Robin" });
  await options.click();
  await page.getByRole("menuitem", { name: /^Go straight to .*Robin.*’s library/ }).click();
  const dialog = page.getByRole("dialog", { name: /^Go straight to .*Robin.*’s library\?$/ });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(options).toBeFocused();
  await expect(question(page)).toBeVisible();

  await options.click();
  await page.getByRole("menuitem", { name: /^Go straight/ }).click();
  await dialog.getByRole("button", { name: /^Go straight to .*Robin.*’s library$/ }).click();
  await screenReady(page, "Home");
  await expect(page.getByText(/^Octave opened straight to .*Robin.*’s library\.$/)).toBeVisible();
  await expect(page.getByRole("button", { name: playLead }).first()).toBeVisible();
  const stored = await page.evaluate((key) => localStorage.getItem(key) ?? "", storageKey);
  expect(JSON.parse(stored)).toMatchObject({ goStraight: "robin" });
  expect(stored).not.toContain("Robin");

  await page.reload();
  await screenReady(page, "Home");
  await expect(question(page)).toHaveCount(0);
  await expect(page.getByText(/^Octave opened straight/)).toHaveCount(0);
  const away = await putTabAway(page);
  expect(away.heading).not.toBe("Who’s watching?");

  const menu = await openAccountMenu(page);
  const items = menu.getByRole("menuitem");
  await expect(items).toHaveCount(4);
  await expect(items.nth(0)).toHaveAccessibleName(/^Watch with others/);
  await expect(items.nth(2)).toHaveAccessibleName(/^Ask who’s watching each time/);
  await expect(items.nth(3)).toHaveAccessibleName("Approve a device");
  await items.nth(2).click();
  await expect(question(page)).toBeFocused();
  await expect(page.getByRole("status").filter({ hasText: "Octave will ask who’s watching each time it opens here." })).toBeVisible();
  await page.reload();
  await expect(question(page)).toBeVisible();
});

test("after 30 minutes without a press, Still here? warns first, and the press that answers does nothing else", async ({ page }) => {
  await page.clock.install();
  await page.goto(appAddress);
  await choose(page, "Robin");
  await screenReady(page, "Home");
  const warning = page.getByRole("alert").filter({ hasText: "Still here?" });

  await page.clock.fastForward("29:41");
  await expect(warning).toBeVisible();
  await expect(warning).toContainText("In 20 seconds, Octave hides this and asks who’s watching.");
  await page.keyboard.press("/");
  await expect(warning).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Search films and shows" })).toHaveCount(0);

  await page.clock.fastForward("29:41");
  await expect(warning).toBeVisible();
  await page.clock.fastForward("00:21");
  await expect(question(page)).toBeFocused();
  await choose(page, "Robin");
  await screenReady(page, "Home");
});

test("Settings changes whether this browser asks: going straight asks first, asking acts at once", async ({ page }) => {
  await page.goto(`${appAddress}#/settings/account`);
  await choose(page, "Robin");
  await screenReady(page, "Home");
  const menu = await openAccountMenu(page);
  await menu.getByRole("menuitem", { name: /^Settings/ }).click();
  await page.getByRole("link", { name: "Account", exact: true }).click();
  const ask = page.getByRole("radio", { name: "Ask each time" });
  const straight = page.getByRole("radio", { name: /^Go straight to .*Robin.*’s library$/ });
  await expect(ask).toBeChecked();

  await straight.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(ask).toBeChecked();

  await straight.click();
  await dialog.getByRole("button", { name: /^Go straight/ }).click();
  await expect(straight).toBeChecked();
  await expect(page.getByRole("status").filter({ hasText: /^Octave will open straight to .*Robin.*’s library here\.$/ })).toBeVisible();

  await ask.click();
  await expect(question(page)).toBeFocused();
  await choose(page, "Robin");
  await expect(page).toHaveURL(`${appAddress}#/settings/account`);
  await expect(ask).toBeChecked();
});

test("with several people signed in, Settings says the browser always asks and offers nothing to change", async ({ page }) => {
  await page.goto(`${appAddress}?people=3`);
  await choose(page, "Sam");
  await page.getByRole("button", { name: "Account: Sam" }).click();
  await page.getByRole("menuitem", { name: /^Settings/ }).click();
  await page.getByRole("link", { name: "Account", exact: true }).click();
  await expect(page.getByText("More than one person is signed in here, so Octave always asks.")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(0);
  await expect(page.getByRole("button", { name: playLead })).toHaveCount(0);
});

test("an address typed after another, with no press between, isn't drawn after a switch", async ({ page }) => {
  await page.goto(`${appAddress}?people=2`);
  await choose(page, "Robin");
  await screenReady(page, "Home");
  await page.goto(`${appAddress}?people=2#/search?q=winter`);
  await expect(page.getByRole("combobox", { name: "Search films and shows" })).toHaveValue("winter");
  await page.goto(`${appAddress}?people=2#/title/the-long-quiet`);
  await expect(page.getByRole("heading", { level: 1, name: "The Long Quiet" })).toBeVisible();
  const menu = await openAccountMenu(page);
  await menu.getByRole("menuitem", { name: /^Switch profile/ }).click();
  await choose(page, "Sam");
  await screenReady(page, "Home");
  await page.goBack();
  await screenReady(page, "Home");
  await expect(page).toHaveURL(`${appAddress}?people=2#/`);
  await expect(page.getByRole("combobox", { name: "Search films and shows" })).toHaveCount(0);
});

test("going straight, a stored hidden-history choice that can't be read keeps the history hidden", async ({ page }) => {
  await page.goto(appAddress);
  for (const withOthers of ["yes", null, 1]) {
    await page.evaluate(({ key, value }) => localStorage.setItem(key, value), {
      key: storageKey,
      value: JSON.stringify(withOthers === null ? { goStraight: "robin" } : { goStraight: "robin", withOthers }),
    });
    await page.reload();
    await screenReady(page, "Home");
    await expect(page.getByRole("button", { name: "Account: Robin, watching with others" })).toBeVisible();
    await expect(page.getByRole("button", { name: playLead })).toHaveCount(1);
  }
});

test("going straight, when hiding history can't be kept, the browser asks from then on and says so", async ({ page }) => {
  await page.goto(appAddress);
  await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ goStraight: "robin", withOthers: false })), storageKey);
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("Storage is full", "QuotaExceededError");
    };
  });
  await page.reload();
  await screenReady(page, "Home");
  await expect(page.getByRole("button", { name: playLead }).first()).toBeVisible();
  const menu = await openAccountMenu(page);
  await menu.getByRole("menuitem", { name: /^Watch with others/ }).click();
  await expect(page.getByRole("button", { name: playLead })).toHaveCount(1);
  await expect(page.getByRole("status").filter({ hasText: "Octave will ask who’s watching each time it opens here." })).toBeVisible();
  await page.reload();
  await expect(question(page)).toBeVisible();
});
