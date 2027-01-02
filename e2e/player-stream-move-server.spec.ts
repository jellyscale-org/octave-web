import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { watchPolicy } from "./violations.ts";
import { filmOpened, showTheBand } from "./ready.ts";

// A converted stream the local fake of jellyscale moves: `fake-move-after=N` retires p once it has served N two-second
// segments, answering 409 as the contract says, and main.m3u8 then names p1, the same film at half the size.
// The stream starts 2 s into the film, so what the player reports is never under that.
test.use({ storageState: emptyBrowser });

const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const rooms = "film-rooms";
const movedWidth = 160;

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const videoWidth = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.videoWidth);

// Every request the page sends from here on whose path ends as asked.
function sent(page: Page, ending: string): Request[] {
  const requests: Request[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith(ending)) requests.push(request);
  });
  return requests;
}

async function playConverted(page: Page, steer: Record<string, string>, film = quietCoast) {
  const cookies = { "fake-film": "converted", ...steer };
  await page.context().addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/${film}`);
  await filmOpened(page);
  // Where the browser will not start a film with sound, the player waits on Play.
  const play = page.getByRole("button", { name: words["action.play"](), exact: true });
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await play.click();
}

const shownCue = (page: Page) =>
  video(page).evaluate((element: HTMLVideoElement) => {
    const showing = [...element.textTracks].find((track) => track.mode === "showing");
    const cue = showing?.activeCues?.[0];
    return cue instanceof VTTCue ? cue.text : "";
  });
const subtitleRow = (page: Page, name: string) =>
  page.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name, exact: true });

async function openTracks(page: Page) {
  await showTheBand(page);
  if (await page.getByRole("menu", { name: words["heading.subtitlesAndAudio"]() }).isVisible()) return;
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
}

// Holds the film at a place, to read what shows there.
async function cueAt(page: Page, seconds: number) {
  await video(page).evaluate((element: HTMLVideoElement, place) => {
    element.pause();
    element.currentTime = place;
  }, seconds);
  return () => shownCue(page);
}

// Counts how often the element drops what it holds, which a move must never make it do.
async function watchEmptied(page: Page) {
  await video(page).evaluate((element: HTMLVideoElement) => {
    element.addEventListener("emptied", () => element.setAttribute("data-emptied", "true"));
  });
  return () => video(page).getAttribute("data-emptied");
}

const bufferedFrom = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.buffered.start(0));

// Keeps the server's move waiting until let go: with `fake-move-after=3` it moves on being asked for p's fourth
// segment, so that one and those after it are kept from it.
async function holdMove(page: Page) {
  let letGo = () => undefined as void;
  const held = new Promise<void>((resolve) => { letGo = resolve; });
  await page.route(/\/p\/([3-9]|\d{2,})\.mp4$/, async (route) => {
    await held;
    await route.continue();
  });
  return letGo;
}

// p is gone after three segments. A Play asked mid-film can get further on them than one from the start, so the
// picture's size says which stream shows, not the time alone.
async function expectPlayingOnTheNewStream(page: Page) {
  await expect.poll(() => currentTime(page), { timeout: 20_000 }).toBeGreaterThan(8);
  await expect.poll(() => videoWidth(page), { timeout: 20_000 }).toBe(movedWidth);
  await expect(page.getByRole("alert")).toHaveCount(0);
}

test("a film the server moves to another stream carries on from the same place, with no error", async ({ page }) => {
  const violations = await watchPolicy(page);
  const plays = sent(page, "/api/v1/playbacks");
  const playlists = sent(page, "/main.m3u8");
  await playConverted(page, { "fake-move-after": "3", "fake-move-wait": "3000" });
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0.5);
  expect(playlists).toHaveLength(1);
  const emptied = await watchEmptied(page);
  const from = await bufferedFrom(page);

  await expectPlayingOnTheNewStream(page);
  expect(await emptied()).toBeNull();
  expect(await bufferedFrom(page)).toBeCloseTo(from, 1);
  expect(plays).toHaveLength(1);
  expect(playlists).toHaveLength(2);
  expect(await violations()).toEqual([]);
});

test("a film that moves before any of it has come starts on the new stream", async ({ page }) => {
  const playlists = sent(page, "/main.m3u8");
  await playConverted(page, { "fake-move-after": "0" });

  await expectPlayingOnTheNewStream(page);
  expect(playlists).toHaveLength(2);
});

// A film sent as picture and sound apart moves to one stream of both. The server refuses the part that meets the move
// first, and the other only after it.
for (const [part, steer, refusedFirst] of [
  ["sound", { "fake-move-on": "sound" }, /\/a0\/\d+\.mp4$/],
  ["picture", {}, /\/v\/\d+\.mp4$/],
] as const) {
  test(`a film with sound apart, moved on a ${part} segment, plays on from the same place with both`, async ({ page }) => {
    const plays = sent(page, "/api/v1/playbacks");
    const playlists = sent(page, "/main.m3u8");
    const refused: string[] = [];
    page.on("response", (response) => {
      if (response.status() === 409) refused.push(new URL(response.url()).pathname);
    });
    await playConverted(page, { "fake-film": "separate", "fake-move-after": "3", "fake-move-wait": "3000", ...steer }, rooms);
    await expect.poll(() => currentTime(page)).toBeGreaterThan(0.5);
    // Every place the element is at from here: one behind the last would be a film taken back.
    await video(page).evaluate((element: HTMLVideoElement) => {
      let last = element.currentTime;
      element.addEventListener("timeupdate", () => {
        if (element.currentTime < last - 0.5 || element.currentTime > last + 1.5) element.setAttribute("data-jumped", "true");
        last = element.currentTime;
      });
    });

    // Past what the old streams had, on one range: the element buffers only where it has both sound and picture.
    await expectPlayingOnTheNewStream(page);
    expect(refused[0]).toMatch(refusedFirst);
    expect(await video(page).getAttribute("data-jumped")).toBeNull();
    expect(await video(page).evaluate((element: HTMLVideoElement) => element.buffered.length)).toBe(1);
    expect(plays).toHaveLength(1);
    expect(playlists).toHaveLength(2);
  });
}

test("a paused film with sound apart stays paused at its place through a move", async ({ page }) => {
  await playConverted(page, { "fake-film": "separate", "fake-move-after": "3", "fake-move-wait": "3000" }, rooms);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0.5);
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
  const place = await currentTime(page);

  await expect.poll(() => videoWidth(page), { timeout: 20_000 }).toBe(movedWidth);
  // Long enough for a film that was going to start again to have done so.
  await page.waitForTimeout(1_000);
  expect(await video(page).evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
  expect(await currentTime(page)).toBeCloseTo(place, 1);
});

// A segment whose boxes hls.js reads but whose pictures and sound no decoder takes.
function undecodable(segment: Buffer): Buffer {
  const copy = Buffer.from(segment);
  copy.fill(0xff, copy.indexOf("mdat") + 4);
  return copy;
}

test("a move found while the film recovers from a decode error carries on from the same place", async ({ page }) => {
  const playlists = sent(page, "/main.m3u8");
  const starts = sent(page, "/p/0.mp4");
  let spoiled = false;
  let refused = false;
  const failed = async () => (await video(page).getAttribute("data-failed")) !== null;
  // Segment 4, 8 s into the stream, decodes wrong the first time. The first segment asked for after that error, while
  // the element is still empty, finds the stream moved.
  await page.route(/\/api\/stream\/.+\/p\/\d+\.mp4$/, async (route) => {
    if (!spoiled && route.request().url().endsWith("/4.mp4")) {
      spoiled = true;
      const response = await route.fetch();
      return route.fulfill({ response, body: undecodable(await response.body()) });
    }
    if (refused || !spoiled || !(await failed())) return route.continue();
    refused = true;
    await route.fulfill({ status: 409, json: { reason: "stream-moved", action: "reload-playlist" } });
  });
  await playConverted(page, {});
  await video(page).evaluate((element) => element.addEventListener("error", () => element.setAttribute("data-failed", "true")));

  await expect.poll(() => currentTime(page), { timeout: 30_000 }).toBeGreaterThan(11);
  expect(refused).toBe(true);
  expect(playlists).toHaveLength(2);
  // A film taken back to its start would ask for it again.
  expect(starts).toHaveLength(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a paused film stays paused at its place through a move, and its reports keep that place", async ({ page }) => {
  const reports = sent(page, "/reports");
  const playlists = sent(page, "/main.m3u8");
  await playConverted(page, { "fake-move-after": "3", "fake-move-wait": "3000", "fake-report-every": "1000" });
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0.5);
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
  const place = await currentTime(page);

  await expect.poll(() => playlists.length).toBe(2);
  // Long enough for the new stream to be read and for another report.
  await page.waitForTimeout(2_000);
  expect(await video(page).evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
  expect(await currentTime(page)).toBeCloseTo(place, 1);

  await video(page).evaluate((element: HTMLVideoElement) => void element.play());
  await expectPlayingOnTheNewStream(page);
  const positions = reports.map((report) => (report.postDataJSON() as { positionMs: number }).positionMs);
  expect(new Set(reports.map((report) => new URL(report.url()).pathname)).size).toBe(1);
  expect(Math.min(...positions)).toBeGreaterThanOrEqual(2_000);
  expect(positions).toEqual([...positions].sort((first, second) => first - second));
});

test("a seek back made while the new stream is read is where the film stays", async ({ page }) => {
  let asked = 0;
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/main.m3u8", async (route) => {
    asked += 1;
    if (asked > 1) await held;
    await route.continue();
  });
  await playConverted(page, { "fake-move-after": "3", "fake-move-wait": "4000" });
  await expect.poll(() => currentTime(page)).toBeGreaterThan(2.5);

  await expect.poll(() => asked).toBe(2);
  await video(page).evaluate((element: HTMLVideoElement) => {
    element.pause();
    element.currentTime = 1;
  });
  release();

  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.buffered.end(element.buffered.length - 1))).toBeGreaterThan(8);
  expect(await currentTime(page)).toBeCloseTo(1, 1);
});

test("a resumed film taken back to its start stays there through a move", async ({ page }) => {
  // Play asks for a place 4 s into the stream, as resuming does.
  await page.route("**/api/v1/playbacks", (route) => route.continue({ postData: { ...route.request().postDataJSON() as object, startMs: 6_000 } }));
  const playlists = sent(page, "/main.m3u8");
  // p answers 13 segments, those from that place on and at most one of the start, so it moves before the start is read.
  await playConverted(page, { "fake-move-after": "13", "fake-move-wait": "2000" });
  const bufferedTo = () => video(page).evaluate((element: HTMLVideoElement) => element.buffered.end(0));
  await expect.poll(bufferedTo, { timeout: 15_000 }).toBeGreaterThan(27);
  expect(playlists).toHaveLength(1);
  await video(page).evaluate((element: HTMLVideoElement) => {
    element.pause();
    element.currentTime = 0;
  });

  // One range again, from the start to the end, once the second segment has come from the new stream.
  await expect.poll(() => playlists.length).toBe(2);
  await expect.poll(bufferedTo).toBeGreaterThan(27);
  expect(await video(page).evaluate((element: HTMLVideoElement) => element.buffered.start(0))).toBeCloseTo(0, 0);
  await page.waitForTimeout(1_000);
  expect(await currentTime(page)).toBeCloseTo(0, 1);
});

test("a stream that never stops moving is given up with an error, after a few tries", async ({ page }) => {
  const playlists = sent(page, "/main.m3u8");
  await page.context().addCookies([
    { name: "fake-film", value: "converted", url: fakeServerAddress },
    { name: "fake-move-forever", value: "1", url: fakeServerAddress },
  ]);
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/${quietCoast}`);

  await expect(page.getByRole("alert").getByRole("heading")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(2_000);
  expect(playlists).toHaveLength(4);
});

