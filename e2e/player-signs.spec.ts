import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale. A signs and foreign words track in the sound's language
// shows without being picked.
test.use({ storageState: emptyBrowser });

const signs = "English · Signs & foreign";
const frenchSigns = "French · Signs & foreign";
const french = "French 5.1, Opus";

interface PlayBody {
  versionId?: string;
  subtitleTrackId?: string;
}

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const shownCue = (page: Page) =>
  video(page).evaluate((element: HTMLVideoElement) => {
    const showing = [...element.textTracks].find((track) => track.mode === "showing");
    const cue = showing?.activeCues?.[0];
    return cue instanceof VTTCue ? cue.text : "";
  });
const drawn = (page: Page) =>
  page.locator("canvas.player__subtitle-pictures").evaluate((canvas: HTMLCanvasElement) => {
    if (canvas.width === 0 || canvas.height === 0) return false;
    const data = canvas.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
    return data?.some((value, index) => index % 4 === 3 && value > 0) ?? false;
  });
const column = (page: Page, heading: string) => page.getByRole("group", { name: heading });
const row = (page: Page, name: string) => column(page, words["heading.subtitles"]()).getByRole("menuitemradio", { name, exact: true });
const offRow = (page: Page) => row(page, words["tracks.off"]());

const isPlay = (request: Request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";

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

async function watch(page: Page, title: string) {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/${title}`);
  await startPlaying(page);
}

async function openTracks(page: Page) {
  await showTheBand(page);
  const menu = page.getByRole("menu", { name: words["heading.subtitlesAndAudio"]() });
  if (await menu.isVisible()) return;
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(column(page, words["heading.subtitles"]())).toBeVisible();
}

async function expectChecked(page: Page, name: string) {
  await openTracks(page);
  await expect(row(page, name)).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
}

async function expectOff(page: Page) {
  await openTracks(page);
  await expect(offRow(page)).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
}

async function pressC(page: Page) {
  await showTheBand(page);
  await page.keyboard.press("c");
}

for (const film of ["file", "converted"]) {
  test(`signs in text show by themselves on a ${film === "file" ? "file" : "converted stream"}, with no notice`, async ({ page }) => {
    if (film === "converted") await cookie(page, "fake-film", film);
    const bodies = playBodies(page);
    await watch(page, "film-signs");

    expect(bodies.map((body) => body.subtitleTrackId)).toEqual(["signs-english"]);
    await expect.poll(() => shownCue(page)).not.toBe("");
    await expectChecked(page, signs);
    await expect(page.getByText(words["player.lostSubtitles.body"]())).toHaveCount(0);
  });

  test(`signs in pictures show by themselves on a ${film === "file" ? "file" : "converted stream"}`, async ({ page }) => {
    await cookie(page, "fake-pictures", "hd");
    if (film === "converted") await cookie(page, "fake-film", film);
    const bodies = playBodies(page);
    await watch(page, "film-signs-pictures");

    expect(bodies.map((body) => body.subtitleTrackId)).toEqual(["billboards-signs"]);
    await expect.poll(() => drawn(page)).toBe(true);
    await expectChecked(page, signs);
  });
}

test("C hides signs that showed by themselves, then turns on the full track", async ({ page }) => {
  await watch(page, "film-signs");
  await expectChecked(page, signs);

  await pressC(page);
  await expectOff(page);
  await expect.poll(() => shownCue(page)).toBe("");
  await pressC(page);
  await expectChecked(page, "English");
});

test("another sound brings the signs of its language, and none after the viewer's Off", async ({ page }) => {
  const bodies = playBodies(page);
  await watch(page, "film-signs");
  const pickSound = async (name: string) => {
    await openTracks(page);
    const asked = page.waitForRequest(isPlay);
    await column(page, words["heading.audio"]()).getByRole("menuitemradio", { name, exact: true }).click();
    await asked;
    await page.keyboard.press("Escape");
  };

  await pickSound(french);
  await expectChecked(page, frenchSigns);
  expect(bodies.at(-1)?.subtitleTrackId).toBe("signs-french");

  await pressC(page);
  await expectOff(page);
  await pickSound("English 5.1, AAC");
  await expectOff(page);
  expect(bodies.at(-1)?.subtitleTrackId).toBeUndefined();
});

test("with versions to choose between, one film plays with its signs after a second Play, and the first is ended unopened", async ({ page }) => {
  const bodies = playBodies(page);
  const ended: string[] = [];
  const answered: string[] = [];
  const links: string[] = [];
  const fetched: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "DELETE" && path.startsWith("/api/v1/playbacks/")) ended.push(path.split("/").at(-1) ?? "");
    if (path.startsWith("/api/stream/")) fetched.push(path);
  });
  page.on("response", (response) => {
    if (!isPlay(response.request())) return;
    void response.json().then((body: { id: string; link: string }) => {
      answered.push(body.id);
      links.push(body.link);
    });
  });
  await watch(page, "film-signs-versions");

  expect(bodies.map((body) => [body.versionId, body.subtitleTrackId])).toEqual([[undefined, undefined], ["waymarks-4k", "waymarks-signs"]]);
  await expect.poll(() => ended).toEqual([answered[0]]);
  const unopened = (links[0] ?? "").split("/").slice(0, -1).join("/");
  expect(fetched.filter((path) => path.startsWith(unopened))).toEqual([]);
  await expectChecked(page, signs);
});

test("signs the server can't send leave the film playing, saying the subtitles are off", async ({ page }) => {
  await cookie(page, "fake-pick", "refused");
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/film-signs`);
  await startPlaying(page);

  await expect(page.getByText(words["player.lostSubtitles.title"]({ track: signs }))).toBeVisible();
  await openTracks(page);
  await expect(row(page, signs)).toHaveAttribute("aria-disabled", "true");
  await expect(offRow(page)).toHaveAttribute("aria-checked", "true");
});

test("the title page's pill names the signs Play would start, follows the Audio pill, and Off there hides them", async ({ page }) => {
  const bodies = playBodies(page);
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/film-signs`);
  const pill = page.getByRole("button", { name: new RegExp(`^${words["heading.subtitles"]()}`) });
  await expect(pill).toContainText(signs);

  await page.getByRole("button", { name: new RegExp(`^${words["heading.audio"]()}`) }).click();
  // The title page names a sound without its codec.
  await page.getByRole("menuitemradio", { name: "French 5.1", exact: true }).click();
  await expect(pill).toContainText(frenchSigns);

  await pill.click();
  await page.getByRole("menuitemradio", { name: words["tracks.off"](), exact: true }).click();
  await page.getByRole("button", { name: `Signposts, ${words["action.play"]()}` }).click();
  await startPlaying(page);
  expect(bodies.map((body) => body.subtitleTrackId)).toEqual([undefined]);
  await expectOff(page);
});
