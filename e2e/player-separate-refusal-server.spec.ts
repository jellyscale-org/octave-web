import { expect, test, type Page } from "@playwright/test";
import { currentTime, video } from "./filmStarts.ts";
import {
  bufferedPast, french, lastRendition, openSeparate, openTracks, playSeparate, reportsSent, sent, soundRow, startOpened,
  streamParts, streams,
} from "./separateFilm.ts";
import { emptyBrowser } from "./servers.ts";

// What a film does once its link says that a part of it is gone or was never offered.
test.use({ storageState: emptyBrowser });

const notOffered = { status: 404, json: { service: "jellyscale", reason: "not-offered", action: "ask-operator" } };

// The watchdog fails a stopped film after 15 s, so a failure that must come of the refusal is waited for less long.
const soon = { timeout: 10_000 };

// Refused only once the test says so, by which time what comes before it is buffered.
async function refusedLater(page: Page, path: RegExp) {
  let refuse = () => {};
  const refusing = new Promise<void>((resolve) => { refuse = resolve; });
  await page.route(path, async (route) => {
    await refusing;
    await route.fulfill(notOffered);
  });
  return async () => {
    const answered = page.waitForResponse((response) => path.test(new URL(response.url()).pathname));
    refuse();
    await answered;
    // The player has read the answer.
    await page.waitForTimeout(500);
  };
}

// Plays with everything before one two-second segment of the picture buffered, then refuses that segment.
async function playUntilRefused(page: Page, segment: number) {
  const path = new RegExp(`/v/${segment}\\.mp4$`);
  const asked = sent(page, path);
  const refuse = await refusedLater(page, path);
  await playSeparate(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0.5);
  await expect.poll(() => bufferedPast(page)).toBeGreaterThan(segment * 2 - 0.5);
  await refuse();
  return asked;
}

const seekTo = (page: Page, seconds: number) =>
  video(page).evaluate((element: HTMLVideoElement, to) => { element.currentTime = to; }, seconds);

test("a seek into what is buffered, after a segment was refused, plays on until that runs out", async ({ page }) => {
  const asked = await playUntilRefused(page, 4);

  await seekTo(page, 5);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(6);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("alert")).toBeVisible(soon);
  expect(asked).toHaveLength(1);
});

test("a film that runs out near its end, where a segment was refused, says it failed", async ({ page }) => {
  await playUntilRefused(page, 12);

  await seekTo(page, 21);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(22);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("alert")).toBeVisible(soon);
});

for (const { how, pause, to } of [
  { how: "past what is buffered", pause: false, to: 20 },
  { how: "past what is buffered, while paused,", pause: true, to: 20 },
  { how: "to where what is buffered all but ends", pause: false, to: 7.9 },
]) {
  test(`a seek ${how} after a segment was refused ends in the failure`, async ({ page }) => {
    await playUntilRefused(page, 4);

    if (pause) await video(page).evaluate((element: HTMLVideoElement) => element.pause());
    await seekTo(page, to);

    await expect(page.getByRole("alert")).toBeVisible({ timeout: 5_000 });
  });
}

test("a film moved to another stream, then refused a segment, asks for it no more at a seek", async ({ page }) => {
  const path = /\/p1\/0\.mp4$/;
  const asked = sent(page, path);
  const refuse = await refusedLater(page, path);
  await openSeparate(page, { "fake-move-after": "2", "fake-move-wait": "0" });
  await startOpened(page);
  await expect.poll(() => asked.length, { timeout: 20_000 }).toBe(1);
  await refuse();

  await seekTo(page, 0.5);

  await expect(page.getByRole("alert")).toBeVisible(soon);
  expect(asked).toHaveLength(1);
});

// The decode error is answered as any is: the film is asked for again, saying what this browser could not play.
test("a decode error after a segment was refused asks that stream for nothing more", async ({ page }) => {
  const plays = sent(page, /\/api\/v1\/playbacks$/);
  const asked = await playUntilRefused(page, 4);

  await video(page).evaluate((element) => {
    Object.defineProperty(element, "error", { value: { code: 3 }, configurable: true });
    element.dispatchEvent(new Event("error"));
  });

  await expect.poll(() => plays.length, { timeout: 5_000 }).toBe(2);
  await page.waitForTimeout(1_000);
  // The new Play's link is another.
  expect(asked.filter((request) => request.url() === asked[0]?.url())).toHaveLength(1);
});

const finals = [
  { what: "sound with its playlist gone with its playback", path: /\/a0\/index\.m3u8$/, status: 410, reason: "playback-ended", action: "play-again" },
  { what: "sound with its playlist not offered", path: /\/a0\/index\.m3u8$/, status: 404, reason: "not-offered", action: "ask-operator" },
  { what: "sound with its segment not offered", path: /\/a0\/2\.mp4$/, status: 404, reason: "not-offered", action: "ask-operator" },
  { what: "picture with its segment not offered", path: /\/v\/2\.mp4$/, status: 404, reason: "not-offered", action: "ask-operator" },
];
for (const { what, path, status, reason, action } of finals) {
  test(`a ${what} is asked for no further, and the film says it failed`, async ({ page }) => {
    const parts = streamParts(page);
    const asked = sent(page, path);
    await page.route(path, (route) => route.fulfill({ status, json: { service: "jellyscale", reason, action } }));
    await openSeparate(page);

    await expect(page.getByRole("alert")).toBeVisible(soon);
    const count = asked.length;
    await page.waitForTimeout(3_000);
    expect(asked.length).toBe(count);
    expect(count).toBe(1);
    expect(streams(parts)).not.toContain("a1");
  });
}

// At the account's limit the app ends the playback itself to make room for the new pick's Play, and its link refuses
// from then on.
test("a film whose playback was ended to make room for a new pick plays on until that pick's takes over", async ({ page }) => {
  let asks = 0;
  let endPlayback = () => {};
  const ended = new Promise<void>((resolve) => { endPlayback = resolve; });
  let answerPick = () => {};
  const picking = new Promise<void>((resolve) => { answerPick = resolve; });
  page.on("response", (response) => {
    if (response.request().method() === "DELETE") endPlayback();
  });
  await page.route("**/api/v1/playbacks", async (route) => {
    asks += 1;
    if (asks === 2) return route.fulfill({ status: 409, json: { service: "jellyscale", reason: "account-stream-limit", action: "retry" } });
    if (asks === 3) await picking;
    await route.fallback();
  });
  // The old sound's next segment is not made before the playback ends, so it is refused then.
  const next = /\/a0\/4\.mp4$/;
  await page.route(next, async (route) => {
    await ended;
    await route.fallback();
  });
  const asked = sent(page, next);
  const reports = reportsSent(page);
  await playSeparate(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1);
  const refused = page.waitForResponse((response) => response.status() === 410);
  await openTracks(page);
  await soundRow(page, french).click();
  await refused;

  // It was refused, and the film plays on without asking again.
  const at = await currentTime(page);
  await expect.poll(() => currentTime(page), { timeout: 5_000 }).toBeGreaterThan(at + 2);
  expect(asked).toHaveLength(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
  answerPick();
  await expect.poll(lastRendition(reports)).toBe("rooms-fr.opus");
  await expect(page.getByRole("alert")).toHaveCount(0);
});
