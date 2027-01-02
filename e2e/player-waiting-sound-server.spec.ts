import { expect, test, type Page, type Route } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale. A picked sound needs a new Play, which is held on its way
// to the fake while the page's clock is stopped, so each half second passes only when a test says so.
test.use({ storageState: emptyBrowser });

const watchRooms = `${fakeServerAddress}#/watch/film-rooms`;
const english = "English 5.1, AAC";
const french = "French 5.1, Opus";
const german = "German 7.1, DTS-HD MA";
// The one sound here with a note before it is picked.
const spanish = "Spanish 7.1, Dolby TrueHD Atmos";
const deaf = "English · Deaf & hard of hearing";
const loading = words["player.loading"]();
const notPlayed = words["tracks.soundNotPlayed"]();

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const row = (page: Page, name: string) =>
  page.getByRole("group", { name: words["heading.audio"]() }).getByRole("menuitemradio", { name, exact: true });
const tracksButton = (page: Page) => page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true });
const top = async (page: Page, name: string) => (await row(page, name).boundingBox())?.y ?? 0;

async function openTracks(page: Page) {
  await showTheBand(page);
  await tracksButton(page).click();
  await expect(row(page, english)).toBeVisible();
}

async function watch(page: Page) {
  await page.clock.install();
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await filmOpened(page);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) {
    await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  }
  await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
}

// Holds every later Play; each call of the function it gives lets the oldest held one go.
async function holdPlays(page: Page) {
  const held: Route[] = [];
  await page.route("**/api/v1/playbacks", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    held.push(route);
  });
  return async (answer: (route: Route) => Promise<void> = (route) => route.continue()) => {
    await expect.poll(() => held.length).toBeGreaterThan(0);
    const route = held.shift();
    if (route) await answer(route);
  };
}

// The film playing with the menu open, its clock stopped and later Plays held.
async function ready(page: Page) {
  await watch(page);
  const answer = await holdPlays(page);
  await openTracks(page);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  return answer;
}

// Every line the menu's live region is given from now on, so one said twice shows twice.
async function watchSaid(page: Page): Promise<() => Promise<string[]>> {
  const said = await page.locator(".player-tracks ~ [aria-live]").evaluateHandle((region) => {
    const lines: string[] = [];
    new MutationObserver((records) => {
      for (const record of records) {
        const changed = record.type === "characterData" ? [record.target] : [...record.addedNodes];
        for (const node of changed) if (node.textContent) lines.push(node.textContent);
      }
    }).observe(region, { childList: true, subtree: true, characterData: true });
    return lines;
  });
  return () => said.jsonValue();
}

test("a picked sound reads Loading after half a second, said once, while the one before plays on", async ({ page }) => {
  const answer = await ready(page);
  const said = await watchSaid(page);
  await row(page, spanish).click();
  await page.clock.runFor(400);
  await expect(row(page, spanish)).toHaveAccessibleDescription(words["tracks.playsWithoutAtmos"]());
  await page.clock.runFor(200);
  await expect(row(page, spanish)).toHaveAccessibleDescription(loading);
  await expect(row(page, spanish)).toHaveAttribute("aria-checked", "false");
  await expect(row(page, english)).toHaveAttribute("aria-checked", "true");
  const before = await currentTime(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(before + 0.5);
  await page.clock.runFor(2_000);
  expect(await said()).toEqual([loading]);

  await answer();
  await expect(row(page, spanish)).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText(loading, { exact: true })).toHaveCount(0);
  expect(await said()).toEqual([loading]);
});

test("a sound that answers quickly never reads Loading", async ({ page }) => {
  const answer = await ready(page);
  const said = await watchSaid(page);
  await row(page, french).click();
  await page.clock.runFor(400);
  await answer();
  await expect(row(page, french)).toHaveAttribute("aria-checked", "true");
  await page.clock.runFor(1_000);
  await expect(page.getByText(loading, { exact: true })).toHaveCount(0);
  expect(await said()).toEqual([]);
});

const refused = (route: Route) => route.fulfill({ status: 409, json: { service: "jellyscale", reason: "track-unavailable", action: "retry" } });

const failures = [
  { name: "refused", answer: refused },
  { name: "failed", answer: (route: Route) => route.abort() },
];

for (const failure of failures) {
  test(`Loading gives way to the row's own words where the picked sound is ${failure.name}, each time it is tried`, async ({ page }) => {
    const answer = await ready(page);
    const said = await watchSaid(page);
    for (const attempt of [1, 2]) {
      await row(page, french).click();
      await page.clock.runFor(600);
      await expect(row(page, french)).toHaveAccessibleDescription(loading);
      await answer(failure.answer);
      await expect(row(page, french)).toHaveAccessibleDescription(notPlayed);
      await expect.poll(said).toEqual(Array.from({ length: attempt }, () => [loading, notPlayed]).flat());
    }
    await expect(row(page, english)).toHaveAttribute("aria-checked", "true");
  });
}

