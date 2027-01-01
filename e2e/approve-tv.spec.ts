import AxeBuilder from "@axe-core/playwright";
import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { chooseOutcome, endAtServer, recordRequests, seedSignIn, type Sent } from "./signIn.ts";
import { watchPolicy } from "./violations.ts";

// Approving a device from a phone or computer, against the fake server's operations built from the contract: the
// sign-in page first, then the question, then Approve approves at once.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const approveQuestion = (page: Page) => page.getByRole("heading", { level: 1, name: "Approve this device?" });
const approveButton = (page: Page) => page.getByRole("button", { name: "Approve", exact: true });
const declineButton = (page: Page) => page.getByRole("button", { name: "Decline", exact: true });
const codeField = (page: Page) => page.getByRole("textbox", { name: "Code on the device" });
const fallbackHeading = (page: Page) => page.getByRole("heading", { level: 1, name: "Sign in to approve a device" });
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name, exact: true });
// What the device says it is keeps its own direction inside the sentence.
const host = new URL(fakeServerAddress).host;
const isolated = (name: string) => `⁨${name}⁩`;
const warning = "Only approve a device you’re holding or can see. If someone sent you this link or code, choose Decline.";
const signInNext = "You’ll sign in on the sign-in page, then come back here to see the device and approve it.";
const signInNextSignedIn = "You’re signed in here, and approving a device asks you to sign in once more. You’ll sign in on the sign-in page, then come back here to see the device and approve it.";
const notDoneThisAccount = `Nothing was signed in. To approve it, sign in on the sign-in page as the account signed in here. If this keeps happening, tell whoever runs ${host}.`;

async function waitingTv(request: APIRequestContext, options: { name?: string | null; ended?: boolean } = {}): Promise<string> {
  const query = new URLSearchParams();
  const name = options.name === undefined ? "Shield TV" : options.name;
  if (name !== null) query.set("name", name);
  if (options.ended) query.set("ended", "true");
  const answer = await (await request.post(`${fakeServerAddress}fake/tv?${query}`)).json();
  return answer.code;
}

async function approvedBy(request: APIRequestContext, code: string): Promise<string | null> {
  const answer = await (await request.get(`${fakeServerAddress}fake/tv/state?code=${code}`)).json();
  return answer.approvedBy;
}

async function steer(context: BrowserContext, name: string, value: string) {
  await context.addCookies([{ name, value, url: fakeServerAddress }]);
}

function approvals(sent: readonly Sent[]) {
  return sent.filter((request) => request.method === "POST" && new URL(request.url).pathname.startsWith("/api/v1/tv-approvals/"));
}

function lookups(sent: readonly Sent[]) {
  return sent.filter((request) => request.method === "GET" && new URL(request.url).pathname.startsWith("/api/v1/tv-approvals/"));
}

// Each trip to the sign-in page, with what it was for.
function trips(sent: readonly Sent[]) {
  return sent
    .filter((request) => request.method === "GET" && new URL(request.url).pathname === "/api/v1/sign-in/web")
    .map((request) => {
      const query = new URL(request.url).searchParams;
      return { approve: query.get("approve"), proveFor: query.get("proveFor") };
    });
}

// The code reached the server only in its own operations: the approval's path and the trip's query. The link the
// person opened is the device's own, whose fragment no browser sends.
function expectCodeOnlyInOperations(sent: readonly Sent[], code: string) {
  for (const request of sent.filter((each) => each.url.includes(code.slice(0, 4)))) {
    const address = new URL(request.url);
    expect(address.origin).toBe(new URL(fakeServerAddress).origin);
    const operation = address.pathname === "/api/v1/sign-in/web" || address.pathname.startsWith("/api/v1/tv-approvals/");
    expect(operation || (address.pathname === "/tv" && !address.search.includes("proof"))).toBe(true);
  }
}

async function storedText(page: Page) {
  return page.evaluate(() => JSON.stringify([Object.entries(sessionStorage), Object.entries(localStorage)]));
}

function proofOf(sent: readonly Sent[]): string {
  return JSON.parse(approvals(sent)[0]?.body ?? "{}").proof;
}

// A browser signed in here, at the question for a waiting device, after one trip to prove who the person is.
async function atQuestion(page: Page, request: APIRequestContext, name?: string | null, signIn: { signedInDaysAgo?: number } = {}) {
  const seed = await seedSignIn(page, request, signIn);
  const code = await waitingTv(request, name === undefined ? {} : { name });
  await page.goto(`${fakeServerAddress}tv#code=${code}`);
  await expect(approveQuestion(page)).toBeVisible();
  // Nothing is focused when the confirmation opens, and its heading is spoken instead.
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");
  await expect(page.getByRole("status")).toHaveText("Approve this device?");
  return { seed, code };
}

