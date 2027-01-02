import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { captionBox } from "./captionBoxes.ts";
import { filmOpened, screenReady, showTheBand } from "./ready.ts";
import { appAddress, fakeServerAddress, probeAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { watchPolicy } from "./violations.ts";

const film = `${appAddress}#/watch/glasshouse`;
const stream = `${appAddress}#/watch/saltmarsh-radio`;
const failedWords = words["reason.octave.player-failed.title"]({ kind: "episode", titleNamed: "yes", title: "Storm Signal" });
// The episode the sample show plays, by the words the player's own bounds give it.
const stoppingWords = words["reason.octave.keeps-stopping.title"]({ kind: "episode", titleNamed: "yes", title: "Storm Signal" });
const notStartingWords = words["reason.octave.not-starting.title"]({ kind: "episode", titleNamed: "yes", title: "Storm Signal" });
const backName = words["action.backToTitle"]({ title: "Glasshouse" });

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const isPaused = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.paused);
const shownCue = (page: Page) =>
  video(page).evaluate((element: HTMLVideoElement) => {
    const showing = [...element.textTracks].find((track) => track.mode === "showing");
    const cue = showing?.activeCues?.[0];
    return cue instanceof VTTCue ? cue.text : "";
  });

interface TimingMark {
  startTime: number;
  detail: number;
}

function timingMarks(page: Page): Promise<{ pressed: TimingMark[]; frames: TimingMark[]; starts: TimingMark[] }> {
  return page.evaluate(() => {
    const read = (name: string): TimingMark[] => performance.getEntriesByName(name).map((entry) => ({
      startTime: entry.startTime,
      detail: (entry as PerformanceMark).detail as number,
    }));
    return { pressed: read("octave:play-pressed"), frames: read("octave:first-frame"), starts: read("octave:film-start") };
  });
}

// Where the browser will not start a film with sound, the player waits on Play.
async function startPlaying(page: Page) {
  const play = page.getByRole("button", { name: words["action.play"](), exact: true });
  await filmOpened(page);
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThan(0);
  if (await isPaused(page)) await play.click();
  await expect.poll(() => currentTime(page)).toBeGreaterThan(0.5);
  // The bar stays hidden as a film starts; these tests begin with it showing.
  await showTheBand(page);
}

function requestedPaths(page: Page): string[] {
  const paths: string[] = [];
  page.on("request", (request) => paths.push(request.url()));
  return paths;
}

// The first frame is marked as it is decoded, before the film holds it for the O's opening, and the film's start as it
// moves; both pair with the press.
test("Play presses, first frames and film starts leave paired marks, with a new number for the next playback", async ({ page }) => {
  await page.goto(`${appAddress}#/title/glasshouse`);
  const playOnTitle = page.locator("[data-focus-key='title/primary']");
  await playOnTitle.click();
  await startPlaying(page);
  await expect.poll(async () => (await timingMarks(page)).starts.length).toBe(1);

  const first = await timingMarks(page);
  expect(first.pressed).toHaveLength(1);
  expect(first.frames).toHaveLength(1);
  expect(first.pressed[0]?.detail).toBeDefined();
  expect(first.frames[0]?.startTime).toBeGreaterThan(first.pressed[0]?.startTime ?? Infinity);
  expect(first.frames[0]?.detail).toBe(first.pressed[0]?.detail);
  expect(first.starts[0]?.detail).toBe(first.pressed[0]?.detail);
  // The hold sits between them.
  expect(first.starts[0]?.startTime).toBeGreaterThan(first.frames[0]?.startTime ?? Infinity);

  await page.getByRole("link", { name: backName }).click();
  await expect(page).toHaveURL(`${appAddress}#/title/glasshouse`);
  await playOnTitle.click();
  await startPlaying(page);
  await expect.poll(async () => (await timingMarks(page)).starts.length).toBe(2);

  const second = await timingMarks(page);
  expect(second.pressed).toHaveLength(2);
  expect(second.frames).toHaveLength(2);
  expect(second.pressed[1]?.detail).toBe((second.pressed[0]?.detail ?? 0) + 1);
  expect(second.frames[1]?.detail).toBe(second.pressed[1]?.detail);
  expect(second.frames[1]?.startTime).toBeGreaterThan(second.pressed[1]?.startTime ?? Infinity);
  expect(second.starts[1]?.detail).toBe(second.pressed[1]?.detail);
});

// The system's media controls take what plays from the page: the film's name, or a show's with the episode line under it.
test("the system's media controls name the film, and an episode line under its show", async ({ page }) => {
  const metadataTitle = () => page.evaluate(() => navigator.mediaSession.metadata?.title ?? null);
  const metadataArtist = () => page.evaluate(() => navigator.mediaSession.metadata?.artist ?? null);

  await page.goto(film);
  await filmOpened(page);
  await expect.poll(metadataTitle).toBe("Glasshouse");
  await expect.poll(metadataArtist).toBe("");

  await page.goto(`${appAddress}#/watch/saltmarsh-radio?season=2&episode=1`);
  await filmOpened(page);
  await expect.poll(metadataTitle).toBe("Saltmarsh Radio");
  await expect.poll(metadataArtist).toMatch(/^Season 2, episode 1/);
});

// What the page made and released as blob addresses, so a test can read the bytes behind an address the
// page's policy keeps it from fetching again.
interface BlobMade {
  address: string;
  type: string;
  size: number;
}

declare global {
  interface Window {
    madeBlobs?: BlobMade[];
    revokedBlobs?: string[];
  }
}

// The system's controls take the film's picture from bytes the app's client fetched, so the browser is never
// asked for an artwork address of its own.
test("the system's media controls show the film's picture from bytes the app fetched", async ({ page }) => {
  await page.addInitScript(() => {
    const make = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    window.madeBlobs = [];
    window.revokedBlobs = [];
    URL.createObjectURL = (object) => {
      const address = make(object);
      if (object instanceof Blob) window.madeBlobs?.push({ address, type: object.type, size: object.size });
      return address;
    };
    URL.revokeObjectURL = (address) => {
      window.revokedBlobs?.push(address);
      revoke(address);
    };
  });
  const artworkAddressShown = () => page.evaluate(() => navigator.mediaSession.metadata?.artwork?.[0]?.src ?? null);

  await page.goto(film);
  await filmOpened(page);
  await expect.poll(artworkAddressShown).toMatch(/^blob:/);

  // The address holds the picture's bytes, as the client fetched them.
  const shown = await page.evaluate(() => {
    const address = navigator.mediaSession.metadata?.artwork?.[0]?.src;
    const made = window.madeBlobs?.find((blob) => blob.address === address);
    return { address, made };
  });
  expect(shown.made?.type).toMatch(/^image\//);
  expect(shown.made?.size).toBeGreaterThan(0);

  // Leaving the player releases the address.
  await showTheBand(page);
  await page.getByRole("link", { name: backName }).click();
  await expect(page).toHaveURL(`${appAddress}#/title/glasshouse`);
  await expect.poll(() => page.evaluate((address) => window.revokedBlobs?.includes(address) ?? false, shown.address ?? "")).toBe(true);
});

// What the page asked of the system's media controls: each action with whether it was taken away, and each
// position it was given. Handlers cannot be read back, so the calls are recorded as the page makes them.
interface MediaSessionCalls {
  actions: [MediaSessionAction, boolean][];
  positions: (MediaPositionState | undefined)[];
}

declare global {
  interface Window {
    mediaSessionCalls?: MediaSessionCalls;
  }
}

test("leaving the player takes the title, the position and the buttons out of the system's media controls", async ({ page }) => {
  await page.addInitScript(() => {
    const calls: MediaSessionCalls = { actions: [], positions: [] };
    window.mediaSessionCalls = calls;
    const setActionHandler = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
    const setPositionState = navigator.mediaSession.setPositionState.bind(navigator.mediaSession);
    navigator.mediaSession.setActionHandler = (action, handler) => {
      calls.actions.push([action, handler === null]);
      setActionHandler(action, handler);
    };
    navigator.mediaSession.setPositionState = (state) => {
      calls.positions.push(state);
      setPositionState(state);
    };
  });
  await page.goto(film);
  await filmOpened(page);
  await expect.poll(() => page.evaluate(() => window.mediaSessionCalls?.actions.length ?? 0)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => window.mediaSessionCalls?.positions.length ?? 0)).toBeGreaterThan(0);

  await showTheBand(page);
  await page.getByRole("link", { name: backName }).click();
  await expect(page).toHaveURL(`${appAddress}#/title/glasshouse`);

  await expect.poll(() => page.evaluate(() => navigator.mediaSession.metadata === null)).toBe(true);
  const calls = await page.evaluate(() => window.mediaSessionCalls ?? { actions: [], positions: [] });
  // The last call for every action takes it away again.
  const lastByAction = new Map(calls.actions.map(([action, cleared]) => [action, cleared]));
  expect([...lastByAction.keys()]).not.toHaveLength(0);
  expect([...lastByAction.values()]).toEqual([...lastByAction.keys()].map(() => true));
  // The position was shown during the film, and the last call clears it.
  expect(calls.positions.some((state) => state !== undefined)).toBe(true);
  expect(calls.positions.at(-1)).toBeUndefined();
});