test("a film moved before any of it has come keeps the stream's own subtitle", async ({ page }) => {
  await playConverted(page, { "fake-move-after": "0", "fake-subs": "default" });
  await expectPlayingOnTheNewStream(page);

  await openTracks(page);
  await expect(subtitleRow(page, "Italian")).toHaveAttribute("aria-checked", "true");
});

test("a subtitle turned off stays off through a move", async ({ page }) => {
  const playlists = sent(page, "/main.m3u8");
  const move = await holdMove(page);
  await playConverted(page, { "fake-move-after": "3", "fake-subs": "default" });
  await openTracks(page);
  await subtitleRow(page, words["tracks.off"]()).click();
  expect(playlists).toHaveLength(1);
  move();

  await expectPlayingOnTheNewStream(page);
  await openTracks(page);
  await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, "Italian")).toHaveAttribute("aria-checked", "false");
  expect(await (await cueAt(page, 5))()).toBe("");
});

test("a subtitle beside the film keeps its timing through a move", async ({ page }) => {
  const plays = sent(page, "/api/v1/playbacks");
  const move = await holdMove(page);
  await playConverted(page, { "fake-move-after": "3" }, rooms);
  await openTracks(page);
  await subtitleRow(page, "English").click();
  await expect.poll(() => plays.length).toBe(2);
  move();

  await expectPlayingOnTheNewStream(page);
  await expect.poll(await cueAt(page, 9)).toBe("Chosen subtitle three");
  await expect.poll(await cueAt(page, 5)).toBe("Chosen subtitle two");
  await openTracks(page);
  await expect(subtitleRow(page, "English")).toHaveAttribute("aria-checked", "true");
});

