import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { expectInUse, moreButton, moreRow, openList } from "./titleMore.ts";

// A release build signed in to the local fake of jellyscale. 12 Rooms' 4K version has three sounds and three
// subtitles, so the title page's Audio and Subtitles have something to choose, and any sound but the file's
// main one plays as a converted stream with that track as its sound.
test.use({ storageState: emptyBrowser });

const rooms = "film-rooms";
const titleRooms = `${fakeServerAddress}#/title/${rooms}`;

interface PlayBody {
  titleId?: string;
  versionId?: string;
  startMs?: number;
  audioTrackId?: string;
  subtitleTrackId?: string;
  subtitlesOff?: boolean;
}

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const shownCue = (page: Page) =>
  video(page).evaluate((element: HTMLVideoElement) => {
    const showing = [...element.textTracks].find((track) => track.mode === "showing");
    const cue = showing?.activeCues?.[0];
    return cue instanceof VTTCue ? cue.text : "";
  });

interface PlayAnswer {
  selectedSubtitleTrackId?: string;
  fileStartMs: number;
  streamStartMs?: number;
  subtitles: { trackId: string; delivery: string; link?: string }[];
}

// A click on the timeline at a place in the film, as a viewer makes it.
async function clickTimeline(page: Page, seconds: number, lengthSeconds: number) {
  await showTheBand(page);
  const box = await page.getByRole("slider", { name: words["player.timeline"]() }).boundingBox();
  if (!box) throw new Error("The timeline has no box");
  await page.mouse.click(box.x + (box.width * seconds) / lengthSeconds, box.y + box.height / 2);
}

function isReportAt(page: Page, leastMs: number): Promise<Request> {
  return page.waitForRequest((request) => {
    if (request.method() !== "POST" || !/^\/api\/v1\/playbacks\/[^/]+\/reports$/.test(path(request))) return false;
    const positionMs = (request.postDataJSON() as { positionMs?: number }).positionMs;
    return positionMs !== undefined && positionMs >= leastMs;
  });
}
const audioColumn = (page: Page) => page.getByRole("group", { name: words["heading.audio"]() });
const audioRow = (page: Page, name: string) => audioColumn(page).getByRole("menuitemradio", { name, exact: true });
const subtitleColumn = (page: Page) => page.getByRole("group", { name: words["heading.subtitles"]() });
const subtitleRow = (page: Page, name: string) => subtitleColumn(page).getByRole("menuitemradio", { name, exact: true });

function path(request: Request): string {
  return new URL(request.url()).pathname;
}

function isPlay(request: Request): boolean {
  return request.method() === "POST" && path(request) === "/api/v1/playbacks";
}

function playBodies(page: Page): PlayBody[] {
  const bodies: PlayBody[] = [];
  page.on("request", (request) => {
    if (isPlay(request)) bodies.push(request.postDataJSON() as PlayBody);
  });
  return bodies;
}

// A row of the title page's More: its name is its heading and the value in use.
async function pick(page: Page, row: string, value: string) {
  await openList(page, row);
  await page.getByRole("menuitemradio", { name: value, exact: true }).click();
}

async function playFromTitle(page: Page): Promise<PlayBody> {
  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  return (await asked).postDataJSON() as PlayBody;
}

// More's Version row, then the version to play.
async function chooseVersion(page: Page, name: string) {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Version / }).click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
}

async function openTracks(page: Page) {
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
}

// The only subtitle the converted stream carries, marked as its default.
const streamedSubtitle = "Italian";

// The converted stream's subtitle rendition, so a stream the player starts offers a subtitle it would turn on.
const streamedSubtitles = [
  { name: "fake-film", value: "converted" },
  { name: "fake-subs", value: "default" },
];

async function cookies(page: Page, pairs: readonly { name: string; value: string }[]) {
  await page.context().addCookies(pairs.map((pair) => ({ ...pair, url: fakeServerAddress })));
}

test("a sound chosen in the title page goes with the Play it starts, and the player marks it", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Audio English 5.1, AAC", "French 5.1, Opus");
  await expectInUse(page, "Audio French 5.1, Opus");

  const body = await playFromTitle(page);
  expect(body.audioTrackId).toBe("rooms-fr");

  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(audioRow(page, "French 5.1, Opus")).toHaveAttribute("aria-checked", "true");
  await expect(audioRow(page, "English 5.1, AAC")).toHaveAttribute("aria-checked", "false");
});