test("a Play press that never frames is not paired with a card-started playback", async ({ page }) => {
  const filmLink = "**/films/file/film.webm";
  await page.route(filmLink, (route) => route.abort());
  await page.goto(`${appAddress}#/title/glasshouse`);
  await page.locator("[data-focus-key='title/primary']").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("link", { name: backName }).click();
  await expect(page).toHaveURL(`${appAddress}#/title/glasshouse`);
  await page.unroute(filmLink);

  const before = await timingMarks(page);
  expect(before.pressed).toHaveLength(1);
  expect(before.frames).toHaveLength(0);

  await page.goto(`${appAddress}#/title/saltmarsh-radio/season/2`);
  await page.getByRole("link", { name: /The Crossing/ }).click();
  await startPlaying(page);

  const after = await timingMarks(page);
  expect(after.pressed).toHaveLength(1);
  expect(after.frames).toHaveLength(0);
});

test("a converted stream plays, seeks and switches audio and subtitles without pausing", async ({ page }) => {
  const violations = await watchPolicy(page);
  const requested = requestedPaths(page);
  await page.goto(stream);
  await startPlaying(page);

  await page.getByRole("slider", { name: words["player.timeline"]() }).fill("5");
  await expect.poll(() => currentTime(page)).toBeGreaterThanOrEqual(5);

  const tracksButton = page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true });
  const menu = page.getByRole("menu", { name: words["heading.subtitlesAndAudio"]() });
  // Its tooltip carries its key; the spoken name keeps the words and says what the key does.
  await expect(tracksButton).toHaveAccessibleDescription(words["player.toggleSubtitlesKey"]());
  await tracksButton.focus();
  await expect(tracksButton.getByText(words["player.tracksTip"](), { exact: true })).toBeVisible();
  const french = menu.getByRole("group", { name: words["heading.audio"]() }).getByRole("menuitemradio", { name: "French" });
  await tracksButton.click();
  await expect(menu.getByRole("menuitemradio", { name: words["tracks.off"]() })).toBeFocused();
  // Beside its button the menu leaves the rest of the player in reach.
  await expect(page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() })).not.toHaveAttribute("aria-modal");
  // A choice applies at once and the menu stays open on it, so subtitles can be set in the same visit.
  await french.click();
  await expect(french).toHaveAttribute("aria-checked", "true");
  await expect(menu).toBeVisible();
  // The French sound itself arrives and the picture keeps going.
  await expect.poll(() => requested.some((address) => /\/hls\/audio-fr\/seg\d+\.m4s/.test(address))).toBe(true);
  const switchedAt = await currentTime(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(switchedAt + 1);

  await page.keyboard.press("ArrowLeft");
  await expect(menu.getByRole("menuitemradio", { name: words["tracks.off"]() })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const english = menu.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name: "English" });
  await expect(english).toHaveAttribute("aria-checked", "true");
  await expect(english).toBeFocused();
  await expect.poll(() => shownCue(page)).toContain("English subtitle");
  expect(await isPaused(page)).toBe(false);

  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(tracksButton).toBeFocused();

  // Down opens the menu as Enter and Space do, on its first row, never turning the volume down; the choice in use
  // stays marked. Beside its button the menu has no Close, so Tab leaves it and the keyboard is back on its button.
  const volume = () => video(page).evaluate((element: HTMLVideoElement) => element.volume);
  const before = await volume();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitemradio", { name: words["tracks.off"]() })).toBeFocused();
  await expect(english).toHaveAttribute("aria-checked", "true");
  expect(await volume()).toBe(before);
  await page.keyboard.press("Tab");
  await expect(menu).toBeHidden();
  await expect(tracksButton).toBeFocused();
  await page.keyboard.press(" ");
  await expect(menu.getByRole("menuitemradio", { name: words["tracks.off"]() })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(tracksButton).toBeFocused();
  expect(await violations()).toEqual([]);
});

test("with no subtitle the server can send and one sound, there is no Subtitles and audio button", async ({ page }) => {
  await page.route("**/films/file/*.vtt", (route) => route.fulfill({ status: 404 }));
  await page.goto(film);
  await startPlaying(page);
  // Paused, the band stays shown.
  await page.keyboard.press("k");
  await expect(page.getByRole("button", { name: words["action.play"](), exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: words["action.howItPlays"]() })).toBeVisible();
  await expect(page.getByRole("button", { name: words["action.subtitlesAndAudio"]() })).toHaveCount(0);
});

test("a stream with sounds and no subtitles offers the sounds alone, opening on the first", async ({ page }) => {
  await page.route("**/hls/master.m3u8", async (route) => {
    const response = await route.fetch();
    const lines = (await response.text()).split("\n")
      .filter((line) => !line.includes("TYPE=SUBTITLES"))
      .map((line) => line.replace(',SUBTITLES="subtitles"', ""));
    await route.fulfill({ response, body: lines.join("\n") });
  });
  await page.goto(stream);
  await startPlaying(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  const menu = page.getByRole("menu", { name: words["heading.subtitlesAndAudio"]() });
  const audio = menu.getByRole("group", { name: words["heading.audio"]() });
  await expect(audio.getByRole("menuitemradio").first()).toBeFocused();
  await expect(menu.getByRole("group", { name: words["heading.subtitles"]() })).toHaveCount(0);
  await expect(menu.getByRole("menuitemradio", { name: words["tracks.off"]() })).toHaveCount(0);
});

test("a stream with one sound offers subtitles alone", async ({ page }) => {
  await page.route("**/hls/master.m3u8", async (route) => {
    const response = await route.fetch();
    const lines = (await response.text()).split("\n").filter((line) => !line.includes("audio-fr/"));
    await route.fulfill({ response, body: lines.join("\n") });
  });
  await page.goto(stream);
  await startPlaying(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  const menu = page.getByRole("menu", { name: words["heading.subtitlesAndAudio"]() });
  await expect(menu.getByRole("group", { name: words["heading.subtitles"]() })).toBeVisible();
  await expect(menu.getByRole("group", { name: words["heading.audio"]() })).toHaveCount(0);
});

// Answers every request for `path` only once `release` is called.
async function holdBack(page: Page, path: string): Promise<() => void> {
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(path, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

test("a subtitle whose cues the server refuses stays unchosen, and the film, the menu and the keyboard carry on", async ({ page }) => {
  await page.route("**/hls/subtitles-fr/cues.vtt", (route) => route.fulfill({ status: 404 }));
  await page.goto(stream);
  await startPlaying(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  const dialog = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
  const subtitles = dialog.getByRole("group", { name: words["heading.subtitles"]() });
  const french = subtitles.getByRole("menuitemradio", { name: "French" });
  await french.click();

  await expect(dialog.getByRole("status")).toHaveText(words["tracks.notLoadedOff"]({ choice: "French" }));
  await expect(subtitles.getByRole("menuitemradio", { name: words["tracks.off"]() })).toHaveAttribute("aria-checked", "true");
  await expect(french).toBeFocused();
  await expect(page.getByRole("alert")).toHaveCount(0);
  const now = await currentTime(page);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(now + 1);
});

test("while a new subtitle is on its way, the one before keeps showing and keeps its mark", async ({ page }) => {
  const release = await holdBack(page, "**/hls/subtitles-fr/index.m3u8");
  await page.goto(stream);
  await startPlaying(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  const subtitles = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() }).getByRole("group", { name: words["heading.subtitles"]() });
  const english = subtitles.getByRole("menuitemradio", { name: "English" });
  await english.click();
  await expect(english).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => shownCue(page)).toContain("English subtitle");

  await subtitles.getByRole("menuitemradio", { name: "French" }).click();
  await page.waitForTimeout(2500);
  await expect(english).toHaveAttribute("aria-checked", "true");
  expect(await shownCue(page)).toContain("English subtitle");

  release();
  await expect(subtitles.getByRole("menuitemradio", { name: "French" })).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => shownCue(page)).toContain("Français subtitle");
});

test("a second C while a subtitle is on its way turns subtitles off again", async ({ page }) => {
  const release = await holdBack(page, "**/hls/subtitles-en/index.m3u8");
  await page.goto(stream);
  await startPlaying(page);
  await page.keyboard.press("c");
  await page.waitForTimeout(300);
  await page.keyboard.press("c");
  release();
  await page.waitForTimeout(2500);
  expect(await shownCue(page)).toBe("");
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  const subtitles = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() }).getByRole("group", { name: words["heading.subtitles"]() });
  await expect(subtitles.getByRole("menuitemradio", { name: words["tracks.off"]() })).toHaveAttribute("aria-checked", "true");
});

