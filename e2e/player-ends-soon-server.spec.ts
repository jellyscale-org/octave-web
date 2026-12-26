import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import { untrusted } from "../src/data/untrusted.ts";
import { clock } from "../src/player/time.ts";
import { fadesEnded, filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, which answers a report with the header that forecasts
// a stopped conversion, or refuses it as the conversion stopped, when a test's cookie says so.
test.use({ storageState: emptyBrowser });

const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const host = new URL(fakeServerAddress).host;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const primary = /\bbutton--primary\b/;
const secondary = /\bbutton--secondary\b/;
const patienceMs = 15_000;

// The approved copy, written out so a change to the app's wording fails here unless the expectation changes too.
const noticeTitle = "This may stop soon";
const noticeBody = (subject: string) => `It’s being converted for this device as it plays, and the conversion is slower than ${subject} right now. ${host} may be busy.`;
const stoppedBody = (subject: string) => `It’s converted for this device as it plays, and the conversion fell behind ${subject}. ${host} may be busy, or need a faster machine.`;
const film = untrusted("The Quiet Coast") ?? "";
const show = untrusted("The Harbour") ?? "";

const video = (page: Page) => page.locator("video");
const notice = (page: Page) => page.locator(".player-notice__panel").filter({ hasText: noticeTitle });
// The words where screen readers announce them; the copy beside the bar is only there to read.
const announced = (page: Page) => page.getByRole("status").filter({ hasText: noticeTitle });
const region = (page: Page) => page.locator(".player-notice").getByRole("status");
const close = (page: Page) => page.getByRole("button", { name: "Close notice", exact: true });
const transport = (page: Page) => page.getByRole("button", { name: "Pause", exact: true });
const playFrom = (page: Page) => page.getByRole("button", { name: /^Play from \d/ });

function isPlay(request: Request): boolean {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

function isReport(request: Request): boolean {
  return request.method() === "POST" && /^\/api\/v1\/playbacks\/[^/]+\/reports$/.test(new URL(request.url()).pathname);
}

async function cookie(page: Page, name: string, value: string) {
  await page.context().addCookies([{ name, value, url: fakeServerAddress }]);
}

async function dropCookie(page: Page, name: string) {
  await page.context().clearCookies({ name });
}

// Waits for the reports sent after now, so a change to the fake's answers has landed in what is checked next.
async function afterReports(page: Page, count: number) {
  for (let report = 0; report < count; report += 1) await page.waitForRequest(isReport);
}

async function openFilm(page: Page, address: string) {
  await cookie(page, "fake-report-every", "1000");
  await cookie(page, "fake-silence", "60000");
  await seedSignIn(page, page.request);
  await page.goto(address);
}

// Where the browser will not start a film with sound, the player waits on Play.
async function startPlaying(page: Page) {
  await filmOpened(page);
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState), { timeout: patienceMs }).toBeGreaterThan(0);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.currentTime), { timeout: patienceMs }).toBeGreaterThan(0.5);
}

async function bandHides(page: Page) {
  await expect(page.locator(".player")).toHaveAttribute("data-band", "hidden", { timeout: patienceMs });
}

// The film playing with the bar hidden and the notice just come, on its own.
async function warned(page: Page, address = `${fakeServerAddress}#/watch/${quietCoast}`): Promise<string> {
  await cookie(page, "fake-report-every", "1000");
  await cookie(page, "fake-silence", "60000");
  const { session } = await seedSignIn(page, page.request);
  await page.goto(address);
  await startPlaying(page);
  await bandHides(page);
  await cookie(page, "fake-ends-soon", "conversion-stopped");
  await expect(notice(page)).toBeVisible();
  return session;
}

const paused = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.paused);

async function expectInsideWindow(panel: Locator) {
  const box = await panel.boundingBox();
  const width = await panel.evaluate(() => document.documentElement.clientWidth);
  expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
}

async function expectNoSeriousFinding(page: Page) {
  await fadesEnded(page);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
}

test("a forecast that the conversion may stop shows over the film with the bar shown or hidden, clears, and shows again, never pausing the film", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openFilm(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  await expect(notice(page)).toHaveCount(0);

  await cookie(page, "fake-ends-soon", "conversion-stopped");
  await expect(notice(page)).toContainText(noticeBody("the film"));
  await expect(notice(page).locator("p").first()).toHaveText(noticeTitle);
  // Nothing in it can be pressed or focused.
  await expect(notice(page).locator("button, a, [tabindex]")).toHaveCount(0);
  expect(await video(page).evaluate((element: HTMLVideoElement) => element.paused)).toBe(false);

  // With the bar hidden the notice stays; with it shown it stays too, below the way back.
  await expect(page.locator(".player")).toHaveAttribute("data-band", "hidden", { timeout: patienceMs });
  await expect(notice(page)).toBeVisible();
  await showTheBand(page);
  await expect(notice(page)).toBeVisible();
  const back = await page.getByRole("link", { name: /^Back to / }).boundingBox();
  const panel = await notice(page).boundingBox();
  expect(panel?.y ?? 0).toBeGreaterThanOrEqual((back?.y ?? 0) + (back?.height ?? 0));
  await expectNoSeriousFinding(page);

  // A report without the header clears it, and a later one with the header brings it back.
  await dropCookie(page, "fake-ends-soon");
  await expect(notice(page)).toHaveCount(0);
  await cookie(page, "fake-ends-soon", "conversion-stopped");
  await expect(notice(page)).toContainText(noticeBody("the film"));
  expect(await video(page).evaluate((element: HTMLVideoElement) => element.paused)).toBe(false);
});

