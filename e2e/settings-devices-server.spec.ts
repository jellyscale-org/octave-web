import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { fakeServerAddress } from "./servers.ts";
import { recordRequests, seedSignIn, signInButton, signInKey, storedSignIn } from "./signIn.ts";

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const isolated = (name: string) => `\u2068${name}\u2069`;
const settings = `${fakeServerAddress}#/settings`;
const deviceIds: readonly [string, string, string] = [
  "5eb97db7-0e14-4f7e-a883-38f7173f875f",
  "9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12",
  "3b0f6a7e-2d44-4a55-8c0a-1a5f0e9b7c21",
];
const dayText = (value: string) => new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" }).format(new Date(value));

async function seriousFindings(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  return results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
}

async function signOutDialog(page: Page, name: string) {
  return page.getByRole("dialog", { name: `Sign out ${isolated(name)}?`, exact: true });
}

async function changeStoredKey(page: Page, key: string, announce = true) {
  // Every ask the page makes at load is answered first, so none goes out under the key this test makes up.
  await expect(page.getByRole("button", { name: /^Audio language: / })).toBeVisible();
  await page.evaluate(([name, next, dispatch]) => {
    const stored = JSON.parse(localStorage.getItem(name) ?? "{}");
    const value = JSON.stringify({ ...stored, key: next });
    localStorage.setItem(name, value);
    if (dispatch) window.dispatchEvent(new StorageEvent("storage", { key: name, newValue: value }));
  }, [signInKey, key, announce] as const);
}

function accountDevice(id: string, name: string, current: boolean) {
  const now = new Date().toISOString();
  return { id, app: "android-tv", name, current, signedInAt: now, lastUsedAt: now };
}

async function mockAccountDevices(page: Page, seedKey: string, oldDevices: readonly object[], newDevices: readonly object[]) {
  await page.route("**/api/v1/devices", (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const key = route.request().headers()["jellyscale-page-key"] ?? "";
    return route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({ devices: key === seedKey ? oldDevices : newDevices }),
    });
  });
}

test("Signed-in devices lists this account's devices with local dates, untrusted names and the approved dialog", async ({ page }) => {
  const seed = await seedSignIn(page, page.request);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).toISOString();
  const signedToday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 5, 12).toISOString();
  const signedOld = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30, 12).toISOString();
  const rows = [
    { id: deviceIds[1], app: "android-tv", name: "SHIELD Android TV", signedInAt: signedOld, lastUsedAt: today, current: false },
    { id: deviceIds[0], app: "web", name: "Chrome\u202E <img src=x> \u0007", signedInAt: signedToday, lastUsedAt: "bad", current: true },
    { id: deviceIds[2], app: "Firefox on Android", name: null, signedInAt: "2026-02-30T12:00:00Z", lastUsedAt: "not-a-date", current: false },
  ];
  await page.route("**/api/v1/devices", (route) => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ devices: rows }),
  }));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(settings);
  await screenReady(page, "Settings");

  await expect(page.getByRole("heading", { level: 2, name: "Signed-in devices" })).toBeVisible();
  await expect(page.getByText("Signed in as you. Signing a device out ends its session at once; it has to sign in again to play anything.")).toBeVisible();
  await expect(page.locator(".devices__row")).toHaveCount(3);
  await expect(page.locator(".devices__name")).toHaveText([
    isolated("Chrome <img src=x>"),
    isolated("SHIELD Android TV"),
    isolated("Firefox on Android"),
  ]);
  await expect(page.locator(".devices__dates")).toHaveText([
    `Signed in ${dayText(signedToday)} · Last used now`,
    `Signed in ${dayText(signedOld)} · Last used today`,
    "Signed in Unknown · Last used Unknown",
  ]);
  await expect(page.locator(".devices__row").nth(0).getByText("This device", { exact: true })).toBeVisible();
  await expect(page.locator(".devices__row").nth(0).getByRole("button")).toHaveCount(0);
  const shield = page.getByRole("button", { name: `Sign out ${isolated("SHIELD Android TV")}`, exact: true });
  const fallback = page.getByRole("button", { name: `Sign out ${isolated("Firefox on Android")}`, exact: true });
  await expect(shield).toBeVisible();
  await expect(fallback).toBeVisible();
  await expect(page.locator("img[src='x']")).toHaveCount(0);
  expect(await page.locator("main").innerText()).not.toMatch(/[\u202A-\u202E\u2066\u2067]/);
  await expect(page.locator("main")).not.toContainText(/IP address|network address|\bIP\b|location/i);

  await shield.focus();
  await page.keyboard.press("Enter");
  let dialog = await signOutDialog(page, "SHIELD Android TV");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("It stops at once and has to sign in again to play anything.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Sign out", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(shield).toBeFocused();

  await fallback.click();
  dialog = await signOutDialog(page, "Firefox on Android");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(fallback).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  await shield.click();
  dialog = await signOutDialog(page, "SHIELD Android TV");
  await expect(dialog).toBeVisible();
  expect(await seriousFindings(page)).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(seed.key).not.toBe("");
});