test("after a subtitle the server refused, C turns back on the one that last played", async ({ page }) => {
  await page.route("**/hls/subtitles-fr/**", (route) => route.fulfill({ status: 404 }));
  await page.goto(stream);
  await startPlaying(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  const dialog = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
  const subtitles = dialog.getByRole("group", { name: words["heading.subtitles"]() });
  await subtitles.getByRole("menuitemradio", { name: "English" }).click();
  await expect.poll(() => shownCue(page)).toContain("English subtitle");
  await subtitles.getByRole("menuitemradio", { name: "French" }).click();
  await expect(dialog.getByRole("status")).not.toBeEmpty();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await page.keyboard.press("c");
  await expect.poll(() => shownCue(page)).toBe("");
  await page.keyboard.press("c");
  await expect.poll(() => shownCue(page)).toContain("English subtitle");
});

for (const failing of [
  { group: "audio", path: "**/hls/audio-fr/**", stays: "English", says: words["tracks.notLoadedKeep"]({ choice: "French", current: "English" }) },
  { group: "subtitles", path: "**/hls/subtitles-fr/**", stays: words["tracks.off"](), says: words["tracks.notLoadedOff"]({ choice: "French" }) },
] as const) {
  test(`${failing.group} the server cannot send stays unchosen, says so in place, and the film plays on`, async ({ page }) => {
    await page.route(failing.path, (route) => route.fulfill({ status: 404 }));
    await page.goto(stream);
    await startPlaying(page);
    await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
    const menu = page.getByRole("menu", { name: words["heading.subtitlesAndAudio"]() });
    const group = menu.getByRole("group", { name: words[`heading.${failing.group}`]() });
    await group.getByRole("menuitemradio", { name: "French" }).click();

    await expect(page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() }).getByRole("status")).toHaveText(failing.says);
    await expect(group.getByRole("menuitemradio", { name: failing.stays, exact: true })).toHaveAttribute("aria-checked", "true");
    await expect(group.getByRole("menuitemradio", { name: "French" })).toHaveAttribute("aria-checked", "false");
    const now = await currentTime(page);
    await expect.poll(() => currentTime(page)).toBeGreaterThan(now + 1);
    expect(await isPaused(page)).toBe(false);
  });
}

const desktopSizes = [
  { width: 600, height: 650 }, { width: 800, height: 650 }, { width: 1440, height: 1000 },
  // Short windows, where the bar compresses and the menu's list scrolls. Under 320 px tall it is a sheet over the
  // whole player instead (player-short.spec.ts).
  { width: 600, height: 320 }, { width: 844, height: 320 },
];
for (const size of desktopSizes) {
  test(`at ${size.width}×${size.height} the open Subtitles and audio menu leaves the title and episode in view`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(stream);
    await startPlaying(page);
    await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
    const menu = await page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() }).boundingBox();
    const named = [page.getByRole("heading", { level: 1 }), page.locator(".player-panel__episode")];
    for (const line of named) {
      const box = await line.boundingBox();
      if (!menu || !box) throw new Error("Nothing to measure");
      const apart = box.x >= menu.x + menu.width || box.x + box.width <= menu.x
        || box.y >= menu.y + menu.height || box.y + box.height <= menu.y;
      expect(apart).toBe(true);
    }
  });
}

for (const size of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`at ${size.width}×${size.height} the caption in use stays in view above the open menu and the bar`, async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Only Chrome's DevTools protocol reaches the caption's drawn box");
    await page.setViewportSize(size);
    await page.goto(stream);
    await startPlaying(page);
    await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
    const sheet = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
    await sheet.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name: "English" }).click();
    await expect.poll(() => shownCue(page)).toContain("English subtitle");
    await video(page).evaluate((element: HTMLVideoElement) => element.pause());

    const menu = await sheet.boundingBox();
    const bar = await page.locator(".player-panel").boundingBox();
    const caption = await captionBox(page);
    if (!menu || !bar || !caption) throw new Error("Nothing to measure");
    expect(caption.top).toBeGreaterThanOrEqual(0);
    expect(caption.bottom).toBeLessThanOrEqual(Math.min(menu.y, bar.y));
  });
}

// Firefox draws captions where no page style reaches, so there the cues themselves move: they end above the bar while
// it shows, above an open sheet, and lower at rest. The drawn caption is out of the page's reach, so this reads where
// the caption in use is told to end: a share of the video's height, from its top. Firefox ends a cue that doesn't snap
// to lines on its line when it is aligned "center" (its vtt.sys.mjs swaps "center" and "end").
const captionEnd = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => {
  const showing = [...element.textTracks].find((track) => track.mode === "showing");
  const cue = showing?.activeCues?.[0];
  if (!(cue instanceof VTTCue) || cue.snapToLines || cue.lineAlign !== "center" || typeof cue.line !== "number") return undefined;
  const box = element.getBoundingClientRect();
  return box.top + (cue.line / 100) * box.height;
});

// Upright, the picture sits above the bar, so the caption has nothing to rise from.
for (const size of [{ width: 1280, height: 720, rises: true }, { width: 844, height: 390, rises: true }, { width: 390, height: 844, rises: false }]) {
  test(`at ${size.width}×${size.height} Firefox's caption in use ends above the bar while it shows${size.rises ? " and rests lower once it hides" : " and stays in the picture once it hides"}`, async ({ page, browserName }) => {
    test.skip(browserName !== "firefox", "Chrome moves captions with the page's styles");
    await page.setViewportSize(size);
    await page.goto(film);
    await startPlaying(page);
    await page.keyboard.press("c");
    await expect.poll(() => shownCue(page)).toContain("English subtitle");

    const bar = await page.locator(".player-panel").boundingBox();
    if (!bar) throw new Error("No bar");
    await expect.poll(() => captionEnd(page)).toBeLessThanOrEqual(bar.y);
    const raised = await captionEnd(page);
    if (raised === undefined) throw new Error("No caption");

    await page.keyboard.press("Escape");
    await expect(page.locator(".player")).toHaveAttribute("data-band", "hidden");
    if (size.rises) await expect.poll(() => captionEnd(page)).toBeGreaterThan(raised);
    const picture = await video(page).boundingBox();
    if (!picture) throw new Error("No picture");
    expect(await captionEnd(page)).toBeGreaterThanOrEqual(raised);
    expect(await captionEnd(page)).toBeLessThanOrEqual(picture.y + picture.height);
  });
}

for (const size of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`at ${size.width}×${size.height} Firefox's caption in use ends above the open sheet, and comes back down when it closes`, async ({ page, browserName }) => {
    test.skip(browserName !== "firefox", "Chrome moves captions with the page's styles");
    await page.setViewportSize(size);
    await page.goto(stream);
    await startPlaying(page);
    await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
    const sheet = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
    await sheet.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name: "English" }).click();
    await expect.poll(() => shownCue(page)).toContain("English subtitle");
    await video(page).evaluate((element: HTMLVideoElement) => element.pause());

    const room = await sheet.boundingBox();
    if (!room) throw new Error("No sheet");
    await expect.poll(() => captionEnd(page)).toBeLessThanOrEqual(room.y);
    expect(await captionEnd(page)).toBeGreaterThan(0);

    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect.poll(() => captionEnd(page)).toBeGreaterThan(room.y);
  });
}

