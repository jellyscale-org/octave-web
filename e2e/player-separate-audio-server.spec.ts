import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { button, currentTime, rooms, video } from "./filmStarts.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A film the local fake of jellyscale sends as separate streams, as its contract has it: the picture in v and each
// sound in a<n> of its own, English in a0, French in a1 and the commentary in a2. The streams start 2 s into the film.
test.use({ storageState: emptyBrowser });

// Every request the page sends from here on whose path matches.
function sent(page: Page, path: RegExp): Request[] {
  const requests: Request[] = [];
  page.on("request", (request) => {
    if (path.test(new URL(request.url()).pathname)) requests.push(request);
  });
  return requests;
}

const reportsSent = (page: Page) => sent(page, /\/reports$/);
const renditions = (reports: readonly Request[]) => reports.map((report) => (report.postDataJSON() as { hlsRenditionId?: string }).hlsRenditionId);
// The streams whose segments or playlists were asked for.
const streams = (requests: readonly Request[]) => [...new Set(requests.map((request) => new URL(request.url()).pathname.split("/").at(-2)))].sort();
const streamParts = (page: Page) => sent(page, /\/(p1?|v|a\d)\/[^/]+$/);

async function playSeparate(page: Page, steer: Record<string, string> = {}) {
  const cookies = { "fake-film": "separate", "fake-report-every": "1000", ...steer };
  await page.context().addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/${rooms}`);
  await filmOpened(page);
  // Where the browser will not start a film with sound, the player waits on Play.
  const play = button(page, words["action.play"]());
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await play.click();
}

async function openTracks(page: Page) {
  await showTheBand(page);
  await button(page, words["action.subtitlesAndAudio"]()).click();
}

const soundRows = (page: Page) => page.getByRole("group", { name: words["heading.audio"]() }).getByRole("menuitemradio");

test("a film sent as separate streams plays with the server's sound, checked in the menu and named in every report", async ({ page }) => {
  const reports = reportsSent(page);
  const parts = streamParts(page);
  await playSeparate(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(3);

  await openTracks(page);
  // The film's own five sounds, and none of the stream's.
  await expect(soundRows(page)).toHaveCount(5);
  await expect(soundRows(page).filter({ hasText: /^English 5\.1/ })).toHaveAttribute("aria-checked", "true");
  await expect(soundRows(page).and(page.locator("[aria-checked=true]"))).toHaveCount(1);
  expect(streams(parts)).toEqual(["a0", "v"]);
  await expect.poll(() => reports.length).toBeGreaterThan(1);
  expect(renditions(reports).at(-1)).toBe("rooms-en");
  await expect(page.getByRole("alert")).toHaveCount(0);
});
