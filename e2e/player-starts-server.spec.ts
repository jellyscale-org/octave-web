import { expect, test, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { button, controls, cookie, currentTime, expectBarSaysResumed, expectOpenedInFull, forgetStarts, french, holdFilm, isPaused, openAudio, opened, resumedLine, rooms, signInWithPlace, starts, streamStartSeconds, video, watch, watchStarts } from "./filmStarts.ts";
import { showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// Every start of a film opens through the O, wherever in the film it starts; what only starts another playback of a
// film already open does not.
test.use({ storageState: emptyBrowser });

// The Harbour's first episode, which harbour-1-2 follows.
const firstEpisode = "9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12";

const isPlay = (request: Request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";

test("Play on a title page opens onto 0:00 with no bar", async ({ page }) => {
  await seedSignIn(page, page.request);
  await watchStarts(page);
  await page.goto(`${fakeServerAddress}#/title/${rooms}`);
  await page.getByRole("button", { name: /^12 Rooms, Play/ }).click();

  await expectOpenedInFull(page, 0);
  await expect(controls(page)).toBeHidden();
  await expect(resumedLine(page)).toHaveCount(0);
});

for (const [kind, film, inStream] of [["file", undefined, 0], ["stream", "converted", streamStartSeconds]] as const) {
  test(`a ${kind} resumed partway opens onto its place, then the bar says where it resumed until the bar hides`, async ({ page }) => {
    test.setTimeout(45_000);
    if (film) await cookie(page, "fake-film", film);
    await signInWithPlace(page, rooms, 7);
    await page.goto(`${fakeServerAddress}#/title/${rooms}`);
    await page.getByRole("button", { name: /^12 Rooms, Play/ }).click();

    await expectOpenedInFull(page, 7 - inStream);
    await expectBarSaysResumed(page, "0:07");
    expect(await isPaused(page)).toBe(false);

    // It hides by itself, and the bar the viewer brings back next has no such line.
    await expect(controls(page)).toBeHidden({ timeout: 10_000 });
    await showTheBand(page);
    await expect(resumedLine(page)).toHaveCount(0);
  });

  // Close to the first piece's own start, where a stream could show its first frame before it goes to the place.
  test(`a ${kind} resumed a moment in never shows a frame from before its place, with reduced motion too`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    if (film) await cookie(page, "fake-film", film);
    await signInWithPlace(page, rooms, 3.5);
    await watch(page, rooms);

    await opened(page);
    const { steps, seen } = await starts(page);
    expect(steps.map((each) => each.step).slice(-3)).toEqual(["waiting", "crossfade", undefined]);
    expect(Math.min(...seen)).toBeGreaterThan(3.5 - inStream - 0.1);
    await expectBarSaysResumed(page, "0:03");
  });
}

test("Resume on Home and a Continue watching card both open onto the server's place", async ({ page }) => {
  await cookie(page, "fake-continue", "yes");
  await signInWithPlace(page, rooms, 7);
  await page.goto(fakeServerAddress);
  await page.getByRole("region", { name: "The Harbour" }).getByRole("button", { name: /^Resume/ }).click();
  await expectOpenedInFull(page, 12);
  await expectBarSaysResumed(page, "0:12");

  await page.goBack();
  await forgetStarts(page);
  await page.getByRole("region", { name: "Continue watching" }).getByRole("link", { name: /^Resume 12 Rooms/ }).click();
  await expectOpenedInFull(page, 7);
  await expectBarSaysResumed(page, "0:07");
});

test("the next episode opens in full, onto its place where it was left partway", async ({ page }) => {
  await signInWithPlace(page, "harbour-1-2", 5);
  await watch(page, firstEpisode);
  await expectOpenedInFull(page, 0);
  await forgetStarts(page);

  await page.keyboard.press("Shift+N");
  await expect(page).toHaveURL(/harbour-1-2$/);
  await expectOpenedInFull(page, 5);
  await expectBarSaysResumed(page, "0:05");
});

test("Try again after Can't play opens in full onto the place", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  await cookie(page, "fake-play", "failed");
  await watch(page, rooms);
  await expect(page.getByRole("alert")).toBeVisible();
  await page.context().clearCookies({ name: "fake-play" });

  await button(page, words["action.tryAgain"]()).click();
  await expectOpenedInFull(page, 7);
  await expectBarSaysResumed(page, "0:07");
});

test("Play from the place on a stopped conversion opens in full onto that place", async ({ page }) => {
  test.setTimeout(45_000);
  await cookie(page, "fake-film", "converted");
  await cookie(page, "fake-report-every", "1000");
  await signInWithPlace(page, rooms, 7);
  await watch(page, rooms);
  await expectOpenedInFull(page, 7 - streamStartSeconds);
  await cookie(page, "fake-report-refusal", "conversion-stopped");
  const playFrom = page.getByRole("button", { name: /^Play from / });
  await expect(playFrom).toBeVisible();
  await page.context().clearCookies({ name: "fake-report-refusal" });
  const place = (await playFrom.textContent())?.match(/\d+:\d+/)?.[0] ?? "";
  await forgetStarts(page);

  const asked = page.waitForRequest(isPlay);
  await playFrom.click();
  const { startMs = 0 } = (await asked).postDataJSON() as { startMs?: number };
  await expectOpenedInFull(page, startMs / 1000 - streamStartSeconds);
  await expectBarSaysResumed(page, place);
});

test("another sound mid-film only fades the lights out, saying nothing of resuming", async ({ page }) => {
  await signInWithPlace(page, rooms, 0);
  await watch(page, rooms);
  await expectOpenedInFull(page, 0);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1.5);
  await openAudio(page);
  await forgetStarts(page);

  await french(page).click();
  await opened(page);
  expect((await starts(page)).steps.map((each) => each.step)).toEqual(["waiting", "fade", undefined]);
  await expect(resumedLine(page)).toHaveCount(0);
  await expect.poll(() => isPaused(page)).toBe(false);
});