for (const size of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`at ${size.width}×${size.height} the sheet's Close shows its whole name on keyboard focus`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(stream);
    await startPlaying(page);
    const opener = page.getByRole("button", { name: words["action.subtitlesAndAudio"]() });
    await opener.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    const sheet = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
    const close = sheet.getByRole("button", { name: words["action.close"]() });
    await expect(close).toBeFocused();
    const name = close.getByText(words["action.close"](), { exact: true });
    await expect(name).toBeVisible();

    const box = await name.boundingBox();
    const room = await sheet.boundingBox();
    if (!box || !room) throw new Error("Nothing to measure");
    expect(box.y).toBeGreaterThanOrEqual(room.y);
    expect(box.x).toBeGreaterThanOrEqual(room.x);
    expect(box.x + box.width).toBeLessThanOrEqual(room.x + room.width);
    expect(box.y + box.height).toBeLessThanOrEqual(room.y + room.height);
  });
}

test("an original file plays with WebVTT subtitles and the keyboard", async ({ page }) => {
  const violations = await watchPolicy(page);
  await page.goto(film);
  await startPlaying(page);

  await page.keyboard.press("c");
  await expect.poll(() => shownCue(page)).toContain("English subtitle");

  await page.keyboard.press("k");
  await expect.poll(() => isPaused(page)).toBe(true);
  const before = await currentTime(page);
  await page.keyboard.press("l");
  await expect.poll(() => currentTime(page)).toBeGreaterThan(before + 9);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => currentTime(page)).toBeLessThan(before + 1);

  await page.keyboard.press("Shift+M");
  await expect(page.getByRole("button", { name: words["action.mute"]() })).toBeVisible();
  await page.keyboard.press("m");
  await expect(page.getByRole("button", { name: words["action.unmute"]() })).toBeVisible();

  await page.getByRole("slider", { name: words["player.volume"]() }).focus();
  await page.keyboard.press("Space");
  await expect.poll(() => isPaused(page)).toBe(false);

  // Subtitles reach <track> only as blob: addresses: no subtitle link sits in the page.
  const trackSources = await page.locator("video track").evaluateAll((tracks) => tracks.map((track) => track.getAttribute("src") ?? ""));
  expect(trackSources.length).toBe(2);
  expect(trackSources.every((source) => source.startsWith("blob:"))).toBe(true);

  await page.getByRole("button", { name: words["action.howItPlays"]() }).click();
  const facts = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
  // With no answer from a server, only the subtitles showing are known: nothing else is shown, and nothing is judged.
  await expect(facts.getByRole("row")).toHaveCount(2);
  await expect(facts.getByRole("row", { name: new RegExp(`^${words["heading.subtitles"]()}`) })).toContainText("English");
  await expect(facts).not.toContainText(words["info.asItIs"]());
  await expect(facts.getByRole("button", { name: words["info.technicalDetails"]() })).toHaveCount(0);
  expect(await violations()).toEqual([]);
});

test("? on the player opens the shortcuts dialog", async ({ page }) => {
  await page.goto(film);
  await startPlaying(page);

  await page.keyboard.press("?");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByRole("dialog", { name: words["heading.shortcuts"]() })).toContainText(words["shortcut.mute"]());

  // The app's own list was never asked for, so it doesn't appear once the viewer leaves the player.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The band hides five seconds after the last pointer move, and its Back with it.
  await showTheBand(page);
  await page.getByRole("link", { name: backName }).click();
  // The band's heading has the same name, so wait for the app's header, drawn in the same pass as its list would be.
  await expect(page).toHaveURL(`${appAddress}#/title/glasshouse`);
  await expect(page.getByRole("navigation", { name: words["nav.main"]() })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the band names the episode and says when it ends", async ({ page }) => {
  await page.goto(`${stream}?season=1&episode=2`);
  await startPlaying(page);
  // The bar hides by itself while playing, and while the stream waits; movement brings it back to be read.
  await page.mouse.move(200, 200);
  await expect(page.getByText(words["format.episodeLong"]({ season: 1, episode: 2, title: "A Long Wave" }), { exact: true })).toBeVisible();

  await page.keyboard.press("k");
  await expect.poll(() => isPaused(page)).toBe(true);
  // Now plus the time left, in the device's own clock format; either side of a minute's turn.
  const expected = await video(page).evaluate((element: HTMLVideoElement) => {
    const clock = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
    const end = Date.now() + (element.duration - element.currentTime) * 1000;
    return [end - 60_000, end, end + 60_000].map((instant) => clock.format(instant));
  });
  const shown = await page.getByText(/^Ends at /).textContent();
  expect(expected.map((time) => words["player.endsAt"]({ time }))).toContain(shown);
});

// An iPad has requestFullscreen; an iPhone answers it by refusing, and only webkitEnterFullscreen goes full screen.
test("where the page's own full screen is refused, an iPhone's picture is handed to Safari's player", async ({ page }) => {
  const uncaught: Error[] = [];
  page.on("pageerror", (error) => uncaught.push(error));
  await page.addInitScript(() => {
    Element.prototype.requestFullscreen = () => Promise.reject(new Error("Not allowed"));
    Object.defineProperty(HTMLVideoElement.prototype, "webkitEnterFullscreen", {
      configurable: true,
      value(this: HTMLVideoElement) {
        Reflect.set(window, "handedToSafari", true);
      },
    });
  });
  await page.goto(film);
  await startPlaying(page);

  await page.getByRole("button", { name: words["action.fullScreen"]() }).click();
  await expect.poll(() => page.evaluate(() => Reflect.get(window, "handedToSafari") === true)).toBe(true);
  expect(uncaught).toEqual([]);
});

for (const menu of ["subtitlesAndAudio", "howItPlays"] as const) {
  test(`in a narrow window ${menu} closes from its own button and from a click on the picture, without pausing`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto(stream);
    await startPlaying(page);
    const opener = page.getByRole("button", { name: words[`action.${menu}`]() });
    const sheet = page.getByRole("dialog", { name: words[`heading.${menu}`]() });

    await opener.click();
    await sheet.getByRole("button", { name: words["action.close"]() }).click();
    await expect(sheet).toBeHidden();
    await expect(opener).toBeFocused();

    await opener.click();
    await expect(sheet).toBeVisible();
    await page.mouse.click(195, 40);
    await expect(sheet).toBeHidden();
    await expect(opener).toBeFocused();
    expect(await isPaused(page)).toBe(false);
  });
}

test("beside its button How it plays holds the keyboard itself, its facts take none, and Tab or Escape closes it", async ({ page }) => {
  await page.goto(stream);
  await startPlaying(page);
  const opener = page.getByRole("button", { name: words["action.howItPlays"]() });
  const menu = page.getByRole("dialog", { name: words["heading.howItPlays"]() });

  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeFocused();
  // No heading or Close beside the button, and nothing in the menu takes focus.
  await expect(menu.getByRole("button", { name: words["action.close"]() })).toBeHidden();
  const focusable = await menu.evaluate((element) => [...element.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]")]
    .filter((item) => item.tabIndex >= 0 && item.getClientRects().length > 0).length);
  expect(focusable).toBe(0);
  await page.keyboard.press("Tab");
  await expect(menu).toBeHidden();
  await expect(opener).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(menu).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(opener).toBeFocused();

  // Back on its button the ring shows and the name stays away, until the keyboard or the pointer comes to it again.
  const tip = opener.getByText(words["action.howItPlays"](), { exact: true });
  expect(await opener.evaluate((element) => element.matches(":focus-visible"))).toBe(true);
  await expect(tip).toBeHidden();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(opener).toBeFocused();
  await expect(tip).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await opener.hover();
  await expect(tip).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(tip).toBeHidden();
  await opener.hover();
  await expect(tip).toBeVisible();
});

test("in a narrow window the keyboard reaches How it plays’ Close button, comes back, and closes the sheet with it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(stream);
  await startPlaying(page);
  const opener = page.getByRole("button", { name: words["action.howItPlays"]() });
  const sheet = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
  const close = sheet.getByRole("button", { name: words["action.close"]() });

  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("heading", { name: words["heading.howItPlays"]() })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(sheet).toBeVisible();
  await expect(close).not.toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();
});