// The last of the question's facts is the account the device will be signed in to.
const accountFact = (page: Page) => page.getByRole("definition").last();
const nameTheAccount = (context: BrowserContext, name: string) => steer(context, "fake-account-name", encodeURIComponent(name));
const dayOf = (page: Page, daysAgo: number) =>
  page.evaluate((days) => new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" }).format(Date.now() - days * 24 * 60 * 60_000), daysAgo);

test("an account with a name is shown by it, over the day this browser signed in", async ({ page, request, context }) => {
  await nameTheAccount(context, "Maya André");
  await atQuestion(page, request, undefined, { signedInDaysAgo: 22 });
  await expect(accountFact(page).getByText("Maya André", { exact: true })).toBeVisible();
  await expect(accountFact(page).getByText(`Signed in on ${await dayOf(page, 22)}`, { exact: true })).toBeVisible();
  await expect(page.getByText("The one signed in on this browser")).toHaveCount(0);
});

test("a browser that wasn't signed in shows the name of the account it has just signed in to", async ({ page, request, context }) => {
  await nameTheAccount(context, "Maya André");
  const code = await waitingTv(request);
  await page.goto(`${fakeServerAddress}tv#code=${code}`);
  await expect(approveQuestion(page)).toBeVisible();
  await expect(accountFact(page).getByText("Maya André", { exact: true })).toBeVisible();
  await expect(accountFact(page).getByText(`Signed in on ${await dayOf(page, 0)}`, { exact: true })).toBeVisible();
});

test("with the day of signing in unknown, the account's name stands alone", async ({ page, request, context }) => {
  await nameTheAccount(context, "Maya André");
  // The browser forgets its sign-in while the device is being looked up.
  await page.route("**/api/v1/tv-approvals/*", async (route) => {
    await page.evaluate(() => localStorage.removeItem("octave.web.sign-in"));
    await route.continue();
  });
  await atQuestion(page, request);
  await expect(accountFact(page)).toHaveText("Maya André");
});

for (const { kind, name } of [
  { kind: "128-character", name: "W".repeat(128) },
  { kind: "right-to-left", name: "מאיה אנדרה" },
]) {
  test(`a ${kind} account name keeps its own direction and leaves Decline and Approve on a 320 px screen`, async ({ page, request, context }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await nameTheAccount(context, name);
    await atQuestion(page, request);
    await expect(accountFact(page).locator("bdi")).toHaveText(name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.keyboard.press("Tab");
    await expect(declineButton(page)).toBeFocused();
    await expect(declineButton(page)).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Tab");
    await expect(approveButton(page)).toBeFocused();
    await expect(approveButton(page)).toBeInViewport({ ratio: 1 });
  });
}

test("signed out, a device's link goes straight to the sign-in page, once, and Approve approves at once", async ({ page, request, context }) => {
  const violations = await watchPolicy(page);
  const sent = recordRequests(page);
  const code = await waitingTv(request);
  await chooseOutcome(context, "provider");

  await page.goto(`${fakeServerAddress}tv?code=${code.toLowerCase().replace("-", "")}`);
  // No Octave page to press first: the sign-in service's own page.
  await expect(page.getByRole("heading", { name: "Sign-in service" })).toBeVisible();
  await page.getByRole("link", { name: "Continue" }).click();

  await expect(approveQuestion(page)).toBeVisible();
  await expect(page).toHaveURL(`${fakeServerAddress}#/tv`);
  expect(trips(sent)).toEqual([{ approve: null, proveFor: code }]);
  await expect(page.getByText(code, { exact: true })).toBeVisible();
  await expect(page.getByText("Shield TV, Android TV", { exact: true })).toBeVisible();
  await expect(page.getByText(new URL(fakeServerAddress).host, { exact: true })).toBeVisible();
  await expect(page.getByText("The one signed in on this browser", { exact: true })).toBeVisible();
  await expect(page.getByText("The TV should show this code:")).toBeVisible();
  await expect(page.getByText(warning)).toBeVisible();
  // Nothing is focused when the confirmation opens; the first Tab reaches Decline.
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");

  // Decline first, then Approve; the same size, side by side.
  const [declineBox, approveBox] = [await declineButton(page).boundingBox(), await approveButton(page).boundingBox()];
  expect(approveBox?.x).toBeGreaterThan(declineBox?.x ?? 0);
  expect(approveBox?.y).toBe(declineBox?.y);
  expect(approveBox?.width).toBeCloseTo(declineBox?.width ?? 0, 0);
  expect(approveBox?.height).toBe(declineBox?.height);
  await page.keyboard.press("Tab");
  await expect(declineButton(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(approveButton(page)).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(heading(page, `${isolated("Shield TV")} is signed in`)).toBeFocused();
  await expect(page.getByText("You can sign it out here at any time, in Settings under Signed-in devices.")).toBeVisible();
  expect(await approvedBy(request, code)).not.toBeNull();
  expect(approvals(sent)).toHaveLength(1);
  expect(trips(sent)).toHaveLength(1);
  // The proof went only in that request's body: no address, no storage.
  const proof = proofOf(sent);
  expect(proof).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(sent.filter((each) => each.url.includes(proof))).toEqual([]);
  expect(await storedText(page)).not.toContain(proof);
  expectCodeOnlyInOperations(sent, code);

  await button(page, "Done").click();
  await screenReady(page, "Home");
  expect(await violations()).toEqual([]);
});

test("signed in, the link proves who the person is in one trip; a reload shows the outcome and sends nothing", async ({ page, request }) => {
  const sent = recordRequests(page);
  const { seed, code } = await atQuestion(page, request);
  expect(trips(sent)).toEqual([{ approve: code, proveFor: null }]);
  // Nothing about the device was looked up before the sign-in page.
  expect(lookups(sent)).toHaveLength(1);
  expect(sent.indexOf(lookups(sent)[0] as Sent)).toBeGreaterThan(sent.findIndex((each) => new URL(each.url).pathname === "/api/v1/sign-in/web"));

  await approveButton(page).click();
  await expect(heading(page, `${isolated("Shield TV")} is signed in`)).toBeFocused();
  expect(await approvedBy(request, code)).toBe(seed.session);
  expect(approvals(sent)[0]?.pageKey).toBe(seed.key);
  const proof = proofOf(sent);
  expect(await storedText(page)).not.toContain(proof);
  // The return's address, with the proof, was replaced in the history, not kept behind this page.
  await page.goBack();
  await expect(page).not.toHaveURL(new RegExp(proof));
  await page.goForward();
  await expect(heading(page, `${isolated("Shield TV")} is signed in`)).toBeVisible();
  await expect(page).not.toHaveURL(new RegExp(proof));

  await page.reload();
  await expect(heading(page, `${isolated("Shield TV")} is signed in`)).toBeVisible();
  expect(approvals(sent)).toHaveLength(1);
  await button(page, "Done").click();
  await screenReady(page, "Home");
  expect(await storedText(page)).not.toContain(code);
});

// A short phone window, so the section starts out below the fold.
test("the approved step's link opens Settings at Signed-in devices, with focus on its heading", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await atQuestion(page, request);
  await approveButton(page).click();
  await expect(heading(page, `${isolated("Shield TV")} is signed in`)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Signed-in devices", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");

  const section = page.getByRole("heading", { level: 2, name: "Signed-in devices", exact: true });
  await expect(section).toBeFocused();
  await expect(page.getByRole("button", { name: /^Sign out/ }).first()).toBeVisible();
  await expect(section).toBeInViewport({ ratio: 1 });
});

// Signing in to approve asks who's watching first; the link still ends at the devices, whoever is chosen.
for (const { choice, profile } of [{ choice: "the profile already in use", profile: "Maya" }, { choice: "another profile", profile: "Sam" }]) {
  test(`after a new sign-in, choosing ${choice} opens Settings at Signed-in devices`, async ({ page, request, context }) => {
    await page.setViewportSize({ width: 390, height: 640 });
    await steer(context, "fake-profiles", "Maya,Sam");
    await chooseOutcome(context, "provider");
    await page.goto(`${fakeServerAddress}tv?code=${await waitingTv(request)}`);
    await page.getByRole("link", { name: "Continue" }).click();
    await approveButton(page).click();
    await page.getByRole("link", { name: "Signed-in devices", exact: true }).click();

    await expect(heading(page, "Who’s watching?")).toBeFocused();
    await button(page, profile).click();

    const section = page.getByRole("heading", { level: 2, name: "Signed-in devices", exact: true });
    await expect(section).toBeFocused();
    await expect(page.getByRole("button", { name: /^Sign out/ }).first()).toBeVisible();
    await expect(section).toBeInViewport({ ratio: 1 });
    await expect(page).toHaveURL(`${fakeServerAddress}#/settings`);
  });
}

test("a sign-in that brings back no proof: the fallback, then once more from there, never by itself", async ({ page, request, context }) => {
  const sent = recordRequests(page);
  const code = await waitingTv(request);
  await steer(context, "fake-proof", "none");
  await page.goto(`${fakeServerAddress}tv#code=${code}`);

  await expect(fallbackHeading(page)).toBeFocused();
  await expect(page.getByText("Nothing was approved yet.")).toBeVisible();
  await expect(page.getByText(signInNextSignedIn)).toBeVisible();
  await page.waitForTimeout(500);
  expect(trips(sent)).toEqual([{ approve: null, proveFor: code }]);
  expect(lookups(sent)).toEqual([]);

  // The trip made for the proof alone brings one back.
  await context.clearCookies({ name: "fake-proof" });
  await button(page, "Sign in").click();
  await expect(approveQuestion(page)).toBeVisible();
  expect(trips(sent)).toEqual([{ approve: null, proveFor: code }, { approve: code, proveFor: null }]);
  await approveButton(page).click();
  await expect(heading(page, `${isolated("Shield TV")} is signed in`)).toBeVisible();
  await button(page, "Done").click();
  await screenReady(page, "Home");
});

test("back from the sign-in page without signing in: the fallback, which never leaves again by itself", async ({ page, request, context }) => {
  const sent = recordRequests(page);
  const code = await waitingTv(request);
  await chooseOutcome(context, "provider");
  await page.goto(`${fakeServerAddress}fake/blank`);
  await page.goto(`${fakeServerAddress}tv#code=${code}`);
  await expect(page.getByRole("heading", { name: "Sign-in service" })).toBeVisible();

  await page.goBack();
  await expect(fallbackHeading(page)).toBeFocused();
  await expect(page.getByText("Nothing was approved yet.")).toBeVisible();
  await expect(page.getByText(signInNext)).toBeVisible();
  await page.reload();
  await expect(fallbackHeading(page)).toBeFocused();
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(`${fakeServerAddress}#/tv`);
  expect(trips(sent)).toHaveLength(1);
  expect(await approvedBy(request, code)).toBeNull();

  await page.keyboard.press("Tab");
  await expect(button(page, "Sign in")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Sign-in service" })).toBeVisible();
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(approveQuestion(page)).toBeVisible();
  expect(trips(sent)).toHaveLength(2);
});

test("a link opened in a background tab leaves for the sign-in page only once it is first shown", async ({ page, request }) => {
  const sent = recordRequests(page);
  await page.addInitScript(() => {
    const shown = { state: "hidden" };
    Object.defineProperty(document, "visibilityState", { get: () => shown.state });
    Object.assign(window, { showTab: () => {
      shown.state = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
    } });
  });
  const code = await waitingTv(request);
  await page.goto(`${fakeServerAddress}tv#code=${code}`);
  await expect(page.getByText("Opening the sign-in page to approve a device…")).toBeVisible();
  await page.waitForTimeout(500);
  expect(trips(sent)).toEqual([]);
  await page.evaluate(() => (window as unknown as { showTab: () => void }).showTab());
  await expect(approveQuestion(page)).toBeVisible();
  expect(trips(sent)).toEqual([{ approve: null, proveFor: code }]);
});

for (const { reason, title, body } of [
  { reason: "no-access", title: `You don’t have access to ${host}`, body: `Ask whoever runs ${host} for access.` },
  { reason: "proof-other-person", title: `You don’t have access to ${host}`, body: `Ask whoever runs ${host} for access.` },
  { reason: "account-off", title: `This account can’t sign in to ${host} right now.`, body: null },
  { reason: "provider-unavailable", title: `The sign-in service for ${host} isn’t answering`, body: "Try again in a moment." },
]) {
  test(`signed out, a sign-in refused with ${reason} says so on the fallback, the code kept, nothing about the device`, async ({ page, request, context }) => {
    const sent = recordRequests(page);
    const code = await waitingTv(request);
    await chooseOutcome(context, reason);
    await page.goto(`${fakeServerAddress}tv#code=${code}`);
    await expect(fallbackHeading(page)).toBeFocused();
    await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
    if (body !== null) await expect(page.getByText(body)).toBeVisible();
    await expect(page.getByText(signInNext)).toBeVisible();
    await expect(page.getByText("Shield TV")).toHaveCount(0);
    expect(lookups(sent)).toEqual([]);

    await context.clearCookies({ name: "fake-outcome" });
    await button(page, "Sign in").click();
    await expect(approveQuestion(page)).toBeVisible();
    await expect(page.getByText(code, { exact: true })).toBeVisible();
  });
}

for (const { reason, lead, title, body, action } of [
  { reason: "no-access", lead: "Nothing was approved.", title: `You don’t have access to ${host}`, body: `Ask whoever runs ${host} for access.`, action: "Sign in" },
  { reason: "account-off", lead: "Nothing was approved.", title: `This account can’t sign in to ${host} right now.`, body: null, action: "Sign in" },
  { reason: "provider-unavailable", lead: null, title: `The sign-in service for ${host} isn’t answering`, body: "The sign-in service isn’t answering, so nothing was approved.", action: "Sign in" },
  { reason: "sign-in-ended", lead: null, title: "Your sign-in for this approval expired", body: "Nothing was approved. Sign in again to approve this device.", action: "Sign in again" },
  { reason: "proof-other-person", lead: null, title: "Nothing was approved.", body: notDoneThisAccount, action: "Sign in" },
]) {
  test(`signed in, a proof refused with ${reason} at the sign-in page says so on the fallback, nothing about the device`, async ({ page, request, context }) => {
    const sent = recordRequests(page);
    await seedSignIn(page, request);
    const code = await waitingTv(request);
    await steer(context, "fake-proof", reason);
    await page.goto(`${fakeServerAddress}tv#code=${code}`);
    await expect(fallbackHeading(page)).toBeFocused();
    await expect(page.getByRole("heading", { level: 2, name: lead ?? title })).toBeVisible();
    if (lead !== null) await expect(page.getByText(title)).toBeVisible();
    if (body !== null) await expect(page.getByText(body)).toBeVisible();
    await expect(page.getByText(reason === "sign-in-ended" ? signInNext : signInNextSignedIn)).toBeVisible();
    await expect(page.getByText("Shield TV")).toHaveCount(0);
    expect(lookups(sent)).toEqual([]);

    await context.clearCookies({ name: "fake-proof" });
    await button(page, action).click();
    await expect(approveQuestion(page)).toBeVisible();
  });
}

test("a proof that expired before Approve: Sign in again goes to the sign-in page, then the question, then approves", async ({ page, request, context }) => {
  const sent = recordRequests(page);
  const { code } = await atQuestion(page, request);
  await steer(context, "fake-approve", "sign-in-ended");
  await approveButton(page).click();
  await expect(heading(page, "Your sign-in for this approval expired")).toBeFocused();
  await expect(page.getByText("Nothing was approved. Sign in again to approve this device.")).toBeVisible();
  expect(await approvedBy(request, code)).toBeNull();

  await context.clearCookies({ name: "fake-approve" });
  await button(page, "Sign in again").click();
  await expect(approveQuestion(page)).toBeVisible();
  expect(trips(sent)).toEqual([{ approve: code, proveFor: null }, { approve: code, proveFor: null }]);
  await approveButton(page).click();
  await expect(heading(page, `${isolated("Shield TV")} is signed in`)).toBeVisible();
  // The used proof was never sent again.
  expect(new Set(approvals(sent).map((each) => JSON.parse(each.body ?? "{}").proof)).size).toBe(2);
});

test("another person's proof: the device wasn't approved, and Sign in goes straight to the sign-in page", async ({ page, request, context }) => {
  const sent = recordRequests(page);
  const { code } = await atQuestion(page, request);
  await steer(context, "fake-approve", "proof-other-person");
  await approveButton(page).click();
  await expect(heading(page, `${isolated("Shield TV")} wasn’t approved`)).toBeFocused();
  await expect(page.getByText(notDoneThisAccount)).toBeVisible();
  await context.clearCookies({ name: "fake-approve" });
  await button(page, "Sign in").click();
  await expect(approveQuestion(page)).toBeVisible();
  expect(trips(sent)).toHaveLength(2);
  expect(await approvedBy(request, code)).toBeNull();
});

test("a refusal with no state of its own: the device wasn't approved, its words, and Done", async ({ page, request, context }) => {
  await atQuestion(page, request);
  await steer(context, "fake-approve", "invalid-request");
  await approveButton(page).click();
  await expect(heading(page, `${isolated("Shield TV")} wasn’t approved`)).toBeFocused();
  await expect(page.getByRole("heading", { level: 2, name: "Octave couldn’t do that." })).toBeVisible();
  await expect(button(page, "Sign in")).toHaveCount(0);
  await button(page, "Done").click();
  await screenReady(page, "Home");
});

test("too many codes at Approve: its own words, and Try again shows the question again with nothing approved yet", async ({ page, request, context }) => {
  const sent = recordRequests(page);
  const { code } = await atQuestion(page, request);
  await steer(context, "fake-approve", "too-many-codes");
  await approveButton(page).click();
  await expect(heading(page, "Couldn’t do that.")).toBeFocused();
  await expect(button(page, "Try again")).toBeVisible();
  await context.clearCookies({ name: "fake-approve" });
  await button(page, "Try again").click();
  await expect(approveQuestion(page)).toBeVisible();
  await expect(page.getByText("Nothing was approved yet.")).toBeVisible();
  await approveButton(page).click();
  await expect(heading(page, `${isolated("Shield TV")} is signed in`)).toBeVisible();
  expect(trips(sent)).toHaveLength(1);
  expect(await approvedBy(request, code)).not.toBeNull();
});

test("the question restored from the back-forward cache looks the code up again and says nothing was approved yet", async ({ page, request }) => {
  const sent = recordRequests(page);
  const { code } = await atQuestion(page, request);
  await expect(page.getByText("Nothing was approved yet.")).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(approveQuestion(page)).toBeVisible();
  await expect(page.getByText("Nothing was approved yet.")).toBeVisible();
  expect(lookups(sent)).toHaveLength(2);
  await approveButton(page).click();
  await expect(heading(page, `${isolated("Shield TV")} is signed in`)).toBeVisible();
  expect(await approvedBy(request, code)).not.toBeNull();
});

for (const { how, press } of [
  { how: "a double click on Approve", press: (page: Page) => approveButton(page).dblclick() },
  {
    how: "Enter held on Approve",
    press: async (page: Page) => {
      await approveButton(page).focus();
      // Each further down while held is the key's own repeat.
      for (let downs = 0; downs < 5; downs += 1) await page.keyboard.down("Enter");
      await page.keyboard.up("Enter");
    },
  },
]) {
  test(`${how} sends one approval`, async ({ page, request }) => {
    const sent = recordRequests(page);
    const { code } = await atQuestion(page, request);
    // A slow answer keeps the question on screen while the presses land.
    await page.route("**/api/v1/tv-approvals/**", async (route) => {
      if (route.request().method() === "POST") await new Promise((resolve) => setTimeout(resolve, 500));
      await route.continue();
    });
    await press(page);
    await expect(heading(page, `${isolated("Shield TV")} is signed in`)).toBeVisible();
    expect(approvals(sent)).toHaveLength(1);
    expect(await approvedBy(request, code)).not.toBeNull();
  });
}

test("no answer after Approve: Octave can't tell, says to look at the device, and a reload says the same", async ({ page, request, context }) => {
  const sent = recordRequests(page);
  await atQuestion(page, request);
  await steer(context, "fake-approve", "no-answer");
  await approveButton(page).click();
  await expect(heading(page, `No answer from ${new URL(fakeServerAddress).host}`)).toBeFocused();
  await expect(page.getByText(`So Octave can’t tell whether ${isolated("Shield TV")} was approved.`, { exact: false })).toBeVisible();
  await expect(button(page, "Try again")).toHaveCount(0);
  await page.reload();
  await expect(heading(page, `No answer from ${new URL(fakeServerAddress).host}`)).toBeVisible();
  expect(approvals(sent)).toHaveLength(1);
});

test("offline at Approve: nothing is sent, the message stands above the buttons, and focus stays on Approve", async ({ page, request, context }) => {
  const sent = recordRequests(page);
  const { code } = await atQuestion(page, request);
  await context.setOffline(true);
  await approveButton(page).click();
  await expect(page.getByRole("heading", { level: 2, name: "You’re offline" })).toBeVisible();
  await expect(page.getByText("Nothing was approved. Press Approve again once you’re back online.")).toBeVisible();
  await expect(approveButton(page)).toBeFocused();
  expect(approvals(sent)).toEqual([]);
  await context.setOffline(false);
  await approveButton(page).click();
  await expect(heading(page, `${isolated("Shield TV")} is signed in`)).toBeVisible();
  expect(await approvedBy(request, code)).not.toBeNull();
});

// A refused code keeps the heading and field, with the alert beneath the field and focus on the field.
async function expectRefusedCode(page: Page, code: string) {
  await expect(heading(page, "Approve a device")).toBeVisible();
  await expect(codeField(page)).toHaveValue(code);
  await expect(codeField(page)).toHaveAttribute("aria-invalid", "true");
  await expect(codeField(page)).toBeFocused();
  await expect(page.getByText("No device is waiting for that code.", { exact: false })).toBeVisible();
  await expect(page.getByText("It may have run out or been used. Check the code on the TV and type it again.")).toBeVisible();
  // A refused field looks like any other: keyboard focus brings the same text-tone edge, with no ring and no error edge.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(codeField(page)).toBeFocused();
  await expect.poll(() => codeField(page).evaluate((field) => {
    const style = getComputedStyle(field);
    return [style.borderTopWidth, style.borderTopColor, style.outlineStyle];
  })).toEqual(["2px", "rgb(236, 232, 225)", "none"]);
  // With a fine pointer the refused code's text is selected, so typing replaces it.
  const selection = await page.evaluate(() => {
    const field = document.getElementById("tv-code") as HTMLInputElement | null;
    return [field?.selectionStart, field?.selectionEnd, field?.value.length];
  });
  expect(selection).toEqual([0, code.length, code.length]);
  const [fieldBox, alertBox, continueBox] = [
    await codeField(page).boundingBox(),
    await page.getByRole("alert").boundingBox(),
    await button(page, "Continue").boundingBox(),
  ];
  expect(alertBox?.y).toBeGreaterThan(fieldBox?.y ?? 0);
  expect(continueBox?.y).toBeGreaterThan(alertBox?.y ?? 0);
  // Continue is the minimum-width capsule, not the full column the field spans.
  expect(continueBox?.width).toBeLessThan(fieldBox?.width ?? 0);
}

test("no device waits for the code, at the lookup or at Approve: the field stays with its alert, and resubmitting works", async ({ page, request }) => {
  await seedSignIn(page, request);
  const ended = await waitingTv(request, { ended: true });
  await page.goto(`${fakeServerAddress}tv#code=${ended}`);
  await expectRefusedCode(page, ended);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  // Resubmitting with a waiting code goes on to its question.
  const code = await waitingTv(request);
  await codeField(page).fill(code);
  await page.keyboard.press("Enter");
  await expect(approveQuestion(page)).toBeVisible();

  await request.post(`${fakeServerAddress}fake/tv/end?code=${code}`);
  await approveButton(page).click();
  await expectRefusedCode(page, code);
});

test("Enter held down after a refusal sends one lookup, not one per repeat", async ({ page, request }) => {
  const sent = recordRequests(page);
  await seedSignIn(page, request);
  const ended = await waitingTv(request, { ended: true });
  await page.goto(`${fakeServerAddress}tv#code=${ended}`);
  await expectRefusedCode(page, ended);
  const before = lookups(sent).length;
  for (let downs = 0; downs < 5; downs += 1) {
    await page.keyboard.down("Enter");
    await page.waitForTimeout(200);
  }
  await page.keyboard.up("Enter");
  await expect.poll(() => lookups(sent).length).toBe(before + 1);
  await page.waitForTimeout(300);
  expect(lookups(sent)).toHaveLength(before + 1);
  await expectRefusedCode(page, ended);
});

test("on touch, a refusal leaves focus where it is and the keyboard closed, and the alert still sounds", async ({ page, request }) => {
  // The same coarse-pointer test the app reads, as a touch browser reports it.
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => {
      const list = original(query);
      if (query === "(pointer: coarse)") Object.defineProperty(list, "matches", { value: true });
      return list;
    };
  });
  await seedSignIn(page, request);
  const ended = await waitingTv(request, { ended: true });
  await page.goto(`${fakeServerAddress}tv#code=${ended}`);
  await expect(page.getByRole("alert")).toContainText("No device is waiting for that code.");
  await expect(page.getByText("It may have run out or been used. Check the code on the TV and type it again.")).toBeVisible();
  await expect(codeField(page)).toHaveValue(ended);
  await expect(codeField(page)).not.toBeFocused();

  // A code of the wrong shape refused on touch, submitted with the field left: alert again, and focus
  // does not move back to the field (which would reopen the keyboard).
  await codeField(page).fill("BDFG");
  await page.keyboard.press("Tab");
  await expect(button(page, "Continue")).toBeFocused();
  await button(page, "Continue").click();
  await expect(page.getByRole("alert")).toContainText("Letters only; the dash is optional.");
  await expect(codeField(page)).not.toBeFocused();
  await expect(button(page, "Continue")).toBeFocused();
});

test("the refused code at 320 wide: axe clean, no sideways scroll, Continue reached by keyboard", async ({ page, request }) => {
  await seedSignIn(page, request);
  await page.setViewportSize({ width: 320, height: 640 });
  const ended = await waitingTv(request, { ended: true });
  await page.goto(`${fakeServerAddress}tv#code=${ended}`);
  await expectRefusedCode(page, ended);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.keyboard.press("Tab");
  await expect(button(page, "Continue")).toBeFocused();
});

test("this browser's sign-in ends at Approve: the fallback says the sign-in expired, and Sign in again signs in once", async ({ page, request }) => {
  const sent = recordRequests(page);
  const { seed, code } = await atQuestion(page, request);
  await endAtServer(request, seed);
  await approveButton(page).click();
  await expect(fallbackHeading(page)).toBeFocused();
  await expect(page.getByRole("heading", { level: 2, name: "Your sign-in for this approval expired" })).toBeVisible();
  await expect(page.getByText(signInNext)).toBeVisible();
  await expect(page.getByText("Shield TV")).toHaveCount(0);
  await button(page, "Sign in again").click();
  await expect(approveQuestion(page)).toBeVisible();
  await expect(page.getByText(code, { exact: true })).toBeVisible();
  expect(trips(sent).at(-1)).toEqual({ approve: null, proveFor: code });
});

test("Approve a device by typing its code: an empty field, then Continue goes straight to the sign-in page", async ({ page, request }) => {
  const sent = recordRequests(page);
  await seedSignIn(page, request);
  const code = await waitingTv(request, { name: null });
  await page.goto(`${fakeServerAddress}tv#code=${await waitingTv(request)}`);
  await declineButton(page).click();

  // Done forgets the earlier approval; opening the approval page again, as a typed code would, starts fresh.
  await page.getByRole("button", { name: "Done" }).click();
  await screenReady(page, "Home");
  await page.goto(`${fakeServerAddress}tv`);
  await expect(heading(page, "Approve a device")).toBeVisible();
  await expect(codeField(page)).toBeFocused();
  await expect(page.getByText("Type the code your device shows. You’ll see which device it is before anything is approved.")).toBeVisible();
  await expect(codeField(page)).toHaveValue("");
  const [entryFieldBox, entryContinueBox] = [await codeField(page).boundingBox(), await button(page, "Continue").boundingBox()];
  expect(entryContinueBox?.width).toBeLessThan(entryFieldBox?.width ?? 0);

  await codeField(page).fill("BDFG");
  await page.keyboard.press("Enter");
  await expect(codeField(page)).toHaveAttribute("aria-invalid", "true");
  await expect(codeField(page)).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("Letters only; the dash is optional.");
  const localSelection = await page.evaluate(() => {
    const field = document.getElementById("tv-code") as HTMLInputElement | null;
    return [field?.selectionStart, field?.selectionEnd, field?.value.length];
  });
  expect(localSelection).toEqual([0, 4, 4]);
  await expect(codeField(page)).toHaveAccessibleDescription("Letters only; the dash is optional.");

  await codeField(page).fill(code.toLowerCase().replace("-", " "));
  await button(page, "Continue").click();
  await expect(approveQuestion(page)).toBeVisible();
  expect(trips(sent).at(-1)).toEqual({ approve: code, proveFor: null });
  // A device that gave no name is called by its kind.
  await expect(page.getByText("Android TV", { exact: true })).toBeVisible();
  await approveButton(page).click();
  await expect(heading(page, `${isolated("Android TV")} is signed in`)).toBeVisible();
});

test("a proof of a shape the contract doesn't fix is taken, and approves", async ({ page, request, context }) => {
  const sent = recordRequests(page);
  await steer(context, "fake-proof-shape", "long");
  const { code } = await atQuestion(page, request);
  await approveButton(page).click();
  await expect(heading(page, `${isolated("Shield TV")} is signed in`)).toBeVisible();
  expect(proofOf(sent)).toContain(".");
  expect(await approvedBy(request, code)).not.toBeNull();
});

test("Decline sends nothing and signs nothing in", async ({ page, request }) => {
  const sent = recordRequests(page);
  const { code } = await atQuestion(page, request);
  await declineButton(page).click();
  await expect(heading(page, `${isolated("Shield TV")} wasn’t approved`)).toBeFocused();
  await expect(page.getByText("You chose Decline, so nothing was signed in.")).toBeVisible();
  expect(approvals(sent)).toEqual([]);
  expect(await approvedBy(request, code)).toBeNull();
});

test("a second person in the tab sees nothing of the first's approval, before or after signing in for it", async ({ page, request }) => {
  const sent = recordRequests(page);
  const { seed, code } = await atQuestion(page, request);
  await declineButton(page).click();
  await expect(heading(page, `${isolated("Shield TV")} wasn’t approved`)).toBeVisible();
  await endAtServer(request, seed);
  await page.reload();
  await expect(fallbackHeading(page)).toBeVisible();
  await expect(page.getByText("Shield TV")).toHaveCount(0);
  await expect(page.getByText("wasn’t approved")).toHaveCount(0);
  await expect(page.getByText(code, { exact: true })).toHaveCount(0);

  // The second person signs in for the code: their own question, never the first person's Decline.
  await button(page, "Sign in again").click();
  await expect(approveQuestion(page)).toBeVisible();
  expect(trips(sent).at(-1)).toEqual({ approve: null, proveFor: code });
  await page.reload();
  await expect(fallbackHeading(page)).toBeVisible();
  await expect(page.getByText("wasn’t approved")).toHaveCount(0);
  expect(await approvedBy(request, code)).toBeNull();
});

// Another person's sign-in takes this browser's place without this page hearing of it, as when it was kept in the
// back-forward cache.
async function anotherSignIn(page: Page, request: APIRequestContext, context: BrowserContext) {
  const other = await (await request.post(`${fakeServerAddress}fake/session`)).json();
  await context.addCookies([{ name: "jellyscale", value: other.session, url: fakeServerAddress, httpOnly: true, sameSite: "Strict" }]);
  await page.evaluate((key) => localStorage.setItem("octave.web.sign-in", JSON.stringify({ key, signedInAt: Date.now() + 1, lastAcceptedAt: Date.now() })), other.key);
}

test("the approval page shown again under another sign-in shows nothing of the first person's device", async ({ page, request, context }) => {
  const sent = recordRequests(page);
  const { code } = await atQuestion(page, request);
  await anotherSignIn(page, request, context);
  await page.evaluate(() => {
    window.location.hash = "#/";
  });
  await screenReady(page, "Home");
  await page.evaluate(() => {
    window.location.hash = "#/tv";
  });
  await expect(fallbackHeading(page)).toBeFocused();
  await expect(page.getByText("Shield TV")).toHaveCount(0);
  await expect(page.getByText(code, { exact: true })).toHaveCount(0);
  expect(lookups(sent)).toHaveLength(1);
  expect(approvals(sent)).toEqual([]);
});

test("a proof is never used under another sign-in: one that took this browser's place meanwhile gets nothing of it", async ({ page, request, context }) => {
  const sent = recordRequests(page);
  const { code } = await atQuestion(page, request);
  await anotherSignIn(page, request, context);

  await approveButton(page).click();
  await expect(heading(page, "Your sign-in for this approval expired")).toBeFocused();
  expect(approvals(sent)).toEqual([]);
  expect(await approvedBy(request, code)).toBeNull();
});

test("the account off at Approve: Sign in signs this browser out, then signs in afresh for the same device", async ({ page, request, context }) => {
  const sent = recordRequests(page);
  const { seed, code } = await atQuestion(page, request);
  await steer(context, "fake-approve", "account-off");
  await approveButton(page).click();
  await expect(heading(page, "Nothing was approved.")).toBeFocused();
  await expect(page.getByText(`This account can’t sign in to ${host} right now.`)).toBeVisible();
  await context.clearCookies({ name: "fake-approve" });

  await button(page, "Sign in").click();
  await expect(approveQuestion(page)).toBeVisible();
  expect(sent.some((each) => each.method === "POST" && new URL(each.url).pathname === "/api/v1/sign-out")).toBe(true);
  expect(trips(sent).at(-1)).toEqual({ approve: null, proveFor: code });
  const stored = await page.evaluate(() => localStorage.getItem("octave.web.sign-in"));
  expect(JSON.parse(stored ?? "{}").key).not.toBe(seed.key);
  await approveButton(page).click();
  await expect(heading(page, `${isolated("Shield TV")} is signed in`)).toBeVisible();
  expect(await approvedBy(request, code)).not.toBe(seed.session);
});

test("the device's name is untrusted text: cleaned, isolated and shortened as a server's name is", async ({ page, request }) => {
  await atQuestion(page, request, "Your account is locked.‮ Call 555-0100 now");
  await expect(page.getByText("Your account is locked. Call…, Android TV", { exact: true })).toBeVisible();
  await expect(page.getByText("‮")).toHaveCount(0);
});

test("a lookup the server refuses says why beneath the field, and resubmitting looks it up again; nothing is approved", async ({ page, request, context }) => {
  const sent = recordRequests(page);
  await seedSignIn(page, request);
  const code = await waitingTv(request);
  await steer(context, "fake-find", "too-many-codes");
  await page.goto(`${fakeServerAddress}tv#code=${code}`);
  await expect(heading(page, "Approve a device")).toBeVisible();
  await expect(codeField(page)).toHaveValue(code);
  await expect(codeField(page)).toBeFocused();
  await expect(page.getByRole("alert")).toContainText("Couldn’t do that.");
  await context.clearCookies({ name: "fake-find" });
  // While the new lookup runs, focus rests on its busy status instead of nowhere.
  await page.route("**/api/v1/tv-approvals/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 800));
    await route.continue();
  });
  await button(page, "Continue").click();
  await expect(page.getByRole("status")).toBeFocused();
  await expect(approveQuestion(page)).toBeVisible();
  // The held proof looked the same code up again: no second trip to the sign-in page.
  expect(trips(sent)).toHaveLength(1);
  expect(await approvedBy(request, code)).toBeNull();
});

test("the approval confirmation has no serious accessibility finding and works by keyboard at 320, 390 and 1440", async ({ page, request, context }) => {
  await seedSignIn(page, request);
  for (const size of [{ width: 320, height: 640 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    const code = await waitingTv(request, { name: "Living room TV" });
    await page.setViewportSize(size);
    await page.goto(`${fakeServerAddress}tv#code=${code}`);
    await expect(approveQuestion(page)).toBeVisible();
    await expect(page.getByText("Living room TV, Android TV", { exact: true })).toBeVisible();
    await expect(page.getByText(new URL(fakeServerAddress).host, { exact: true })).toBeVisible();
    await expect(page.getByText("The one signed in on this browser", { exact: true })).toBeVisible();
    await expect(page.getByText("The TV should show this code:")).toBeVisible();
    await expect(page.getByText(warning)).toBeVisible();
    // Nothing is focused when the confirmation opens, and its heading is spoken instead.
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");
    await expect(page.getByRole("status")).toHaveText("Approve this device?");
    // The column stands at the leading page edge, as its board draws it, not centered.
    expect((await approveQuestion(page).boundingBox())?.x).toBeLessThan(120);
    // The rows come first, then the code to match, then the warning, then the choices.
    const [deviceRowBox, codeBox, warningBox] = [
      await page.getByText("Living room TV, Android TV", { exact: true }).boundingBox(),
      await page.getByText(code, { exact: true }).boundingBox(),
      await page.getByText(warning).boundingBox(),
    ];
    expect(codeBox?.y).toBeGreaterThan(deviceRowBox?.y ?? 0);
    expect(warningBox?.y).toBeGreaterThan(codeBox?.y ?? 0);
    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
    expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    // Approve stays last: at the end of the row, or below Decline when they wrap.
    const [declineBox, approveBox] = [await declineButton(page).boundingBox(), await approveButton(page).boundingBox()];
    const after = (approveBox?.x ?? 0) > (declineBox?.x ?? 0) || (approveBox?.y ?? 0) > (declineBox?.y ?? 0);
    expect(after).toBe(true);
    await page.keyboard.press("Tab");
    await expect(declineButton(page)).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(approveButton(page)).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    await expect(heading(page, `${isolated("Living room TV")} wasn’t approved`)).toBeFocused();
  }

  // The fallback too.
  await steer(context, "fake-proof", "no-access");
  await page.goto(`${fakeServerAddress}tv#code=${await waitingTv(request)}`);
  await expect(fallbackHeading(page)).toBeFocused();
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
});