test("a seek opens nothing", async ({ page }) => {
  await signInWithPlace(page, rooms, 0);
  await watch(page, rooms);
  await expectOpenedInFull(page, 0);
  await forgetStarts(page);

  await page.keyboard.press("ArrowRight");
  await expect.poll(() => currentTime(page)).toBeGreaterThan(9);
  expect((await starts(page)).steps).toEqual([]);
  await expect(resumedLine(page)).toHaveCount(0);
});

test("a film that comes back paused only fades the lights out, its bar with Play and no word of resuming", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  await watch(page, rooms);
  await expectOpenedInFull(page, 7);
  await expectBarSaysResumed(page, "0:07");

  // The page is left and brought back from the back-forward cache.
  await forgetStarts(page);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await opened(page);
  expect((await starts(page)).steps.map((each) => each.step).slice(-3)).toEqual(["waiting", "fade", undefined]);
  await expect(button(page, words["action.play"]())).toBeVisible();
  expect(await isPaused(page)).toBe(true);
  await expect(resumedLine(page)).toHaveCount(0);
});

// The server gives a place past the film's end as its end, where playing would take a stream back to its beginning.
test("a stream resumed at its very end never goes back to its beginning", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  await cookie(page, "fake-continue", "yes");
  await seedSignIn(page, page.request);
  await watchStarts(page);
  await watch(page, rooms);
  await opened(page);
  // Chrome keeps the last frame, with Play; Firefox says the film ended, which closes the player to the film's page.
  const closed = page.getByRole("button", { name: /^12 Rooms, Play/ });
  await expect(button(page, words["action.play"]()).or(closed)).toBeVisible();
  expect(Math.min(...(await starts(page)).seen)).toBeGreaterThan(27);
});

test("an episode resumed near its end opens before it offers the next one", async ({ page }) => {
  await signInWithPlace(page, firstEpisode, 25);
  await watch(page, firstEpisode);
  const offer = page.getByRole("group", { name: words["action.nextEpisode"]() });
  await expect(page.locator(".player[data-opening=rose]")).toBeVisible({ timeout: 20_000 });
  await expect(offer).toHaveCount(0);
  await expect(controls(page)).toBeHidden();
  await expectOpenedInFull(page, 25);
  await expect(offer).toBeVisible();
});

test("until its length is known the timeline has no place and no fill, and claims no length", async ({ page }) => {
  await cookie(page, "fake-length", "0");
  await signInWithPlace(page, rooms, 0);
  const release = await holdFilm(page);
  await watch(page, rooms);
  await expect(video(page)).toBeAttached();
  await showTheBand(page);
  const marks = page.locator(".timeline__fill, .timeline__knob");
  await expect(page.locator(".timeline__track")).toBeVisible();
  await expect(marks).toHaveCount(0);
  const timeLeft = page.locator(".timeline__remaining");
  const slider = page.locator(".timeline__slider");
  await expect(timeLeft).toBeHidden();
  await expect(slider).toHaveAttribute("aria-valuetext", "0 seconds");

  release();
  await expect(marks).toHaveCount(2, { timeout: 20_000 });
  await expect(timeLeft).toBeVisible();
  await expect(slider).toHaveAttribute("aria-valuetext", /^\d+ seconds? of 30 seconds$/);
});
