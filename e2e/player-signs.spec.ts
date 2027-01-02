import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { expectInUse, openList } from "./titleMore.ts";

// A release build signed in to the local fake of jellyscale. A signs and foreign words track in the sound's language
// shows without being picked.
test.use({ storageState: emptyBrowser });

const signs = "English · Signs & foreign";
const frenchSigns = "French · Signs & foreign";
const french = "French 5.1, Opus";

interface PlayBody {
  versionId?: string;
  subtitleTrackId?: string;
  preferredSubtitleLanguage?: string;
  subtitleMode?: string;
  showSigns?: boolean;
  subtitlesOff?: boolean;
}

// A Play that leaves the subtitles to the server, signs included.
const onlySigns = { track: undefined, language: undefined, mode: undefined, signs: true };
const asked = ({ subtitleTrackId, preferredSubtitleLanguage, subtitleMode, showSigns }: PlayBody) =>
  ({ track: subtitleTrackId, language: preferredSubtitleLanguage, mode: subtitleMode, signs: showSigns });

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
  const seed = await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/${title}`);
  await startPlaying(page);
  return seed;
}

// Watches as a profile whose saved languages are these.
async function watchWithSaved(page: Page, languages: Record<string, string | null>, title: string) {
  const seed = await seedSignIn(page, page.request);
  const saved = await page.request.put(`${fakeServerAddress}api/v1/preferences/languages`, {
    headers: { "jellyscale-page-key": seed.key },
    data: { audioMode: "original", preferredAudioLanguage: null, subtitleMode: "off", preferredSubtitleLanguage: null, ...languages },
  });
  expect(saved.ok()).toBe(true);
  await page.goto(`${fakeServerAddress}#/watch/${title}`);
  await startPlaying(page);
}

// The kept choices a page saves, which an automatic pick must never be one of.
function savedChoices(page: Page): string[] {
  const paths: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "PUT" && path.endsWith("/track-picks")) paths.push(path);
  });
  return paths;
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
  test(`signs in text show by themselves on a ${film === "file" ? "file" : "converted stream"}, and C hides them, then turns on the full track`, async ({ page }) => {
    if (film === "converted") await cookie(page, "fake-film", film);
    const bodies = playBodies(page);
    const saved = savedChoices(page);
    await watch(page, "film-signs");

    expect(bodies.map(asked)).toEqual([onlySigns]);
    await expect.poll(() => shownCue(page)).not.toBe("");
    await expectChecked(page, signs);
    await expect(page.getByText(words["player.lostSubtitles.body"]())).toHaveCount(0);

    await pressC(page);
    await expectOff(page);
    await expect.poll(() => shownCue(page)).toBe("");
    await pressC(page);
    await expectChecked(page, "English");
    expect(saved).toEqual([]);
  });

  test(`signs in pictures show by themselves on a ${film === "file" ? "file" : "converted stream"}, and C hides them, then turns on the full track`, async ({ page }) => {
    await cookie(page, "fake-pictures", "hd");
    if (film === "converted") await cookie(page, "fake-film", film);
    const bodies = playBodies(page);
    await watch(page, "film-signs-pictures");

    expect(bodies.map(asked)).toEqual([onlySigns]);
    await expect.poll(() => drawn(page)).toBe(true);
    await expectChecked(page, signs);

    await pressC(page);
    await expectOff(page);
    await expect(page.locator("canvas.player__subtitle-pictures")).toHaveCount(0);
    await pressC(page);
    await expectChecked(page, "English");
  });
}

test("a kept Off hides the signs too, and C shows them for this play alone", async ({ page }) => {
  const seed = await seedSignIn(page, page.request);
  const kept = await page.request.put(`${fakeServerAddress}api/v1/titles/film-signs-only/track-picks`, {
    headers: { "jellyscale-page-key": seed.key },
    data: { audioTrackId: null, subtitleTrackId: null, subtitlesOff: true },
  });
  expect(kept.ok()).toBe(true);
  const saved = savedChoices(page);
  await page.goto(`${fakeServerAddress}#/watch/film-signs-only`);
  await startPlaying(page);
  await expectOff(page);
  await pressC(page);
  await expectChecked(page, signs);
  await expect.poll(() => shownCue(page)).not.toBe("");
  expect(saved).toEqual([]);
});

