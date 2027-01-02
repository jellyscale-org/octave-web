import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request, type Route } from "@playwright/test";
import { fadesEnded, filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, whose profile has kept French as its audio language, on a
// film with English and French sound the server won't send in French.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const watchRooms = `${fakeServerAddress}#/watch/film-rooms`;
const patienceMs = 15_000;

// The approved copy, written out so a change to the app's wording fails here unless the expectation changes too.
const failedLine = "Couldn’t play French 5.1, Opus on this device.";
const playingLine = "Playing English 5.1, AAC.";
const rowNote = "Couldn’t play on this device";

const refusal = (page: Page) => page.getByRole("status").filter({ hasText: failedLine });
const endsSoon = (page: Page) => page.getByRole("status").filter({ hasText: "This may stop soon" });
const tracksButton = (page: Page) => page.getByRole("button", { name: "Subtitles and audio", exact: true });
const french = (page: Page) => page.getByRole("menuitemradio", { name: "French 5.1, Opus", exact: true });

function isPlay(request: Request): boolean {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

async function cookies(page: Page, values: Record<string, string>) {
  await page.context().addCookies(Object.entries(values).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
}

async function signedInKeeping(page: Page, language: string | null): Promise<string> {
  await cookies(page, { "fake-pick": "audio-too-slow", "fake-report-every": "1000", "fake-silence": "60000" });
  const seed = await seedSignIn(page, page.request);
  const saved = await page.request.put(`${fakeServerAddress}api/v1/preferences/languages`, {
    headers: { "jellyscale-page-key": seed.key },
    data: { audioMode: language === null ? "original" : "preferred", preferredAudioLanguage: language, subtitleMode: "off", preferredSubtitleLanguage: null },
  });
  expect(saved.ok()).toBe(true);
  return seed.key;
}

const picks = `${fakeServerAddress}api/v1/titles/film-rooms/track-picks`;
const keptFrench = { audioTrackId: "rooms-fr", subtitleTrackId: null, subtitlesOff: false };

async function keepsFrench(page: Page) {
  const headers = { "jellyscale-page-key": await signedInKeeping(page, null) };
  expect((await page.request.put(picks, { headers, data: keptFrench })).ok()).toBe(true);
  return headers;
}

// The film plays in the kept French, and then this browser fails on it.
async function failsInFrench(page: Page) {
  await keepsFrench(page);
  await page.context().clearCookies({ name: "fake-pick" });
  const answered = page.waitForResponse((response) => isPlay(response.request()));
  await page.goto(watchRooms);
  expect(((await (await answered).json()) as { selectedAudioTrackId?: string }).selectedAudioTrackId).toBe("rooms-fr");
  await playing(page);
  return () => page.locator("video").evaluate((element: HTMLVideoElement) => {
    Object.defineProperty(element, "error", { value: { code: 4 }, configurable: true });
    element.dispatchEvent(new Event("error"));
  });
}

// Every wording the notice shows from now on, however briefly.
async function noticesSeen(page: Page): Promise<() => Promise<string[]>> {
  const seen = await page.evaluateHandle(() => {
    const words: string[] = [];
    new MutationObserver(() => {
      const shown = document.querySelector(".player-notice__panel")?.textContent;
      if (shown && shown !== words.at(-1)) words.push(shown);
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
    return words;
  });
  return () => seen.jsonValue();
}

// Keeps the next Play waiting until the function it gives is called.
async function holdPlay(page: Page, answer: (route: Route) => Promise<void>): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/playbacks", async (route) => {
    await held;
    await answer(route);
  });
  return () => release();
}

async function playing(page: Page) {
  await filmOpened(page);
  const video = page.locator("video");
  if (await video.evaluate((element: HTMLVideoElement) => element.paused)) await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime), { timeout: patienceMs }).toBeGreaterThan(0.5);
}

