import { expect, test, type BrowserContext, type Page, type Route } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { fakeServerAddress } from "./servers.ts";
import { endAtServer, seedSignIn, signInButton, storedSignIn } from "./signIn.ts";

// What happens when the viewer, another tab or the server acts while a profile request is still out. Requests are held
// in the browser until the test lets them go, so each answer arrives exactly when it is meant to. Chrome can let a
// request sent right after a page's first route is added go past it, so a test that acts at once routes before loading.

const colorsKey = "octave.web.colours";

async function fakeCookies(context: BrowserContext, values: Record<string, string>) {
  await context.addCookies(Object.entries(values).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
}

async function signedInWith(page: Page, names: readonly string[], more: Record<string, string> = {}) {
  await fakeCookies(page.context(), { "fake-profiles": names.map(encodeURIComponent).join(","), "fake-continue": "yes", ...more });
  return seedSignIn(page, page.request);
}

// Holds the first request of the method given to the address until it is let go; any after it go straight through.
async function holdFirst(page: Page, address: string, method: string) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  const asked: string[] = [];
  await page.route(address, async (route: Route) => {
    if (route.request().method() !== method) return route.fallback();
    asked.push(route.request().postData() ?? "");
    if (asked.length === 1) await released;
    await route.continue().catch(() => {});
  });
  return { asked, release };
}

const accountButton = (page: Page) => page.getByRole("button", { name: "Account", exact: true });
const accountMenu = (page: Page) => page.getByRole("menu", { name: "Account", exact: true });
const switchMenu = (page: Page) => page.getByRole("menu", { name: "Switch profile", exact: true });
const addDialog = (page: Page) => page.getByRole("dialog", { name: "Add a profile" });
const whoHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Who’s watching?" });
const switchFailed = "Couldn’t switch profile right now.";

async function openSwitchProfile(page: Page) {
  await accountButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(accountMenu(page)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(switchMenu(page)).toBeVisible();
}

async function askWhosWatching(page: Page) {
  await fakeCookies(page.context(), { "fake-profiles": "Maya,Sam" });
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(signInButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await screenReady(page, "Who’s watching?");
}

test("while a switch is out the menu chooses nothing more, and its answer alone opens Home", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam", "Leo"]);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  const select = await holdFirst(page, "**/api/v1/profiles/selected", "PUT");
  await openSwitchProfile(page);
  await switchMenu(page).getByRole("menuitemradio", { name: "Sam" }).click();
  await switchMenu(page).getByRole("menuitemradio", { name: "Leo" }).click();
  await switchMenu(page).getByRole("menuitemradio", { name: "Maya" }).click();
  await expect(switchMenu(page)).toBeVisible();
  select.release();
  await screenReady(page, "Home");
  await expect(accountButton(page)).toHaveText("S");
  expect(select.asked).toHaveLength(1);
});

test("while a switch is out Who's watching chooses nothing more, not even the profile in use", async ({ page }) => {
  await askWhosWatching(page);
  const select = await holdFirst(page, "**/api/v1/profiles/selected", "PUT");
  const who = page.getByRole("main");
  await who.getByRole("button", { name: "Sam" }).click();
  await who.getByRole("button", { name: "Maya" }).click();
  await expect(whoHeading(page)).toBeVisible();
  select.release();
  await screenReady(page, "Home");
  await expect(accountButton(page)).toHaveText("S");
  expect(select.asked).toHaveLength(1);
});

test("a sign-in that ends while a switch is out says it ended, and not that the switch failed", async ({ page }) => {
  // The ended sign-in loads the page afresh, so anything said on the way out is noted where the reload keeps it.
  await page.addInitScript((sentence) => {
    new MutationObserver(() => {
      if (document.body?.textContent?.includes(sentence)) sessionStorage.setItem("switch-failed-said", "yes");
    }).observe(document, { childList: true, subtree: true, characterData: true });
  }, switchFailed);
  const seed = await signedInWith(page, ["Maya", "Sam"]);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  const select = await holdFirst(page, "**/api/v1/profiles/selected", "PUT");
  await openSwitchProfile(page);
  await switchMenu(page).getByRole("menuitemradio", { name: "Sam" }).click();
  await endAtServer(page.request, seed);
  select.release();
  await expect(page.getByRole("heading", { name: "This sign-in had already ended." })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("switch-failed-said"))).toBeNull();
});

