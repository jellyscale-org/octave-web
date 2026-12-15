import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { preferencesKey, recordRequests, seedSignIn } from "./signIn.ts";

// The first release's Home reads no history: no Continue watching, no Resume and no place line, even though the fake
// server has entries to continue. The lead is the library's newest film, and the rows are its newest films and shows.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const continuePath = "/api/v1/continue-watching";

function isContinue(address: URL) {
  return address.pathname === continuePath;
}

function isPlay(request: Request) {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

async function openHome(page: Page) {
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
}

// Nothing on Home may show a place or a watched mark.
async function expectNoPlace(page: Page) {
  await expect(page.locator(".place-line, [role='progressbar']")).toHaveCount(0);
  await expect(page.getByText(/min left|Watched/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Resume/ })).toHaveCount(0);
}

test("Home asks for no Continue watching and draws none of it", async ({ page }) => {
  const sent = recordRequests(page);
  await openHome(page);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Recently added" })).toBeVisible();

  expect(sent.filter((request) => isContinue(new URL(request.url)))).toEqual([]);
  const regions = page.getByRole("region");
  await expect(regions).toHaveCount(2);
  const names = await regions.evaluateAll((elements) => elements.map((element) => document.getElementById(element.getAttribute("aria-labelledby") ?? "")?.textContent));
  expect(names).toEqual(["North 10", "Recently added"]);
  await expect(page.getByRole("region", { name: "Continue watching" })).toHaveCount(0);
  await expectNoPlace(page);
});

test("a Continue watching the server would refuse changes nothing on Home", async ({ page }) => {
  await page.route(isContinue, (route) => route.fulfill({ status: 500, body: "not a contract answer" }));
  await openHome(page);
  await expect(page.getByRole("region", { name: "Recently added" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Play North 10/ })).toBeVisible();
  await expectNoPlace(page);
});

test("the lead's Play starts the newest film from the beginning, and a card opens its page", async ({ page }) => {
  await openHome(page);
  const play = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^Play North 10/ }).click();
  await expect(page).toHaveURL(`${fakeServerAddress}#/watch/film-229`);
  const started = (await play).postDataJSON() as { titleId: string; startMs?: number };
  expect(started.titleId).toBe("film-229");
  expect(started.startMs).toBeUndefined();

  await page.goBack();
  await page.getByRole("link", { name: "Under the Ice, no picture", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Under the Ice" })).toBeVisible();
});

test("with the keyboard, the lead's Play takes Tab, Enter to skip, Tab and Enter", async ({ page }) => {
  await openHome(page);
  const play = page.getByRole("button", { name: /^Play North 10/ });
  await expect(play).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(play).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${fakeServerAddress}#/watch/film-229`);
});

test("while watching with others, Home is the same and asks for no Continue watching", async ({ page }) => {
  const sent = recordRequests(page);
  await seedSignIn(page, page.request);
  await page.evaluate((name) => localStorage.setItem(name, JSON.stringify({ goStraight: "web", withOthers: true })), preferencesKey);
  await page.goto(fakeServerAddress);

  await expect(page.getByRole("region", { name: "Recently added" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Play North 10/ })).toBeVisible();
  await expectNoPlace(page);
  expect(sent.filter((request) => isContinue(new URL(request.url)))).toEqual([]);
});

test("Home has no serious accessibility finding", async ({ page }) => {
  await openHome(page);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  const serious = results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
  expect(serious).toEqual([]);
});