const drawn = (page: Page) =>
  page.locator("canvas.player__subtitle-pictures").evaluateAll((canvases) => canvases.some((canvas) => {
    const { width, height } = canvas as HTMLCanvasElement;
    if (width === 0 || height === 0) return false;
    const data = (canvas as HTMLCanvasElement).getContext("2d")?.getImageData(0, 0, width, height).data;
    return data?.some((value, index) => index % 4 === 3 && value > 0) ?? false;
  }));

// The film has its signs as text in one version, as pictures in the next and not at all in the last. It starts in the best
// one not ruled out.
const [asText, asPictures, without] = ["crossroads-4k", "crossroads-1080", "crossroads-720"];
for (const { from, ruledOut, movesTo, before, after } of [
  { from: "text to pictures", ruledOut: "", movesTo: asPictures, before: "text", after: "pictures" },
  { from: "pictures to text", ruledOut: asText, movesTo: asText, before: "pictures", after: "text" },
  { from: "text to none", ruledOut: "", movesTo: without, before: "text", after: "none" },
  { from: "none to pictures", ruledOut: `${asText}|${asPictures}`, movesTo: asPictures, before: "none", after: "pictures" },
]) {
  test(`signs that go from ${from} as the stream moves follow it, with no second Play and the film never emptied`, async ({ page }) => {
    const plays = sent(page, "/api/v1/playbacks");
    await playConverted(page, { "fake-move-after": "3", "fake-move-wait": "5000", "fake-report-every": "1000", "fake-cannot-play": ruledOut, "fake-move-version": movesTo }, "film-signs-moving");
    const shows = async () => {
      if (await drawn(page)) return "pictures";
      return await shownCue(page) === "" ? "none" : "text";
    };
    await expect.poll(shows).toBe(before);
    const emptied = await watchEmptied(page);

    await expectPlayingOnTheNewStream(page);
    await cueAt(page, 9);
    await expect.poll(shows).toBe(after);
    await openTracks(page);
    const checked = after === "none" ? words["tracks.off"]() : "English · Signs & foreign";
    await expect(subtitleRow(page, checked)).toHaveAttribute("aria-checked", "true");
    expect(await emptied()).toBeNull();
    expect(plays).toHaveLength(1);
  });
}

