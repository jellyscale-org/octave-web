import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { moreButton, moreRow, openList } from "./titleMore.ts";

// A release build signed in to the local fake of jellyscale. 12 Rooms has five sounds: English 5.1 in AAC, the file's
// main track, French 5.1 in Opus, an English commentary in Dolby Digital Plus, German 7.1 that ffprobe profiles as
// DTS-HD MA, and Spanish 7.1 in Dolby TrueHD with Atmos. A browser plays only a file's main sound, so the fake sends
// any other track picked as a converted stream with that track as its sound.
test.use({ storageState: emptyBrowser });

const rooms = "film-rooms";
const watchRooms = `${fakeServerAddress}#/watch/${rooms}`;
// Where the fake's converted stream starts in the film.
const streamStartSeconds = 2;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

interface PlayBody {
  versionId?: string;
  startMs?: number;
  audioTrackId?: string;
}

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const audioColumn = (page: Page) => page.getByRole("group", { name: words["heading.audio"]() });
const row = (page: Page, name: string) => audioColumn(page).getByRole("menuitemradio", { name, exact: true });

function path(request: Request): string {
  return new URL(request.url()).pathname;
}

function isPlay(request: Request): boolean {
  return request.method() === "POST" && path(request) === "/api/v1/playbacks";
}

function isEnd(request: Request): boolean {
  return request.method() === "DELETE" && path(request).startsWith("/api/v1/playbacks/");
}

function playBodies(page: Page): PlayBody[] {
  const bodies: PlayBody[] = [];
  page.on("request", (request) => {
    if (isPlay(request)) bodies.push(request.postDataJSON() as PlayBody);
  });
  return bodies;
}

async function cookie(page: Page, name: string, value: string) {
  await page.context().addCookies([{ name, value, url: fakeServerAddress }]);
}

// Where the browser will not start a film with sound, the player waits on Play.
async function startPlaying(page: Page) {
  await filmOpened(page);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) {
    await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  }
  await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
}

async function openAudio(page: Page) {
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(audioColumn(page)).toBeVisible();
}

test("with no pick, Play sends no audio track; the column marks the file's own track, notes the others, and has no Auto row", async ({ page }) => {
  const bodies = playBodies(page);
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  expect(bodies).toHaveLength(1);
  expect(bodies[0]?.audioTrackId).toBeUndefined();

  await openAudio(page);
  const rows = audioColumn(page).getByRole("menuitemradio");
  await expect(rows).toHaveCount(5);
  // The file's own main track plays unasked, and no track says it plays as it is on the web.
  await expect(row(page, "English 5.1, AAC")).toHaveAttribute("aria-checked", "true");
  await expect(rows.filter({ hasText: /^Auto/ })).toHaveCount(0);
  await expect(row(page, "French 5.1, Opus")).toHaveAttribute("aria-checked", "false");
  // A track the server converts without losing channels or Atmos has no note, and a track whose label shows Atmos says
  // Atmos is lost.
  await expect(row(page, "French 5.1, Opus")).toHaveAccessibleDescription("");
  await expect(row(page, "Commentary")).toHaveAccessibleDescription("English stereo, Dolby Digital Plus");
  await expect(row(page, "English 5.1, AAC")).toHaveAccessibleDescription("");
  await expect(row(page, "German 7.1, DTS-HD MA")).toHaveAccessibleDescription("");
  await expect(row(page, "Spanish 7.1, Dolby TrueHD Atmos")).toHaveAccessibleDescription(words["tracks.playsWithoutAtmos"]());
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
});

