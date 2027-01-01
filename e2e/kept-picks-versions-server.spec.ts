import { expect, test, type Page, type Request } from "@playwright/test";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { expectInUse, openList } from "./titleMore.ts";

// Title pages of a film with two versions, in a release build signed in to the local fake of jellyscale: what the
// pickers name and mark is what Play asks for, whichever version holds it.
test.use({ storageState: emptyBrowser });

interface PlayBody {
  audioTrackId?: string;
  subtitleTrackId?: string;
}

interface Listed extends Record<string, unknown> {
  tracks: { id: string }[];
}

function isPlay(request: Request): boolean {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

const signedIn = async (page: Page) => (await seedSignIn(page, page.request)).key;

// 12 Rooms answered with the versions a server with two files of the film would list.
const roomsVersions = (page: Page, versions: (first: Listed) => unknown[]) =>
  page.route("**/api/v1/titles/film-rooms", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ status: 200, json: { ...body, versions: versions(body.versions[0]) } });
  });

const smallerCopy = (first: Listed) => ({ ...first, id: "rooms-small", picture: { ...(first["picture"] as object), width: 1280, height: 720 } });

// The later version the only one with French.
const frenchOnTheSmallerCopy = (first: Listed, onlyThere: readonly string[] = []) => [
  { ...first, tracks: first.tracks.filter((track) => track.id !== "rooms-fr" && !onlyThere.includes(track.id)) },
  { ...smallerCopy(first), tracks: first.tracks.filter((track) => track.id === "rooms-fr" || onlyThere.includes(track.id)) },
];

// Both versions with every track, each file naming its own.
const eachNamingItsOwn = (first: Listed) => [first, { ...smallerCopy(first), tracks: first.tracks.map((track) => ({ ...track, id: `small-${track.id}` })) }];

async function openWithKept(page: Page, versions: (first: Listed) => unknown[], audioTrackId: string, subtitleTrackId: string) {
  const key = await signedIn(page);
  await roomsVersions(page, versions);
  const saved = await page.request.put(`${fakeServerAddress}api/v1/titles/film-rooms/track-picks`, {
    headers: { "jellyscale-page-key": key },
    data: { audioTrackId, subtitleTrackId },
  });
  expect(saved.ok()).toBe(true);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  return key;
}

async function keptFrenchAndEnglishText(page: Page, onlyOnTheSmallerCopy: readonly string[] = []) {
  return openWithKept(page, (first) => frenchOnTheSmallerCopy(first, onlyOnTheSmallerCopy), "rooms-fr", "rooms-en-sub");
}

// A choice, and the server's answer that it is kept.
async function chooseAndKeep(page: Page, name: RegExp) {
  const kept = page.waitForResponse((response) => response.request().method() === "PUT" && response.url().endsWith("/track-picks"));
  await page.getByRole("menuitemradio", { name }).click();
  await kept;
}

const refuseSaves = (page: Page) => page.context().route(/\/track-picks$/, (route) =>
  (route.request().method() === "PUT" ? route.fulfill({ status: 503 }) : route.continue()));

async function chooseSmallerVersion(page: Page) {
  await openList(page, "Version 4K");
  await page.getByRole("menuitemradio", { name: "720p" }).click();
}

// What the title page's Play asks for.
async function playAsked(page: Page): Promise<PlayBody> {
  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^12 Rooms, Play(,|$)/ }).click();
  return (await asked).postDataJSON() as PlayBody;
}

const audioRow = /^Audio /;
const subtitlesRow = /^Subtitles /;
const rows = (page: Page) => page.getByRole("menuitemradio");
const checkedRows = (page: Page) => page.getByRole("menuitemradio", { checked: true });

// French kept, then the commentary picked on the same page, and another version chosen.
async function pickCommentaryThenVersion(page: Page, beforeCommentary: () => Promise<unknown> = async () => undefined) {
  await signedIn(page);
  await roomsVersions(page, (first) => [first, smallerCopy(first)]);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  await openList(page, "Audio English 5.1, AAC");
  await chooseAndKeep(page, /^French/);
  await beforeCommentary();
  await openList(page, audioRow);
  await chooseAndKeep(page, /Commentary/);
  await chooseSmallerVersion(page);
}

