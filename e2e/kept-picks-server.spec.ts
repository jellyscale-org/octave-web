import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { untrusted } from "../src/data/untrusted.ts";
import { words } from "../src/words.ts";
import { filmOpened, screenReady, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, which keeps each profile's audio and subtitle choice for a
// title and never applies it. Saltmarsh Radio's episodes name their tracks apart.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const episode = (number: number) => `${fakeServerAddress}#/watch/saltmarsh-1-${number}`;
const keptForShow = words["tracks.keptFor"]({ title: untrusted("Saltmarsh Radio") ?? "" });
const keptStorage = "octave.web.kept-tracks.1";
const nothingKept = { audioTrackId: null, subtitleTrackId: null };

interface PlayBody {
  audioTrackId?: string;
  subtitleTrackId?: string;
}

function isPlay(request: Request): boolean {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

function playBodies(page: Page): PlayBody[] {
  const bodies: PlayBody[] = [];
  page.on("request", (request) => {
    if (isPlay(request)) bodies.push(request.postDataJSON() as PlayBody);
  });
  return bodies;
}

const sent = (bodies: readonly PlayBody[]) => [bodies.at(-1)?.audioTrackId, bodies.at(-1)?.subtitleTrackId];

async function signedIn(page: Page, cookies: Record<string, string> = {}) {
  await page.context().addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
  return (await seedSignIn(page, page.request)).key;
}

// What the server keeps for a title, asked as the page asks.
async function keptOnServer(page: Page, key: string, titleId: string): Promise<unknown> {
  const answer = await page.request.get(`${fakeServerAddress}api/v1/titles/${titleId}/track-picks`, { headers: { "jellyscale-page-key": key } });
  return answer.json();
}

const group = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const subtitleRow = (page: Page, name: string) => group(page, words["heading.subtitles"]()).getByRole("menuitemradio", { name, exact: true });
const audioRow = (page: Page, name: RegExp) => group(page, words["heading.audio"]()).getByRole("menuitemradio", { name });
const panel = (page: Page) => page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
const keptLine = (page: Page) => panel(page).getByText(/^Kept for /);
const showing = (page: Page) => page.locator("video").evaluate((element: HTMLVideoElement) => element.currentTime);

async function play(page: Page, address: string) {
  await page.goto(`${fakeServerAddress}#/`);
  await screenReady(page, "Home");
  await page.goto(address);
  await filmOpened(page);
  if (await page.locator("video").evaluate((element: HTMLVideoElement) => element.paused)) {
    await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  }
  await expect.poll(() => showing(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
}

async function openTracks(page: Page) {
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(panel(page)).toBeVisible();
}

// A choice, and the server's answer that it is kept.
async function chooseAndKeep(page: Page, row: ReturnType<typeof subtitleRow>) {
  const kept = page.waitForResponse((response) => response.request().method() === "PUT" && response.url().endsWith("/track-picks"));
  await row.click();
  await kept;
}

test("a sound and a subtitle chosen for one episode play again, and in the next, and the panel says they are kept", async ({ page }) => {
  const bodies = playBodies(page);
  const key = await signedIn(page);
  await play(page, episode(1));
  await openTracks(page);
  await expect(keptLine(page)).toHaveCount(0);

  await chooseAndKeep(page, audioRow(page, /^French/));
  await chooseAndKeep(page, subtitleRow(page, "English"));
  await expect(keptLine(page)).toHaveText(keptForShow);
  expect(await keptOnServer(page, key, "show-saltmarsh")).toEqual({ audioTrackId: "salt1-fr", subtitleTrackId: "salt1-sub-en" });

  await play(page, episode(1));
  expect(sent(bodies)).toEqual(["salt1-fr", "salt1-sub-en"]);
  await play(page, episode(2));
  expect(sent(bodies)).toEqual(["salt2-fr", "salt2-sub-en"]);
  await openTracks(page);
  await expect(keptLine(page)).toHaveText(keptForShow);
  await expect(panel(page)).toHaveAccessibleDescription(keptForShow);
  await expect(audioRow(page, /^French/)).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, "English")).toHaveAttribute("aria-checked", "true");
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
});

test("the next episode taken from the player starts on what the show keeps", async ({ page }) => {
  const bodies = playBodies(page);
  await signedIn(page);
  await play(page, episode(1));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));
  await page.keyboard.press("Escape");

  await page.keyboard.press("Shift+N");
  await expect.poll(() => sent(bodies)[0]).toBe("salt2-fr");
  await filmOpened(page);
  await openTracks(page);
  await expect(keptLine(page)).toHaveText(keptForShow);
  await expect(audioRow(page, /^French/)).toHaveAttribute("aria-checked", "true");
});

