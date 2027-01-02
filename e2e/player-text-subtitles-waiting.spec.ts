import { expect, test, type Page, type Route } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, whose 12 Rooms is 30 s long and whose picked subtitle is
// WebVTT at its own link, with a cue for each four seconds or so. The server holds a request for text it is still
// reading for a few seconds before it says so, which is played here on the way to the fake.
test.use({ storageState: emptyBrowser });

const watchRooms = `${fakeServerAddress}#/watch/film-rooms`;
const english = "English";
const deaf = "English · Deaf & hard of hearing";
const forced = "French · Signs & foreign";
const webvtt = "**/subtitles/selected.vtt";
const stillReading = { status: 503, headers: { "Retry-After": "1" }, json: { service: "jellyscale", reason: "unavailable", action: "retry" } };

const loading = new RegExp(words["player.loading"]());
const slow = `${words["player.slowSubtitles.title"]({ track: english })}${words["player.slowSubtitles.body"]()}`;
const lost = `${words["player.lostSubtitles.title"]({ track: english })}${words["player.lostSubtitles.body"]()}`;
const notice = (page: Page) => page.locator(".player-notice").getByRole("status");
const video = (page: Page) => page.locator("video");
const row = (page: Page, name: string) =>
  page.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name, exact: true });
const off = (page: Page) => row(page, words["tracks.off"]());
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const shownCue = (page: Page) =>
  video(page).evaluate((element: HTMLVideoElement) => {
    const cue = [...element.textTracks].find((track) => track.mode === "showing")?.activeCues?.[0];
    return cue instanceof VTTCue ? cue.text : "";
  });

async function cookie(page: Page, name: string, value: string) {
  await page.context().addCookies([{ name, value, url: fakeServerAddress }]);
}

async function watch(page: Page) {
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await filmOpened(page);
}

async function openTracks(page: Page) {
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
}

async function pick(page: Page, name: string) {
  await openTracks(page);
  await row(page, name).click();
}

// The server answers every Play as though it chose this subtitle itself; the app sent no pick of it.
const chosenByTheServer = (page: Page, subtitleTrackId: string) =>
  page.route("**/api/v1/playbacks", (route) =>
    route.continue({ postData: { ...(route.request().postDataJSON() as object), subtitleTrackId } }));

// Each request for the WebVTT is held, then answered that it is still being read, until the test lets it through.
async function holdReading(page: Page, heldMs: number) {
  let reading = true;
  await page.route(webvtt, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, heldMs));
    // The player may have stopped waiting for this one.
    await (reading ? route.fulfill(stillReading) : route.continue()).catch(() => undefined);
  });
  return () => {
    reading = false;
  };
}

// The first link asked for never answers until the test says so; any later link answers at once.
async function holdFirstLink(page: Page) {
  let first: string | undefined;
  const held: Route[] = [];
  await page.route(webvtt, async (route) => {
    first ??= route.request().url();
    if (route.request().url() === first) return void held.push(route);
    await route.continue();
  });
  return async () => {
    for (const route of held) await route.continue().catch(() => undefined);
  };
}

// A choice of subtitles plays the film anew, from the place Play is asked for: a move made before that film plays is
// lost.
async function playsAnew(page: Page, choose: () => Promise<void>) {
  const before = await video(page).evaluate((element: HTMLVideoElement) => element.src);
  await choose();
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement, old) => element.src !== old && !element.paused, before)).toBe(true);
}

async function seekPaused(page: Page, seconds: number) {
  await video(page).evaluate((element: HTMLVideoElement, to) => {
    element.pause();
    element.currentTime = to;
  }, seconds);
}

