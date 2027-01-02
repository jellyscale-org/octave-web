import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { untrusted } from "../src/data/untrusted.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, which refuses every Play because no machine of the
// server's is fast enough to convert the film as it plays. 12 Rooms has two ready versions, The Quiet Coast one, and
// each of The Harbour's episodes one.
test.use({ storageState: emptyBrowser });

const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const host = new URL(fakeServerAddress).host;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const primary = /\bbutton--primary\b/;
const secondary = /\bbutton--secondary\b/;
// The approved copy, written out so a change to the app's wording fails here unless the expectation changes too.
const roomsTitle = untrusted("12 Rooms") ?? "";
const roomsBack = `Back to ${roomsTitle}`;
const anotherLine = `${host} can’t convert it fast enough to play on this device. Another version may play.`;
const noneLine = `${host} can’t convert it fast enough to play on this device. Whoever runs it can add a faster machine, or a second one.`;

function heading(title: string): string {
  return `${title} can’t play`;
}

function isPlay(request: Request): boolean {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

function playedVersions(page: Page): (string | undefined)[] {
  const versions: (string | undefined)[] = [];
  page.on("request", (request) => {
    if (isPlay(request)) versions.push((request.postDataJSON() as { versionId?: string }).versionId);
  });
  return versions;
}

async function refuseAsTooSlow(page: Page) {
  await page.context().addCookies([{ name: "fake-play", value: "machines-too-slow", url: fakeServerAddress }]);
  await seedSignIn(page, page.request);
}

async function expectNoSeriousFinding(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
}

const chooseAnother = (page: Page) => page.getByRole("button", { name: "Choose another version", exact: true });
const tryAgain = (page: Page) => page.getByRole("button", { name: "Try again", exact: true });

test("a film the server can't convert fast enough offers another version, then says who can help once none is left", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await refuseAsTooSlow(page);
  const versions = playedVersions(page);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();

  // Never the device: the heading names no device, and the line names the server by its address.
  const alert = page.getByRole("alert");
  await expect(page.getByRole("heading", { level: 1, name: heading(roomsTitle), exact: true })).toBeVisible();
  await expect(alert).toContainText(anotherLine);
  await expect(alert).not.toContainText(`${roomsTitle} can’t play on this device`);
  await expect(chooseAnother(page)).toBeFocused();
  await expect(chooseAnother(page)).toHaveClass(primary);
  await expect(page.getByRole("link", { name: roomsBack })).toHaveClass(secondary);
  await expect(tryAgain(page)).toHaveCount(0);
  await expectNoSeriousFinding(page);

  // Choose another version opens the title's page with Version open, at the version this play hasn't tried.
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/title\/film-rooms$/);
  const other = page.getByRole("menuitemradio", { name: "1080p", exact: true });
  await expect(other).toBeFocused();
  await expect(other).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toHaveCount(0);

  // That version refused too leaves none to try: the line says who can help, and the way back is all there is.
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  await expect(alert).toContainText(noneLine);
  const back = page.getByRole("link", { name: roomsBack });
  await expect(back).toBeFocused();
  await expect(back).toHaveClass(primary);
  await expect(chooseAnother(page)).toHaveCount(0);
  await expect(tryAgain(page)).toHaveCount(0);
  expect(versions).toEqual([undefined, "rooms-1080"]);
  await expectNoSeriousFinding(page);

  // Back to the title leaves this play: the next Play starts fresh and offers another version again.
  await back.click();
  await expect(page).toHaveURL(/#\/title\/film-rooms$/);
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  await expect(chooseAnother(page)).toBeFocused();
});