test("after a move How it plays tells what the new stream does, though the first read of it fails", async ({ page }) => {
  let reads = 0;
  await page.route("**/delivery", async (route) => {
    reads += 1;
    if (reads === 1) return route.fulfill({ status: 500 });
    await route.continue();
  });
  const plays = sent(page, "/api/v1/playbacks");
  await playConverted(page, { "fake-move-after": "3", "fake-report-every": "1000" });
  const emptied = await watchEmptied(page);
  await expectPlayingOnTheNewStream(page);

  await showTheBand(page);
  await page.getByRole("button", { name: words["action.howItPlays"]() }).click();
  const panel = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
  await expect(panel).toContainText(words["info.convertsPictureAndSound"]());
  expect(await emptied()).toBeNull();
  expect(plays).toHaveLength(1);
  expect(reads).toBe(2);
});

test("a move to another version shows that version's tracks, keeps the subtitle and names it in a later Play", async ({ page }) => {
  const seed = await seedSignIn(page, page.request);
  const saved = await page.request.put(`${fakeServerAddress}api/v1/preferences/languages`, {
    headers: { "jellyscale-page-key": seed.key },
    data: { audioMode: "original", preferredAudioLanguage: null, subtitleMode: "always", preferredSubtitleLanguage: "eng" },
  });
  expect(saved.ok()).toBe(true);
  const cookies = { "fake-film": "converted", "fake-move-after": "3", "fake-move-version": "cuts-small", "fake-report-every": "1000" };
  await page.context().addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
  const plays = sent(page, "/api/v1/playbacks");
  await page.goto(`${fakeServerAddress}#/watch/film-two-cuts`);
  await filmOpened(page);
  const play = page.getByRole("button", { name: words["action.play"](), exact: true });
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await play.click();
  await expectPlayingOnTheNewStream(page);

  await openTracks(page);
  const german = page.getByRole("menuitemradio", { name: /^German/ });
  await expect(german).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: /^French/ })).toHaveCount(0);
  await expect(page.getByRole("menuitemradio", { name: /^English/, checked: true })).toHaveCount(2);
  // The subtitle's link is the same one, and now carries the words of the version moved to.
  await expect.poll(await cueAt(page, 9)).toBe("Moved subtitle three");
  expect(plays).toHaveLength(1);

  const next = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/v1/playbacks"));
  await german.click();
  expect((await next).status()).toBe(201);
  expect(plays[1]?.postDataJSON()).toMatchObject({ versionId: "cuts-small", audioTrackId: "cuts-small-de" });
  // No id of the version moved from goes with it, which the server would refuse.
  expect(plays[1]?.postDataJSON()).not.toHaveProperty("subtitleTrackId");
  await expect(page.getByRole("menuitemradio", { name: /^German/, checked: true })).toBeVisible();
  await expect(page.getByRole("menuitemradio", { name: /^English/, checked: true })).toHaveCount(1);
});