test("resized between sheet and menu, the keyboard stays on a live row, Escape closes, and ? stays waiting", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(stream);
  await startPlaying(page);
  const opener = page.getByRole("button", { name: words["action.subtitlesAndAudio"]() });
  const dialog = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
  const off = dialog.getByRole("menuitemradio", { name: words["tracks.off"]() });
  const shortcuts = page.getByRole("dialog", { name: words["heading.shortcuts"]() });

  await opener.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: words["action.close"]() })).toBeFocused();
  // Close is the sheet's alone: as the window widens into the menu, the keyboard moves to a row that is still there.
  await page.setViewportSize({ width: 800, height: 650 });
  await expect(off).toBeFocused();
  await page.keyboard.press("?");
  await expect(shortcuts).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await page.keyboard.press("Enter");
  await expect(off).toBeFocused();
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(off).toBeFocused();
  await page.keyboard.press("?");
  await expect(shortcuts).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("in a narrow window the Subtitles and audio sheet keeps the keyboard inside until Close or Escape", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(stream);
  await startPlaying(page);
  const opener = page.getByRole("button", { name: words["action.subtitlesAndAudio"]() });
  const sheet = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
  const close = sheet.getByRole("button", { name: words["action.close"]() });
  const off = sheet.getByRole("menuitemradio", { name: words["tracks.off"]() });

  await opener.focus();
  await page.keyboard.press("Enter");
  await expect(off).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(off).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(off).toBeFocused();
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAttribute("aria-modal", "true");

  // The player's own shortcuts wait while the sheet is open: ? opens no second dialog, and the keyboard stays put.
  await page.keyboard.press("Tab");
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: words["heading.shortcuts"]() })).toHaveCount(0);
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();

  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(sheet).toBeHidden();
  await expect(opener).toBeFocused();
});

test("a click outside the shortcut list closes it without pausing", async ({ page }) => {
  await page.goto(film);
  await startPlaying(page);
  await page.keyboard.press("?");
  const list = page.getByRole("dialog", { name: words["heading.shortcuts"]() });
  await expect(list).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(list).toBeHidden();
  expect(await isPaused(page)).toBe(false);
});

// Every control the player draws, named as the viewer hears it, in the tab order the web player sets:
// Back, the timeline, then the bar's row from the transport to full screen.
async function controlNames(page: Page): Promise<string[]> {
  const pip = await page.getByRole("button", { name: words["action.pictureInPicture"]() }).count();
  const volume = await page.getByRole("slider", { name: words["player.volume"]() }).count();
  // A phone or tablet leaves the volume to its own buttons.
  const mute = await page.getByRole("button", { name: words["action.mute"](), exact: true }).count();
  // A phone has no Start over.
  const startOver = await page.getByRole("button", { name: words["action.startOver"](), exact: true }).count();
  return [
    backName,
    words["player.timeline"](),
    ...(startOver > 0 ? [words["action.startOver"]()] : []),
    words["action.skipBack"]({ count: 10 }),
    words["action.pause"](),
    words["action.skipForward"]({ count: 10 }),
    ...(mute > 0 ? [words["action.mute"]()] : []),
    ...(volume > 0 ? [words["player.volume"]()] : []),
    words["action.subtitlesAndAudio"](),
    words["action.howItPlays"](),
    ...(pip > 0 ? [words["action.pictureInPicture"]()] : []),
    words["action.fullScreen"](),
  ];
}

// Tabs from Back through every control: each is named, inside the window, the top thing at its middle, and ringed.
async function tabThroughControls(page: Page): Promise<string[]> {
  const names = await controlNames(page);
  await page.mouse.move(120, 120);
  await page.getByRole("link", { name: backName }).focus();
  const reached: string[] = [];
  for (const [index] of names.entries()) {
    if (index > 0) await page.keyboard.press("Tab");
    const focused = page.locator(":focus");
    reached.push(await focused.evaluate((element) => element.getAttribute("aria-label") ?? element.textContent?.trim() ?? ""));
    await expect.poll(() => focused.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const inside = box.left >= -1 && box.top >= -1 && box.right <= window.innerWidth + 1 && box.bottom <= window.innerHeight + 1;
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      const ring = getComputedStyle(element).outlineStyle !== "none";
      const still = document.documentElement.scrollWidth <= window.innerWidth;
      return inside && hit !== null && (element.contains(hit) || hit.contains(element)) && ring && still;
    })).toBe(true);
  }
  return reached;
}

for (const size of [{ width: 320, height: 700 }, { width: 390, height: 844 }, { width: 1440, height: 900 }, { width: 844, height: 390 }]) {
  test(`at ${size.width}×${size.height} the keyboard reaches every control, whole and ringed`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(film);
    await startPlaying(page);
    expect(await tabThroughControls(page)).toEqual(await controlNames(page));
  });
}

// Every control's whole target: where a press lands, a quarter in from each of a target's corners.
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Target extends Box {
  name: string;
}

async function controlTargets(page: Page): Promise<Target[]> {
  return page.locator(".player__controls button, .player__controls a, .player__controls input").evaluateAll((elements) =>
    elements.filter((element) => element.checkVisibility()).map((element) => {
      const box = element.getBoundingClientRect();
      return { name: element.getAttribute("aria-label") ?? "", x: box.x, y: box.y, width: box.width, height: box.height };
    }));
}

function shareAPoint(one: Box, other: Box): boolean {
  return one.x < other.x + other.width && other.x < one.x + one.width && one.y < other.y + other.height && other.y < one.y + one.height;
}

// Where a press at (x, y) lands: the control that takes it. The press lifts elsewhere, so the control never acts.
async function pressedControl(page: Page, x: number, y: number): Promise<string> {
  await page.evaluate(() => {
    Reflect.set(window, "pressedControl", "");
    document.addEventListener("pointerdown", (event) => {
      const control = event.target instanceof Element ? event.target.closest("button, a, input") : null;
      Reflect.set(window, "pressedControl", control?.getAttribute("aria-label") ?? "none");
    }, { capture: true, once: true });
  });
  await page.mouse.move(x, y);
  await page.mouse.down();
  // Straight up, so a pressed slider keeps the place it was pressed at, and no control takes the lift as a press.
  await page.mouse.move(x, 1);
  await page.mouse.up();
  return page.evaluate(() => Reflect.get(window, "pressedControl") as string);
}

// No control's target shares a point with another's, and each takes a press a quarter in from each of its corners.
async function expectEveryTargetTakesItsCorners(page: Page, untapped: string[] = []) {
  const targets = (await controlTargets(page)).filter((target) => !untapped.includes(target.name));
  expect(targets.length).toBeGreaterThan(0);

  const shared: string[] = [];
  for (const [index, one] of targets.entries()) {
    for (const other of targets.slice(index + 1)) {
      if (shareAPoint(one, other)) shared.push(`${one.name} × ${other.name}`);
    }
  }
  expect(shared).toEqual([]);

  for (const target of targets) {
    const corners = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]] as const;
    for (const [across, down] of corners) {
      const where = `${target.name} at ${across}, ${down}`;
      expect(await pressedControl(page, target.x + target.width * across, target.y + target.height * down), where).toBe(target.name);
    }
  }
}

