import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request, type Route } from "@playwright/test";
import { untrusted } from "../src/data/untrusted.ts";
import { words } from "../src/words.ts";
import { filmOpened, screenReady, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, which keeps each profile's audio and subtitle choice for a
// title and never applies it. Saltmarsh Radio's episodes name their tracks apart.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const episode = (number: number) => `${fakeServerAddress}#/watch/saltmarsh-1-${number}`;
const keptForShow = words["tracks.keptFor"]({ title: untrusted("Saltmarsh Radio") ?? "" });
const keptStorage = "octave.web.kept-tracks.1";
const nothingKept = { audioTrackId: null, subtitleTrackId: null };

interface PlayBody {
  audioTrackId?: string;
  subtitleTrackId?: string;
}

function isPlay(request: Request): boolean {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

function playBodies(page: Page): PlayBody[] {
  const bodies: PlayBody[] = [];
  page.on("request", (request) => {
    if (isPlay(request)) bodies.push(request.postDataJSON() as PlayBody);
  });
  return bodies;
}

const sent = (bodies: readonly PlayBody[]) => [bodies.at(-1)?.audioTrackId, bodies.at(-1)?.subtitleTrackId];

async function signedIn(page: Page, cookies: Record<string, string> = {}) {
  await page.context().addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
  return (await seedSignIn(page, page.request)).key;
}

// What the server keeps for a title, asked as the page asks.
async function keptOnServer(page: Page, key: string, titleId: string): Promise<unknown> {
  const answer = await page.request.get(`${fakeServerAddress}api/v1/titles/${titleId}/track-picks`, { headers: { "jellyscale-page-key": key } });
  return answer.json();
}

const group = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const subtitleRow = (page: Page, name: string) => group(page, words["heading.subtitles"]()).getByRole("menuitemradio", { name, exact: true });
const audioRow = (page: Page, name: RegExp) => group(page, words["heading.audio"]()).getByRole("menuitemradio", { name });
const panel = (page: Page) => page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
const keptLine = (page: Page) => panel(page).getByText(/^Kept for /);
const showing = (page: Page) => page.locator("video").evaluate((element: HTMLVideoElement) => element.currentTime);

async function play(page: Page, address: string) {
  await page.goto(`${fakeServerAddress}#/`);
  await screenReady(page, "Home");
  await page.goto(address);
  await filmOpened(page);
  if (await page.locator("video").evaluate((element: HTMLVideoElement) => element.paused)) {
    await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  }
  await expect.poll(() => showing(page), { timeout: 15_000 }).toBeGreaterThan(0.5);
}

async function openTracks(page: Page) {
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await expect(panel(page)).toBeVisible();
}

// A choice, and the server's answer that it is kept.
async function chooseAndKeep(page: Page, row: ReturnType<typeof subtitleRow>) {
  const kept = page.waitForResponse((response) => response.request().method() === "PUT" && response.url().endsWith("/track-picks"));
  await row.click();
  await kept;
}

test("a sound and a subtitle chosen for one episode play again, and in the next, and the panel says they are kept", async ({ page }) => {
  const bodies = playBodies(page);
  const key = await signedIn(page);
  await play(page, episode(1));
  await openTracks(page);
  await expect(keptLine(page)).toHaveCount(0);

  await chooseAndKeep(page, audioRow(page, /^French/));
  await chooseAndKeep(page, subtitleRow(page, "English"));
  await expect(keptLine(page)).toHaveText(keptForShow);
  expect(await keptOnServer(page, key, "show-saltmarsh")).toEqual({ audioTrackId: "salt1-fr", subtitleTrackId: "salt1-sub-en" });

  await play(page, episode(1));
  expect(sent(bodies)).toEqual(["salt1-fr", "salt1-sub-en"]);
  await play(page, episode(2));
  expect(sent(bodies)).toEqual(["salt2-fr", "salt2-sub-en"]);
  await openTracks(page);
  await expect(keptLine(page)).toHaveText(keptForShow);
  await expect(panel(page)).toHaveAccessibleDescription(keptForShow);
  await expect(audioRow(page, /^French/)).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, "English")).toHaveAttribute("aria-checked", "true");
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
});