test("the second click of a double one on Audio chooses nothing in the list the first one opened", async ({ page }) => {
  // In a window this tall the list opens with a sound under the pointer.
  await page.setViewportSize({ width: 1440, height: 560 });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  await moreButton(page).click();
  const row = moreRow(page, /^Audio /);
  await row.dblclick();
  await expect(page.getByRole("menuitemradio", { name: /^English 5\.1/ })).toBeChecked();
  // The row says that it opens a list.
  await page.keyboard.press("Escape");
  await expect(row).toHaveAttribute("aria-haspopup", "menu");
});

test("a subtitle chosen in the title page goes with the Play it starts", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", "English · Deaf & hard of hearing");

  const body = await playFromTitle(page);
  expect(body.subtitleTrackId).toBe("rooms-sdh");
});

test("a title page's pick the server refuses keeps the film playing, its row saying the track isn't available", async ({ page }) => {
  await page.context().addCookies([{ name: "fake-pick", value: "refused", url: fakeServerAddress }]);
  const bodies = playBodies(page);
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Audio English 5.1, AAC", "French 5.1, Opus");
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  await filmOpened(page);
  // The refused pick gives way to the server's own choice, so the film still plays.
  await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
  expect(bodies.map((body) => body.audioTrackId)).toEqual(["rooms-fr", undefined]);

  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(audioRow(page, "French 5.1, Opus")).toHaveAccessibleDescription(words["tracks.soundNotPlayed"]());
  await expect(audioRow(page, "English 5.1, AAC")).toHaveAttribute("aria-checked", "true");
});

test("a reload of the player keeps the pick, and the next Play from the title page leaves the kept sound to the server", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Audio English 5.1, AAC", "French 5.1, Opus");
  expect((await playFromTitle(page)).audioTrackId).toBe("rooms-fr");

  await filmOpened(page);
  const again = page.waitForRequest(isPlay);
  await page.reload();
  expect(((await again).postDataJSON() as PlayBody).audioTrackId).toBe("rooms-fr");

  // Opened afresh from the title page, More shows the kept sound, which the server plays without being told.
  await page.goto(titleRooms);
  await expectInUse(page, "Audio French 5.1, Opus");
  expect((await playFromTitle(page)).audioTrackId).toBeUndefined();
  await filmOpened(page);
  await openTracks(page);
  await expect(audioRow(page, "French 5.1, Opus")).toHaveAttribute("aria-checked", "true");
});

test("an Off chosen in the title page starts the film with subtitles off, though the stream offers one", async ({ page }) => {
  // The converted stream carries a subtitle its manifest marks as the default, so the player would show it.
  await page.context().addCookies([
    { name: "fake-film", value: "converted", url: fakeServerAddress },
    { name: "fake-subs", value: "default", url: fakeServerAddress },
  ]);
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  const bodies = playBodies(page);
  await playFromTitle(page);
  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(subtitleRow(page, streamedSubtitle)).toHaveAttribute("aria-checked", "true");
  expect(bodies[0]?.subtitleTrackId).toBeUndefined();

  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", "English");
  await pick(page, "Subtitles English", words["tracks.off"]());
  await playFromTitle(page);
  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, streamedSubtitle)).toHaveAttribute("aria-checked", "false");
});

test("a version chosen after a pick starts the Play with no pick, since the new version's tracks are its own", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Audio English 5.1, AAC", "French 5.1, Opus");
  await chooseVersion(page, "1080p");
  // The 1080p version has one sound and no subtitle to choose, and says so.
  await expectInUse(page, "Audio English 5.1, Dolby Digital Plus", `Subtitles ${words["details.noSubtitlesInFile"]()}`);

  const body = await playFromTitle(page);
  expect(body.versionId).toBe("rooms-1080");
  expect(body.audioTrackId).toBeUndefined();
});

const notice = (page: Page) => page.locator(".player-notice").getByRole("status");
const lost = (track: string) => `${words["player.lostSubtitles.title"]({ track })}${words["player.lostSubtitles.body"]()}`;

