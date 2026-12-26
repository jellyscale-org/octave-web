import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { words } from "../src/words.ts";
import { expectBarSaysResumed, expectOpenedInFull, holdPlace, signInWithPlace } from "./filmStarts.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, which delivers 12 Rooms' Japanese subtitle of pictures
// with a published set of cues. The film is 30 s long; in the set "hd", cues made for a 1920×1038 canvas
// show at 0–2 s, 3–8 s, 10–12 s, 15–18 s (one line at the top and one at the foot), 20–26 s (two cues overlapping
// from 22 to 24) and nowhere else.
test.use({ storageState: emptyBrowser });

const watchRooms = `${fakeServerAddress}#/watch/film-rooms`;
// Where each line of the set sits down the picture, as a part of the canvas height.
const top = { from: 60 / 1038, to: 128 / 1038 };
const middle = { from: 485 / 1038, to: 553 / 1038 };
const foot = { from: 850 / 1038, to: 918 / 1038 };

const video = (page: Page) => page.locator("video");
const overlay = (page: Page) => page.locator("canvas.player__subtitle-pictures");

async function cookie(page: Page, name: string, value: string) {
  await page.context().addCookies([{ name, value, url: fakeServerAddress }]);
}

async function watchPaused(page: Page) {
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await filmOpened(page);
  if (await video(page).evaluate((element: HTMLVideoElement) => !element.paused)) {
    await showTheBand(page);
    await page.getByRole("button", { name: words["action.pause"](), exact: true }).click();
  }
}

const subtitleRow = (page: Page, name: string) =>
  page.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name, exact: true });

async function openTracks(page: Page) {
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
}

// The viewer picks the subtitle of pictures, and the menu is closed again.
async function watchPictures(page: Page) {
  await watchPaused(page);
  await openTracks(page);
  await subtitleRow(page, "Japanese").click();
  await expect(subtitleRow(page, "Japanese")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
}

// A click on the timeline at a place in the film, as a viewer makes it.
async function clickTimeline(page: Page, seconds: number) {
  await showTheBand(page);
  const box = await page.getByRole("slider", { name: words["player.timeline"]() }).boundingBox();
  if (!box) throw new Error("The timeline has no box");
  await page.mouse.click(box.x + (box.width * seconds) / 30, box.y + box.height / 2);
}

// Which of the set's three lines are drawn; "elsewhere" for a picture anywhere a line of the set is not.
function drawnLines(page: Page): Promise<string[]> {
  return overlay(page).evaluate((canvas: HTMLCanvasElement, places) => {
    const context = canvas.getContext("2d");
    if (!context || canvas.width === 0 || canvas.height === 0) return [];
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const found = new Set<string>();
    for (let row = 0; row < canvas.height; row += 1) {
      const from = row * canvas.width * 4;
      if (!data.subarray(from, from + canvas.width * 4).some((value, index) => index % 4 === 3 && value > 0)) continue;
      const height = (row + 0.5) / canvas.height;
      const place = Object.entries(places).find(([, span]) => height >= span.from - 0.002 && height <= span.to + 0.002);
      found.add(place?.[0] ?? "elsewhere");
    }
    return [...found];
  }, { top, middle, foot });
}

async function showsLines(page: Page, seconds: number, lines: string[]) {
  await clickTimeline(page, seconds);
  await expect.poll(() => drawnLines(page), { message: `at ${seconds} s` }).toEqual(lines);
}

for (const film of ["film", "converted", "late"]) {
  test(`pictures show at the film's own time on the ${film} film, where they were made, through seeks back and forth`, async ({ page }) => {
    await cookie(page, "fake-pictures", "hd");
    await cookie(page, "fake-film", film);
    await watchPictures(page);

    await showsLines(page, 4, ["foot"]);
    await showsLines(page, 9, []);
    await showsLines(page, 16.5, ["top", "foot"]);
    await showsLines(page, 23, ["top", "middle", "foot"]);
    await showsLines(page, 11, ["foot"]);
    await showsLines(page, 28, []);
    await showsLines(page, 16.5, ["top", "foot"]);
  });
}

// A film left where a line shows is paused at its first frame there, so the picture can be looked at.
const pauseAsItPlays = () => document.addEventListener("playing", (event) => (event.target as HTMLVideoElement).pause(), true);
const source = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentSrc);