test("signing out while a switch is out signs out, even when the switch is answered first", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"]);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  const select = await holdFirst(page, "**/api/v1/profiles/selected", "PUT");
  const signOut = await holdFirst(page, "**/api/v1/sign-out", "POST");
  await openSwitchProfile(page);
  await switchMenu(page).getByRole("menuitemradio", { name: "Sam" }).click();
  await page.keyboard.press("Escape");
  await accountMenu(page).getByRole("menuitem", { name: "Sign out" }).click();
  await page.getByRole("dialog", { name: "Sign out?" }).getByRole("button", { name: "Sign out", exact: true }).click();
  await expect.poll(() => signOut.asked.length).toBe(1);

  // A page loaded afresh for the switch would cut the sign-out off before the server answers it.
  let loads = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest()) loads += 1;
  });
  const answered = page.waitForResponse("**/api/v1/profiles/selected");
  select.release();
  await answered;
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
  expect(loads).toBe(0);
  signOut.release();
  await expect(signInButton(page)).toBeVisible();
  expect(await storedSignIn(page)).toBeNull();
});

test("a list asked for before a rename and answered after it keeps the new name", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"]);
  await page.goto(`${fakeServerAddress}#/settings`);
  await screenReady(page, "Settings");
  let listed = 0;
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/profiles", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    listed += 1;
    // The first ask is answered by the server now, before the rename, and reaches the page only when let go; any ask
    // after it fails, so only the first answer can change anything.
    if (listed > 1) return route.abort();
    const response = await route.fetch();
    await released;
    await route.fulfill({ response });
  });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect.poll(() => listed).toBe(1);

  await page.getByRole("textbox", { name: "Name" }).fill("Mia");
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  const group = page.locator(".settings__group").first();
  await expect(group).toHaveText("MMia");

  release();
  // A second ask goes out only once the first has been answered and dealt with.
  await expect.poll(async () => {
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    return listed;
  }).toBeGreaterThan(1);
  await expect(group).toHaveText("MMia");
});

test("a list answered while an add is out, already holding the new profile, shows it once", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"]);
  await page.goto(`${fakeServerAddress}#/profiles`);
  await screenReady(page, "Who’s watching?");
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let madeAtServer = () => {};
  const made = new Promise<void>((resolve) => (madeAtServer = resolve));
  await page.route("**/api/v1/profiles", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    // Made at the server now; the browser hears so only when let go.
    const response = await route.fetch();
    madeAtServer();
    await released;
    await route.fulfill({ response });
  });
  const who = page.getByRole("main");
  await who.getByRole("button", { name: "Add a profile" }).click();
  await addDialog(page).getByRole("textbox", { name: "Name" }).fill("Noor");
  await page.keyboard.press("Enter");
  await made;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  // The list asked for now already holds the new profile, drawn behind the dialog.
  await expect(who.getByRole("button", { name: "Noor", includeHidden: true })).toHaveCount(1);

  release();
  await expect(addDialog(page)).toHaveCount(0);
  await expect(who.getByRole("button")).toHaveText(["MMaya", "SSam", "NNoor", "Add a profile"]);
});