test("a pick from the keyboard plays converted from where the film is, marked from the stream with its note, and the next visit plays the kept sound", async ({ page }) => {
  const streams: string[] = [];
  page.on("request", (request) => {
    if (path(request).endsWith(".m3u8")) streams.push(path(request));
  });
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(2);
  // Paused, so the place the pick plays from can be compared with the place it was asked from.
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.pause"](), exact: true }).click();
  const before = await currentTime(page);
  await openAudio(page);

  await row(page, "English 5.1, AAC").focus();
  const asked = page.waitForRequest(isPlay);
  const ended = page.waitForRequest(isEnd);
  await page.keyboard.press("ArrowDown");
  await expect(row(page, "French 5.1, Opus")).toBeFocused();
  await page.keyboard.press("Enter");
  const body = (await asked).postDataJSON() as PlayBody;
  expect(body.audioTrackId).toBe("rooms-fr");
  expect(body.versionId).toBe("rooms-4k");
  expect(Math.abs((body.startMs ?? 0) - before * 1000)).toBeLessThan(300);
  // The playback it replaces ends once the pick plays.
  await ended;

  await expect(row(page, "French 5.1, Opus")).toHaveAttribute("aria-checked", "true");
  await expect(row(page, "English 5.1, AAC")).toHaveAttribute("aria-checked", "false");
  // The server keeps the format and sends fewer channels, so the note names the channels alone.
  await expect(row(page, "French 5.1, Opus")).toHaveAccessibleDescription(words["tracks.playsInChannels"]({ channels: words["tracks.stereo"]() }));
  await expect(row(page, "French 5.1, Opus")).toBeFocused();
  await expect.poll(() => streams.length).toBeGreaterThan(0);
  // The stream's position 0 is 2 s into the film: the pick waits, paused, where the film was.
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState), { timeout: 15_000 }).toBeGreaterThan(1);
  await expect.poll(async () => Math.abs((await currentTime(page)) + streamStartSeconds - before), { timeout: 15_000 }).toBeLessThan(0.5);

  // Opened again, the player starts on the sound the film keeps.
  await page.goto(`${fakeServerAddress}#/title/${rooms}`);
  const again = page.waitForResponse((response) => isPlay(response.request()));
  await page.goto(watchRooms);
  expect(((await (await again).json()) as { selectedAudioTrackId?: string }).selectedAudioTrackId).toBe("rooms-fr");
});

test("a refused pick keeps the track playing, and its row says the pick isn't available", async ({ page }) => {
  const ends: Request[] = [];
  page.on("request", (request) => {
    if (isEnd(request)) ends.push(request);
  });
  await cookie(page, "fake-pick", "refused");
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await openAudio(page);

  const refused = page.waitForResponse((response) => isPlay(response.request()));
  await row(page, "French 5.1, Opus").click();
  expect((await refused).ok()).toBe(false);

  await expect(row(page, "French 5.1, Opus")).toHaveAccessibleDescription(words["tracks.soundNotPlayed"]());
  await expect(row(page, "English 5.1, AAC")).toHaveAttribute("aria-checked", "true");
  await expect(row(page, "French 5.1, Opus")).toHaveAttribute("aria-checked", "false");
  await expect(page.locator("[aria-live=polite]").filter({ hasText: words["tracks.soundNotPlayed"]() })).toHaveCount(1);
  const before = await currentTime(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(before + 0.5);
  expect(ends).toHaveLength(0);
});

for (const [refusal, name] of [["audio-too-slow", "too slow to convert"], ["audio-fails", "failing"]] as const) {
  test(`an audio pick the server refuses as ${name} keeps the film playing, and its row says it isn't available`, async ({ page }) => {
    const ends: Request[] = [];
    page.on("request", (request) => {
      if (isEnd(request)) ends.push(request);
    });
    await cookie(page, "fake-pick", refusal);
    await seedSignIn(page, page.request);
    await page.goto(watchRooms);
    await startPlaying(page);
    await openAudio(page);

    const refused = page.waitForResponse((response) => isPlay(response.request()));
    await row(page, "French 5.1, Opus").click();
    expect((await refused).ok()).toBe(false);

    await expect(row(page, "French 5.1, Opus")).toHaveAccessibleDescription(words["tracks.soundNotPlayed"]());
    await expect(row(page, "English 5.1, AAC")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("alert")).toHaveCount(0);
    const before = await currentTime(page);
    await expect.poll(() => currentTime(page)).toBeGreaterThan(before + 0.5);
    expect(ends).toHaveLength(0);
  });
}

test("a pick the server refuses when it plays again by itself gives way to the server's own choice, its row saying so", async ({ page }) => {
  await cookie(page, "fake-report-every", "1000");
  const bodies = playBodies(page);
  const seed = await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await openAudio(page);
  await row(page, "French 5.1, Opus").click();
  await expect(row(page, "French 5.1, Opus")).toHaveAttribute("aria-checked", "true");

  await cookie(page, "fake-pick", "refused");
  await page.request.post(`${fakeServerAddress}fake/end-playbacks?session=${seed.session}`);
  // The French sound brings its forced words without their being named, so the refusal is the sound's.
  await expect.poll(() => bodies.length, { timeout: 15_000 }).toBe(4);
  expect(bodies[2]?.audioTrackId).toBe("rooms-fr");
  expect(bodies[2]).not.toHaveProperty("subtitleTrackId");
  expect(bodies[3]?.audioTrackId).toBeUndefined();

  await expect(row(page, "English 5.1, AAC")).toHaveAttribute("aria-checked", "true");
  await expect(row(page, "French 5.1, Opus")).toHaveAccessibleDescription(words["tracks.soundNotPlayed"]());
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a film the server converts with no pick marks the stream's track, with how it was converted", async ({ page }) => {
  const bodies = playBodies(page);
  await cookie(page, "fake-film", "converted");
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  expect(bodies[0]?.audioTrackId).toBeUndefined();
  await openAudio(page);

  await expect(row(page, "English 5.1, AAC")).toHaveAttribute("aria-checked", "true");
  const converted = words["tracks.playsInChannels"]({ channels: words["tracks.stereo"]() });
  await expect(row(page, "English 5.1, AAC")).toHaveAccessibleDescription(converted);
  await expect(row(page, "English 5.1, AAC").getByText(converted)).toBeVisible();
});

test("a picked track with Atmos, converted without it, says what was lost", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await openAudio(page);
  await row(page, "Spanish 7.1, Dolby TrueHD Atmos").click();

  const lost = words["tracks.playsInChannels"]({ channels: words["tracks.stereo"]() });
  await expect(row(page, "Spanish 7.1, Dolby TrueHD Atmos")).toHaveAttribute("aria-checked", "true");
  await expect(row(page, "Spanish 7.1, Dolby TrueHD Atmos")).toHaveAccessibleDescription(lost);
});