test("after another sound starts the stream again, the pictures show the lines for the place the film is at", async ({ page }) => {
  await cookie(page, "fake-pictures", "hd");
  await watchPictures(page);
  await showsLines(page, 16.5, ["top", "foot"]);
  const before = await source(page);
  await page.evaluate(pauseAsItPlays);

  await openTracks(page);
  const french = page.getByRole("group", { name: words["heading.audio"]() }).getByRole("menuitemradio", { name: "French 5.1, Opus", exact: true });
  await french.click();
  await expect.poll(() => source(page)).not.toBe(before);
  await expect(french).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, "Japanese")).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect.poll(() => drawnLines(page)).toEqual(["top", "foot"]);
});

test("a film resumed after a reload shows the lines for the place it resumes at", async ({ page }) => {
  await cookie(page, "fake-pictures", "hd");
  await cookie(page, "fake-film", "converted");
  await watchPictures(page);
  const reported = page.waitForRequest((request) => /\/playbacks\/[^/]+\/reports$/.test(request.url())
    && (request.postDataJSON() as { positionMs: number }).positionMs >= 16_000);
  await showsLines(page, 16.5, ["top", "foot"]);
  await reported;

  await page.addInitScript(pauseAsItPlays);
  await page.reload();
  await filmOpened(page);
  await expect.poll(() => drawnLines(page)).toEqual(["top", "foot"]);
});

// Holds what the address matches until it is let go.
async function hold(page: Page, address: string) {
  let letGo = () => undefined as void;
  const gone = new Promise<void>((resolve) => { letGo = resolve; });
  await page.route(address, async (route) => {
    await gone;
    await route.continue();
  });
  return letGo;
}

for (const [film, address] of [["film", "**/api/stream/v1/playbacks/*/film.mp4"], ["converted", "**/api/stream/v1/playbacks/*/p/**"], ["late", "**/api/stream/v1/playbacks/*/film.webm"]] as const) {
  test(`a place picked before the first picture is in is where the ${film} film goes`, async ({ page }) => {
    await cookie(page, "fake-pictures", "hd");
    await cookie(page, "fake-film", film);
    await watchPaused(page);
    const letGo = await hold(page, address);
    const waiting = page.waitForRequest(address);
    await openTracks(page);
    await subtitleRow(page, "Japanese").click();
    await waiting;
    await page.keyboard.press("Escape");
    await clickTimeline(page, 16.5);
    letGo();

    await expect.poll(() => drawnLines(page)).toEqual(["top", "foot"]);
  });
}

for (const next of [words["tracks.off"](), "English"]) {
  test(`choosing ${next} while the pictures load stops asking for them, and nothing of them shows`, async ({ page }) => {
    await cookie(page, "fake-pictures", "hd");
    await holdManifest(page);
    const canceled = page.waitForEvent("requestfailed", (request) => request.url().endsWith("/bitmap/manifest.json"));
    await watchPictures(page);

    await openTracks(page);
    await subtitleRow(page, next).click();
    await canceled;
    await expect(subtitleRow(page, next)).toHaveAttribute("aria-checked", "true");
    await expect(overlay(page)).toHaveCount(0);
    await expect(notice(page)).toHaveText("");
  });
}

test("the pictures keep to the picture's box on a window of another shape", async ({ page }) => {
  await cookie(page, "fake-pictures", "hd");
  await watchPictures(page);
  await showsLines(page, 4, ["foot"]);

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await overlay(page).boundingBox()).toEqual(await video(page).boundingBox());
  await expect.poll(() => drawnLines(page)).toEqual(["foot"]);
});