test("a title page's subtitle pick the server refuses is told over the film, and its row can't be chosen", async ({ page }) => {
  await cookies(page, [...streamedSubtitles, { name: "fake-pick", value: "refused" }]);
  const bodies = playBodies(page);
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", "English · Deaf & hard of hearing");
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  await filmOpened(page);
  await expect(notice(page)).toHaveText(lost("English · Deaf & hard of hearing"));
  await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
  expect(bodies.map((body) => body.subtitleTrackId)).toEqual(["rooms-sdh", undefined]);

  await openTracks(page);
  await expect(notice(page)).toHaveText("");
  const refused = subtitleRow(page, "English · Deaf & hard of hearing");
  await expect(refused).toHaveAttribute("aria-disabled", "true");
  await expect(refused).toHaveAccessibleDescription(words["tracks.unavailable"]());
  await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");
  await expect(page.locator(".player-tracks__note")).toHaveText("");
});

test("a refused sound and a refused subtitle are each told over the film, one after the other", async ({ page }) => {
  await cookies(page, streamedSubtitles);
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Audio English 5.1, AAC", "French 5.1, Opus");
  // The French sound brings the film's French signs, and More names them.
  await pick(page, "Subtitles French · Signs & foreign", "English · Deaf & hard of hearing");
  await cookies(page, [{ name: "fake-pick", value: "refused" }]);
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  await filmOpened(page);
  await expect(notice(page)).toContainText("French");
  await expect(notice(page)).toHaveText(lost("English · Deaf & hard of hearing"), { timeout: 10_000 });
});

test("an Off chosen on the title page still holds after another sound starts a stream that offers a subtitle", async ({ page }) => {
  await cookies(page, streamedSubtitles);
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", "English");
  await pick(page, "Subtitles English", words["tracks.off"]());
  await playFromTitle(page);
  await filmOpened(page);
  await openTracks(page);
  await expect(subtitleRow(page, streamedSubtitle)).toHaveAttribute("aria-checked", "false");

  // Another sound plays a stream of its own, whose subtitle the manifest marks as its default. The stream it replaces
  // leaves its own subtitle rows behind until this one reports, so the German one tells the new stream's rows apart.
  await cookies(page, [{ name: "fake-subs", value: "german" }]);
  await audioRow(page, "French 5.1, Opus").click();
  await expect(subtitleRow(page, "German")).toBeVisible();
  await expect(subtitleRow(page, "German")).toHaveAttribute("aria-checked", "false");
  await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");

  // The viewer's own choice wins over the title page's Off, from then on.
  await subtitleRow(page, "German").click();
  await expect(subtitleRow(page, "German")).toHaveAttribute("aria-checked", "true");
});

// The film file carries subtitles of its own, one marked default and one forced.
test("with subtitles off, a film sent as it is says so on every Play, fetches no subtitle and shows none of its own", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", "English");
  await pick(page, "Subtitles English", words["tracks.off"]());
  const bodies = playBodies(page);
  const fetched: string[] = [];
  page.on("request", (request) => {
    if (path(request).endsWith(".vtt")) fetched.push(path(request));
  });
  const saidOffAndShownNone = async (plays: number) => {
    await filmOpened(page);
    await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThan(2);
    expect(bodies.map((body) => [body.subtitlesOff, body.subtitleTrackId])).toEqual(Array(plays).fill([true, undefined]));
    expect(await video(page).evaluate((element: HTMLVideoElement) => [...element.textTracks].filter((track) => track.mode === "showing").length)).toBe(0);
  };
  await playFromTitle(page);
  await saidOffAndShownNone(1);
  await page.reload();
  await saidOffAndShownNone(2);
  expect(fetched).toEqual([]);
});

