import type { Page, Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { button, rooms, video } from "./filmStarts.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A film the local fake of jellyscale sends as separate streams, as its contract has it: the picture in v and each
// sound in a<n> of its own, English in a0, French in a1 and the commentary in a2. The streams start 2 s into the film.

// Every request the page sends from here on whose path matches.
export function sent(page: Page, path: RegExp): Request[] {
  const requests: Request[] = [];
  page.on("request", (request) => {
    if (path.test(new URL(request.url()).pathname)) requests.push(request);
  });
  return requests;
}

export const reportsSent = (page: Page) => sent(page, /\/reports$/);
export const renditions = (reports: readonly Request[]) =>
  reports.map((report) => (report.postDataJSON() as { hlsRenditionId?: string }).hlsRenditionId);
export const lastRendition = (reports: readonly Request[]) => () => renditions(reports).at(-1);
// The streams whose segments or playlists were asked for.
export const streams = (requests: readonly Request[]) =>
  [...new Set(requests.map((request) => new URL(request.url()).pathname.split("/").at(-2)))].sort();
export const streamParts = (page: Page) => sent(page, /\/(p1?|v|a\d)\/[^/]+$/);

export async function openSeparate(page: Page, steer: Record<string, string> = {}) {
  const cookies = { "fake-film": "separate", "fake-report-every": "1000", ...steer };
  await page.context().addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/${rooms}`);
}

// Where the browser will not start a film with sound, the player waits on Play.
export async function startOpened(page: Page) {
  await filmOpened(page);
  const play = button(page, words["action.play"]());
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await play.click();
}

export async function playSeparate(page: Page, steer: Record<string, string> = {}) {
  await openSeparate(page, steer);
  await startOpened(page);
}

export async function openTracks(page: Page) {
  await showTheBand(page);
  await button(page, words["action.subtitlesAndAudio"]()).click();
}

export const soundRows = (page: Page) => page.getByRole("group", { name: words["heading.audio"]() }).getByRole("menuitemradio");
export const soundRow = (page: Page, name: RegExp) => soundRows(page).filter({ hasText: name });
export const french = /^French/;
export const bufferedPast = (page: Page) =>
  video(page).evaluate((element: HTMLVideoElement) => element.buffered.end(element.buffered.length - 1));