test("a picture that can't be read is left out and the ones beside it still show", async ({ page }) => {
  await cookie(page, "fake-pictures", "hd");
  const pack = readFileSync(new URL("../spec/contract/fixtures/subtitles/bitmap/hd/windows/0.pack", import.meta.url));
  // The first line of the cue with two: its header is left whole and everything after it is wiped.
  pack.fill(0, 1981 + 24, 2538);
  await page.route("**/bitmap/windows/0.pack", (route) => route.fulfill({ body: pack, contentType: "application/octet-stream" }));
  await watchPictures(page);

  await showsLines(page, 16.5, ["foot"]);
  await showsLines(page, 4, ["foot"]);
});

test("while the film plays in the small window no picture is left on the page, and it returns with the film", async ({ page, browserName }) => {
  test.skip(browserName === "firefox", "Firefox gives a page no picture-in-picture of its own");
  await cookie(page, "fake-pictures", "hd");
  await watchPictures(page);
  await showsLines(page, 4, ["foot"]);

  const button = page.getByRole("button", { name: words["action.pictureInPicture"]() });
  await showTheBand(page);
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => drawnLines(page)).toEqual([]);

  await showTheBand(page);
  await button.click();
  await expect.poll(() => drawnLines(page)).toEqual(["foot"]);
});

test("the track of pictures is a row like any other, described as one caption settings don't change", async ({ page }) => {
  await cookie(page, "fake-pictures", "hd");
  await watchPaused(page);
  await openTracks(page);

  const japanese = subtitleRow(page, "Japanese");
  await expect(japanese).not.toHaveAttribute("aria-disabled", "true");
  await expect(japanese).toHaveAccessibleDescription(words["tracks.subtitlesAsPictures"]());
  await japanese.focus();
  const asked = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/api/v1/playbacks"));
  await page.keyboard.press("Enter");
  expect(((await asked).postDataJSON() as { subtitleTrackId?: string }).subtitleTrackId).toBe("rooms-pictures");
  await expect(japanese).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await showsLines(page, 4, ["foot"]);
});

const notice = (page: Page) => page.locator(".player-notice").getByRole("status");
const lost = `${words["player.lostSubtitles.title"]({ track: "Japanese" })}${words["player.lostSubtitles.body"]()}`;
const small = `${words["player.smallWindow.title"]()}${words["player.smallWindow.body"]()}`;

// The list of cues is held until the test says how the server answers it, so a failure comes with the menu closed.
async function holdManifest(page: Page) {
  let answer: (refusal: { status: number; json: object } | undefined) => void = () => undefined;
  const answered = new Promise<{ status: number; json: object } | undefined>((resolve) => {
    answer = resolve;
  });
  await page.route("**/bitmap/manifest.json", async (route) => {
    const refusal = await answered;
    await (refusal ? route.fulfill(refusal) : route.continue());
  });
  return answer;
}

test("a picture track that doesn't load goes off, says so over the film and on its row, and choosing it again tries again", async ({ page }) => {
  await cookie(page, "fake-pictures", "hd");
  const answer = await holdManifest(page);
  await watchPictures(page);
  await expect(notice(page)).toHaveText("");

  answer({ status: 404, json: {} });
  await expect(notice(page)).toHaveText(lost);
  await openTracks(page);
  await expect(notice(page)).toHaveText("");
  await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");
  const japanese = subtitleRow(page, "Japanese");
  await expect(japanese).toHaveAccessibleDescription(new RegExp(words["tracks.subtitlesNotLoaded"]()));
  await expect(japanese).not.toHaveAttribute("aria-disabled", "true");

  await page.unroute("**/bitmap/manifest.json");
  await japanese.click();
  await expect(japanese).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await showsLines(page, 4, ["foot"]);
});

test("the note about lost subtitles is gone after six seconds", async ({ page }) => {
  await cookie(page, "fake-pictures", "hd");
  const answer = await holdManifest(page);
  await watchPictures(page);

  answer({ status: 404, json: {} });
  await expect(notice(page)).toHaveText(lost);
  await expect(notice(page)).toHaveText("", { timeout: 8_000 });
});