test("the next episode starts with none of the picks the one before carried", async ({ page }) => {
  const bodies = playBodies(page);
  await seedSignIn(page, page.request);
  // An episode's entry as the show's Play writes it, carrying a pick of its own.
  await page.goto(`${fakeServerAddress}#/watch/harbour-1-2`);
  await expect.poll(() => bodies.length).toBe(1);
  await page.evaluate(() => {
    window.history.replaceState({ ...window.history.state, usr: { audioTrackId: "plain-audio" } }, "");
  });
  await page.reload();
  await expect.poll(() => bodies.length).toBe(2);
  expect(bodies[1]?.audioTrackId).toBe("plain-audio");

  await filmOpened(page);
  await showTheBand(page);
  // The episode that follows is known once the bar offers it.
  await expect(page.getByRole("button", { name: words["action.nextEpisode"](), exact: true })).toBeVisible();
  const after = page.waitForRequest((request) => isPlay(request) && (request.postDataJSON() as PlayBody).titleId === "harbour-1-4");
  await page.keyboard.press("Shift+N");
  expect(((await after).postDataJSON() as PlayBody).audioTrackId).toBeUndefined();
});

test("a player address opened on its own carries no pick from another visit", async ({ page, context }) => {
  // No save is taken, so only what one screen hands the next could carry the pick over.
  await context.route(/\/track-picks$/, (route) =>
    route.request().method() === "PUT" ? route.fulfill({ status: 503, json: { service: "jellyscale", reason: "unavailable", action: "retry" } }) : route.continue());
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Audio English 5.1, AAC", "French 5.1, Opus");
  expect((await playFromTitle(page)).audioTrackId).toBe("rooms-fr");

  // A copied address, or one typed into a fresh tab: the same screen, without what the title page handed the player.
  const copied = await context.newPage();
  const bodies = playBodies(copied);
  await copied.goto(`${fakeServerAddress}#/watch/${rooms}`);
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies[0]?.audioTrackId).toBeUndefined();
  expect(bodies[0]?.subtitleTrackId).toBeUndefined();
  await copied.close();
});

test("a picked subtitle on a converted stream is answered with its WebVTT link and shown at the film's place after a seek", async ({ page }) => {
  await cookies(page, [{ name: "fake-film", value: "converted" }]);
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", "English · Deaf & hard of hearing");
  const answered = page.waitForResponse((response) => isPlay(response.request()) && response.status() === 201);
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  const answer = (await (await answered).json()) as PlayAnswer;
  expect(answer.selectedSubtitleTrackId).toBe("rooms-sdh");
  // The stream starts 2 s into the film, whose own clock starts at 0: the cue offset is fileStartMs minus
  // streamStartMs, so a cue is shown where the film is, never where the player sought to.
  expect(answer.fileStartMs).toBe(0);
  expect(answer.streamStartMs).toBe(2_000);
  const selected = answer.subtitles.find((entry) => entry.trackId === "rooms-sdh");
  expect(selected?.delivery).toBe("webvtt");
  expect(selected?.link).toMatch(/^\/api\/stream\/v1\/playbacks\/[^/]+\/subtitles\/selected\.vtt$/);

  await filmOpened(page);
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
  await clickTimeline(page, 3, 30);
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle one");
  await clickTimeline(page, 7, 30);
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle two");
  await clickTimeline(page, 11, 30);
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle three");
  // The row carries the picked track's own name from the title, not a name the answer had to invent.
  await openTracks(page);
  await expect(subtitleRow(page, "English · Deaf & hard of hearing")).toHaveAttribute("aria-checked", "true");
});

test("a picked subtitle is shown at the film's place after a reload resumes where the viewer was", async ({ page }) => {
  await cookies(page, [{ name: "fake-film", value: "converted" }]);
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", "English · Deaf & hard of hearing");
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  await filmOpened(page);
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
  const reported = isReportAt(page, 6_500);
  await clickTimeline(page, 7, 30);
  await reported;
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle two");

  const asked = page.waitForRequest(isPlay);
  await page.reload();
  expect(((await asked).postDataJSON() as PlayBody).subtitleTrackId).toBe("rooms-sdh");
  await filmOpened(page);
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle two");
});

// A subtitle that fails in a way that may pass is asked for again for ten seconds before it is given up.
const givenUpWithin = 20_000;