test("a film that can't start in the profile's saved language says so at the top right for 6 s, taking no focus", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signedInKeeping(page, "fra");
  await page.goto(watchRooms);
  await expect(refusal(page)).toBeVisible({ timeout: 20_000 });
  const cameAt = Date.now();
  // The film has opened first, so none of its time is spent behind the opening.
  await expect(page.locator(".loader")).toHaveCount(0);
  await expect(refusal(page).locator("p")).toHaveText([failedLine, playingLine]);
  await expect(refusal(page)).toHaveAttribute("aria-live", "polite");
  await expect(page.locator(".player-notice button")).toHaveCount(0);
  await expect(page.locator(".player-notice :focus")).toHaveCount(0);
  const panel = await page.locator(".player-notice__panel").boundingBox();
  expect((panel?.x ?? 0) + (panel?.width ?? 0)).toBeGreaterThan(1440 - 48);
  expect(panel?.y ?? 900).toBeLessThan(200);
  await fadesEnded(page);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);

  await expect(refusal(page)).toHaveCount(0, { timeout: patienceMs });
  expect(Date.now() - cameAt).toBeGreaterThan(4_000);
  expect(Date.now() - cameAt).toBeLessThan(8_000);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await showTheBand(page);
  await expect(refusal(page)).toHaveCount(0);
  await tracksButton(page).click();
  await expect(french(page)).toHaveAccessibleDescription(rowNote);
});

test("the sound kept for this film that can't play is told by the notice, isn't said to be in use, and stays kept", async ({ page }) => {
  const headers = await keepsFrench(page);
  await page.goto(watchRooms);
  await expect(refusal(page)).toBeVisible({ timeout: 20_000 });
  await expect(refusal(page).locator("p")).toHaveText([failedLine, playingLine]);

  await showTheBand(page);
  await tracksButton(page).click();
  await expect(french(page)).toHaveAccessibleDescription(rowNote);
  await expect(page.getByText(/^Kept for /)).toHaveCount(0);
  await expect(refusal(page)).toHaveCount(0);
  expect(await (await page.request.get(picks, { headers })).json()).toEqual(keptFrench);
});

test("a sound that fails while the film plays is told once the film has its new sound, whole and in one go", async ({ page }) => {
  const fail = await failsInFrench(page);
  const seen = await noticesSeen(page);
  const answerPlay = await holdPlay(page, (route) => route.continue());
  const again = page.waitForRequest(isPlay);
  await fail();
  await again;
  await page.waitForTimeout(1_000);
  expect(await seen()).toEqual([]);
  const region = page.locator(".player-notice").getByRole("status");
  await expect(region).toHaveAttribute("aria-live", "polite");
  await expect(region).toBeEmpty();
  answerPlay();
  // The server starts the film again in its other version, which has no French: the notice names it all the same.
  const otherLine = "Playing English 5.1, Dolby Digital Plus.";
  await expect(refusal(page).locator("p")).toHaveText([failedLine, otherLine], { timeout: patienceMs });
  await expect(refusal(page)).toHaveCount(0, { timeout: patienceMs });
  expect(await seen()).toEqual([failedLine + otherLine]);
});

test("a sound that failed is still told after a look at How it plays while the film waits for its new sound", async ({ page }) => {
  const fail = await failsInFrench(page);
  const answerPlay = await holdPlay(page, (route) => route.continue());
  const again = page.waitForRequest(isPlay);
  await fail();
  await again;
  await showTheBand(page);
  const how = page.getByRole("button", { name: "How it plays", exact: true });
  await how.click();
  await expect(how).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(how).toHaveAttribute("aria-expanded", "false");
  answerPlay();
  await expect(refusal(page)).toBeVisible({ timeout: patienceMs });
});

test("where the film can't start again after its sound failed, its own screen says so and no notice does", async ({ page }) => {
  const fail = await failsInFrench(page);
  const seen = await noticesSeen(page);
  const answerPlay = await holdPlay(page, (route) => route.fulfill({ status: 500, body: "" }));
  const again = page.waitForRequest(isPlay);
  await fail();
  await again;
  await page.waitForTimeout(1_000);
  answerPlay();
  await expect(page.getByRole("alert")).toBeVisible({ timeout: patienceMs });
  expect(await seen()).toEqual([]);
});