test("at 390 wide the sheet shows every track with its note, each reachable from the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await startPlaying(page);
  await openAudio(page);
  const sheet = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
  await expect(sheet).toBeVisible();

  await row(page, "English 5.1, AAC").focus();
  for (const name of ["French 5.1, Opus", "Commentary", "German 7.1, DTS-HD MA", "Spanish 7.1, Dolby TrueHD Atmos"]) {
    await page.keyboard.press("ArrowDown");
    await expect(row(page, name)).toBeFocused();
    await expect(row(page, name)).toBeInViewport();
  }
  await expect(row(page, "Spanish 7.1, Dolby TrueHD Atmos").getByText(words["tracks.playsWithoutAtmos"]())).toBeVisible();
  expect(await sheet.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

// 12 Rooms with three commentaries of one language and format, which only their titles tell apart.
const longSpeaker = "Jon Vale and the sound team on how every one of the twelve rooms was built, lit and recorded over one long winter";

async function threeCommentaries(page: Page) {
  await page.route("**/api/v1/titles/film-rooms", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const tracks: { id: string; title: string | null }[] = body.versions[0].tracks;
    const at = tracks.findIndex((track) => track.id === "rooms-commentary");
    const listed = tracks[at] as { id: string; title: string | null };
    tracks.splice(at, 1,
      { ...listed, title: `${longSpeaker} / AC3 2.0` },
      { ...listed, id: "rooms-commentary-2", title: "Commentary by Mira Holt" },
      { ...listed, id: "rooms-commentary-3", title: null });
    await route.fulfill({ response, json: body });
  });
}

// The long name is cut at two lines in a row, and at one where More says what is in use, and is still said whole.
const lines = (locator: Locator) => locator.evaluate((element) => Math.round(element.clientHeight / parseFloat(getComputedStyle(element).lineHeight)));

test("commentaries alike in language and format are told apart by who speaks, on the title page and in the player", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedSignIn(page, page.request);
  await threeCommentaries(page);
  const long = `Commentary: \u2068${longSpeaker}\u2069`;
  const named = ["\u2068Commentary by Mira Holt\u2069", long, "Commentary 3"];
  const beneath = "English stereo, Dolby Digital Plus";
  await page.goto(`${fakeServerAddress}#/title/${rooms}`);

  const inUse = (value: string) => `${words["heading.audio"]()} ${value}`;
  await openList(page, inUse("English 5.1, AAC"));
  for (const name of named) await expect(page.getByRole("menuitemradio", { name, exact: true })).toHaveAccessibleDescription(beneath);
  expect(await lines(page.getByRole("menuitemradio", { name: long }).getByText(longSpeaker))).toBe(2);
  const kept = page.waitForResponse((response) => response.request().method() === "PUT" && response.url().endsWith("/track-picks"));
  await page.getByRole("menuitemradio", { name: long }).click();
  await kept;
  await moreButton(page).click();
  expect(await lines(moreRow(page, inUse(long)).getByText(longSpeaker))).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  // A film keeps no commentary, so it is this Play that carries it.
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^12 Rooms, Play, / }).click();
  await startPlaying(page);
  await openAudio(page);
  for (const name of named) await expect(row(page, name)).toHaveAccessibleDescription(beneath);
  await expect(row(page, long)).toHaveAttribute("aria-checked", "true");
  expect(await lines(row(page, long).getByText(longSpeaker))).toBe(2);
});