// Holds what React has yet to draw, as on a device too busy to draw at once, from `hold` until `draw`. React asks for its
// turns through a message channel.
async function drawingHeld(page: Page) {
  await page.addInitScript(() => {
    const post = MessagePort.prototype.postMessage;
    const waiting: (() => void)[] = [];
    let held = false;
    MessagePort.prototype.postMessage = function (this: MessagePort, ...message: unknown[]) {
      const send = () => Reflect.apply(post, this, message) as void;
      if (held) waiting.push(send);
      else send();
    };
    const hold = () => (held = true);
    const draw = () => {
      held = false;
      waiting.splice(0).forEach((send) => send());
    };
    Object.assign(window, { drawing: { hold, draw } });
  });
  const tell = (what: "hold" | "draw") => page.evaluate((name) => (window as unknown as { drawing: Record<string, () => void> }).drawing[name]?.(), what);
  return { hold: () => tell("hold"), draw: () => tell("draw") };
}

test("a subtitle chosen while the sound chosen before it still loads plays on, though that sound's stream then ends", async ({ page }) => {
  const drawing = await drawingHeld(page);
  await signedIn(page);
  await play(page, episode(1));
  await openTracks(page);
  const firstSegment = new Promise<Route>((resolve) => void page.route(/\/p\/\d+\.mp4$/, resolve, { times: 1 }));
  const soundPlay = page.waitForResponse((response) => isPlay(response.request()));
  await chooseAndKeep(page, audioRow(page, /^French/));
  const sound = await (await soundPlay).json() as { id: string };
  const segment = await firstSegment;

  const ends: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "DELETE") ends.push(new URL(request.url()).pathname);
  });
  const soundEnded = page.waitForResponse((response) => response.request().method() === "DELETE" && response.url().endsWith(sound.id));
  const refused = page.waitForResponse((response) => response.url() === segment.request().url());
  await drawing.hold();
  await chooseAndKeep(page, subtitleRow(page, "English"));
  await soundEnded;
  await segment.continue();
  expect((await refused).status()).toBe(410);
  // The player hears of it before the page's next frames.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await drawing.draw();

  await expect(keptLine(page)).toHaveText(keptForShow);
  await expect(audioRow(page, /^French/)).toHaveAttribute("aria-checked", "true");
  await expect(subtitleRow(page, "English")).toHaveAttribute("aria-checked", "true");
  const from = await showing(page);
  await expect.poll(() => showing(page)).toBeGreaterThan(from + 0.5);
  expect(ends).toEqual([`/api/v1/playbacks/${sound.id}`]);
});

test("the next episode taken from the player starts on what the show keeps", async ({ page }) => {
  const bodies = playBodies(page);
  await signedIn(page);
  await play(page, episode(1));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));
  await page.keyboard.press("Escape");

  await page.keyboard.press("Shift+N");
  await expect.poll(() => sent(bodies)[0]).toBe("salt2-fr");
  await filmOpened(page);
  await openTracks(page);
  await expect(keptLine(page)).toHaveText(keptForShow);
  await expect(audioRow(page, /^French/)).toHaveAttribute("aria-checked", "true");
});

test("an episode with no matching track plays without them and says nothing", async ({ page }) => {
  const bodies = playBodies(page);
  await signedIn(page);
  await play(page, episode(1));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));

  await play(page, episode(3));
  expect(sent(bodies)).toEqual([undefined, undefined]);
  await openTracks(page);
  await expect(audioRow(page, /^English/)).toHaveAttribute("aria-checked", "true");
  await expect(keptLine(page)).toHaveCount(0);
});

test("choosing Off keeps no subtitle, and the sound stays kept", async ({ page }) => {
  const bodies = playBodies(page);
  const key = await signedIn(page);
  await play(page, episode(1));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));
  await chooseAndKeep(page, subtitleRow(page, "English"));
  await chooseAndKeep(page, subtitleRow(page, words["tracks.off"]()));
  expect(await keptOnServer(page, key, "show-saltmarsh")).toEqual({ audioTrackId: "salt1-fr", subtitleTrackId: null });

  await play(page, episode(2));
  expect(sent(bodies)).toEqual(["salt2-fr", undefined]);
});