test("a long unbroken device name wraps inside the sign-out dialog", async ({ page }) => {
  const seed = await seedSignIn(page, page.request);
  const longName = "W".repeat(80);
  const devices = [accountDevice(deviceIds[0], "Chrome on macOS", true), accountDevice(deviceIds[1], longName, false)];
  await mockAccountDevices(page, seed.key, devices, []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(settings);
  await page.getByRole("button", { name: `Sign out ${isolated(longName)}`, exact: true }).click();
  const dialog = await signOutDialog(page, longName);
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return element.scrollWidth <= element.clientWidth && box.left >= 0 && box.right <= window.innerWidth;
  })).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("a 204 removes the row, refetches the list and moves focus to the next device", async ({ page }) => {
  const sent = recordRequests(page);
  const seed = await seedSignIn(page, page.request);
  await page.goto(settings);
  const shield = page.getByRole("button", { name: /^Sign out .*SHIELD Android TV/ });
  await expect(shield).toBeVisible();
  const initialGets = sent.filter((entry) => entry.method === "GET" && new URL(entry.url).pathname === "/api/v1/devices").length;
  await shield.click();
  const dialog = await signOutDialog(page, "SHIELD Android TV");
  await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.locator(".devices__row").filter({ hasText: "SHIELD Android TV" })).toHaveCount(0);
  const deletes = sent.filter((entry) => entry.method === "DELETE");
  expect(deletes).toHaveLength(1);
  expect(new URL(deletes[0]?.url ?? "").pathname).toBe(`/api/v1/devices/${deviceIds[1]}`);
  expect(deletes[0]?.pageKey).toBe(seed.key);
  await expect.poll(() => sent.filter((entry) => entry.method === "GET" && new URL(entry.url).pathname === "/api/v1/devices").length)
    .toBeGreaterThanOrEqual(initialGets + 1);
  await expect(page.getByRole("button", { name: /^Sign out .*Living room TV/ })).toBeFocused();
});

test("one sign-out request at a time per row", async ({ page }) => {
  await seedSignIn(page, page.request);
  let release: (() => void) | undefined;
  let deletes = 0;
  await page.route("**/api/v1/devices/*", async (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    deletes += 1;
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.continue();
  });
  await page.goto(settings);
  await page.getByRole("button", { name: /^Sign out .*SHIELD Android TV/ }).click();
  const dialog = await signOutDialog(page, "SHIELD Android TV");
  const confirm = dialog.getByRole("button", { name: "Sign out", exact: true });
  await confirm.click();
  await expect.poll(() => deletes).toBe(1);
  await expect(confirm).toHaveAttribute("aria-disabled", "true");
  await confirm.dispatchEvent("click");
  await page.waitForTimeout(50);
  expect(deletes).toBe(1);
  release?.();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".devices__row").filter({ hasText: "SHIELD Android TV" })).toHaveCount(0);
});