test("while a refused sound waits again, only Loading is read, not an older note", async ({ page }) => {
  const answer = await ready(page);
  const subtitle = page.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name: deaf, exact: true });
  await subtitle.click();
  await answer(refused);
  await expect(subtitle).toHaveAccessibleDescription(/./);
  await row(page, french).click();
  await answer(refused);
  await expect(row(page, french)).toHaveAccessibleDescription(notPlayed);

  const said = await watchSaid(page);
  await row(page, french).click();
  await page.clock.runFor(600);
  await expect(row(page, french)).toHaveAccessibleDescription(loading);
  // The live region takes its line just after the row does, with no time passing.
  await expect.poll(said).toEqual([loading]);
  await page.clock.runFor(2_000);
  expect(await said()).toEqual([loading]);
});

test("a sound refused again before it reads Loading is read out again", async ({ page }) => {
  const answer = await ready(page);
  const said = await watchSaid(page);
  for (const attempt of [1, 2]) {
    await row(page, french).click();
    await answer(refused);
    await expect.poll(said).toEqual(Array.from({ length: attempt }, () => notPlayed));
  }
});

test("a second pick moves Loading to its row after its own half second, whatever the first one's answer", async ({ page }) => {
  const answer = await ready(page);
  await row(page, french).click();
  await page.clock.runFor(600);
  await expect(row(page, french)).toHaveAccessibleDescription(loading);
  await row(page, german).click();
  await expect(page.getByText(loading, { exact: true })).toHaveCount(0);
  await page.clock.runFor(400);
  await expect(page.getByText(loading, { exact: true })).toHaveCount(0);
  await page.clock.runFor(200);
  await expect(row(page, german)).toHaveAccessibleDescription(loading);

  // The first pick's late answer.
  await answer();
  await page.clock.runFor(100);
  await expect(row(page, german)).toHaveAccessibleDescription(loading);
  await expect(row(page, english)).toHaveAttribute("aria-checked", "true");
  await answer();
  await expect(row(page, german)).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText(loading, { exact: true })).toHaveCount(0);
});

test("pressing the sound still playing ends the wait for the one picked, whose late answer changes nothing", async ({ page }) => {
  const answer = await ready(page);
  await row(page, french).click();
  await page.clock.runFor(600);
  await expect(row(page, french)).toHaveAccessibleDescription(loading);
  const link = await video(page).getAttribute("src");

  await row(page, english).click();
  await expect(page.getByText(loading, { exact: true })).toHaveCount(0);
  await expect(row(page, english)).toHaveAttribute("aria-checked", "true");

  // The Play for French is answered only now: its playback is ended, and the film plays on as it was.
  const ended = page.waitForRequest((request) => request.method() === "DELETE" && request.url().includes("/playbacks/"));
  await answer();
  await ended;
  await expect(row(page, english)).toHaveAttribute("aria-checked", "true");
  await expect(row(page, french)).toHaveAttribute("aria-checked", "false");
  expect(await video(page).getAttribute("src")).toBe(link);
  const before = await currentTime(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(before + 0.5);

  await row(page, french).click();
  await answer();
  await expect(row(page, french)).toHaveAttribute("aria-checked", "true");
});

test("the line Loading took keeps its room until the menu closes, so no row below jumps back", async ({ page }) => {
  await ready(page);
  // The panel grows from its foot, so a row's new line shows in the room between it and the row below.
  const room = async () => (await top(page, german)) - (await top(page, french));
  const before = await room();
  await row(page, french).click();
  await page.clock.runFor(600);
  await expect(row(page, french)).toHaveAccessibleDescription(loading);
  const waiting = await room();
  expect(waiting).toBeGreaterThan(before);

  // The wait moves to a row further down, and leaves French with no note of its own.
  await row(page, spanish).click();
  await expect(page.getByText(loading, { exact: true })).toHaveCount(0);
  expect(await room()).toBeCloseTo(waiting, 0);
  await page.keyboard.press("Escape");
  await openTracks(page);
  expect(await room()).toBeCloseTo(before, 0);
});

test("with the menu closed nothing tells of the wait, and opened again the row still reads Loading", async ({ page }) => {
  await ready(page);
  await row(page, french).click();
  await page.clock.runFor(600);
  await page.keyboard.press("Escape");
  await expect(tracksButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText(loading, { exact: true })).toHaveCount(0);
  await expect(page.locator(".loader")).toHaveCount(0);
  await expect(page.locator(".player-notice__panel")).toHaveCount(0);
  // No time passes: the half second already waited is not waited again.
  await openTracks(page);
  await expect(row(page, french)).toHaveAccessibleDescription(loading);
});
