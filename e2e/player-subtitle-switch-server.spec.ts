import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { watchPolicy } from "./violations.ts";

// A film whose every subtitle has a link of its own, English and French as text, Spanish and Japanese as pictures, so
// the player switches between them by itself. The cues of text say which track they are of.
test.use({ storageState: emptyBrowser });

const video = (page: Page) => page.locator("video");
const row = (page: Page, name: string) =>
  page.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name, exact: true });

// The paths of the requests the page sends from here on that match.
function sent(page: Page, matching: RegExp): string[] {
  const paths: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (matching.test(path)) paths.push(path.split("/subtitles/").at(-1) ?? "");
  });
  return paths;
}

// A picture track's list is read again when its pictures arrive before it does, which no viewer notices. Only a repeat
// straight after counts as that: going back to a track later is a fetch of its own.
const withoutRereads = (paths: string[]) => paths.filter((path, index) => !(path.endsWith("manifest.json") && path === paths[index - 1]));

async function playTongues(page: Page, steer: Record<string, string>) {
  const cookies = { "fake-subtitle-links": "unselected", ...steer };
  await page.context().addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/film-tongues`);
  await filmOpened(page);
  // Where the browser will not start a film with sound, the player waits on Play.
  const play = page.getByRole("button", { name: words["action.play"](), exact: true });
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await play.click();
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.5);
}

// Notes anything a viewer would see or hear as the film starting over: emptied, stopped or taken back.
async function watchRestarts(page: Page) {
  await video(page).evaluate((element: HTMLVideoElement) => {
    const note = (what: string) => element.setAttribute("data-restarts", `${element.getAttribute("data-restarts") ?? ""} ${what}`);
    let last = element.currentTime;
    for (const event of ["emptied", "pause", "waiting", "seeking"]) element.addEventListener(event, () => note(event));
    element.addEventListener("timeupdate", () => {
      if (element.currentTime < last) note("back");
      last = element.currentTime;
    });
  });
  return () => video(page).getAttribute("data-restarts");
}

async function choose(page: Page, name: string) {
  await showTheBand(page);
  const menu = page.getByRole("menu", { name: words["heading.subtitlesAndAudio"]() });
  if (!(await menu.isVisible())) await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await row(page, name).click();
  await expect(row(page, name)).toHaveAttribute("aria-checked", "true");
}

// The track every text subtitle showing is of, as its cues say, whichever cue the film is at.
const textShowing = (page: Page) =>
  video(page).evaluate((element: HTMLVideoElement) =>
    [...element.textTracks].filter((track) => track.mode === "showing").map((track) => (track.cues?.[0] as VTTCue | undefined)?.text.split(" ")[0]));
const pictures = (page: Page) => page.locator("canvas.player__subtitle-pictures");

for (const film of ["film", "converted"]) {
  test(`switching subtitles, text and pictures, never stops or restarts the ${film} film, and fetches only the one picked`, async ({ page }) => {
    const violations = await watchPolicy(page);
    const plays = sent(page, /\/api\/v1\/playbacks$/);
    const fetched = sent(page, /\/(text\.vtt|selected\.vtt|manifest\.json)$/);
    await playTongues(page, { "fake-film": film });
    const restarts = await watchRestarts(page);

    await choose(page, "English");
    await expect.poll(() => textShowing(page)).toEqual(["tongues-english"]);
    await choose(page, "French");
    await expect.poll(() => textShowing(page)).toEqual(["tongues-french"]);
    await choose(page, "Spanish");
    await expect(pictures(page)).toHaveCount(1);
    expect(await textShowing(page)).toEqual([]);
    await choose(page, "Japanese");
    await expect.poll(() => fetched).toContain("tongues-japanese/bitmap/manifest.json");
    await expect(pictures(page)).toHaveCount(1);
    await choose(page, "English");
    await expect.poll(() => textShowing(page)).toEqual(["tongues-english"]);
    await expect(pictures(page)).toHaveCount(0);
    // A phone's own full-screen player lists the video's tracks, so none is there twice.
    const listed = await video(page).evaluate((element: HTMLVideoElement) => [...element.textTracks].map((track) => track.label));
    expect(listed).toEqual([...new Set(listed)]);

    expect(withoutRereads(fetched)).toEqual(["tongues-english/text.vtt", "tongues-french/text.vtt", "tongues-spanish/bitmap/manifest.json", "tongues-japanese/bitmap/manifest.json", "tongues-english/text.vtt"]);
    expect(plays).toHaveLength(1);
    expect(await restarts()).toBeNull();
    expect(await violations()).toEqual([]);
  });
}

test("a subtitle the server can't send says so and shuts its own row only, while the film plays on and another shows", async ({ page }) => {
  await page.route("**/tongues-english/text.vtt", (route) => route.fulfill({ status: 422, json: { service: "jellyscale", reason: "track-unavailable", action: "choose-another" } }));
  await playTongues(page, {});
  const restarts = await watchRestarts(page);

  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await row(page, "English").click();
  await expect(row(page, "English")).toBeDisabled();
  await expect(row(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");

  await choose(page, "French");
  await expect.poll(() => textShowing(page)).toEqual(["tongues-french"]);
  await expect(row(page, "French")).toBeEnabled();
  expect(await restarts()).toBeNull();
});

test("a subtitle of pictures picked over the stream's own subtitle takes its place", async ({ page }) => {
  await playTongues(page, { "fake-film": "converted", "fake-subs": "default" });
  await choose(page, words["tracks.off"]());
  await choose(page, "Italian");
  await expect.poll(() => textShowing(page)).toHaveLength(1);

  await choose(page, "Spanish");
  await expect(pictures(page)).toHaveCount(1);
  await expect.poll(() => textShowing(page)).toEqual([]);
});

// A click on the timeline at a place in the 30 s film, as a viewer makes it.
async function clickTimeline(page: Page, seconds: number) {
  await showTheBand(page);
  const box = await page.getByRole("slider", { name: words["player.timeline"]() }).boundingBox();
  if (!box) throw new Error("The timeline has no box");
  await page.mouse.click(box.x + (box.width * seconds) / 30, box.y + box.height / 2);
}

const shownCue = (page: Page) =>
  video(page).evaluate((element: HTMLVideoElement) => {
    const cue = [...element.textTracks].find((track) => track.mode === "showing")?.activeCues?.[0];
    return cue instanceof VTTCue ? cue.text : "";
  });

// The late film's own clock starts at 2 s, and its cues count from the film's start, as its timeline does.
test("subtitles beside a film that starts late are in time with it, picked while it plays or before its first picture", async ({ page }) => {
  await playTongues(page, { "fake-film": "late" });
  await choose(page, "English");
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
  await page.keyboard.press("Escape");
  // Each place shows a cue the one before it didn't, so one left over from before a seek can't pass.
  await clickTimeline(page, 9);
  await expect.poll(() => shownCue(page)).toBe("tongues-english subtitle two");
  await clickTimeline(page, 5);
  await expect.poll(() => shownCue(page)).toBe("tongues-english subtitle one");
  // Reports count on the film's own clock.
  const reported = page.waitForRequest((request) => /\/reports$/.test(request.url())
    && (request.postDataJSON() as { positionMs: number }).positionMs >= 10_500);
  await clickTimeline(page, 9);
  await expect.poll(() => shownCue(page)).toBe("tongues-english subtitle two");
  await reported;

  // The text is in before any picture is.
  let letGo = () => undefined as void;
  const held = new Promise<void>((resolve) => { letGo = resolve; });
  await page.route("**/film.webm", async (route) => {
    await held;
    await route.continue();
  });
  await page.addInitScript(() => document.addEventListener("playing", (event) => (event.target as HTMLVideoElement).pause(), true));
  await page.reload();
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.querySelector("track")?.readyState)).toBe(2);
  letGo();
  await expect.poll(() => shownCue(page)).toBe("Chosen subtitle two");
});