test("device-not-found refetches the list with no error claim", async ({ page }) => {
  await seedSignIn(page, page.request);
  const current = {
    id: deviceIds[0], app: "web", name: "Chrome on macOS", current: true,
    signedInAt: new Date().toISOString(), lastUsedAt: new Date().toISOString(),
  };
  const other = {
    id: deviceIds[1], app: "android-tv", name: "SHIELD Android TV", current: false,
    signedInAt: new Date().toISOString(), lastUsedAt: new Date().toISOString(),
  };
  let gets = 0;
  await page.route("**/api/v1/devices", (route) => {
    if (route.request().method() !== "GET") return route.continue();
    gets += 1;
    return route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({ devices: gets === 1 ? [current, other] : [current] }),
    });
  });
  await page.route("**/api/v1/devices/*", (route) => route.fulfill({
    status: 404, contentType: "application/json",
    body: JSON.stringify({ service: "jellyscale", reason: "device-not-found", action: "reload" }),
  }));
  await page.goto(settings);
  const shield = page.getByRole("button", { name: /^Sign out .*SHIELD Android TV/ });
  await expect(shield).toBeVisible();
  await shield.click();
  const dialog = await signOutDialog(page, "SHIELD Android TV");
  await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.locator(".devices__row").filter({ hasText: "SHIELD Android TV" })).toHaveCount(0);
  await expect(page.getByText("Couldn’t sign this device out. Try again.")).toHaveCount(0);
  await expect.poll(() => gets).toBeGreaterThanOrEqual(2);
});

test("a sign-out answered not-signed-in ends the sign-in", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.route("**/api/v1/devices/*", (route) => route.fulfill({
    status: 401, contentType: "application/json",
    body: JSON.stringify({ service: "jellyscale", reason: "not-signed-in", action: "sign-in" }),
  }));
  await page.goto(settings);
  await page.getByRole("button", { name: /^Sign out .*SHIELD Android TV/ }).click();
  const dialog = await signOutDialog(page, "SHIELD Android TV");
  await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(signInButton(page)).toBeVisible();
  expect(await storedSignIn(page)).toBeNull();
});

test("a device list answered not-signed-in ends the sign-in", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.route("**/api/v1/devices", (route) => route.fulfill({
    status: 401, contentType: "application/json",
    body: JSON.stringify({ service: "jellyscale", reason: "not-signed-in", action: "sign-in" }),
  }));
  await page.goto(settings);
  await expect(signInButton(page)).toBeVisible();
  expect(await storedSignIn(page)).toBeNull();
  await expect(page.getByText("Couldn’t load your devices.")).toHaveCount(0);
});

test("an unavailable or failed sign-out keeps the row with its line, makes no optimistic removal and retries", async ({ page }) => {
  const sent = recordRequests(page);
  await seedSignIn(page, page.request);
  let deletes = 0;
  await page.route("**/api/v1/devices/*", (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    deletes += 1;
    if (deletes === 1) {
      return route.fulfill({
        status: 503, contentType: "application/json",
        body: JSON.stringify({ service: "jellyscale", reason: "unavailable", action: "retry" }),
      });
    }
    if (deletes === 2) {
      return route.fulfill({
        status: 500, contentType: "application/json",
        body: JSON.stringify({ service: "jellyscale", reason: "failed", action: "retry" }),
      });
    }
    return route.continue();
  });
  await page.goto(settings);
  const shieldRow = page.locator(".devices__row").filter({ hasText: "SHIELD Android TV" });
  const shield = page.getByRole("button", { name: /^Sign out .*SHIELD Android TV/ });
  await expect(shield).toBeVisible();
  const getsBefore = sent.filter((entry) => entry.method === "GET" && new URL(entry.url).pathname === "/api/v1/devices").length;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await shield.click();
    const dialog = await signOutDialog(page, "SHIELD Android TV");
    await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page.getByText("Couldn’t sign this device out. Try again.", { exact: true })).toBeVisible();
    await expect(shieldRow).toBeVisible();
    await expect(shieldRow.locator(".icon--alert")).toBeVisible();
    await expect(shield).toBeFocused();
    expect(sent.filter((entry) => entry.method === "GET" && new URL(entry.url).pathname === "/api/v1/devices").length).toBe(getsBefore);
  }

  await shield.click();
  const dialog = await signOutDialog(page, "SHIELD Android TV");
  await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(shieldRow).toHaveCount(0);
  await expect(page.getByText("Couldn’t sign this device out. Try again.")).toHaveCount(0);
});