test("Off holds through a seek and through a converted stream being started again", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  await cookie(page, "fake-report-every", "1000");
  const bodies = playBodies(page);
  const seed = await watch(page, "film-signs");
  await expectChecked(page, signs);
  await pressC(page);
  await expectOff(page);

  await page.keyboard.press("ArrowRight");
  await page.request.post(`${fakeServerAddress}fake/end-playbacks?session=${seed.session}`);
  await expect.poll(() => bodies.length, { timeout: 15_000 }).toBe(2);
  expect(bodies[1]?.subtitleTrackId).toBeUndefined();
  await expectOff(page);
});

test("signs that don't load by themselves are not the viewer's Off: later Plays ask for them again", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  await cookie(page, "fake-vtt", "failed");
  const bodies = playBodies(page);
  await watch(page, "film-signs");
  // A failure that may pass is asked about again for ten seconds before the subtitle is given up.
  await expect(page.getByText(words["player.lostSubtitles.body"]())).toBeVisible({ timeout: 20_000 });

  // The browser can't decode the stream after all, so the film plays again by itself.
  await video(page).evaluate((element: HTMLVideoElement) => {
    Object.defineProperty(element, "error", { value: { code: 4 }, configurable: true });
    element.dispatchEvent(new Event("error"));
  });
  await expect.poll(() => bodies.length).toBe(2);
  await page.reload();
  await startPlaying(page);

  await expect.poll(() => bodies.length).toBe(3);
  expect(bodies.map((body) => [body.subtitlesOff, body.showSigns])).toEqual([[undefined, true], [undefined, true], [undefined, true]]);
});

test("a start in the saved sound's language shows the signs of that language", async ({ page }) => {
  const bodies = playBodies(page);
  await watchWithSaved(page, { audioMode: "preferred", preferredAudioLanguage: "fra" }, "film-signs");

  expect(bodies.map(asked)).toEqual([onlySigns]);
  await expectChecked(page, frenchSigns);
});

const signsFilms = [
  { kind: "text", id: "film-signs", name: "Signposts", full: "signs-full" },
  { kind: "pictures", id: "film-signs-pictures", name: "Billboards", full: "billboards-full" },
];

for (const film of ["file", "converted"]) {
  const on = film === "file" ? "a file" : "a converted stream";
  for (const { kind, id, name, full } of signsFilms) {
    test(`the viewer's own pick comes before signs in ${kind} on ${on}`, async ({ page }) => {
      await cookie(page, "fake-pictures", "hd");
      if (film === "converted") await cookie(page, "fake-film", film);
      const bodies = playBodies(page);
      await seedSignIn(page, page.request);
      await page.goto(`${fakeServerAddress}#/title/${id}`);
      await openList(page, new RegExp(`^${words["heading.subtitles"]()} `));
      await page.getByRole("menuitemradio", { name: "English", exact: true }).click();
      await page.getByRole("button", { name: `${name}, ${words["action.play"]()}` }).click();
      await startPlaying(page);

      expect(bodies.map((body) => body.subtitleTrackId)).toEqual([full]);
      await expectChecked(page, "English");
    });

    test(`subtitles the saved language always calls for come before signs in ${kind} on ${on}`, async ({ page }) => {
      await cookie(page, "fake-pictures", "hd");
      if (film === "converted") await cookie(page, "fake-film", film);
      const bodies = playBodies(page);
      await watchWithSaved(page, { subtitleMode: "always", preferredSubtitleLanguage: "eng" }, id);

      expect(bodies.map(asked)).toEqual([{ track: undefined, language: "eng", mode: "always", signs: true }]);
      await expectChecked(page, "English");
    });
  }

  test(`signs this browser can't show, text or pictures, are not picked on ${on}, and nothing is said of them`, async ({ page }) => {
    if (film === "converted") await cookie(page, "fake-film", film);
    const bodies = playBodies(page);
    await watch(page, "film-signs-beside");

    expect(bodies.map((body) => body.subtitleTrackId)).toEqual([undefined]);
    await expectOff(page);
    await expect(page.getByText(words["player.lostSubtitles.body"]())).toHaveCount(0);
  });
}