test("the notice goes by itself after about 10 s, then comes and goes with the bar, and shows on its own again only once a report has come without the forecast", async ({ page }) => {
  test.setTimeout(90_000);
  await warned(page);
  const cameAt = Date.now();
  await expect(notice(page)).toHaveCount(0, { timeout: patienceMs });
  expect(Date.now() - cameAt).toBeGreaterThan(8_000);
  expect(Date.now() - cameAt).toBeLessThan(12_000);
  // Nothing is left over the film, whatever the reports go on saying.
  await afterReports(page, 2);
  await expect(page.locator(".player")).toHaveAttribute("data-band", "hidden");
  await expect(page.locator(".player-notice__panel")).toHaveCount(0);
  await expect(close(page)).toHaveCount(0);

  await showTheBand(page);
  await expect(notice(page)).toBeVisible();
  // Beside the bar it is there to read, and not announced again; the place for the next announcement waits, empty.
  await expect(announced(page)).toHaveCount(0);
  await expect(region(page)).toHaveAttribute("aria-live", "polite");
  await expect(region(page)).toBeEmpty();
  await bandHides(page);
  await expect(notice(page)).toHaveCount(0);

  await dropCookie(page, "fake-ends-soon");
  await afterReports(page, 2);
  await cookie(page, "fake-ends-soon", "conversion-stopped");
  await expect(notice(page)).toBeVisible();
  await expect(announced(page)).toHaveCount(1);
  await expect(page.locator(".player")).toHaveAttribute("data-band", "hidden");
});

test("Close ends the notice at once, though the pointer has shown the bar, and it comes back the next time the bar does", async ({ page }) => {
  test.setTimeout(60_000);
  await warned(page);
  // It takes no focus by itself.
  await expect(page.locator("body")).toBeFocused();
  const box = await close(page).boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  // It sits on the notice it closes, however wide the window is.
  const panel = await page.locator(".player-notice__panel").boundingBox();
  expect(box?.x ?? 0).toBeGreaterThanOrEqual(panel?.x ?? Infinity);
  expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((panel?.x ?? 0) + (panel?.width ?? 0));
  await close(page).click();
  await expect(page.locator(".player")).toHaveAttribute("data-band", "shown");
  await expect(notice(page)).toHaveCount(0);
  // The press was Close's own: it never reached the picture.
  expect(await paused(page)).toBe(false);
  await afterReports(page, 2);
  await expect(notice(page)).toHaveCount(0);

  await bandHides(page);
  await expect(notice(page)).toHaveCount(0);
  await showTheBand(page);
  await expect(notice(page)).toBeVisible();
  await close(page).click();
  await expect(notice(page)).toHaveCount(0);
});