test("the C key is for this play only: it neither keeps a subtitle nor forgets the kept one", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/track-picks")) writes.push(request.url());
  });
  const bodies = playBodies(page);
  const key = await signedIn(page);
  await play(page, episode(1));
  await page.keyboard.press("c");
  await expect.poll(() => bodies.at(-1)?.subtitleTrackId).toBeDefined();
  await openTracks(page);
  await expect(group(page, words["heading.subtitles"]()).getByRole("menuitemradio", { checked: true })).not.toHaveText(words["tracks.off"]());
  expect(writes).toEqual([]);
  await chooseAndKeep(page, subtitleRow(page, "French"));
  await expect(keptLine(page)).toHaveText(keptForShow);
  await page.keyboard.press("Escape");
  await page.keyboard.press("c");
  await expect(panel(page)).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(await keptOnServer(page, key, "show-saltmarsh")).toEqual({ audioTrackId: null, subtitleTrackId: "salt1-sub-fr" });
});

test("a choice on a title page is kept as the player's is, for a film or for the whole show", async ({ page }) => {
  const bodies = playBodies(page);
  const key = await signedIn(page);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  await page.getByRole("button", { name: "Audio English 5.1, AAC", exact: true }).click();
  await chooseAndKeep(page, page.getByRole("menuitemradio", { name: /^French/ }));
  expect(await keptOnServer(page, key, "film-rooms")).toEqual({ audioTrackId: "rooms-fr", subtitleTrackId: null });
  await page.reload();
  await expect(page.getByRole("button", { name: /^Audio French/ })).toBeVisible();

  await page.goto(`${fakeServerAddress}#/title/show-saltmarsh`);
  await page.getByRole("button", { name: /^Audio English/ }).click();
  await chooseAndKeep(page, page.getByRole("menuitemradio", { name: /^French/ }));
  await play(page, episode(2));
  expect(sent(bodies)).toEqual(["salt2-fr", undefined]);
});

test("a title page shows the choice Play will use, one kept for another episode's file too", async ({ page }) => {
  await signedIn(page);
  await play(page, episode(2));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));
  await chooseAndKeep(page, subtitleRow(page, "English"));

  await page.goto(`${fakeServerAddress}#/title/show-saltmarsh`);
  await expect(page.getByRole("button", { name: /^Audio French/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Subtitles English", exact: true })).toBeVisible();
});

test("with nothing kept, a title page's Audio shows the profile's language, and a kept choice comes before it", async ({ page }) => {
  const bodies = playBodies(page);
  const key = await signedIn(page);
  const saved = await page.request.put(`${fakeServerAddress}api/v1/preferences/languages`, {
    headers: { "jellyscale-page-key": key },
    data: { audioMode: "preferred", preferredAudioLanguage: "fra", subtitleMode: "off", preferredSubtitleLanguage: null },
  });
  expect(saved.ok()).toBe(true);
  await page.goto(`${fakeServerAddress}#/title/show-saltmarsh`);
  await expect(page.getByRole("button", { name: /^Audio French/ })).toBeVisible();
  await play(page, episode(1));
  expect(sent(bodies)).toEqual(["salt1-fr", undefined]);

  await page.goto(`${fakeServerAddress}#/title/show-saltmarsh`);
  await page.getByRole("button", { name: /^Audio French/ }).click();
  await chooseAndKeep(page, page.getByRole("menuitemradio", { name: /^English/ }));
  await page.reload();
  await expect(page.getByRole("button", { name: /^Audio English/ })).toBeVisible();
});

test("another profile has its own choices, and switching forgets what this browser knew of the first's", async ({ page }) => {
  const bodies = playBodies(page);
  await signedIn(page, { "fake-profiles": "Maya,Sam" });
  await play(page, episode(1));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));
  // What the track is like is remembered once the server has answered the save, not with the request.
  await expect.poll(() => page.evaluate((name) => localStorage.getItem(name), keptStorage)).not.toBeNull();

  await page.goto(`${fakeServerAddress}#/`);
  await screenReady(page, "Home");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Switch profile/ }).click();
  await page.getByRole("menuitemradio", { name: "Sam" }).click();
  await expect(page.getByRole("button", { name: "Account", exact: true })).toHaveText("S");
  expect(await page.evaluate((name) => localStorage.getItem(name), keptStorage)).toBeNull();

  await play(page, episode(2));
  expect(sent(bodies)).toEqual([undefined, undefined]);
  await openTracks(page);
  await expect(keptLine(page)).toHaveCount(0);
});