test("a track the server can't deliver can't be chosen for the rest of the play, and leaves the sound free to change", async ({ page }) => {
  await cookie(page, "fake-pictures", "hd");
  const answer = await holdManifest(page);
  await watchPictures(page);

  answer({ status: 409, json: { service: "jellyscale", reason: "track-unavailable", action: "choose-another" } });
  await expect(notice(page)).toHaveText(lost);
  await openTracks(page);
  const japanese = subtitleRow(page, "Japanese");
  await expect(japanese).toHaveAttribute("aria-disabled", "true");
  await expect(japanese).toHaveAccessibleDescription(new RegExp(words["tracks.unavailable"]()));
  // Said to a screen reader as the menu opens on it.
  await expect(page.locator(".player-tracks ~ [aria-live]")).toHaveText(words["tracks.unavailable"]());

  const asked = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/api/v1/playbacks"));
  await page.getByRole("group", { name: words["heading.audio"]() }).getByRole("menuitemradio", { name: /^French/ }).click();
  expect(((await asked).postDataJSON() as { subtitleTrackId?: string }).subtitleTrackId).toBeUndefined();
  await expect(japanese).toHaveAttribute("aria-disabled", "true");
  await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");

  // The key that turns subtitles back on takes another track, never the one that can't be delivered.
  await page.keyboard.press("Escape");
  const next = page.waitForRequest((request) => request.method() === "POST" && request.url().endsWith("/api/v1/playbacks"));
  await page.keyboard.press("c");
  expect(((await next).postDataJSON() as { subtitleTrackId?: string }).subtitleTrackId).not.toBe("rooms-pictures");
});

test.describe("the small window", () => {
  test.skip(({ browserName }) => browserName === "firefox", "Firefox gives a page no picture-in-picture of its own");

  const button = (page: Page) => page.getByRole("button", { name: words["action.pictureInPicture"]() });

  async function toggleSmallWindow(page: Page, pressed: "true" | "false") {
    await showTheBand(page);
    await button(page).click();
    await expect(button(page)).toHaveAttribute("aria-pressed", pressed);
  }

  test("the page says once a play that these subtitles can't show there", async ({ page }) => {
    await cookie(page, "fake-pictures", "hd");
    await watchPictures(page);
    await showsLines(page, 4, ["foot"]);
    await expect(notice(page)).toHaveText("");

    await toggleSmallWindow(page, "true");
    await expect(notice(page)).toHaveText(small);
    await expect(notice(page)).toHaveText("", { timeout: 8_000 });
    await toggleSmallWindow(page, "false");
    await toggleSmallWindow(page, "true");
    await expect(notice(page)).toHaveText("");
  });

  test("a picture subtitle chosen while the film is there says it once the menu has closed", async ({ page }) => {
    await cookie(page, "fake-pictures", "hd");
    await watchPaused(page);
    await toggleSmallWindow(page, "true");
    await openTracks(page);
    await subtitleRow(page, "Japanese").click();
    await expect(subtitleRow(page, "Japanese")).toHaveAttribute("aria-checked", "true");
    await expect(notice(page)).toHaveText("");
    await page.keyboard.press("Escape");
    await expect(notice(page)).toHaveText(small);
  });
});

const slow = `${words["player.slowSubtitles.title"]({ track: "Japanese" })}${words["player.slowSubtitles.body"]()}`;
const loading = new RegExp(words["player.loading"]());

// The server answers that it is still reading until the test lets it.
async function holdReading(page: Page): Promise<() => void> {
  let reading = true;
  await page.route("**/bitmap/**", (route) => (reading ? route.fulfill({ status: 503, headers: { "Retry-After": "1" }, json: {} }) : route.continue()));
  return () => {
    reading = false;
  };
}

test("a first pick the server is still reading says so on its row, then over the film, and shows once read", async ({ page }) => {
  await cookie(page, "fake-pictures", "hd");
  const read = await holdReading(page);
  await watchPictures(page);

  await openTracks(page);
  const japanese = subtitleRow(page, "Japanese");
  await expect(japanese).toHaveAccessibleDescription(loading);
  await expect(japanese).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(notice(page)).toHaveText("");
  await expect(notice(page)).toHaveText(slow, { timeout: 12_000 });
  await expect(notice(page)).toHaveText("", { timeout: 8_000 });

  read();
  await showsLines(page, 4, ["foot"]);
  await openTracks(page);
  await expect(japanese).not.toHaveAccessibleDescription(loading);
});