for (const film of ["film", "converted"]) {
  for (const how of ["picked", "turned on by itself"]) {
    test(`text subtitles ${how} on the ${film} film read as loading while the server reads them, then show at the film's own time`, async ({ page }) => {
      test.setTimeout(60_000);
      await cookie(page, "fake-film", film);
      const read = await holdReading(page, 3_000);
      if (how === "picked") {
        await watch(page);
        await pick(page, english);
      } else {
        await chosenByTheServer(page, "rooms-en-sub");
        await watch(page);
        await openTracks(page);
      }
      await expect(row(page, english)).toHaveAttribute("aria-checked", "true");
      await expect(row(page, english)).toHaveAccessibleDescription(loading);
      await page.keyboard.press("Escape");
      const before = await currentTime(page);
      await expect.poll(() => currentTime(page)).toBeGreaterThan(before + 0.5);
      await expect(notice(page)).toHaveText(slow, { timeout: 15_000 });

      // The film is moved on while they are still being read.
      await seekPaused(page, 11);
      read();
      await expect.poll(() => shownCue(page), { timeout: 10_000 }).toBe("Chosen subtitle three");
      await seekPaused(page, 3);
      await expect.poll(() => shownCue(page)).toBe("Chosen subtitle one");
      await openTracks(page);
      await expect(row(page, english)).toHaveAttribute("aria-checked", "true");
      await expect(row(page, english)).not.toHaveAccessibleDescription(loading);
    });
  }
}

test("signs and foreign speech that shows by itself says nothing while it is read", async ({ page }) => {
  test.setTimeout(60_000);
  await holdReading(page, 3_000);
  await chosenByTheServer(page, "rooms-forced");
  await watch(page);
  await openTracks(page);
  await expect(row(page, forced)).toHaveAttribute("aria-checked", "true");
  await expect(row(page, forced)).toHaveAccessibleDescription(loading);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(12_000);
  await expect(notice(page)).toHaveText("");
});

test("subtitles the server is still reading after a minute are given up, and the film plays on with them off", async ({ page }) => {
  test.setTimeout(120_000);
  await holdReading(page, 7_000);
  await watch(page);
  await playsAnew(page, () => pick(page, english));
  await page.keyboard.press("Escape");
  await seekPaused(page, 1);
  const picked = Date.now();

  await expect(notice(page)).toHaveText(lost, { timeout: 80_000 });
  expect(Date.now() - picked).toBeGreaterThan(50_000);
  await openTracks(page);
  await expect(off(page)).toHaveAttribute("aria-checked", "true");
  await expect(row(page, english)).toHaveAccessibleDescription(words["tracks.subtitlesNotLoaded"]());
  await expect(row(page, english)).not.toHaveAttribute("aria-disabled", "true");
});

test("subtitles the server can't deliver are given up at once, and can't be chosen again", async ({ page }) => {
  await page.route(webvtt, (route) =>
    route.fulfill({ status: 422, json: { service: "jellyscale", reason: "track-unavailable", action: "choose-another" } }));
  await watch(page);
  await pick(page, english);
  await page.keyboard.press("Escape");
  await expect(notice(page)).toHaveText(lost);
  await openTracks(page);
  await expect(off(page)).toHaveAttribute("aria-checked", "true");
  await expect(row(page, english)).toHaveAttribute("aria-disabled", "true");
  await expect(row(page, english)).toHaveAccessibleDescription(new RegExp(words["tracks.unavailable"]()));
});

test("a server unavailable without saying when to ask again is given ten seconds", async ({ page }) => {
  await page.route(webvtt, (route) => route.fulfill({ status: 503, json: {} }));
  await watch(page);
  await pick(page, english);
  await expect(row(page, english)).toHaveAccessibleDescription(loading);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(4_000);
  await expect(notice(page)).toHaveText("");
  await expect(notice(page)).toHaveText(lost, { timeout: 12_000 });
  await openTracks(page);
  await expect(off(page)).toHaveAttribute("aria-checked", "true");
  await expect(row(page, english)).not.toHaveAttribute("aria-disabled", "true");
});

test("turning subtitles off while they are read ends the asking, and nothing comes of it", async ({ page }) => {
  const read = await holdReading(page, 1_000);
  let asked = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/subtitles/selected.vtt")) asked += 1;
  });
  await watch(page);
  await pick(page, english);
  await expect(row(page, english)).toHaveAccessibleDescription(loading);

  await off(page).click();
  await expect(off(page)).toHaveAttribute("aria-checked", "true");
  await expect(row(page, english)).not.toHaveAccessibleDescription(loading);
  const before = asked;
  read();
  await page.waitForTimeout(4_000);
  expect(asked).toBe(before);
  // A place where a subtitle that had arrived after all would show a cue.
  await seekPaused(page, 3);
  await page.waitForTimeout(500);
  expect(await shownCue(page)).toBe("");
  await expect(off(page)).toHaveAttribute("aria-checked", "true");
});

