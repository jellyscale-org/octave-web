import { expect, test, type Page, type Request, type Route } from "@playwright/test";
import { words } from "../src/words.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { expectInUse, moreButton, moreRow, openList } from "./titleMore.ts";

// A film's title page in a release build signed in to the local fake of jellyscale: its Audio, Subtitles and Version say
// what the server says Play would choose. Two Cuts has a 4K version with French sound and a 1080p one with German.
test.use({ storageState: emptyBrowser });

const twoCuts = `${fakeServerAddress}#/title/film-two-cuts`;
const askPattern = "**/api/v1/titles/*/playability";

const isPlay = (request: Request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
const isAsk = (request: Request) => request.url().endsWith("/playability");
const isSave = (request: Request) => request.method() === "PUT" && request.url().endsWith("/track-picks");

const signedIn = async (page: Page) => (await seedSignIn(page, page.request)).key;

async function put(page: Page, key: string, path: string, data: unknown) {
  const answer = await page.request.put(`${fakeServerAddress}api/v1/${path}`, { headers: { "jellyscale-page-key": key }, data });
  expect(answer.ok()).toBe(true);
}

async function choose(page: Page, row: RegExp, name: RegExp) {
  await openList(page, row);
  await page.getByRole("menuitemradio", { name }).click();
}

// What the title page's Play asks for.
async function playAsked(page: Page): Promise<Record<string, unknown>> {
  const asked = page.waitForRequest(isPlay);
  await page.locator('[data-focus-key="title/primary"]').click();
  return (await asked).postDataJSON() as Record<string, unknown>;
}

// Holds the first request of a kind until the test lets its route go; the later ones pass.
async function holdFirst(page: Page, pattern: string | RegExp, isHeld: (request: Request) => boolean): Promise<{ first: Promise<Route> }> {
  let reached: (route: Route) => void = () => {};
  const first = new Promise<Route>((resolve) => (reached = resolve));
  let waits = true;
  await page.route(pattern, (route) => {
    if (!waits || !isHeld(route.request())) return route.continue();
    waits = false;
    reached(route);
  });
  return { first };
}

test("a title page shows the version that holds the kept sound, and a track picked there goes with that version", async ({ page }) => {
  const key = await signedIn(page);
  await put(page, key, "titles/film-two-cuts/track-picks", { audioTrackId: "cuts-small-de", subtitleTrackId: null, subtitlesOff: false });
  await page.goto(twoCuts);
  await expectInUse(page, "Version 1080p", /^Audio German/, "Subtitles Off");

  await choose(page, /^Subtitles/, /^English/);
  const body = await playAsked(page);
  expect([body.versionId, body.audioTrackId, body.subtitleTrackId]).toEqual(["cuts-small", undefined, "cuts-small-sub"]);
});

for (const isKept of [true, false]) {
  test(`a version chosen while a pick is being saved shows what the server plays there once the pick ${isKept ? "is kept" : "has failed to be kept"}`, async ({ page }) => {
    await signedIn(page);
    await page.goto(twoCuts);
    await expectInUse(page, "Version 4K", "Subtitles Off");
    const { first } = await holdFirst(page, /\/track-picks$/, isSave);
    await choose(page, /^Subtitles/, /^English/);
    await choose(page, /^Version/, /^1080p/);
    const save = await first;
    await (isKept ? save.continue() : save.fulfill({ status: 503, json: { service: "jellyscale", reason: "unavailable", action: "retry" } }));
    await expectInUse(page, "Version 1080p", isKept ? "Subtitles English" : "Subtitles Off");

    const body = await playAsked(page);
    expect([body.versionId, body.subtitleTrackId]).toEqual(["cuts-small", undefined]);
  });
}

test("a late answer about the version chosen before never takes the place of the newer one", async ({ page }) => {
  await signedIn(page);
  const { first } = await holdFirst(page, askPattern, isAsk);
  await page.goto(twoCuts);
  const early = await first;
  const isEarly = (request: Request) => request === early.request();
  // The page may drop the older question itself, or hear its answer.
  const ended = Promise.race([page.waitForEvent("requestfailed", isEarly), page.waitForEvent("requestfinished", isEarly)]);
  await choose(page, /^Version/, /^1080p/);
  await expectInUse(page, "Version 1080p", /^Audio English/, "Subtitles Off");

  await early.continue().catch(() => undefined);
  await ended;
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await expectInUse(page, "Version 1080p", /^Audio English/, "Subtitles Off");
});

const withoutAnswer = {
  "is refused": (route: Route) => route.fulfill({ status: 503, json: { service: "jellyscale", reason: "unavailable", action: "retry" } }),
  "has yet to answer": () => undefined,
};
for (const [what, answer] of Object.entries(withoutAnswer)) {
  test(`where the question ${what}, the rows name nothing in use, a track can still be picked, and Play goes ahead`, async ({ page }) => {
    await signedIn(page);
    await page.route(askPattern, answer);
    const asked = page.waitForRequest(isAsk);
    await page.goto(twoCuts);
    await asked;
    await expectInUse(page, "Audio", "Subtitles");
    await openList(page, "Audio");
    await expect(page.getByRole("menuitemradio")).toHaveCount(2);
    await expect(page.getByRole("menuitemradio", { checked: true })).toHaveCount(0);
    await page.getByRole("menuitemradio", { name: /^French/ }).click();
    await expectInUse(page, /^Audio French/);
    expect((await playAsked(page)).audioTrackId).toBe("cuts-wide-fr");
  });
}

test("the question carries the version, picks, languages, signs and picture size that Play is then given", async ({ page }) => {
  const key = await signedIn(page);
  await put(page, key, "preferences/languages", { audioMode: "preferred", preferredAudioLanguage: "fra", subtitleMode: "always", preferredSubtitleLanguage: "eng" });
  await page.goto(`${fakeServerAddress}#/settings`);
  await page.getByRole("button", { name: new RegExp(`^${words["limit.name"]()}`) }).click();
  await page.getByRole("menuitemradio", { name: words["limit.upTo"]({ size: words["limit.size"]({ lines: "1080" }) }) }).click();

  const asks: Record<string, unknown>[] = [];
  page.on("request", (request) => {
    if (isAsk(request)) asks.push((request.postDataJSON() as { wouldPlay: Record<string, unknown> }).wouldPlay);
  });
  await page.goto(twoCuts);
  const left = { preferredAudioLanguage: "fra", preferredSubtitleLanguage: "eng", subtitleMode: "always", showSigns: true, maxPicture: { width: 1920, height: 1080 } };
  await expect.poll(() => asks).toEqual([left]);
  await choose(page, /^Version/, /^1080p/);
  await choose(page, /^Audio/, /^German/);
  await moreButton(page).click();
  await expect(moreRow(page, /^Audio German/)).toBeVisible();
  await page.keyboard.press("Escape");
  const last = asks.at(-1) ?? {};
  expect(last).toMatchObject({ versionId: "cuts-small", audioTrackId: "cuts-small-de", preferredSubtitleLanguage: "eng", maxPicture: left.maxPicture });
  expect(await playAsked(page)).toMatchObject(last);
});