// The transport sits over the middle of a phone's window, so a press a quarter in from a skip button's corner must still
// reach it rather than the icon above or below it.
for (const size of [{ width: 844, height: 390 }, { width: 390, height: 844 }]) {
  test(`at ${size.width}×${size.height} every control takes a press a quarter in from each of its corners`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(film);
    await startPlaying(page);
    await expectEveryTargetTakesItsCorners(page);
  });
}

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });
  test.skip(({ browserName }) => browserName === "firefox", "Firefox switches no pointer media query for a touch screen, so its targets stay the mouse's 44 px");

  for (const size of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    test(`at ${size.width}×${size.height} every control is reachable and its target is 48 px`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto(film);
      await startPlaying(page);
      expect(await tabThroughControls(page)).toEqual(await controlNames(page));

      const controls = page.locator(".player__controls button, .player__controls a, .player__controls input");
      const small = await controls.evaluateAll((elements) => elements
        .filter((element) => element.checkVisibility())
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return box.width < 48 || box.height < 48;
        })
        .map((element) => element.getAttribute("aria-label")));
      expect(small).toEqual([]);
    });
  }

  // These are phones, where the unseen skip buttons take no taps: a double-tap on the picture skips.
  // 422×195 is a phone held sideways at 200% zoom, where the row wraps; 640×320 is the shortest window with whole targets.
  for (const size of [{ width: 844, height: 390 }, { width: 390, height: 844 }, { width: 640, height: 320 }, { width: 422, height: 195 }]) {
    test(`at ${size.width}×${size.height} no control covers another and each takes its corners`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto(film);
      await startPlaying(page);
      await expectEveryTargetTakesItsCorners(page, [words["action.skipBack"]({ count: 10 }), words["action.skipForward"]({ count: 10 })]);
    });
  }

  test("a touch long press names Play without pressing it, and a short tap still presses", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(film);
    await startPlaying(page);
    // Paused, the band stays shown.
    await page.keyboard.press("k");
    await expect.poll(() => isPaused(page)).toBe(true);

    const play = page.getByRole("button", { name: words["action.play"](), exact: true });
    const box = await play.boundingBox();
    if (!box) throw new Error("Play has no box");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    // A real held touch: the name shows, the release does not press, and Play stays Play.
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
    await expect(play.getByText(words["action.play"](), { exact: true })).toBeVisible();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(400);
    await expect(page.getByRole("button", { name: words["action.play"](), exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: words["action.pause"](), exact: true })).toHaveCount(0);

    // A short tap is a press.
    await page.touchscreen.tap(x, y);
    await expect(page.getByRole("button", { name: words["action.pause"](), exact: true })).toBeVisible();
  });

  test("a long press the browser cancels never swallows the next key press", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(film);
    await startPlaying(page);
    await page.keyboard.press("k");
    await expect.poll(() => isPaused(page)).toBe(true);

    const play = page.getByRole("button", { name: words["action.play"](), exact: true });
    const box = await play.boundingBox();
    if (!box) throw new Error("Play has no box");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    // The name shows, then the browser takes the touch back, so no click follows the long press.
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
    await expect(play.getByText(words["action.play"](), { exact: true })).toBeVisible();
    await session.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });

    await play.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: words["action.pause"](), exact: true })).toBeVisible();
  });

  test("Enter while a touch is held presses, and the held touch's own release still presses nothing", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(film);
    await startPlaying(page);
    await page.keyboard.press("k");
    await expect.poll(() => isPaused(page)).toBe(true);

    const play = page.getByRole("button", { name: words["action.play"](), exact: true });
    const pause = page.getByRole("button", { name: words["action.pause"](), exact: true });
    const box = await play.boundingBox();
    if (!box) throw new Error("Play has no box");
    const touchPoints = [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 }];
    const session = await page.context().newCDPSession(page);

    await play.focus();
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
    await expect(play).toHaveAttribute("data-tip", "true");
    await page.keyboard.press("Enter");
    await expect(pause).toBeVisible();
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(400);
    await expect(pause).toBeVisible();
  });

  test("focus leaving a held touch hides the name, and lifting the finger presses nothing", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(film);
    await startPlaying(page);
    await page.keyboard.press("k");
    await expect.poll(() => isPaused(page)).toBe(true);

    const play = page.getByRole("button", { name: words["action.play"](), exact: true });
    const skipForward = page.getByRole("button", { name: words["action.skipForward"]({ count: 10 }), exact: true });
    const box = await play.boundingBox();
    if (!box) throw new Error("Play has no box");
    const touchPoints = [{ x: box.x + box.width / 2, y: box.y + box.height / 2, id: 1 }];
    const session = await page.context().newCDPSession(page);

    // Held until the name shows, then the keyboard moves on before the finger lifts.
    await play.focus();
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
    await expect(play).toHaveAttribute("data-tip", "true");
    await skipForward.focus();
    await expect(play).not.toHaveAttribute("data-tip");
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(400);
    await expect(play).toBeVisible();
    await expect(page.getByRole("button", { name: words["action.pause"](), exact: true })).toHaveCount(0);

    // Focus leaves before the name is due: the name never shows afterward.
    await play.focus();
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints });
    await skipForward.focus();
    await page.waitForTimeout(700);
    await expect(play).not.toHaveAttribute("data-tip");
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(400);
    await expect(page.getByRole("button", { name: words["action.pause"](), exact: true })).toHaveCount(0);

    // A real tap afterward still presses.
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByRole("button", { name: words["action.pause"](), exact: true })).toBeVisible();
  });

  test("at 390×844 a tap at either end of the timeline reaches it", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(film);
    await startPlaying(page);
    await page.keyboard.press("k");
    await expect.poll(() => isPaused(page)).toBe(true);
    await pressAtTimelineEnds(page, (x, y) => page.touchscreen.tap(x, y));
  });

});

// The timeline keeps a whole target in the narrowest window, so a press at either end of its line reaches that time.
async function pressAtTimelineEnds(page: Page, press: (x: number, y: number) => Promise<void>) {
  const slider = await page.getByRole("slider", { name: words["player.timeline"]() }).boundingBox();
  if (!slider) throw new Error("The timeline has no box");
  expect(slider.width).toBeGreaterThanOrEqual(44);
  const duration = await video(page).evaluate((element: HTMLVideoElement) => element.duration);
  const middle = slider.y + slider.height / 2;

  await press(slider.x + 2, middle);
  await expect.poll(() => currentTime(page)).toBeLessThan(2);

  await press(slider.x + slider.width - 2, middle);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(duration - 2);
}

test("at 320×640 a click at either end of the timeline reaches it", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(film);
  await startPlaying(page);
  await page.keyboard.press("k");
  await expect.poll(() => isPaused(page)).toBe(true);
  await pressAtTimelineEnds(page, (x, y) => page.mouse.click(x, y));
});

test("tooltips and the time pointed at on the timeline stay inside a narrow window", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(film);
  await startPlaying(page);
  const insideWindow = (box: { x: number; y: number; width: number; height: number } | null) =>
    box !== null && box.x >= 0 && box.x + box.width <= 320 && box.y >= 0 && box.y + box.height <= 640;

  const backLink = page.getByRole("link", { name: backName, exact: true });
  await backLink.hover();
  const backTip = backLink.getByText(backName, { exact: true });
  await expect(backTip).toBeVisible();
  expect(insideWindow(await backTip.boundingBox()), backName).toBe(true);

  const keyed = [
    { name: words["action.mute"](), tip: words["player.muteTip"]() },
    { name: words["action.fullScreen"](), tip: words["player.fullScreenTip"]() },
    { name: words["action.pictureInPicture"](), tip: words["action.pictureInPicture"]() },
  ];
  for (const { name, tip: tipText } of keyed) {
    const control = page.getByRole("button", { name, exact: true }).or(page.getByRole("link", { name, exact: true }));
    if (await control.count() === 0) continue;
    await control.hover();
    const tip = control.getByText(tipText, { exact: true });
    await expect(tip).toBeVisible();
    expect(insideWindow(await tip.boundingBox()), `${name} on hover`).toBe(true);
    // The keyboard shows the same name, inside the window in both directions too.
    await control.focus();
    await expect(tip).toBeVisible();
    expect(insideWindow(await tip.boundingBox()), `${name} on keyboard focus`).toBe(true);
  }

  const slider = await page.getByRole("slider", { name: words["player.timeline"]() }).boundingBox();
  if (!slider) throw new Error("The timeline has no box");
  for (const x of [slider.x + 1, slider.x + slider.width - 1]) {
    await page.mouse.move(x, slider.y + slider.height / 2);
    const pointed = page.locator(".timeline__point");
    await expect(pointed).toBeVisible();
    expect(insideWindow(await pointed.boundingBox())).toBe(true);
  }
});