test("an episode with no matching track plays without them and says nothing", async ({ page }) => {
  const bodies = playBodies(page);
  await signedIn(page);
  await play(page, episode(1));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));

  await play(page, episode(3));
  expect(sent(bodies)).toEqual([undefined, undefined]);
  await openTracks(page);
  await expect(audioRow(page, /^English/)).toHaveAttribute("aria-checked", "true");
  await expect(keptLine(page)).toHaveCount(0);
});

test("choosing Off keeps no subtitle, and the sound stays kept", async ({ page }) => {
  const bodies = playBodies(page);
  const key = await signedIn(page);
  await play(page, episode(1));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));
  await chooseAndKeep(page, subtitleRow(page, "English"));
  await chooseAndKeep(page, subtitleRow(page, words["tracks.off"]()));
  expect(await keptOnServer(page, key, "show-saltmarsh")).toEqual({ audioTrackId: "salt1-fr", subtitleTrackId: null });

  await play(page, episode(2));
  expect(sent(bodies)).toEqual(["salt2-fr", undefined]);
});

test("the C key is for this play only: it neither keeps a subtitle nor forgets the kept one", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/track-picks")) writes.push(request.url());
  });
  const bodies = playBodies(page);
  const key = await signedIn(page);
  await play(page, episode(1));
  await page.keyboard.press("c");
  await expect.poll(() => bodies.at(-1)?.subtitleTrackId).toBeDefined();
  await openTracks(page);
  await expect(group(page, words["heading.subtitles"]()).getByRole("menuitemradio", { checked: true })).not.toHaveText(words["tracks.off"]());
  expect(writes).toEqual([]);
  await chooseAndKeep(page, subtitleRow(page, "French"));
  await expect(keptLine(page)).toHaveText(keptForShow);
  await page.keyboard.press("Escape");
  await page.keyboard.press("c");
  await expect(panel(page)).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(await keptOnServer(page, key, "show-saltmarsh")).toEqual({ audioTrackId: null, subtitleTrackId: "salt1-sub-fr" });
});

test("a choice on a title page is kept as the player's is, for a film or for the whole show", async ({ page }) => {
  const bodies = playBodies(page);
  const key = await signedIn(page);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  await page.getByRole("button", { name: "Audio English 5.1", exact: true }).click();
  await chooseAndKeep(page, page.getByRole("menuitemradio", { name: /^French/ }));
  expect(await keptOnServer(page, key, "film-rooms")).toEqual({ audioTrackId: "rooms-fr", subtitleTrackId: null });
  await page.reload();
  await expect(page.getByRole("button", { name: /^Audio French/ })).toBeVisible();

  await page.goto(`${fakeServerAddress}#/title/show-saltmarsh`);
  await page.getByRole("button", { name: /^Audio English/ }).click();
  await chooseAndKeep(page, page.getByRole("menuitemradio", { name: /^French/ }));
  await play(page, episode(2));
  expect(sent(bodies)).toEqual(["salt2-fr", undefined]);
});

test("a title page shows the choice Play will use, one kept for another episode's file too", async ({ page }) => {
  await signedIn(page);
  await play(page, episode(2));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));
  await chooseAndKeep(page, subtitleRow(page, "English"));

  await page.goto(`${fakeServerAddress}#/title/show-saltmarsh`);
  await expect(page.getByRole("button", { name: /^Audio French/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Subtitles English", exact: true })).toBeVisible();
});

test("with nothing kept, a title page's Audio shows the profile's language, and a kept choice comes before it", async ({ page }) => {
  const bodies = playBodies(page);
  const key = await signedIn(page);
  const saved = await page.request.put(`${fakeServerAddress}api/v1/preferences/languages`, {
    headers: { "jellyscale-page-key": key },
    data: { audioMode: "preferred", preferredAudioLanguage: "fra", subtitleMode: "off", preferredSubtitleLanguage: null },
  });
  expect(saved.ok()).toBe(true);
  await page.goto(`${fakeServerAddress}#/title/show-saltmarsh`);
  await expect(page.getByRole("button", { name: /^Audio French/ })).toBeVisible();
  await play(page, episode(1));
  expect(sent(bodies)).toEqual(["salt1-fr", undefined]);

  await page.goto(`${fakeServerAddress}#/title/show-saltmarsh`);
  await page.getByRole("button", { name: /^Audio French/ }).click();
  await chooseAndKeep(page, page.getByRole("menuitemradio", { name: /^English/ }));
  await page.reload();
  await expect(page.getByRole("button", { name: /^Audio English/ })).toBeVisible();
});

test("another profile has its own choices, and switching forgets what this browser knew of the first's", async ({ page }) => {
  const bodies = playBodies(page);
  await signedIn(page, { "fake-profiles": "Maya,Sam" });
  await play(page, episode(1));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));
  // What the track is like is remembered once the server has answered the save, not with the request.
  await expect.poll(() => page.evaluate((name) => localStorage.getItem(name), keptStorage)).not.toBeNull();

  await page.goto(`${fakeServerAddress}#/`);
  await screenReady(page, "Home");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Switch profile/ }).click();
  await page.getByRole("menuitemradio", { name: "Sam" }).click();
  await expect(page.getByRole("button", { name: "Account", exact: true })).toHaveText("S");
  expect(await page.evaluate((name) => localStorage.getItem(name), keptStorage)).toBeNull();

  await play(page, episode(2));
  expect(sent(bodies)).toEqual([undefined, undefined]);
  await openTracks(page);
  await expect(keptLine(page)).toHaveCount(0);
});