test("a malformed or wrong-shape device list shows the in-place error, and Try again keeps only UUID rows", async ({ page }) => {
  await seedSignIn(page, page.request);
  const valid = {
    id: deviceIds[1], app: "android-tv", name: "SHIELD Android TV", current: false,
    signedInAt: new Date().toISOString(), lastUsedAt: new Date().toISOString(),
  };
  const invalidRows = [
    { ...valid, id: "not-a-uuid", name: "Bad id device", current: true },
    { id: undefined as string | undefined, app: "web", name: "Missing id", signedInAt: valid.signedInAt, lastUsedAt: valid.lastUsedAt, current: false },
    valid,
  ];
  let mode: "malformed" | "wrong" | "foreign" | "valid" = "malformed";
  let served = invalidRows;
  let gets = 0;
  const sent = recordRequests(page);
  await page.route("**/api/v1/devices", (route) => {
    if (route.request().method() !== "GET") return route.continue();
    gets += 1;
    if (mode === "malformed") return route.fulfill({ status: 200, contentType: "application/json", body: "{not json" });
    if (mode === "wrong") return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ devices: "no" }) });
    if (mode === "foreign") return route.fulfill({ status: 403, contentType: "text/html", body: "<html>login</html>" });
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ devices: served }) });
  });
  await page.route("**/api/v1/devices/*", (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    served = served.filter((device) => device.id !== id);
    return route.fulfill({ status: 204 });
  });
  await page.goto(settings);
  const error = page.getByText("Couldn’t load your devices.", { exact: true });
  const retry = page.getByRole("button", { name: "Try again", exact: true });
  await expect(error).toBeVisible();
  await expect(retry).toBeVisible();
  await expect(page.locator(".devices__row")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Sign out/ })).toHaveCount(0);

  for (const next of ["wrong", "foreign"] as const) {
    const before = gets;
    mode = next;
    await retry.click();
    await expect.poll(() => gets).toBeGreaterThan(before);
    await expect(error).toBeVisible();
    await expect(page.locator(".devices__row")).toHaveCount(0);
  }

  const before = gets;
  mode = "valid";
  await retry.click();
  await expect.poll(() => gets).toBeGreaterThan(before);
  await expect(page.locator(".devices__row")).toHaveCount(1);
  await expect(page.locator(".devices__name")).toHaveText([isolated("SHIELD Android TV")]);
  await expect(page.getByText("Bad id device")).toHaveCount(0);
  await expect(page.getByText("Missing id")).toHaveCount(0);
  await expect(page.getByText("This device", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: `Sign out ${isolated("SHIELD Android TV")}`, exact: true }).click();
  const dialog = await signOutDialog(page, "SHIELD Android TV");
  await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.locator(".devices__row")).toHaveCount(0);
  const deletes = sent.filter((entry) => entry.method === "DELETE");
  expect(deletes).toHaveLength(1);
  expect(new URL(deletes[0]?.url ?? "").pathname).toBe(`/api/v1/devices/${deviceIds[1]}`);
});