test("any key shows the hidden bar, Tab enters it at Back, and focus shows the keyed buttons' tooltips with their keys", async ({ page }) => {
  await page.goto(film);
  await startPlaying(page);
  const player = page.locator(".player");
  await page.keyboard.press("Escape");
  await expect(player).toHaveAttribute("data-band", "hidden");
  await page.keyboard.press("x");
  await expect(player).toHaveAttribute("data-band", "shown");
  await page.keyboard.press("Escape");
  await expect(player).toHaveAttribute("data-band", "hidden");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: backName, exact: true })).toBeFocused();
  await expect(player).toHaveAttribute("data-band", "shown");

  const mute = page.getByRole("button", { name: words["action.mute"](), exact: true });
  await mute.focus();
  await expect(mute.getByText(words["player.muteTip"](), { exact: true })).toBeVisible();
  const fullScreen = page.getByRole("button", { name: words["action.fullScreen"](), exact: true });
  await fullScreen.focus();
  await expect(fullScreen.getByText(words["player.fullScreenTip"](), { exact: true })).toBeVisible();
});

test("on the web Escape hides a showing bar and stays in the film, and leaving it is the bar's Back or the browser's back", async ({ page }) => {
  await page.goto(film);
  await startPlaying(page);
  const player = page.locator(".player");
  const entries = await page.evaluate(() => window.history.length);

  // The first Back, which hides the bar the way a TV's does, and stays where the viewer is.
  await page.keyboard.press("Escape");
  await expect(player).toHaveAttribute("data-band", "hidden");
  await expect(page).toHaveURL(film);
  expect(await isPaused(page)).toBe(false);

  // Escape has no more to do with the bar hidden: it neither leaves nor adds an entry.
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(film);
  await expect(player).toHaveAttribute("data-band", "hidden");
  expect(await page.evaluate(() => window.history.length)).toBe(entries);
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1);

  // Leaving is the bar's own Back, as the browser's back is, and it takes the player's entry with it.
  await showTheBand(page);
  await page.getByRole("link", { name: backName, exact: true }).click();
  await expect(page).toHaveURL(`${appAddress}#/title/glasshouse`);
  expect(await page.evaluate(() => window.history.length)).toBe(entries);
});

test("switching single-key shortcuts off in Settings turns off the player's letter keys and stays off", async ({ page }) => {
  await page.goto(`${appAddress}#/settings`);
  await screenReady(page);
  const singleKeys = page.getByRole("switch", { name: "Single-key shortcuts" });
  await singleKeys.click();
  await expect(singleKeys).not.toBeChecked();

  await page.goto(film);
  await startPlaying(page);
  await page.reload();
  await startPlaying(page);

  for (const key of ["k", "m", "c", "?"]) await page.keyboard.press(key);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await isPaused(page)).toBe(false);
  await expect(page.getByRole("button", { name: words["action.mute"]() })).toBeVisible();
  expect(await shownCue(page)).toBe("");

  // Keys that type no character still work.
  await page.keyboard.press("Space");
  await expect.poll(() => isPaused(page)).toBe(true);
});

test("the skip step chosen in Settings moves the keys and buttons and names them", async ({ page }) => {
  await page.goto(`${appAddress}#/settings`);
  await screenReady(page);
  await page.getByRole("radio", { name: "5 seconds" }).click();

  await page.goto(film);
  await startPlaying(page);
  await page.keyboard.press("k");
  await expect.poll(() => isPaused(page)).toBe(true);
  const start = await currentTime(page);

  await page.keyboard.press("ArrowRight");
  await expect.poll(() => currentTime(page)).toBeCloseTo(start + 5, 0);
  await page.getByRole("button", { name: words["action.skipForward"]({ count: 5 }), exact: true }).click();
  await expect.poll(() => currentTime(page)).toBeCloseTo(start + 10, 0);
  await page.getByRole("button", { name: words["action.skipBack"]({ count: 5 }), exact: true }).click();
  await expect.poll(() => currentTime(page)).toBeCloseTo(start + 5, 0);

  await page.keyboard.press("?");
  await expect(page.getByRole("dialog", { name: words["heading.shortcuts"]() })).toContainText(words["shortcut.skip"]({ count: 5 }));
});

// The same server under another name: a different origin, without leaving this machine.
const otherOrigin = appAddress.replace("127.0.0.1", "localhost");
const hostile = [
  { name: "another origin", child: `${otherOrigin}films/hls/video/index.m3u8` },
  { name: "a path outside the link", child: "../file/film.m3u8" },
  { name: "an escaped way out of the link", child: "video/..%2F..%2Ffile/index.m3u8" },
];

for (const { name, child } of hostile) {
  test(`a hostile playlist naming ${name} is refused before any request`, async ({ page }) => {
    const requested = requestedPaths(page);
    await page.route("**/films/hls/master.m3u8", (route) =>
      route.fulfill({
        contentType: "application/vnd.apple.mpegurl",
        body: `#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=200000,CODECS="vp09.00.10.08"\n${child}\n`,
      }),
    );
    await page.goto(stream);

    await expect(page.getByRole("alert")).toContainText(failedWords);
    await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeFocused();
    expect(requested.filter((address) => address.includes("film") && !address.includes("/hls/master.m3u8"))).toEqual([]);
  });
}

test("a subtitle that redirects is not followed, and the film plays without it", async ({ page }) => {
  const requested = requestedPaths(page);
  await page.route("**/films/file/en.vtt", (route) => route.fulfill({ status: 302, headers: { Location: "redirected.vtt" } }));
  await page.goto(film);
  await startPlaying(page);

  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator('video track[srclang="en"]')).toHaveCount(0);
  expect(requested.some((address) => address.endsWith("/films/file/redirected.vtt"))).toBe(false);
});

test("a stream does not play where only the browser's own HLS could play it", async ({ page }) => {
  const requested = requestedPaths(page);
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "MediaSource");
    Reflect.deleteProperty(window, "ManagedMediaSource");
  });
  await page.goto(stream);

  const alert = page.getByRole("alert");
  await expect(alert.getByRole("heading")).toHaveText(failedWords);
  await expect(alert).toContainText(words["format.factPair"]({ first: "Saltmarsh Radio", rest: words["format.seasonEpisode"]({ season: 2, episode: 4 }) }));
  await expect(alert).toContainText(words["player.cause.unknown"]());
  expect(requested.filter((address) => address.includes("/films/"))).toEqual([]);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  test("a tap on the picture shows or hides the band without pausing", async ({ page }) => {
    await page.goto(film);
    await startPlaying(page);
    const band = page.locator(".player");
    const shown = () => band.getAttribute("data-band");
    const before = await shown();

    await page.locator("video").tap({ position: { x: 20, y: 20 } });
    await expect.poll(shown).not.toBe(before);
    expect(await isPaused(page)).toBe(false);
  });
});

test("the media link never reaches the address bar or a window", async ({ page }) => {
  const requested = requestedPaths(page);
  await page.goto(stream);
  await startPlaying(page);
  const link = new URL("films/hls/master.m3u8", appAddress).href;
  const asked = () => requested.filter((address) => address === link).length;
  const before = asked();

  expect(await page.evaluate((address) => window.open(address), link)).toBeNull();
  await page.evaluate((address) => {
    window.location.href = address;
  }, link);
  await page.waitForTimeout(500);

  // A link to it opens nothing, however it is activated.
  await page.evaluate((address) => {
    const anchor = document.createElement("a");
    anchor.href = address;
    anchor.target = "_blank";
    anchor.textContent = "link";
    anchor.id = "planted";
    anchor.style.cssText = "position:fixed;inset:0 auto auto 0;z-index:99";
    document.body.append(anchor);
  }, link);
  const planted = page.locator("#planted");
  await planted.click();
  await planted.click({ button: "middle" });
  await planted.click({ modifiers: ["ControlOrMeta"] });
  await planted.focus();
  await page.keyboard.press("Enter");
  await page.waitForTimeout(500);
  expect(page.context().pages()).toHaveLength(1);

  // A download would leave the address alone too, so the proof is that nothing asked for the link.
  expect(asked()).toBe(before);
  expect(page.url()).toBe(stream);
  expect(await page.locator("body").innerText()).not.toContain("films/");
  await expect.poll(() => currentTime(page)).toBeGreaterThan(1);
});

// Mid-film, a segment hls.js is still asking for gets a minute before the player says the film keeps stopping.
const streamGivesUpMs = 60_000;

test("a stalled stream says it keeps stopping and can be tried again", async ({ page }) => {
  test.setTimeout(streamGivesUpMs + 60_000);
  await page.route("**/films/hls/video/seg3.m4s", () => undefined);
  await page.goto(stream);
  await startPlaying(page);

  await expect(page.getByRole("alert")).toContainText(stoppingWords, { timeout: streamGivesUpMs + 15_000 });
  await expect(page.getByRole("alert")).toContainText(words["player.cause.unknown"]());
  await page.unroute("**/films/hls/video/seg3.m4s");
  await page.getByRole("button", { name: words["action.tryAgain"]() }).click();
  await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(7);
});