test("where the saved subtitles aren't needed for this sound, the signs show instead", async ({ page }) => {
  const bodies = playBodies(page);
  await watchWithSaved(page, { subtitleMode: "when-needed", preferredSubtitleLanguage: "eng" }, "film-signs");

  expect(bodies.map(asked)).toEqual([{ track: undefined, language: "eng", mode: "when-needed", signs: true }]);
  await expectChecked(page, signs);
});

test("where the saved subtitle language isn't there, the signs show and the menu still says so", async ({ page }) => {
  await watchWithSaved(page, { subtitleMode: "always", preferredSubtitleLanguage: "spa" }, "film-signs");

  await openTracks(page);
  await expect(row(page, signs)).toHaveAttribute("aria-checked", "true");
  const menu = page.getByRole("menu", { name: words["heading.subtitlesAndAudio"]() });
  await expect(menu.getByText(words["tracks.noSubtitlesInLanguage"]({ language: "Spanish" }))).toBeVisible();
});

test("another sound brings the signs of its language, and none after the viewer's Off", async ({ page }) => {
  const bodies = playBodies(page);
  const kept: unknown[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/track-picks")) kept.push(request.postDataJSON());
  });
  await watch(page, "film-signs");
  const pickSound = async (name: string) => {
    await openTracks(page);
    const sent = page.waitForRequest(isPlay);
    await column(page, words["heading.audio"]()).getByRole("menuitemradio", { name, exact: true }).click();
    await sent;
    await page.keyboard.press("Escape");
  };

  await pickSound(french);
  await expectChecked(page, frenchSigns);
  expect(bodies.slice(1).map(asked)).toEqual([onlySigns]);
  // The sound is the viewer's pick and is kept; the signs that came with it are not.
  await expect.poll(() => kept).toEqual([expect.objectContaining({ subtitleTrackId: null })]);

  await pressC(page);
  await expectOff(page);
  await pickSound("English 5.1, AAC");
  await expectOff(page);
  expect(bodies.at(-1)?.subtitleTrackId).toBeUndefined();
});