test("a changed account drops the fetched list before controls and refetches under the new credential", async ({ page }) => {
  const seed = await seedSignIn(page, page.request);
  const key2 = "b".repeat(43);
  const key3 = "c".repeat(43);
  const deviceA = {
    id: deviceIds[0], app: "web", name: "Old account device", current: true,
    signedInAt: new Date().toISOString(), lastUsedAt: new Date().toISOString(),
  };
  const deviceB = {
    id: deviceIds[1], app: "android-tv", name: "New account device", current: false,
    signedInAt: new Date().toISOString(), lastUsedAt: new Date().toISOString(),
  };
  const deviceC = {
    id: deviceIds[2], app: "android-tv", name: "Third account device", current: false,
    signedInAt: new Date().toISOString(), lastUsedAt: new Date().toISOString(),
  };
  const gets: string[] = [];
  let deletes = 0;
  let releaseKey2: (() => void) | undefined;
  const heldKey2 = new Promise<void>((resolve) => { releaseKey2 = resolve; });
  await page.route("**/api/v1/devices", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const key = route.request().headers()["jellyscale-page-key"] ?? "";
    gets.push(key);
    if (key === seed.key) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ devices: [deviceA] }) });
    }
    if (key === key2) {
      await heldKey2;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ devices: [deviceB] }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ devices: [deviceC] }) });
  });
  await page.route("**/api/v1/devices/*", (route) => {
    deletes += 1;
    return route.fulfill({ status: 204 });
  });
  await page.goto(settings);
  await expect(page.getByText("Old account device")).toBeVisible();
  await changeStoredKey(page, key2);
  await expect.poll(() => gets.filter((key) => key === key2).length).toBeGreaterThanOrEqual(1);
  await expect(page.locator(".devices__row")).toHaveCount(0);
  await expect(page.getByText("Old account device")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Sign out/ })).toHaveCount(0);
  releaseKey2?.();
  await expect(page.getByText("New account device")).toBeVisible();
  await expect(page.locator(".devices__row")).toHaveCount(1);

  // A key changed in this tab without a storage event is still caught before any sign-out is sent.
  await changeStoredKey(page, key3, false);
  await page.getByRole("button", { name: /^Sign out .*New account device/ }).click();
  await expect.poll(() => gets.filter((key) => key === key3).length).toBeGreaterThanOrEqual(1);
  await expect(page.getByText("Third account device")).toBeVisible();
  await expect(page.getByText("New account device")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(deletes).toBe(0);
});

test("a key changed without a storage event while the sign-out dialog is open sends no sign-out and loads the new account", async ({ page }) => {
  const seed = await seedSignIn(page, page.request);
  const key2 = "1".repeat(43);
  const sent = recordRequests(page);
  const oldDevices = [accountDevice(deviceIds[0], "Chrome on macOS", true), accountDevice(deviceIds[1], "SHIELD Android TV", false)];
  const newDevices = [accountDevice(deviceIds[2], "New account device", false)];
  await mockAccountDevices(page, seed.key, oldDevices, newDevices);
  await page.goto(settings);
  await page.getByRole("button", { name: /^Sign out .*SHIELD Android TV/ }).click();
  const dialog = await signOutDialog(page, "SHIELD Android TV");
  await expect(dialog).toBeVisible();
  await changeStoredKey(page, key2, false);
  await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByText("New account device")).toBeVisible();
  await expect(page.getByText("SHIELD Android TV")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: "Signed-in devices" })).toBeFocused();
  expect(sent.filter((entry) => entry.method === "DELETE")).toHaveLength(0);
  expect(sent.some((entry) => entry.method === "GET" && entry.pageKey === key2)).toBe(true);
});

test("a cross-tab key change unmounts the open sign-out dialog and moves focus to the heading", async ({ page }) => {
  const seed = await seedSignIn(page, page.request);
  const key2 = "2".repeat(43);
  const sent = recordRequests(page);
  const oldDevices = [accountDevice(deviceIds[0], "Chrome on macOS", true), accountDevice(deviceIds[1], "SHIELD Android TV", false)];
  const newDevices = [accountDevice(deviceIds[2], "New account device", false)];
  await mockAccountDevices(page, seed.key, oldDevices, newDevices);
  await page.goto(settings);
  await page.getByRole("button", { name: /^Sign out .*SHIELD Android TV/ }).click();
  const dialog = await signOutDialog(page, "SHIELD Android TV");
  await expect(dialog).toBeVisible();
  await changeStoredKey(page, key2);
  await expect(page.getByText("New account device")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 2, name: "Signed-in devices" })).toBeFocused();
  expect(sent.filter((entry) => entry.method === "DELETE")).toHaveLength(0);
});