test("a menu open when the stream stalls does not come back by itself after Try again", async ({ page }) => {
  test.setTimeout(streamGivesUpMs + 60_000);
  await page.route("**/films/hls/video/seg3.m4s", () => undefined);
  await page.goto(stream);
  await startPlaying(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  const menu = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
  await expect(menu).toBeVisible();

  await expect(page.getByRole("alert")).toContainText(stoppingWords, { timeout: streamGivesUpMs + 15_000 });
  await page.unroute("**/films/hls/video/seg3.m4s");
  await page.getByRole("button", { name: words["action.tryAgain"]() }).click();
  await expect.poll(() => currentTime(page), { timeout: 15_000 }).toBeGreaterThan(7);
  await expect(page.getByRole("button", { name: words["action.subtitlesAndAudio"]() })).toHaveCount(1);
  await expect(menu).toHaveCount(0);
});

test("player code loads only when a title is opened, and hls.js only for a stream", async ({ page }) => {
  const requested = requestedPaths(page);
  const loaded = (name: string) => requested.some((address) => address.includes(`/assets/${name}`));
  await page.goto(appAddress);
  await screenReady(page);
  expect(loaded("PlayerPage")).toBe(false);

  await page.goto(film);
  await startPlaying(page);
  expect(loaded("PlayerPage")).toBe(true);
  expect(loaded("streamEngine")).toBe(false);

  await page.goto(stream);
  await startPlaying(page);
  expect(loaded("streamEngine")).toBe(true);
});

test("the player has no serious or critical accessibility finding", async ({ page }) => {
  await page.goto(stream);
  await startPlaying(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);
});

test("a subtitle request that never answers is canceled at 10 s while the film plays on", async ({ page }) => {
  const aborted: string[] = [];
  const requested = requestedPaths(page);
  page.on("requestfailed", (request) => aborted.push(request.url()));
  const subtitleAborted = () => aborted.some((address) => address.endsWith("/films/file/en.vtt"));
  const subtitleRequested = () => requested.some((address) => address.endsWith("/films/file/en.vtt"));
  // Stop the clock before the player asks, so no time between browser calls can spend the timeout.
  await page.clock.install({ time: new Date("2026-12-01T12:00:00Z") });
  await page.clock.pauseAt(new Date("2026-12-01T12:01:00Z"));
  await page.route("**/films/file/en.vtt", () => undefined);
  await page.goto(film);
  // The paused page needs clock ticks to draw; advance a little at a time until it asks.
  await expect.poll(async () => {
    await page.clock.runFor(100);
    return subtitleRequested();
  }, { timeout: 10_000 }).toBe(true);

  await page.clock.runFor(9_000);
  expect(subtitleAborted()).toBe(false);

  // Only the subtitle timeout can end the request here, and it ends only the request.
  await page.clock.runFor(1_500);
  await expect.poll(subtitleAborted).toBe(true);
  await expect(page.getByRole("alert")).toHaveCount(0);

  await page.clock.resume();
  await startPlaying(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("leaving the player cancels a pending subtitle request", async ({ page }) => {
  const aborted: string[] = [];
  page.on("requestfailed", (request) => aborted.push(request.url()));
  const subtitleRequested = page.waitForRequest("**/films/file/en.vtt");
  await page.route("**/films/file/en.vtt", () => undefined);
  await page.goto(film);
  await subtitleRequested;

  await showTheBand(page);
  await page.getByRole("link", { name: backName }).click();
  await expect(page).toHaveURL(`${appAddress}#/title/glasshouse`);
  await screenReady(page);
  await expect.poll(() => aborted.some((address) => address.endsWith("/films/file/en.vtt"))).toBe(true);
});

test("a failed stream engine load reports playback failure with no uncaught error", async ({ page }) => {
  const uncaught: Error[] = [];
  page.on("pageerror", (error) => uncaught.push(error));
  await page.route("**/assets/streamEngine-*.js", (route) => route.abort());
  await page.goto(stream);

  await expect(page.getByRole("alert")).toContainText(failedWords);
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeFocused();
  expect(uncaught).toEqual([]);
});

test("a stream that never gets a video source says it isn't starting", async ({ page }) => {
  test.setTimeout(35_000);
  await page.route("**/assets/streamEngine-*.js", () => undefined);
  await page.goto(stream);

  await expect(page.getByRole("alert")).toContainText(notStartingWords, { timeout: 25_000 });
  await expect(page.getByRole("button", { name: words["action.tryAgain"]() })).toBeFocused();
});

test("a media link at the server root is refused and never traps Back", async ({ page }) => {
  const requested = requestedPaths(page);
  await page.goto(`${probeAddress}#/title`);
  await screenReady(page, "Glasshouse");
  await page.getByRole("link", { name: "Watch" }).click();
  await expect(page).toHaveURL(`${probeAddress}#/watch`);

  await expect(page.getByRole("alert")).toContainText(words["reason.octave.player-failed.title"]({ kind: "film", titleNamed: "other", title: "" }));
  expect(requested.some((address) => address.endsWith("/film.webm"))).toBe(false);

  await page.getByRole("link", { name: words["action.backToDetails"]() }).click();
  await expect(page).toHaveURL(`${probeAddress}#/title`);
  await screenReady(page, "Glasshouse");
});

test("document.open and right-clicking a media link cannot open the private address", async ({ page }) => {
  const requested = requestedPaths(page);
  await page.goto(stream);
  await startPlaying(page);
  const link = new URL("films/hls/master.m3u8", appAddress).href;
  const asked = () => requested.filter((address) => address === link).length;
  const before = asked();

  await page.evaluate((address) => {
    const button = document.createElement("button");
    button.id = "planted-open";
    button.textContent = "open";
    button.style.cssText = "position:fixed;inset:0 auto auto 0;z-index:99";
    button.addEventListener("click", () => {
      const opened = document.open(address, "_blank", "");
      button.dataset.opened = String(opened !== null);
    });
    document.body.append(button);
  }, link);
  await page.locator("#planted-open").click();
  await expect(page.locator("#planted-open")).toHaveAttribute("data-opened", "false");
  await page.locator("#planted-open").evaluate((element) => element.remove());

  await page.evaluate((address) => {
    const anchor = document.createElement("a");
    anchor.href = address;
    anchor.textContent = "link";
    anchor.id = "planted-context";
    anchor.style.cssText = "position:fixed;inset:0 auto auto 0;z-index:99";
    document.body.append(anchor);
  }, link);

  const watchContextMenu = () =>
    page.evaluate(() => {
      let last: Event | undefined;
      document.addEventListener("contextmenu", (event) => { last = event; }, { capture: true, once: true });
      // Read once the press is over, after every handler on the page has decided.
      (window as unknown as { lastContextPrevented?: () => boolean | undefined }).lastContextPrevented = () => last?.defaultPrevented;
    });

  await watchContextMenu();
  await page.locator("#planted-context").click({ button: "right" });
  const mediaMenuPrevented = await page.evaluate(
    () => (window as unknown as { lastContextPrevented?: () => boolean | undefined }).lastContextPrevented?.(),
  );
  expect(mediaMenuPrevented).toBe(true);

  await watchContextMenu();
  await page.getByRole("link", { name: words["action.backToTitle"]({ title: "Saltmarsh Radio" }) }).click({ button: "right" });
  const backMenuPrevented = await page.evaluate(
    () => (window as unknown as { lastContextPrevented?: () => boolean | undefined }).lastContextPrevented?.(),
  );
  expect(backMenuPrevented).toBe(false);

  await page.waitForTimeout(300);
  expect(page.context().pages()).toHaveLength(1);
  expect(asked()).toBe(before);
});

test("a release build asked to play a title its server doesn't have says so", async ({ page, request }) => {
  await seedSignIn(page, request);
  await page.goto(`${fakeServerAddress}#/watch/glasshouse`);
  await expect(page.getByRole("alert")).toContainText(words["reason.server.title-not-found.title"]({ kind: "other" }));
  await expect(page.locator("video")).toHaveCount(0);
});
