import { expect, test, type Page, type Request } from "@playwright/test";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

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

const audioPill = (page: Page) => page.getByRole("button", { name: /^Audio / });
const subtitlePill = (page: Page) => page.getByRole("button", { name: /^Subtitles / });
const rows = (page: Page) => page.getByRole("menuitemradio");
const checkedRows = (page: Page) => page.getByRole("menuitemradio", { checked: true });

// French kept, then the commentary picked on the same page, and another version chosen.
async function pickCommentaryThenVersion(page: Page, beforeCommentary: () => Promise<unknown> = async () => undefined) {
  await signedIn(page);
  await roomsVersions(page, (first) => [first, smallerCopy(first)]);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  await page.getByRole("button", { name: "Audio English 5.1, AAC", exact: true }).click();
  await chooseAndKeep(page, /^French/);
  await beforeCommentary();
  await audioPill(page).click();
  await chooseAndKeep(page, /Commentary/);
  await chooseSmallerVersion(page);
}

test("after a pick and another version, a title page shows the pick just kept, which Play asks for", async ({ page }) => {
  await pickCommentaryThenVersion(page);
  await expect(audioPill(page)).toHaveText(/Commentary/);
  expect((await playAsked(page)).audioTrackId).toBe("rooms-commentary");
});

test("after a pick that wasn't kept and another version, a title page shows what is still kept, which Play asks for", async ({ page }) => {
  await pickCommentaryThenVersion(page, () => refuseSaves(page));
  await expect(audioPill(page)).toHaveText(/French/);
  expect((await playAsked(page)).audioTrackId).toBe("rooms-fr");
});

test("a title page names and marks the kept sound only another version has, and no kept subtitle that version lacks", async ({ page }) => {
  const key = await keptFrenchAndEnglishText(page);
  await expect(audioPill(page)).toHaveText(/French/);
  await expect(page.getByRole("button", { name: "Subtitles Off", exact: true })).toBeVisible();
  await audioPill(page).click();
  await expect(rows(page)).toHaveText([/^French/, /^English 5\.1/, /Commentary/, /^German/, /^Spanish/]);
  await expect(checkedRows(page)).toHaveText(/^French/);
  // Choosing the added row keeps that sound, as choosing any other does.
  await chooseAndKeep(page, /^French/);
  const kept = await page.request.get(`${fakeServerAddress}api/v1/titles/film-rooms/track-picks`, { headers: { "jellyscale-page-key": key } });
  expect(await kept.json()).toMatchObject({ audioTrackId: "rooms-fr" });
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

test("a track kept from another version's file is marked on its own row here, not listed twice", async ({ page }) => {
  await openWithKept(page, eachNamingItsOwn, "small-rooms-fr", "small-rooms-en-sub");
  await expect(audioPill(page)).toHaveText(/French/);
  await expect(subtitlePill(page)).toHaveText(/English/);
  await audioPill(page).click();
  await expect(rows(page).filter({ hasText: /^French/ })).toHaveCount(1);
  await expect(checkedRows(page)).toHaveText(/^French/);
  // Picking the checked row again stays with the file it stands for.
  await chooseAndKeep(page, /^French/);
  await subtitlePill(page).click();
  await expect(rows(page).filter({ hasText: /^English$/ })).toHaveCount(1);
  await expect(checkedRows(page)).toHaveText(/^English/);
  await chooseAndKeep(page, /^English(?! ·)/);
  const body = await playAsked(page);
  expect([body.audioTrackId, body.subtitleTrackId]).toEqual(["small-rooms-fr", "small-rooms-en-sub"]);
});

test("a sound picked from the list takes the place of the kept one only another version has", async ({ page }) => {
  await keptFrenchAndEnglishText(page);
  await audioPill(page).click();
  await chooseAndKeep(page, /^German/);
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
  await chooseAndKeep(page, /^German/);
  await expect(page.getByRole("button", { name: "Subtitles Off", exact: true })).toBeVisible();
  const body = await playAsked(page);
  expect([body.audioTrackId, body.subtitleTrackId]).toEqual(["rooms-dts", undefined]);
});