test("a device list answer that arrives for the old credential is discarded", async ({ page }) => {
  const seed = await seedSignIn(page, page.request);
  const key2 = "d".repeat(43);
  const oldDevice = {
    id: deviceIds[0], app: "web", name: "Old credential device", current: true,
    signedInAt: new Date().toISOString(), lastUsedAt: new Date().toISOString(),
  };
  const newDevice = {
    id: deviceIds[1], app: "android-tv", name: "New credential device", current: false,
    signedInAt: new Date().toISOString(), lastUsedAt: new Date().toISOString(),
  };
  let releaseOld: (() => void) | undefined;
  const heldOld = new Promise<void>((resolve) => { releaseOld = resolve; });
  let oldAsked: (() => void) | undefined;
  const oldWasAsked = new Promise<void>((resolve) => { oldAsked = resolve; });
  await page.route("**/api/v1/devices", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const key = route.request().headers()["jellyscale-page-key"] ?? "";
    if (key === seed.key) {
      oldAsked?.();
      await heldOld;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ devices: [oldDevice] }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ devices: [newDevice] }) });
  });
  await page.goto(settings);
  await expect(page.getByText("Old credential device")).toHaveCount(0);
  // The list is asked of the old credential before the key changes, so its answer is the one held.
  await oldWasAsked;
  await changeStoredKey(page, key2);
  await expect(page.getByText("New credential device")).toBeVisible();
  releaseOld?.();
  await page.waitForTimeout(100);
  await expect(page.getByText("New credential device")).toBeVisible();
  await expect(page.getByText("Old credential device")).toHaveCount(0);
});

test("a sign-out in flight keeps its credential and is never retried with a newer key", async ({ page }) => {
  const seed = await seedSignIn(page, page.request);
  const key2 = "e".repeat(43);
  const current = {
    id: deviceIds[0], app: "web", name: "Chrome on macOS", current: true,
    signedInAt: new Date().toISOString(), lastUsedAt: new Date().toISOString(),
  };
  const shield = {
    id: deviceIds[1], app: "android-tv", name: "SHIELD Android TV", current: false,
    signedInAt: new Date().toISOString(), lastUsedAt: new Date().toISOString(),
  };
  const newAccountDevice = {
    id: deviceIds[2], app: "android-tv", name: "New account device", current: false,
    signedInAt: new Date().toISOString(), lastUsedAt: new Date().toISOString(),
  };
  const deletes: { key: string; path: string }[] = [];
  const gets: string[] = [];
  let releaseDelete: (() => void) | undefined;
  const heldDelete = new Promise<void>((resolve) => { releaseDelete = resolve; });
  await page.route("**/api/v1/devices", (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const key = route.request().headers()["jellyscale-page-key"] ?? "";
    gets.push(key);
    return route.fulfill({
      status: 200, contentType: "application/json",
      body: JSON.stringify({ devices: key === seed.key ? [current, shield] : [newAccountDevice] }),
    });
  });
  await page.route("**/api/v1/devices/*", async (route) => {
    if (route.request().method() !== "DELETE") return route.continue();
    deletes.push({
      key: route.request().headers()["jellyscale-page-key"] ?? "",
      path: new URL(route.request().url()).pathname,
    });
    await heldDelete;
    return route.fulfill({
      status: 401, contentType: "application/json",
      body: JSON.stringify({ service: "jellyscale", reason: "not-signed-in", action: "sign-in" }),
    });
  });
  await page.goto(settings);
  await page.getByRole("button", { name: /^Sign out .*SHIELD Android TV/ }).click();
  const dialog = await signOutDialog(page, "SHIELD Android TV");
  await dialog.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect.poll(() => deletes.length).toBe(1);
  expect(deletes[0]).toEqual({ key: seed.key, path: `/api/v1/devices/${deviceIds[1]}` });
  await changeStoredKey(page, key2, false);
  releaseDelete?.();
  await expect(page.getByText("New account device")).toBeVisible();
  await expect(page.getByText("SHIELD Android TV")).toHaveCount(0);
  expect(deletes).toHaveLength(1);
  expect(gets).toContain(key2);
  await expect(signInButton(page)).toHaveCount(0);
});
