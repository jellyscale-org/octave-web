import { expect, test, type Page, type Route } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale. A picked subtitle needs a new Play and then its own file,
// each held on the way to the fake while the page's clock is stopped, so time passes only when a test says so.
test.use({ storageState: emptyBrowser });

const watchRooms = `${fakeServerAddress}#/watch/film-rooms`;
const loading = words["player.loading"]();
const showing = (track: string) => words["player.lostSubtitles.showing"]({ track });
const notLoaded = words["tracks.subtitlesNotLoaded"]();

const webvtt = "**/subtitles/selected.vtt";
const pictureList = "**/bitmap/manifest.json";

const video = (page: Page) => page.locator("video");
const row = (page: Page, name: string) =>
  page.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name, exact: true });

async function openTracks(page: Page) {
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
}

// Holds every request for an address; the function it gives answers the oldest held one.
async function hold(page: Page, address: string, method = "GET") {
  const held: Route[] = [];
  await page.route(address, (route) => {
    if (route.request().method() !== method) return route.fallback();
    held.push(route);
  });
  return async (answer: (route: Route) => Promise<void> = (route) => route.continue()) => {
    await expect.poll(() => held.length).toBeGreaterThan(0);
    const route = held.shift();
    if (route) await answer(route);
  };
}

// The film playing with the menu open and its clock stopped.
async function ready(page: Page) {
  await page.clock.install();
  await seedSignIn(page, page.request);
  await page.goto(watchRooms);
  await filmOpened(page);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) {
    await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  }
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.currentTime), { timeout: 15_000 }).toBeGreaterThan(0.5);
  await openTracks(page);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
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

const refused = (route: Route) =>
  route.fulfill({ status: 422, json: { service: "jellyscale", reason: "track-unavailable", action: "choose-another" } });

test("a picked subtitle reads Loading after half a second, through its Play and its file, then says it shows", async ({ page }) => {
  await ready(page);
  const play = await hold(page, "**/api/v1/playbacks", "POST");
  const text = await hold(page, webvtt);
  const said = await watchSaid(page);
  await row(page, "English").click();
  await page.clock.runFor(400);
  await expect(page.getByText(loading, { exact: true })).toHaveCount(0);
  await page.clock.runFor(200);
  await expect(row(page, "English")).toHaveAccessibleDescription(loading);
  await expect.poll(said).toEqual([loading]);

  // The Play answers, and its file is still on the way when the new player takes over.
  const asked = page.waitForRequest(webvtt);
  await play();
  await asked;
  await page.clock.runFor(2_100);
  await expect(row(page, "English")).toHaveAttribute("aria-checked", "true");
  await expect(row(page, "English")).toHaveAccessibleDescription(loading);
  await text();
  await text();
  await expect.poll(said).toEqual([loading, showing("English")]);
  await expect(page.getByText(loading, { exact: true })).toHaveCount(0);
});

test("a picked subtitle that arrives before the delay says nothing", async ({ page }) => {
  await ready(page);
  const play = await hold(page, "**/api/v1/playbacks", "POST");
  const said = await watchSaid(page);
  await row(page, "English").click();
  await page.clock.runFor(400);
  await play();
  await expect(row(page, "English")).toHaveAttribute("aria-checked", "true");
  await page.clock.runFor(1_000);
  await expect(page.getByText(loading, { exact: true })).toHaveCount(0);
  expect(await said()).toEqual([]);
});

test("a picked subtitle that couldn't load is said once after Loading", async ({ page }) => {
  await ready(page);
  const text = await hold(page, webvtt);
  const said = await watchSaid(page);
  await row(page, "English").click();
  await page.clock.runFor(600);
  await expect.poll(said).toEqual([loading]);
  await text(refused);
  await page.clock.runFor(2_100);
  await text(refused);
  await expect(row(page, "English")).toHaveAccessibleDescription(new RegExp(notLoaded + "|" + words["tracks.unavailable"]()));
  await page.clock.runFor(1_000);
  expect(await said()).toEqual([loading, words["tracks.unavailable"]()]);
});

test("a picked subtitle of pictures says it shows once they are in", async ({ page }) => {
  await page.context().addCookies([{ name: "fake-pictures", value: "hd", url: fakeServerAddress }]);
  await ready(page);
  const list = await hold(page, pictureList);
  const said = await watchSaid(page);
  await row(page, "Japanese").click();
  await page.clock.runFor(600);
  await expect.poll(said).toEqual([loading]);
  await page.clock.runFor(1_000);
  await list();
  // Pictures are asked for and drawn frame by frame, which the stopped clock gives out.
  await expect.poll(async () => {
    await page.clock.runFor(100);
    return said();
  }).toEqual([loading, showing("Japanese")]);
});

test("signs the viewer never picked are waited for without a word said", async ({ page }) => {
  await page.route("**/api/v1/playbacks", (route) =>
    route.continue({ postData: { ...(route.request().postDataJSON() as object), subtitleTrackId: "rooms-forced" } }));
  await page.route(webvtt, () => undefined);
  await ready(page);
  const said = await watchSaid(page);
  await page.clock.runFor(1_000);
  await expect(row(page, "French · Signs & foreign")).toHaveAccessibleDescription(loading);
  expect(await said()).toEqual([]);
});