test("a second profile that appears while the menu is open keeps focus in it, and Escape still closes it", async ({ page }) => {
  await signedInWith(page, ["Maya"]);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  const create = await holdFirst(page, "**/api/v1/profiles", "POST");
  await accountButton(page).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await addDialog(page).getByRole("textbox", { name: "Name" }).fill("Sam");
  await page.keyboard.press("Enter");
  await expect.poll(() => create.asked.length).toBe(1);
  await addDialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(accountMenu(page).getByRole("menuitem", { name: "Add a profile" })).toBeFocused();

  create.release();
  await expect(accountMenu(page).getByRole("menuitem", { name: "Switch profile, 2 profiles" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(accountMenu(page)).toHaveCount(0);
  await expect(accountButton(page)).toBeFocused();
});

test("a switch forgets the poster colors kept while the profile before it browsed", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"]);
  const server = new URL(fakeServerAddress).origin;
  await page.evaluate(([name, entry]) => localStorage.setItem(name, JSON.stringify([[entry, 4]])), [colorsKey, `${server} /posters/earlier.jpg`] as const);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await openSwitchProfile(page);
  await switchMenu(page).getByRole("menuitemradio", { name: "Sam" }).click();
  await screenReady(page, "Home");
  await expect(accountButton(page)).toHaveText("S");
  expect(await page.evaluate((name) => localStorage.getItem(name) ?? "", colorsKey)).not.toContain("/posters/earlier.jpg");
});

test("a failed switch tried again says so afresh", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"], { "fake-select-profile": "no-answer" });
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await openSwitchProfile(page);
  const sam = switchMenu(page).getByRole("menuitemradio", { name: "Sam" });
  await sam.click();
  await expect(page.getByRole("status")).toHaveText(switchFailed);
  const first = await page.getByRole("status").elementHandle();

  const answered = page.waitForResponse("**/api/v1/profiles/selected");
  await sam.click();
  await answered;
  await expect.poll(() => first?.evaluate((node) => node.isConnected)).toBe(false);
  await expect(page.getByRole("status")).toHaveText(switchFailed);
});

test("Add tried again after it failed takes its sentence away while it asks, and says it again when it fails again", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"], { "fake-add-profile": "no-answer" });
  const problem = addDialog(page).getByRole("alert");
  const shownWhileAsking: number[] = [];
  await page.route("**/api/v1/profiles", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    shownWhileAsking.push(await problem.count());
    await route.continue();
  });
  await page.goto(`${fakeServerAddress}#/profiles`);
  await screenReady(page, "Who’s watching?");
  await page.getByRole("main").getByRole("button", { name: "Add a profile" }).click();
  await addDialog(page).getByRole("textbox", { name: "Name" }).fill("Noor");
  await page.keyboard.press("Enter");
  await expect(problem).toHaveText("Couldn’t add a profile right now.");

  await page.keyboard.press("Enter");
  await expect.poll(() => shownWhileAsking).toEqual([0, 0]);
  await expect(problem).toHaveText("Couldn’t add a profile right now.");
});

test("Rename tried again after it failed takes its sentence away while it asks, and says it again when it fails again", async ({ page }) => {
  await signedInWith(page, ["Maya", "Sam"], { "fake-rename-profile": "no-answer" });
  const problem = page.getByRole("alert");
  const shownWhileAsking: number[] = [];
  await page.route("**/api/v1/profiles/*/name", async (route) => {
    shownWhileAsking.push(await problem.count());
    await route.continue();
  });
  await page.goto(`${fakeServerAddress}#/settings`);
  await screenReady(page, "Settings");
  await page.getByRole("textbox", { name: "Name" }).fill("Mia");
  const rename = page.getByRole("button", { name: "Rename", exact: true });
  await rename.click();
  await expect(problem).toHaveText("Couldn’t rename this profile right now.");

  await rename.click();
  await expect.poll(() => shownWhileAsking).toEqual([0, 0]);
  await expect(problem).toHaveText("Couldn’t rename this profile right now.");
});

test("choosing the profile in use on Who's watching takes the place of the page asked for, as a switch does", async ({ page }) => {
  await askWhosWatching(page);
  const before = await page.evaluate(() => history.length);
  await page.getByRole("main").getByRole("button", { name: "Maya" }).click();
  await screenReady(page, "Home");
  expect(await page.evaluate(() => history.length)).toBe(before);
});

test("on a short window the arrow keys in Switch profile show each row whole, clear of the fade below it", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 400 });
  await signedInWith(page, ["Maya", "Sam", "Leo", "Noor", "Ada", "Kai", "Ivy", "Jun", "Eli"]);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await openSwitchProfile(page);
  for (let step = 0; step < 6; step += 1) await page.keyboard.press("ArrowDown");
  const ivy = switchMenu(page).getByRole("menuitemradio", { name: "Ivy" });
  await expect(ivy).toBeFocused();
  const place = await ivy.evaluate((row) => {
    const list = row.closest(".menu__list") as HTMLElement;
    const fade = parseFloat(getComputedStyle(row.closest("[role='menu']") as HTMLElement).getPropertyValue("--menu-fade")) || 0;
    return {
      rowsBelow: list.scrollTop + list.clientHeight < list.scrollHeight - 1,
      clear: row.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom - fade + 0.5,
    };
  });
  expect(place).toEqual({ rowsBelow: true, clear: true });
});