test("after a pick and another version, a title page shows the pick just kept, which Play asks for", async ({ page }) => {
  await pickCommentaryThenVersion(page);
  await expectInUse(page, /^Audio .*Commentary/);
  expect((await playAsked(page)).audioTrackId).toBe("rooms-commentary");
});

test("after a pick that wasn't kept and another version, a title page shows what is still kept, which Play asks for", async ({ page }) => {
  await pickCommentaryThenVersion(page, () => refuseSaves(page));
  await expectInUse(page, /^Audio .*French/);
  expect((await playAsked(page)).audioTrackId).toBe("rooms-fr");
});

test("a title page names and marks the kept sound only another version has, and no kept subtitle that version lacks", async ({ page }) => {
  const key = await keptFrenchAndEnglishText(page);
  await expectInUse(page, /^Audio French/, "Subtitles Off");
  await openList(page, audioRow);
  await expect(rows(page)).toHaveText([/^French/, /^English 5\.1/, /Commentary/, /^German/, /^Spanish/]);
  // A commentary's sound is said beneath its name.
  await expect(page.getByRole("menuitemradio", { name: "Commentary", exact: true })).toHaveAccessibleDescription("English stereo, Dolby Digital Plus");
  await expect(checkedRows(page)).toHaveText(/^French/);
  // Choosing the added row keeps that sound, as choosing any other does.
  await chooseAndKeep(page, /^French/);
  const kept = await page.request.get(`${fakeServerAddress}api/v1/titles/film-rooms/track-picks`, { headers: { "jellyscale-page-key": key } });
  expect(await kept.json()).toMatchObject({ audioTrackId: "rooms-fr" });
  expect((await playAsked(page)).audioTrackId).toBe("rooms-fr");
});

test("a title page names and marks the kept subtitle only another version has, beside its sound", async ({ page }) => {
  await keptFrenchAndEnglishText(page, ["rooms-en-sub"]);
  await expectInUse(page, /^Audio French/, /^Subtitles English/);
  await openList(page, subtitlesRow);
  await expect(checkedRows(page)).toHaveText(/^English/);
  await expect(rows(page).filter({ hasText: /^English$/ })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const body = await playAsked(page);
  expect([body.audioTrackId, body.subtitleTrackId]).toEqual(["rooms-fr", "rooms-en-sub"]);
});

test("a track kept from another version's file is marked on its own row here, not listed twice", async ({ page }) => {
  await openWithKept(page, eachNamingItsOwn, "small-rooms-fr", "small-rooms-en-sub");
  await expectInUse(page, /^Audio French/, /^Subtitles English/);
  await openList(page, audioRow);
  await expect(rows(page).filter({ hasText: /^French/ })).toHaveCount(1);
  await expect(checkedRows(page)).toHaveText(/^French/);
  // Picking the checked row again stays with the file it stands for.
  await chooseAndKeep(page, /^French/);
  await openList(page, subtitlesRow);
  await expect(rows(page).filter({ hasText: /^English$/ })).toHaveCount(1);
  await expect(checkedRows(page)).toHaveText(/^English/);
  await chooseAndKeep(page, /^English(?! ·)/);
  const body = await playAsked(page);
  expect([body.audioTrackId, body.subtitleTrackId]).toEqual(["small-rooms-fr", "small-rooms-en-sub"]);
});

test("a sound picked from the list takes the place of the kept one only another version has", async ({ page }) => {
  await keptFrenchAndEnglishText(page);
  await openList(page, audioRow);
  await chooseAndKeep(page, /^German/);
  await expectInUse(page, /^Audio .*German/);
  await openList(page, audioRow);
  await expect(rows(page).filter({ hasText: /^French/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  expect((await playAsked(page)).audioTrackId).toBe("rooms-dts");
});

test("a picked sound the server doesn't keep still decides which subtitle is named", async ({ page }) => {
  await keptFrenchAndEnglishText(page, ["rooms-en-sub"]);
  await expectInUse(page, /^Subtitles English/);
  await refuseSaves(page);
  await openList(page, audioRow);
  await chooseAndKeep(page, /^German/);
  await expectInUse(page, "Subtitles Off");
  const body = await playAsked(page);
  expect([body.audioTrackId, body.subtitleTrackId]).toEqual(["rooms-dts", undefined]);
});