test("another subtitle picked while one is read shows at once, and the late one changes nothing", async ({ page }) => {
  const answerFirst = await holdFirstLink(page);
  await watch(page);
  await pick(page, english);
  await expect(row(page, english)).toHaveAccessibleDescription(loading);

  await playsAnew(page, () => row(page, deaf).click());
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");
  await expect(row(page, deaf)).not.toHaveAccessibleDescription(loading);
  await seekPaused(page, 3);
  await expect.poll(() => shownCue(page), { timeout: 10_000 }).toBe("Chosen subtitle one");

  await answerFirst();
  await page.waitForTimeout(1_000);
  await expect(row(page, deaf)).toHaveAttribute("aria-checked", "true");
  await expect(row(page, english)).toHaveAttribute("aria-checked", "false");
  await expect(row(page, english)).not.toHaveAccessibleDescription(loading);
  await expect(notice(page)).toHaveText("");
});

test("a stream's own subtitle chosen while the title's is read shows at once", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  await cookie(page, "fake-subs", "default");
  await holdFirstLink(page);
  await watch(page);
  await pick(page, english);
  await expect(row(page, english)).toHaveAccessibleDescription(loading);
  // Until its Play lands, Italian is still the one showing, and choosing it is no new choice.
  await expect(row(page, english)).toHaveAttribute("aria-checked", "true");

  await row(page, "Italian").click();
  await expect(row(page, "Italian")).toHaveAttribute("aria-checked", "true");
  await expect(row(page, english)).toHaveAttribute("aria-checked", "false");
  await expect(row(page, english)).not.toHaveAccessibleDescription(loading);
});

for (const when of ["before", "after"]) {
  test(`subtitles that fail ${when} the stream is read leave Off checked, not the stream's own default`, async ({ page }) => {
    await cookie(page, "fake-film", "converted");
    await cookie(page, "fake-subs", "default");
    await chosenByTheServer(page, "rooms-en-sub");
    let fail = () => {};
    const failing = new Promise<void>((resolve) => (fail = resolve));
    await page.route(webvtt, async (route) => {
      if (when === "after") await failing;
      await route.fulfill({ status: 422, json: { service: "jellyscale", reason: "track-unavailable", action: "choose-another" } });
    });
    // Before: the manifest comes only once the failure has been told.
    await page.route("**/main.m3u8", async (route) => {
      if (when === "before") await failing;
      await route.continue();
    });
    const answered = page.waitForResponse(webvtt);
    await seedSignIn(page, page.request);
    await page.goto(watchRooms);
    if (when === "before") {
      await answered;
      await page.waitForTimeout(1_000);
      fail();
    }
    await filmOpened(page);
    fail();
    await answered;

    await openTracks(page);
    await expect(row(page, english)).toHaveAttribute("aria-disabled", "true");
    await expect(row(page, "Italian")).toBeVisible();
    await expect(off(page)).toHaveAttribute("aria-checked", "true");
    await expect(row(page, "Italian")).toHaveAttribute("aria-checked", "false");
    expect(await shownCue(page)).toBe("");
  });
}

test("subtitles turned off stay off when the next Play's server chooses one still being read", async ({ page }) => {
  await holdReading(page, 1_000);
  await watch(page);
  await openTracks(page);
  await off(page).click();
  await chosenByTheServer(page, "rooms-forced");
  const answered = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/v1/playbacks"));
  const french = page.getByRole("group", { name: words["heading.audio"]() }).getByRole("menuitemradio", { name: /^French/ });
  await french.click();
  await answered;
  await expect(french).toHaveAttribute("aria-checked", "true");
  await page.waitForTimeout(3_000);
  await expect(off(page)).toHaveAttribute("aria-checked", "true");
  await expect(row(page, forced)).toHaveAttribute("aria-checked", "false");
  await expect(row(page, forced)).not.toHaveAccessibleDescription(loading);
});