test("the keyboard reaches Close first, goes on to the controls and back, and closing leaves it on the transport", async ({ page }) => {
  test.setTimeout(60_000);
  await warned(page);
  await page.keyboard.press("Tab");
  await expect(close(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /^Back to / })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(close(page)).toBeFocused();
  // The bar and the notice stay for as long as the keyboard is on Close.
  await page.waitForTimeout(11_000);
  await expect(close(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(notice(page)).toHaveCount(0);
  await expect(transport(page)).toBeFocused();
  expect(await paused(page)).toBe(false);
});

test("a notice that clears or gives way to the stop with the keyboard on Close never loses the keyboard", async ({ page }) => {
  test.setTimeout(60_000);
  await warned(page);
  await page.keyboard.press("Tab");
  await expect(close(page)).toBeFocused();
  await dropCookie(page, "fake-ends-soon");
  await expect(notice(page)).toHaveCount(0);
  await expect(transport(page)).toBeFocused();

  await cookie(page, "fake-ends-soon", "conversion-stopped");
  await expect(notice(page)).toBeVisible();
  await close(page).focus();
  await cookie(page, "fake-report-refusal", "conversion-stopped");
  await expect(playFrom(page)).toBeFocused();
  await expect(close(page)).toHaveCount(0);
});

test("a film that plays again by itself while the notice shows is not warned about on its own a second time", async ({ page }) => {
  test.setTimeout(60_000);
  const session = await warned(page);
  const again = page.waitForRequest(isPlay);
  await page.request.post(`${fakeServerAddress}fake/end-playbacks?session=${session}`);
  await again;
  await expect(notice(page)).toHaveCount(0);
  await afterReports(page, 3);
  await bandHides(page);
  await expect(notice(page)).toHaveCount(0);
  await showTheBand(page);
  await expect(notice(page)).toBeVisible();
});

test("the notice stays, with the bar, for as long as the pointer rests on Close", async ({ page }) => {
  test.setTimeout(60_000);
  await warned(page);
  await close(page).hover();
  await page.waitForTimeout(12_000);
  await expect(close(page)).toBeVisible();
  await expect(page.locator(".player")).toHaveAttribute("data-band", "shown");
  await page.mouse.move(400, 300);
  await bandHides(page);
  await expect(notice(page)).toHaveCount(0);
});

test("on a short screen the name of Close shows clear of the top band", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await warned(page);
  await close(page).hover();
  const name = close(page).getByText("Close notice", { exact: true });
  await expect(name).toBeVisible();
  const band = await page.locator(".player-top").boundingBox();
  expect((await name.boundingBox())?.y ?? 0).toBeGreaterThanOrEqual((band?.y ?? 0) + (band?.height ?? 0));
});

test("an open menu takes the notice away, so a press on Close's place only closes the menu, and the notice comes back", async ({ page }) => {
  await warned(page);
  await showTheBand(page);
  const box = await close(page).boundingBox();
  const tracks = page.getByRole("button", { name: "Subtitles and audio", exact: true });
  await tracks.click();
  await expect(tracks).toHaveAttribute("aria-expanded", "true");
  await expect(notice(page)).toHaveCount(0);
  await expect(close(page)).toHaveCount(0);
  await page.mouse.click((box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2);
  await expect(tracks).toHaveAttribute("aria-expanded", "false");
  await expect(notice(page)).toBeVisible();
});

test("on a phone the menu's sheet takes the notice away, and closing the sheet gives it back with its Close", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await warned(page);
  await showTheBand(page);
  await page.getByRole("button", { name: "Subtitles and audio", exact: true }).click();
  const sheet = page.locator("[aria-modal=true]");
  await expect(sheet).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await expect(close(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(notice(page)).toBeVisible();
  await expect(announced(page)).toHaveCount(0);
  await close(page).click();
  await expect(notice(page)).toHaveCount(0);
});

test("on a short screen the notice hides until an open menu closes and then lasts only as long as the bar", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await warned(page);
  await showTheBand(page);
  const tracks = page.getByRole("button", { name: "Subtitles and audio", exact: true });
  await tracks.click();
  await expect(tracks).toHaveAttribute("aria-expanded", "true");
  await expect(notice(page)).toHaveCount(0);
  await expect(close(page)).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(tracks).toHaveAttribute("aria-expanded", "false");
  await expect(notice(page)).toBeVisible();
  // It was announced as it came, and isn't again.
  await expect(announced(page)).toHaveCount(0);
  // The pointer that pressed the button leaves, and so does the keyboard, which holds the bar where Escape hands it
  // back with a ring.
  await page.mouse.move(1, 1);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await bandHides(page);
  await expect(notice(page)).toHaveCount(0);
});

test("on a short screen a forecast that comes while a menu is open is told once the menu closes", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await openFilm(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  await showTheBand(page);
  const tracks = page.getByRole("button", { name: "Subtitles and audio", exact: true });
  await tracks.click();
  await expect(tracks).toHaveAttribute("aria-expanded", "true");
  await cookie(page, "fake-ends-soon", "conversion-stopped");
  await afterReports(page, 3);
  await expect(notice(page)).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(notice(page)).toBeVisible();
  await expect(announced(page)).toHaveCount(1);
});

test("a header with a value the app does not know or cannot read shows nothing", async ({ page }) => {
  await openFilm(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  for (const value of ["made-up-reason", "Conversion-Stopped", encodeURIComponent("conversion-stopped, conversion-stopped")]) {
    await cookie(page, "fake-ends-soon", value);
    await afterReports(page, 3);
    await expect(notice(page)).toHaveCount(0);
  }
});

test("at 320 wide the notice fits beside the way back", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await openFilm(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  await cookie(page, "fake-ends-soon", "conversion-stopped");
  await expect(notice(page)).toContainText(noticeBody("the film"));
  const panel = notice(page);
  await expectInsideWindow(panel);
  await expectInsideWindow(close(page));
  // The words keep clear of Close.
  const words = await page.locator(".player-notice__title").boundingBox();
  const button = await close(page).boundingBox();
  expect((words?.x ?? 0) + (words?.width ?? 0)).toBeLessThanOrEqual(button?.x ?? 0);
  // An address with no place to break the line still stays inside the window.
  await page.locator(".player-notice__body").evaluate((element) => {
    element.textContent = `jellyscale.${"a".repeat(80)}.example:8096 may be busy.`;
  });
  await expectInsideWindow(panel);
  await showTheBand(page);
  await expect(page.getByRole("link", { name: /^Back to / })).toBeInViewport();
  await expectNoSeriousFinding(page);
});

test("on a short, narrow screen the notice sits below the top band, which wraps", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await openFilm(page, `${fakeServerAddress}#/watch/harbour-1-2`);
  await startPlaying(page);
  await cookie(page, "fake-ends-soon", "conversion-stopped");
  await expect(notice(page)).toContainText(noticeBody("the episode"));
  await showTheBand(page);
  const top = await page.locator(".player-top").boundingBox();
  const panel = await notice(page).boundingBox();
  expect(panel?.y ?? 0).toBeGreaterThanOrEqual((top?.y ?? 0) + (top?.height ?? 0));
});

test("a conversion that stopped says so with Play from the place, and Play from starts there", async ({ page }) => {
  await openFilm(page, `${fakeServerAddress}#/watch/${quietCoast}`);
  await startPlaying(page);
  await cookie(page, "fake-ends-soon", "conversion-stopped");
  await expect(notice(page)).toBeVisible();

  await cookie(page, "fake-report-refusal", "conversion-stopped");
  const alert = page.getByRole("alert");
  await expect(page.getByRole("heading", { level: 1, name: `${film} stopped`, exact: true })).toBeVisible();
  await expect(alert).toContainText(stoppedBody("the film"));
  await expect(alert).not.toContainText(/server/i);
  await expect(notice(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /lower quality/i })).toHaveCount(0);
  await expect(playFrom(page)).toBeFocused();
  await expect(playFrom(page)).toHaveClass(primary);
  await expect(page.getByRole("link", { name: `Back to ${film}` })).toHaveClass(secondary);
  await expectNoSeriousFinding(page);

  // The place on the button is where the next Play starts.
  const place = ((await playFrom(page).textContent()) ?? "").replace("Play from ", "");
  await dropCookie(page, "fake-report-refusal");
  await dropCookie(page, "fake-ends-soon");
  const asked = page.waitForRequest(isPlay);
  await page.keyboard.press("Enter");
  const startMs = ((await asked).postDataJSON() as { startMs?: number }).startMs;
  expect(startMs).toBeGreaterThan(0);
  expect(clock((startMs ?? 0) / 1000)).toBe(place);
  await startPlaying(page);
  await expect(notice(page)).toHaveCount(0);
});

test("a stopped conversion on an episode names it under its show, with Back to the show", async ({ page }) => {
  await openFilm(page, `${fakeServerAddress}#/watch/harbour-1-2`);
  await startPlaying(page);
  await cookie(page, "fake-ends-soon", "conversion-stopped");
  await expect(notice(page)).toContainText(noticeBody("the episode"));
  await cookie(page, "fake-report-refusal", "conversion-stopped");
  const alert = page.getByRole("alert");
  await expect(page.getByRole("heading", { level: 1, name: `${untrusted("Low Tide") ?? ""} stopped`, exact: true })).toBeVisible();
  await expect(alert).toContainText(`${show} · Season 1, episode 2`);
  await expect(alert).toContainText(stoppedBody("the episode"));
  await expect(playFrom(page)).toBeFocused();
  await expect(page.getByRole("link", { name: `Back to ${show}` })).toHaveClass(secondary);
  await expect(page.getByRole("button", { name: /lower quality/i })).toHaveCount(0);
  await expectNoSeriousFinding(page);
});

test("a stopped conversion on a title whose name can't be read names its kind, and goes back by the plain words", async ({ page }) => {
  await openFilm(page, `${fakeServerAddress}#/watch/film-nameless`);
  await startPlaying(page);
  await cookie(page, "fake-report-refusal", "conversion-stopped");
  await expect(page.getByRole("heading", { level: 1, name: "This film stopped", exact: true })).toBeVisible();
  await expect(playFrom(page)).toBeFocused();
  await expect(page.getByRole("link", { name: "Back", exact: true })).toHaveClass(secondary);
  await expect(page.getByRole("link", { name: /details/i })).toHaveCount(0);
  await expectNoSeriousFinding(page);
});

test("a stopped episode with no name of its own goes by its number, and with no readable show goes back to the show", async ({ page }) => {
  await openFilm(page, `${fakeServerAddress}#/watch/nameless-episode`);
  await startPlaying(page);
  await cookie(page, "fake-report-refusal", "conversion-stopped");
  await expect(page.getByRole("heading", { level: 1, name: "Episode 1 stopped", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to the show", exact: true })).toHaveClass(secondary);
});