for (const outcome of ["expired", "failed"] as const) {
  test(`a picked subtitle whose WebVTT link has ${outcome === "expired" ? "expired" : "failed to load"} leaves the film playing with subtitles off, and its row says so`, async ({ page }) => {
    await cookies(page, [
      { name: "fake-film", value: "converted" },
      { name: "fake-vtt", value: outcome },
    ]);
    await seedSignIn(page, page.request);
    await page.goto(titleRooms);
    await pick(page, "Subtitles Off", "English · Deaf & hard of hearing");
    await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
    await filmOpened(page);
    // No other track is substituted, and the film is not stopped for a subtitle that cannot be had.
    await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect.poll(() => shownCue(page)).toBe("");
    await openTracks(page);
    // The check moves to Off, as nothing shows, and the picked row says why.
    const picked = subtitleRow(page, "English · Deaf & hard of hearing");
    // An expired link is refused for good, so it is given up without the wait.
    const given = outcome === "failed" ? { timeout: givenUpWithin } : undefined;
    await expect(picked).toHaveAccessibleDescription(words["tracks.subtitlesNotLoaded"](), given);
    await expect(picked.getByText(words["tracks.subtitlesNotLoaded"]())).toBeVisible();
    await expect(picked).toHaveAttribute("aria-checked", "false");
    await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");
    await expect(page.locator(".player-tracks__note")).toHaveText("");

    // Choosing it again asks for it again, in a new Play.
    await page.context().clearCookies({ name: "fake-vtt" });
    const again = page.waitForRequest(isPlay);
    await picked.click();
    expect(((await again).postDataJSON() as PlayBody).subtitleTrackId).toBe("rooms-sdh");
    await expect(picked).toHaveAttribute("aria-checked", "true");
    await expect(picked).toHaveAccessibleDescription("");
  });
}

test("a picked subtitle on a file play is answered with its WebVTT link, shown from the start and at the film's place after a seek", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", "English · Deaf & hard of hearing");
  const answered = page.waitForResponse((response) => isPlay(response.request()) && response.status() === 201);
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  const answer = (await (await answered).json()) as PlayAnswer & { delivery: string };
  expect(answer.delivery).toBe("file");
  expect(answer.selectedSubtitleTrackId).toBe("rooms-sdh");
  const selected = answer.subtitles.find((entry) => entry.trackId === "rooms-sdh");
  expect(selected?.delivery).toBe("webvtt");
  expect(selected?.link).toMatch(/^\/api\/stream\/v1\/playbacks\/[^/]+\/subtitles\/selected\.vtt$/);

  await filmOpened(page);
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
  // On a file the cues are already on the film's clock, and the picked one shows without being chosen again.
  await clickTimeline(page, 1, 30);
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle zero");
  await clickTimeline(page, 3, 30);
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle one");
  await openTracks(page);
  await expect(subtitleRow(page, "English · Deaf & hard of hearing")).toHaveAttribute("aria-checked", "true");
});

test("a picked subtitle on a file play whose WebVTT fails leaves the film playing with subtitles off, and its row says so", async ({ page }) => {
  await cookies(page, [{ name: "fake-vtt", value: "failed" }]);
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", "English · Deaf & hard of hearing");
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  await filmOpened(page);
  await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect.poll(() => shownCue(page)).toBe("");
  await openTracks(page);
  const picked = subtitleRow(page, "English · Deaf & hard of hearing");
  await expect(picked).toHaveAccessibleDescription(words["tracks.subtitlesNotLoaded"](), { timeout: givenUpWithin });
  await expect(picked).toHaveAttribute("aria-checked", "false");
  await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");
});

const deaf = "English · Deaf & hard of hearing";

// A file whose picked subtitle is on its way, picked from the title page.
async function playWithPickedSubtitle(page: Page) {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Subtitles Off", deaf);
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  await filmOpened(page);
  await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
}

for (const outcome of ["dropped", "stalled", "no-link"] as const) {
  test(`a picked subtitle on a file play that ${outcome} leaves the film playing at once with subtitles off, and its row says so`, async ({ page }) => {
    test.setTimeout(60_000);
    let gaveUp = false;
    page.on("requestfailed", (request) => {
      if (path(request).endsWith("/selected.vtt")) gaveUp = true;
    });
    await cookies(page, [{ name: "fake-vtt", value: outcome }]);
    await playWithPickedSubtitle(page);
    // The film does not wait for a subtitle that is still on its way.
    if (outcome === "stalled") expect(gaveUp).toBe(false);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect.poll(() => shownCue(page)).toBe("");
    await openTracks(page);
    const picked = subtitleRow(page, deaf);
    await expect(picked).toHaveAccessibleDescription(words["tracks.subtitlesNotLoaded"](), { timeout: 20_000 });
    await expect(picked).toHaveAttribute("aria-checked", "false");
    await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");
  });
}