test("signing out leaves nothing of the kept tracks in this browser", async ({ page }) => {
  await signedIn(page);
  await play(page, episode(1));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));

  await page.goto(`${fakeServerAddress}#/`);
  await screenReady(page, "Home");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.getByRole("dialog", { name: "Sign out?" }).getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "You’re signed out" })).toBeVisible();
  expect(await page.evaluate((name) => localStorage.getItem(name), keptStorage)).toBeNull();
});

// The server answers every save with a failure, and still answers reads.
const refuseSaves = (page: Page) => page.context().route(/\/track-picks$/, (route) =>
  route.request().method() === "PUT" ? route.fulfill({ status: 503, json: { service: "jellyscale", reason: "unavailable", action: "retry" } }) : route.continue());

test("a save the server doesn't take keeps nothing and says nothing, and the choice still plays", async ({ page }) => {
  const bodies = playBodies(page);
  const key = await signedIn(page);
  await refuseSaves(page);
  await play(page, episode(1));
  await openTracks(page);
  const asked = page.waitForRequest(isPlay);
  await chooseAndKeep(page, audioRow(page, /^French/));
  await asked;
  await expect(audioRow(page, /^French/)).toHaveAttribute("aria-checked", "true");
  await expect(keptLine(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.goto(`${fakeServerAddress}#/title/show-saltmarsh`);
  await expect(page.getByRole("button", { name: /^Audio English/ })).toBeVisible();
  expect(sent(bodies)).toEqual(["salt1-fr", undefined]);
  expect(await keptOnServer(page, key, "show-saltmarsh")).toEqual(nothingKept);
});

// 12 Rooms answered with the versions a server with two files of the film would list.
const roomsVersions = (page: Page, versions: (first: Record<string, unknown> & { tracks: { id: string }[] }) => unknown[]) =>
  page.route("**/api/v1/titles/film-rooms", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ status: 200, json: { ...body, versions: versions(body.versions[0]) } });
  });

const smallerCopy = (first: Record<string, unknown>) => ({ ...first, id: "rooms-small", picture: { ...(first["picture"] as object), width: 1280, height: 720 } });

async function chooseSmallerVersion(page: Page) {
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Version 4K" }).click();
  await page.getByRole("menuitemradio", { name: "720p" }).click();
}

// What the title page's Play asks for.
async function playAsked(page: Page): Promise<PlayBody> {
  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^12 Rooms, Play(,|$)/ }).click();
  return (await asked).postDataJSON() as PlayBody;
}

// French kept, then the commentary picked on the same page, and another version chosen.
async function pickCommentaryThenVersion(page: Page, beforeCommentary: () => Promise<unknown> = async () => undefined) {
  await signedIn(page);
  await roomsVersions(page, (first) => [first, smallerCopy(first)]);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  await page.getByRole("button", { name: "Audio English 5.1", exact: true }).click();
  await chooseAndKeep(page, page.getByRole("menuitemradio", { name: /^French/ }));
  await beforeCommentary();
  await page.getByRole("button", { name: /^Audio French/ }).click();
  await chooseAndKeep(page, page.getByRole("menuitemradio", { name: /commentary/ }));
  await chooseSmallerVersion(page);
}

test("after a pick and another version, a title page shows the pick just kept, which Play asks for", async ({ page }) => {
  await pickCommentaryThenVersion(page);
  await expect(page.getByRole("button", { name: /^Audio .*commentary/ })).toBeVisible();
  expect((await playAsked(page)).audioTrackId).toBe("rooms-commentary");
});

test("after a pick that wasn't kept and another version, a title page shows what is still kept, which Play asks for", async ({ page }) => {
  await pickCommentaryThenVersion(page, () => refuseSaves(page));
  await expect(page.getByRole("button", { name: /^Audio French/ })).toBeVisible();
  expect((await playAsked(page)).audioTrackId).toBe("rooms-fr");
});