test("at 320 wide the notice about the sound stays inside the window", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await signedInKeeping(page, "fra");
  await page.goto(watchRooms);
  await expect(refusal(page)).toBeVisible({ timeout: 20_000 });
  const panel = await page.locator(".player-notice__panel").boundingBox();
  expect(panel?.x ?? -1).toBeGreaterThanOrEqual(0);
  expect((panel?.x ?? 0) + (panel?.width ?? 0)).toBeLessThanOrEqual(320);
});

test("where the server doesn't say which track plays, the notice names only the one that failed", async ({ page }) => {
  await signedInKeeping(page, "fra");
  // A file with both sounds in it: which one the browser plays isn't known.
  await page.route("**/api/v1/playbacks", async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const answer = (await response.json()) as { audio: { delivery: string }[] };
    await route.fulfill({ response, json: { ...answer, audio: answer.audio.map((track) => ({ ...track, delivery: "in-file" })) } });
  });
  await page.goto(watchRooms);
  await expect(refusal(page)).toBeVisible({ timeout: 20_000 });
  await expect(refusal(page).locator("p")).toHaveText([failedLine]);
});

test("opening Subtitles and audio, where the row says it, ends the notice for good", async ({ page }) => {
  await signedInKeeping(page, "fra");
  await page.goto(watchRooms);
  await expect(refusal(page)).toBeVisible({ timeout: 20_000 });
  await showTheBand(page);
  await tracksButton(page).click();
  await expect(french(page)).toHaveAccessibleDescription(rowNote);
  await expect(refusal(page)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(tracksButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(refusal(page)).toHaveCount(0);
});

test("a sound picked in the menu that fails after the menu has closed is told by the notice, once", async ({ page }) => {
  await signedInKeeping(page, null);
  await page.goto(watchRooms);
  await playing(page);
  const answerPick = await holdPlay(page, (route) => route.continue());
  await showTheBand(page);
  await tracksButton(page).click();
  const asked = page.waitForRequest(isPlay);
  await french(page).click();
  await asked;
  await page.keyboard.press("Escape");
  await expect(tracksButton(page)).toHaveAttribute("aria-expanded", "false");
  answerPick();
  await expect(refusal(page)).toBeVisible();
  await expect(refusal(page).locator("p")).toHaveText([failedLine, playingLine]);

  // Told once: a later look at the menu doesn't bring it back.
  await tracksButton(page).click();
  await page.keyboard.press("Escape");
  await expect(refusal(page)).toHaveCount(0);
});

test("a sound that fails while the menu is open brings no notice after it closes", async ({ page }) => {
  await signedInKeeping(page, null);
  await page.goto(watchRooms);
  await playing(page);
  await showTheBand(page);
  await tracksButton(page).click();
  await french(page).click();
  await expect(french(page)).toHaveAccessibleDescription(rowNote);
  await page.keyboard.press("Escape");
  await expect(tracksButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(refusal(page)).toHaveCount(0);
});

test("the warning that the film may stop takes the place of the notice about the sound, which doesn't come back", async ({ page }) => {
  await signedInKeeping(page, "fra");
  await page.goto(watchRooms);
  await expect(refusal(page)).toBeVisible({ timeout: 20_000 });
  await cookies(page, { "fake-ends-soon": "conversion-stopped" });
  await expect(endsSoon(page)).toBeVisible();
  await expect(refusal(page)).toHaveCount(0);
  await expect(page.locator(".player-notice__panel")).toHaveCount(1);
  await page.context().clearCookies({ name: "fake-ends-soon" });
  await expect(endsSoon(page)).toHaveCount(0);
  await expect(refusal(page)).toHaveCount(0);
});