test("signing out leaves nothing of the kept tracks in this browser", async ({ page }) => {
  await signedIn(page);
  await play(page, episode(1));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));

  await page.goto(`${fakeServerAddress}#/`);
  await screenReady(page, "Home");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.getByRole("dialog", { name: "Sign out?" }).getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "You’re signed out" })).toBeVisible();
  expect(await page.evaluate((name) => localStorage.getItem(name), keptStorage)).toBeNull();
});

// The server answers every save with a failure, and still answers reads.
const refuseSaves = (page: Page) => page.context().route(/\/track-picks$/, (route) =>
  route.request().method() === "PUT" ? route.fulfill({ status: 503, json: { service: "jellyscale", reason: "unavailable", action: "retry" } }) : route.continue());

test("a save the server doesn't take keeps nothing and says nothing, and the choice still plays", async ({ page }) => {
  const bodies = playBodies(page);
  const key = await signedIn(page);
  await refuseSaves(page);
  await play(page, episode(1));
  await openTracks(page);
  const asked = page.waitForRequest(isPlay);
  await chooseAndKeep(page, audioRow(page, /^French/));
  await asked;
  await expect(audioRow(page, /^French/)).toHaveAttribute("aria-checked", "true");
  await expect(keptLine(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.goto(`${fakeServerAddress}#/title/show-saltmarsh`);
  await expect(page.getByRole("button", { name: /^Audio English/ })).toBeVisible();
  expect(sent(bodies)).toEqual(["salt1-fr", undefined]);
  expect(await keptOnServer(page, key, "show-saltmarsh")).toEqual(nothingKept);
});

test("in the sheet the line sits directly under its heading", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signedIn(page);
  await play(page, episode(1));
  await openTracks(page);
  await chooseAndKeep(page, audioRow(page, /^French/));
  await expect(keptLine(page)).toBeVisible();
  const heading = await panel(page).getByRole("heading").boundingBox();
  const line = await keptLine(page).boundingBox();
  const subtitles = await group(page, words["heading.subtitles"]()).boundingBox();
  expect(line?.y ?? 0).toBeGreaterThanOrEqual((heading?.y ?? 0) + (heading?.height ?? 0));
  expect((line?.y ?? 0) + (line?.height ?? 0)).toBeLessThanOrEqual(subtitles?.y ?? 0);
});

test("a kept subtitle the server refuses is told over the film, and its row can't be chosen", async ({ page }) => {
  const key = await signedIn(page);
  const headers = { "jellyscale-page-key": key };
  const data = { audioTrackId: null, subtitleTrackId: "salt1-sub-en" };
  expect((await page.request.put(`${fakeServerAddress}api/v1/titles/show-saltmarsh/track-picks`, { headers, data })).ok()).toBe(true);
  await page.context().addCookies([{ name: "fake-pick", value: "refused", url: fakeServerAddress }]);
  const bodies = playBodies(page);
  await play(page, episode(1));

  const told = `${words["player.lostSubtitles.title"]({ track: "English" })}${words["player.lostSubtitles.body"]()}`;
  await expect(page.locator(".player-notice").getByRole("status")).toHaveText(told);
  expect(sent(bodies)).toEqual([undefined, undefined]);
  await openTracks(page);
  await expect(subtitleRow(page, "English")).toHaveAttribute("aria-disabled", "true");
  await expect(subtitleRow(page, "English")).toHaveAccessibleDescription(words["tracks.unavailable"]());
  await expect(subtitleRow(page, words["tracks.off"]())).toHaveAttribute("aria-checked", "true");
});