test("signs the server has yet to make ready show after a second Play, and the first is ended unopened", async ({ page }) => {
  await cookie(page, "fake-signs", "not-yet");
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

test("signs a busy server didn't send leave the film playing, saying so, and can still be chosen", async ({ page }) => {
  await cookie(page, "fake-pick", "machines-busy");
  await watch(page, "film-signs");

  await expect(page.getByText(words["player.lostSubtitles.title"]({ track: signs }))).toBeVisible();
  await expect(page.getByText(words["player.lostSubtitles.body"]())).toBeVisible();
  await openTracks(page);
  await expect(row(page, signs)).not.toHaveAttribute("aria-disabled", "true");
  await expect(row(page, signs)).toHaveAccessibleDescription(words["tracks.subtitlesNotLoaded"]());
  await expect(offRow(page)).toHaveAttribute("aria-checked", "true");

  await page.context().clearCookies({ name: "fake-pick" });
  await row(page, signs).click();
  await expect(row(page, signs)).toHaveAttribute("aria-checked", "true");
  await expect(row(page, signs)).toHaveAccessibleDescription("");
});

test("signs that didn't come at the start show once the stream is started again", async ({ page }) => {
  await cookie(page, "fake-film", "converted");
  await cookie(page, "fake-report-every", "1000");
  await cookie(page, "fake-pick", "machines-busy");
  const bodies = playBodies(page);
  const seed = await watch(page, "film-signs-versions");
  await expectOff(page);

  await page.context().clearCookies({ name: "fake-pick" });
  await page.request.post(`${fakeServerAddress}fake/end-playbacks?session=${seed.session}`);
  await expect.poll(() => bodies.map((body) => body.subtitleTrackId), { timeout: 15_000 }).toEqual([undefined, "waymarks-signs", undefined]);
  await expect.poll(() => shownCue(page), { timeout: 15_000 }).not.toBe("");
  await expectChecked(page, signs);
});

// Ends the playing stream, so the player starts another, and waits for that one to play.
async function startAgain(page: Page, session: string) {
  const link = () => video(page).evaluate((element: HTMLVideoElement) => element.currentSrc);
  const before = await link();
  await page.request.post(`${fakeServerAddress}fake/end-playbacks?session=${session}`);
  await expect.poll(link, { timeout: 15_000 }).not.toBe(before);
  await startPlaying(page);
}

// A converted film the server is too busy to send signs for, watched until that has been said once.
async function toldOnceOfMissedSigns(page: Page) {
  await cookie(page, "fake-film", "converted");
  await cookie(page, "fake-report-every", "1000");
  await cookie(page, "fake-pick", "machines-busy");
  const seed = await watch(page, "film-signs-versions");
  const notice = page.getByText(words["player.lostSubtitles.title"]({ track: signs }));
  await expect(notice).toBeVisible();
  await expect(notice).toBeHidden({ timeout: 15_000 });
  return { seed, notice };
}

test("signs that don't come again are not told of again, their row still saying so", async ({ page }) => {
  const { seed, notice } = await toldOnceOfMissedSigns(page);

  await startAgain(page, seed.session);
  await expect(notice).toBeHidden();
  await openTracks(page);
  await expect(row(page, signs)).toHaveAccessibleDescription(words["tracks.subtitlesNotLoaded"]());
});

test("signs already told of are not told of again after Try again", async ({ page }) => {
  const { seed, notice } = await toldOnceOfMissedSigns(page);

  // The stream started again is refused, so the error screen takes the player's place.
  await cookie(page, "fake-play", "failed");
  await page.request.post(`${fakeServerAddress}fake/end-playbacks?session=${seed.session}`);
  const tryAgain = page.getByRole("button", { name: words["action.tryAgain"](), exact: true });
  await expect(tryAgain).toBeVisible({ timeout: 15_000 });
  await page.context().clearCookies({ name: "fake-play" });
  await tryAgain.click();
  await startPlaying(page);
  await expect(notice).toBeHidden();
  await openTracks(page);
  await expect(row(page, signs)).toHaveAccessibleDescription(words["tracks.subtitlesNotLoaded"]());
});

test("signs that don't come after they have shown are told of again", async ({ page }) => {
  const { seed, notice } = await toldOnceOfMissedSigns(page);

  await page.context().clearCookies({ name: "fake-pick" });
  await startAgain(page, seed.session);
  await expectChecked(page, signs);

  await cookie(page, "fake-pick", "machines-busy");
  await startAgain(page, seed.session);
  await expect(notice).toBeVisible();
});

test("with no full track, C brings back the signs it turned off", async ({ page }) => {
  const saved = savedChoices(page);
  await watch(page, "film-signs-only");
  await expectChecked(page, signs);

  await pressC(page);
  await expectOff(page);
  await pressC(page);
  await expectChecked(page, signs);
  expect(saved).toEqual([]);
});

test("signs the server can't send leave the film playing, saying the subtitles are off", async ({ page }) => {
  await cookie(page, "fake-pick", "refused");
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/film-signs`);
  await startPlaying(page);

  await expect(page.getByText(words["player.lostSubtitles.title"]({ track: signs }))).toBeVisible();
  await expect(page.getByText(words["player.lostSubtitles.body"]())).toBeVisible();
  await openTracks(page);
  await expect(row(page, signs)).toHaveAttribute("aria-disabled", "true");
  await expect(row(page, signs)).toHaveAccessibleDescription(words["tracks.unavailable"]());
  await expect(offRow(page)).toHaveAttribute("aria-checked", "true");
});

test("the title page's Subtitles names the signs Play would start, follows its Audio, and Off there hides them", async ({ page }) => {
  const bodies = playBodies(page);
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/film-signs`);
  await expectInUse(page, `${words["heading.subtitles"]()} ${signs}`);

  await openList(page, new RegExp(`^${words["heading.audio"]()} `));
  await page.getByRole("menuitemradio", { name: "French 5.1, Opus", exact: true }).click();

  await openList(page, `${words["heading.subtitles"]()} ${frenchSigns}`);
  await page.getByRole("menuitemradio", { name: words["tracks.off"](), exact: true }).click();
  await page.getByRole("button", { name: `Signposts, ${words["action.play"]()}` }).click();
  await startPlaying(page);
  expect(bodies.map((body) => body.subtitleTrackId)).toEqual([undefined]);
  await expectOff(page);
});