test("a film long on its way to its place opens in full before it says its subtitles are still being read", async ({ page }) => {
  test.setTimeout(60_000);
  await signInWithPlace(page, "film-rooms", 7);
  const arrive = await holdPlace(page);
  await holdReading(page);
  await page.goto(watchRooms);
  await expect(video(page)).toHaveAttribute("src", /./);
  await openTracks(page);
  await subtitleRow(page, "Japanese").click();
  await expect(subtitleRow(page, "Japanese")).toHaveAccessibleDescription(loading);
  await page.keyboard.press("Escape");
  // Every step of the opening at which the notice had words.
  await page.evaluate(() => {
    const said: (string | undefined)[] = [];
    Object.assign(window, { said });
    new MutationObserver(() => {
      if (document.querySelector(".player-notice [role=status]")?.textContent) said.push(document.querySelector<HTMLElement>(".player")?.dataset["opening"]);
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  // Past the ten seconds, with the lights still turning.
  await page.waitForTimeout(11_000);
  await expect(page.locator(".player")).toHaveAttribute("data-opening", "waiting");
  await arrive();

  await expectOpenedInFull(page, 7);
  await expect(notice(page)).toHaveText(slow);
  expect(new Set(await page.evaluate(() => (window as unknown as { said: (string | undefined)[] }).said))).toEqual(new Set([undefined]));
  await expectBarSaysResumed(page, "0:07");
});

test("with the menu open when ten seconds pass nothing is said over the film, and the row keeps its line", async ({ page }) => {
  await cookie(page, "fake-pictures", "hd");
  const read = await holdReading(page);
  await watchPictures(page);
  await openTracks(page);
  const japanese = subtitleRow(page, "Japanese");
  await expect(japanese).toHaveAccessibleDescription(loading);
  await page.waitForTimeout(10_500);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await expect(notice(page)).toHaveText("");

  await openTracks(page);
  const held = await japanese.boundingBox();
  read();
  await expect(japanese).not.toHaveAccessibleDescription(loading);
  expect(await japanese.boundingBox()).toEqual(held);
});

test("signs and foreign speech that shows by itself says nothing while it is read, and does once chosen by hand", async ({ page }) => {
  // The server chooses the track; the app sent no pick of it.
  await page.route("**/api/v1/playbacks", (route) =>
    route.continue({ postData: { ...(route.request().postDataJSON() as object), subtitleTrackId: "reels-forced-pictures" } }));
  await holdReading(page);
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/film-reels`);
  await filmOpened(page);
  const name = "French · Signs & foreign";
  await openTracks(page);
  await expect(subtitleRow(page, name)).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(11_000);
  await expect(notice(page)).toHaveText("");

  await page.unroute("**/api/v1/playbacks");
  await openTracks(page);
  await subtitleRow(page, words["tracks.off"]()).click();
  await subtitleRow(page, name).click();
  await expect(subtitleRow(page, name)).toHaveAttribute("aria-checked", "true");
  await page.keyboard.press("Escape");
  await expect(notice(page)).toHaveText(words["player.slowSubtitles.title"]({ track: name }) + words["player.slowSubtitles.body"](), { timeout: 12_000 });
});

test("turning them off while they are read ends the asking, and picking them again waits for them anew", async ({ page }) => {
  await cookie(page, "fake-pictures", "hd");
  const read = await holdReading(page);
  let asked = 0;
  page.on("request", (request) => {
    if (request.url().includes("/bitmap/")) asked += 1;
  });
  await watchPictures(page);
  await openTracks(page);
  const japanese = subtitleRow(page, "Japanese");
  await expect(japanese).toHaveAccessibleDescription(loading);

  await subtitleRow(page, words["tracks.off"]()).click();
  await expect(japanese).not.toHaveAccessibleDescription(loading);
  const before = asked;
  await page.waitForTimeout(2_500);
  expect(asked).toBe(before);

  await japanese.click();
  await expect(japanese).toHaveAccessibleDescription(loading);
  await page.keyboard.press("Escape");
  read();
  await showsLines(page, 4, ["foot"]);
});