test("choosing Off after a picked subtitle didn't load takes its note away", async ({ page }) => {
  await cookies(page, [{ name: "fake-vtt", value: "failed" }]);
  await playWithPickedSubtitle(page);
  await openTracks(page);
  const picked = subtitleRow(page, deaf);
  await expect(picked).toHaveAccessibleDescription(words["tracks.subtitlesNotLoaded"](), { timeout: givenUpWithin });

  await subtitleRow(page, words["tracks.off"]()).click();
  await expect(picked).toHaveAccessibleDescription("");
  await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");
});

test("a later subtitle the server can't deliver says so on its own row, not with the note of one that didn't load", async ({ page }) => {
  await cookies(page, [{ name: "fake-vtt", value: "failed" }]);
  await playWithPickedSubtitle(page);
  await openTracks(page);
  await expect(subtitleRow(page, deaf)).toHaveAccessibleDescription(words["tracks.subtitlesNotLoaded"](), { timeout: givenUpWithin });

  await cookies(page, [{ name: "fake-pick", value: "refused" }]);
  await subtitleRow(page, "English").click();
  await expect(subtitleRow(page, "English")).toHaveAccessibleDescription(words["tracks.unavailable"]());
  await expect(subtitleRow(page, deaf)).toHaveAccessibleDescription("");
  await expect(page.locator(".player-tracks__note")).toHaveText("");
});

test("the subtitle that has just failed is the one read out, though one above it is already shut", async ({ page }) => {
  await cookies(page, [{ name: "fake-vtt", value: "failed" }]);
  await playWithPickedSubtitle(page);
  await openTracks(page);
  const said = page.locator(".player-tracks ~ [aria-live]");

  await cookies(page, [{ name: "fake-pick", value: "refused" }]);
  await subtitleRow(page, "English").click();
  await expect(said).toHaveText(words["tracks.unavailable"]());

  await cookies(page, [{ name: "fake-pick", value: "" }]);
  await subtitleRow(page, deaf).click();
  await expect(said).toHaveText(words["tracks.subtitlesNotLoaded"](), { timeout: givenUpWithin });

  // A second one the server can't deliver says the same words, and is still heard again.
  await cookies(page, [{ name: "fake-pick", value: "refused" }]);
  await page.evaluate(() => {
    const spoken: string[] = [];
    Object.assign(window, { spoken });
    const region = document.querySelector(".player-tracks ~ [aria-live]") as Element;
    new MutationObserver(() => spoken.push(region.textContent ?? "")).observe(region, { childList: true, characterData: true, subtree: true });
  });
  const spoken = () => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken);
  await subtitleColumn(page).getByRole("menuitemradio", { name: /^French/ }).click();
  await expect.poll(spoken).toContain(words["tracks.unavailable"]());
  await page.evaluate(() => (window as unknown as { spoken: string[] }).spoken.splice(0));
  await cookies(page, [{ name: "fake-pick", value: "refused" }]);
  await subtitleRow(page, deaf).click();
  await expect(subtitleRow(page, deaf)).toHaveAccessibleDescription(words["tracks.unavailable"]());
  await expect.poll(spoken).toContain(words["tracks.unavailable"]());
});

test("a subtitle that didn't load is read out as the menu opens, put in after the menu is there", async ({ page }) => {
  await cookies(page, [{ name: "fake-vtt", value: "failed" }]);
  await playWithPickedSubtitle(page);
  // It has failed before the menu is opened.
  await expect(page.locator(".player-notice").getByRole("status")).toContainText(words["player.lostSubtitles.title"]({ track: deaf }), { timeout: givenUpWithin });
  await page.evaluate(() => {
    const spoken: string[] = [];
    Object.assign(window, { spoken });
    new MutationObserver((records) => {
      for (const record of records) {
        const region = record.target instanceof Element ? record.target.closest("[aria-live=polite]") : record.target.parentElement?.closest("[aria-live=polite]");
        if (region?.textContent) spoken.push(region.textContent);
      }
    }).observe(document.body, { childList: true, characterData: true, subtree: true });
  });
  await openTracks(page);
  await expect.poll(() => page.evaluate(() => (window as unknown as { spoken: string[] }).spoken)).toContain(words["tracks.subtitlesNotLoaded"]());
});