test("an episode the server can't convert fast enough opens its own page at a version not tried, and Back leads to its show", async ({ page }) => {
  await refuseAsTooSlow(page);
  const versions = playedVersions(page);
  await page.goto(`${fakeServerAddress}#/title/show-reef/season/1`);
  await page.getByRole("link", { name: /^Episode 1, .*High Water/ }).click();
  await expect(chooseAnother(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/title\/reef-1-1$/);
  const other = page.getByRole("menuitemradio", { name: "1080p", exact: true });
  await expect(other).toBeFocused();
  await page.keyboard.press("Enter");

  // What was tried goes on with the episode's next Play, so nothing is left to offer, and the way back is to its page.
  await page.getByRole("button", { name: /High Water.*, Play, / }).click();
  await expect(page.getByRole("alert")).toContainText(noneLine);
  await expect(chooseAnother(page)).toHaveCount(0);
  expect(versions).toEqual([undefined, "reef-1080"]);
  await page.getByRole("link", { name: `Back to ${untrusted("High Water") ?? ""}`, exact: true }).click();
  await expect(page).toHaveURL(/#\/title\/reef-1-1$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/title\/show-reef\/season\/1$/);
});

test("after Escape returns from the versions to More, Version opens at the version in use, not the one offered", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await refuseAsTooSlow(page);
  await page.goto(`${fakeServerAddress}#/watch/film-rooms`);
  await chooseAnother(page).click();
  const offered = page.getByRole("menuitemradio", { name: "1080p", exact: true });
  await expect(offered).toBeFocused();

  // Escape goes back to the Version row; opening Version again is a fresh opening, at the version in use.
  await page.keyboard.press("Escape");
  const row = page.getByRole("menuitem", { name: /^Version/ });
  await expect(row).toBeFocused();
  await page.keyboard.press("Enter");
  const inUse = page.locator("[role='menuitemradio'][aria-checked='true']");
  await expect(inUse).toBeFocused();
  await expect(offered).not.toBeFocused();

  // Closing More and opening it again starts at its rows, and Version opens at the version in use too.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Version/ }).click();
  await expect(inUse).toBeFocused();
});

test("a no-pick Play whose answer names a version tries that version, and the next refusal offers only an untried one", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.context().addCookies([{ name: "fake-report-every", value: "1000", url: fakeServerAddress }]);
  const seed = await seedSignIn(page, page.request);
  const versions = playedVersions(page);
  let plays = 0;
  await page.route("**/api/v1/playbacks", async (route) => {
    if (!isPlay(route.request())) return route.continue();
    plays += 1;
    if (plays > 1) return route.fulfill({ status: 422, json: { service: "jellyscale", reason: "machines-too-slow", action: "choose-another" } });
    const response = await route.fetch();
    const answer = await response.json() as { versionId?: string };
    await route.fulfill({ response, json: { ...answer, versionId: "rooms-1080" } });
  });

  await page.goto(`${fakeServerAddress}#/watch/film-rooms`);
  await expect(page.locator("video")).toBeVisible();
  await page.request.post(`${fakeServerAddress}fake/end-playbacks?session=${seed.session}`);

  // The server chose 1080p, so only the 4K version is left to try.
  const alert = page.getByRole("alert");
  await expect(alert).toContainText(anotherLine);
  await expect(chooseAnother(page)).toBeFocused();
  await expectNoSeriousFinding(page);
  await chooseAnother(page).click();
  await expect(page).toHaveURL(/#\/title\/film-rooms$/);
  const other = page.getByRole("menuitemradio", { name: "4K" });
  await expect(other).toBeFocused();
  await page.keyboard.press("Enter");

  // The 4K version refused too leaves none to try, and the versions asked for are the server's and then 4K.
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  await expect(alert).toContainText(noneLine);
  await expect(chooseAnother(page)).toHaveCount(0);
  await expect(tryAgain(page)).toHaveCount(0);
  await expectNoSeriousFinding(page);
  expect(versions).toEqual([undefined, "rooms-1080", "rooms-4k"]);
});

test("on a narrow screen Choose another version opens Version as a sheet, at the version not tried", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await refuseAsTooSlow(page);
  await page.goto(`${fakeServerAddress}#/watch/film-rooms`);
  await expect(chooseAnother(page)).toBeFocused();
  await expect(chooseAnother(page)).toBeInViewport();
  const screen = page.locator(".player__cant-play");
  expect(await screen.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expectNoSeriousFinding(page);

  await chooseAnother(page).click();
  const sheet = page.getByRole("dialog", { name: "Version" });
  await expect(sheet.getByRole("menuitemradio", { name: "1080p", exact: true, checked: false })).toBeFocused();
});

test("at 320 wide both ways forward fit, and the keyboard alone reaches both", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await refuseAsTooSlow(page);
  await page.goto(`${fakeServerAddress}#/watch/film-rooms`);
  const back = page.getByRole("link", { name: roomsBack });
  await expect(chooseAnother(page)).toBeFocused();
  const screen = page.locator(".player__cant-play");
  expect(await screen.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.keyboard.press("Tab");
  await expect(back).toBeFocused();
  await expect(back).toBeInViewport();
  await page.keyboard.press("Shift+Tab");
  await expect(chooseAnother(page)).toBeFocused();
  await expect(chooseAnother(page)).toBeInViewport();
  await expectNoSeriousFinding(page);
});

test("a title's page that couldn't be drawn after Choose another version drops what this play tried", async ({ page }) => {
  await refuseAsTooSlow(page);
  await page.goto(`${fakeServerAddress}#/watch/film-rooms`);
  await expect(chooseAnother(page)).toBeFocused();
  await page.route("**/api/v1/titles/film-rooms", (route) => route.fulfill({ status: 500, json: { service: "jellyscale", reason: "failed", action: "retry" } }));
  await chooseAnother(page).click();
  await expect(tryAgain(page)).toBeVisible();
  await page.unroute("**/api/v1/titles/film-rooms");

  // Any other way back to the title starts a fresh play: Version stays closed, and its next Play tries from the start.
  await page.goto(`${fakeServerAddress}#/films`);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  await expect(page.getByRole("button", { name: /^12 Rooms, Play, Ends at / })).toBeVisible();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  await expect(chooseAnother(page)).toBeFocused();
});

test("a film with no other version says whoever runs the server can add a faster machine, with only the way back", async ({ page }) => {
  await refuseAsTooSlow(page);
  await page.goto(`${fakeServerAddress}#/watch/${quietCoast}`);
  const alert = page.getByRole("alert");
  await expect(page.getByRole("heading", { level: 1, name: heading(untrusted("The Quiet Coast") ?? ""), exact: true })).toBeVisible();
  await expect(alert).toContainText(noneLine);
  const back = page.getByRole("link", { name: `Back to ${untrusted("The Quiet Coast") ?? ""}` });
  await expect(back).toBeFocused();
  await expect(back).toHaveClass(primary);
  await expect(chooseAnother(page)).toHaveCount(0);
  await expect(tryAgain(page)).toHaveCount(0);
  await expectNoSeriousFinding(page);
});

test("an episode is named under its show and place, with Back to the show alone, since it has no other version", async ({ page }) => {
  await refuseAsTooSlow(page);
  await page.goto(`${fakeServerAddress}#/watch/harbour-1-2`);
  const alert = page.getByRole("alert");
  const place = `${untrusted("The Harbour") ?? ""} · Season 1, episode 2`;
  await expect(alert).toContainText(place);
  await expect(page.getByRole("heading", { level: 1, name: heading(untrusted("Low Tide") ?? ""), exact: true })).toBeVisible();
  await expect(alert).toContainText(noneLine);
  const back = page.getByRole("link", { name: `Back to ${untrusted("The Harbour") ?? ""}` });
  await expect(back).toBeFocused();
  await expect(back).toHaveClass(primary);
  await expect(chooseAnother(page)).toHaveCount(0);
  await expect(tryAgain(page)).toHaveCount(0);
  await expectNoSeriousFinding(page);

  // An episode with no name of its own goes by its number.
  await page.goto(`${fakeServerAddress}#/watch/nameless-episode`);
  await expect(page.getByRole("heading", { level: 1, name: heading("Episode 1"), exact: true })).toBeVisible();
});