// 12 Rooms as two versions, the later one the only one with French.
type Listed = Record<string, unknown> & { tracks: { id: string }[] };
const frenchOnTheSmallerCopy = (first: Listed, onlyThere: readonly string[] = []) => [
  { ...first, tracks: first.tracks.filter((track) => track.id !== "rooms-fr" && !onlyThere.includes(track.id)) },
  { ...smallerCopy(first), tracks: first.tracks.filter((track) => track.id === "rooms-fr" || onlyThere.includes(track.id)) },
];

async function keptFrenchAndEnglishText(page: Page, onlyOnTheSmallerCopy: readonly string[] = []) {
  const key = await signedIn(page);
  await roomsVersions(page, (first) => frenchOnTheSmallerCopy(first, onlyOnTheSmallerCopy));
  const saved = await page.request.put(`${fakeServerAddress}api/v1/titles/film-rooms/track-picks`, {
    headers: { "jellyscale-page-key": key },
    data: { audioTrackId: "rooms-fr", subtitleTrackId: "rooms-en-sub" },
  });
  expect(saved.ok()).toBe(true);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  return key;
}

const audioPill = (page: Page) => page.getByRole("button", { name: /^Audio / });
const subtitlePill = (page: Page) => page.getByRole("button", { name: /^Subtitles / });
const rows = (page: Page) => page.getByRole("menuitemradio");
const checkedRows = (page: Page) => page.getByRole("menuitemradio", { checked: true });

test("a title page names and marks the kept sound only another version has, and no kept subtitle that version lacks", async ({ page }) => {
  const key = await keptFrenchAndEnglishText(page);
  await expect(audioPill(page)).toHaveText(/French/);
  await expect(page.getByRole("button", { name: "Subtitles Off", exact: true })).toBeVisible();
  await audioPill(page).click();
  await expect(rows(page)).toHaveText([/^French/, /^English 5\.1/, /commentary/, /^German/, /^Spanish/]);
  await expect(checkedRows(page)).toHaveText(/^French/);
  // Choosing the added row keeps that sound, as choosing any other does.
  await chooseAndKeep(page, checkedRows(page));
  expect(await keptOnServer(page, key, "film-rooms")).toMatchObject({ audioTrackId: "rooms-fr" });
  expect((await playAsked(page)).audioTrackId).toBe("rooms-fr");
});

test("a title page names and marks the kept subtitle only another version has, beside its sound", async ({ page }) => {
  await keptFrenchAndEnglishText(page, ["rooms-en-sub"]);
  await expect(audioPill(page)).toHaveText(/French/);
  await expect(subtitlePill(page)).toHaveText(/English/);
  await subtitlePill(page).click();
  await expect(checkedRows(page)).toHaveText(/^English/);
  await expect(rows(page).filter({ hasText: /^English$/ })).toHaveCount(1);
  await page.keyboard.press("Escape");
  const body = await playAsked(page);
  expect([body.audioTrackId, body.subtitleTrackId]).toEqual(["rooms-fr", "rooms-en-sub"]);
});

test("a sound picked from the list takes the place of the kept one only another version has", async ({ page }) => {
  await keptFrenchAndEnglishText(page);
  await audioPill(page).click();
  await chooseAndKeep(page, page.getByRole("menuitemradio", { name: /^German/ }));
  await expect(audioPill(page)).toHaveText(/German/);
  await audioPill(page).click();
  await expect(rows(page).filter({ hasText: /^French/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  expect((await playAsked(page)).audioTrackId).toBe("rooms-dts");
});

test("a picked sound the server doesn't keep still decides which subtitle is named", async ({ page }) => {
  await keptFrenchAndEnglishText(page, ["rooms-en-sub"]);
  await expect(subtitlePill(page)).toHaveText(/English/);
  await refuseSaves(page);
  await audioPill(page).click();
  await chooseAndKeep(page, page.getByRole("menuitemradio", { name: /^German/ }));
  await expect(page.getByRole("button", { name: "Subtitles Off", exact: true })).toBeVisible();
  const body = await playAsked(page);
  expect([body.audioTrackId, body.subtitleTrackId]).toEqual(["rooms-dts", undefined]);
});

test("in the sheet the line sits directly under its heading", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page);
  await play(page, episode(1));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));
  await expect(keptLine(page)).toBeVisible();
  const heading = await panel(page).getByRole("heading").boundingBox();
  const line = await keptLine(page).boundingBox();
  const subtitles = await group(page, words["heading.subtitles"]()).boundingBox();
  expect(line?.y ?? 0).toBeGreaterThanOrEqual((heading?.y ?? 0) + (heading?.height ?? 0));
  expect((line?.y ?? 0) + (line?.height ?? 0)).toBeLessThanOrEqual(subtitles?.y ?? 0);
});