for (const film of ["file", "converted"] as const) {
  test(`links on subtitles nobody picked, with no subtitle selected, show none and ask for none on a ${film} play`, async ({ page }) => {
    let asked = 0;
    page.on("request", (request) => {
      if (path(request).includes("/subtitles/")) asked += 1;
    });
    await cookies(page, [{ name: "fake-subtitle-links", value: "unselected" }, { name: "fake-film", value: film }]);
    await seedSignIn(page, page.request);
    await page.goto(titleRooms);
    await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
    await filmOpened(page);
    await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
    await expect.poll(() => shownCue(page)).toBe("");
    await openTracks(page);
    await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");
    expect(asked).toBe(0);
  });
}

test("a subtitle that gives up after Off was chosen leaves no note on a converted stream", async ({ page }) => {
  test.setTimeout(60_000);
  let gaveUp = false;
  page.on("requestfailed", (request) => {
    if (path(request).endsWith("/selected.vtt")) gaveUp = true;
  });
  await cookies(page, [{ name: "fake-film", value: "converted" }, { name: "fake-vtt", value: "stalled" }]);
  await playWithPickedSubtitle(page);
  await openTracks(page);
  await subtitleRow(page, words["tracks.off"]()).click();
  await expect.poll(() => gaveUp, { timeout: 20_000 }).toBe(true);
  await expect(page.locator(".player-tracks__note")).toHaveText("");
  await expect(subtitleRow(page, deaf)).toHaveAccessibleDescription("");
});

test("Back leaves the player and Forward opens the title page rather than playing the film again", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(titleRooms);
  await pick(page, "Audio English 5.1, AAC", "French 5.1, Opus");
  expect((await playFromTitle(page)).audioTrackId).toBe("rooms-fr");
  await filmOpened(page);

  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
  // Forward onto a player that is no longer live opens its title's page ready to play, and starts nothing.
  const bodies = playBodies(page);
  await page.goForward();
  await expect(page).toHaveURL(/\/title\/film-rooms$/);
  await expect(page.getByRole("button", { name: /^12 Rooms, Play, Ends at / })).toBeVisible();
  expect(bodies).toHaveLength(0);
});

const margins = `${fakeServerAddress}#/title/film-margins`;

test("a subtitle file beside the film is picked on the title page and its cues show", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(margins);
  await pick(page, "Subtitles Off", "German");
  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^Margins, Play, Ends at / }).click();
  expect(((await asked).postDataJSON() as PlayBody).subtitleTrackId).toBe("margins-german");

  await filmOpened(page);
  await expect.poll(() => shownCue(page), { timeout: 15_000 }).toMatch(/^Chosen subtitle /);
});

test("a subtitle file beside the film that the server chose can be turned off and on again", async ({ page }) => {
  const seed = await seedSignIn(page, page.request);
  const saved = await page.request.put(`${fakeServerAddress}api/v1/preferences/languages`, {
    headers: { "jellyscale-page-key": seed.key },
    data: { audioMode: "original", preferredAudioLanguage: null, subtitleMode: "always", preferredSubtitleLanguage: "deu" },
  });
  expect(saved.ok()).toBe(true);
  const bodies = playBodies(page);
  await page.goto(`${fakeServerAddress}#/watch/film-margins`);
  await filmOpened(page);
  await expect.poll(() => shownCue(page), { timeout: 15_000 }).toMatch(/^Chosen subtitle /);

  await openTracks(page);
  await expect(subtitleRow(page, "German")).toHaveAttribute("aria-checked", "true");
  await subtitleRow(page, words["tracks.off"]()).click();
  await expect.poll(() => shownCue(page)).toBe("");

  // The menu stays open after Off.
  await subtitleRow(page, "German").click();
  await expect.poll(() => shownCue(page), { timeout: 15_000 }).toMatch(/^Chosen subtitle /);
  expect(bodies.map((body) => body.subtitleTrackId)).toEqual([undefined]);
});
