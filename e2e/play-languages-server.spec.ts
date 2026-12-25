import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, which keeps each profile's languages and takes them on Play
// as hints. 12 Rooms has English and French sound and an English subtitle; Lines has one English sound, an English
// subtitle, and a French one of pictures with a text copy the server made of it, so no French subtitle can be shown.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const watchRooms = `${fakeServerAddress}#/watch/film-rooms`;
const watchLines = `${fakeServerAddress}#/watch/film-lines`;
const noFrenchAudio = "No French audio for this film.";
const frenchTextCopy = "French subtitles here are a text copy.";
const noGermanSubtitles = "No German subtitles this device can show.";

interface PlayBody {
  audioTrackId?: string;
  subtitleTrackId?: string;
  preferredAudioLanguage?: string;
  preferredSubtitleLanguage?: string;
}

interface Languages {
  audioMode: "original" | "preferred";
  preferredAudioLanguage: string | null;
  subtitleMode: "off" | "when-needed" | "always";
  preferredSubtitleLanguage: string | null;
}

const original = { audioMode: "original", preferredAudioLanguage: null } as const;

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

// A browser signed in, whose profile has kept these languages, with the fake's own switches set first.
async function signedInWith(page: Page, languages: Languages, cookies: Record<string, string> = {}) {
  await page.context().addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
  const seed = await seedSignIn(page, page.request);
  const saved = await page.request.put(`${fakeServerAddress}api/v1/preferences/languages`, {
    headers: { "jellyscale-page-key": seed.key },
    data: languages,
  });
  expect(saved.ok()).toBe(true);
  return seed.key;
}

const group = (page: Page, name: string) => page.getByRole("group", { name, exact: true });
const subtitleGroup = (page: Page) => group(page, words["heading.subtitles"]());
const audioGroup = (page: Page) => group(page, words["heading.audio"]());
const tracksButton = (page: Page) => page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true });

async function startPlaying(page: Page) {
  await filmOpened(page);
  if (await page.locator("video").evaluate((element: HTMLVideoElement) => element.paused)) {
    await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  }
  await expect.poll(() => page.locator("video").evaluate((element: HTMLVideoElement) => element.currentTime), { timeout: 15_000 }).toBeGreaterThan(0.5);
}

async function openTracks(page: Page) {
  await showTheBand(page);
  await tracksButton(page).click();
  await expect(page.getByRole("menu", { name: words["heading.subtitlesAndAudio"]() })).toBeVisible();
}

async function checkedRows(list: ReturnType<typeof subtitleGroup>) {
  return list.getByRole("menuitemradio", { checked: true }).allInnerTexts();
}

test("Play carries the saved subtitle language as a hint and the saved audio language as the exact sound, and what the server names is what plays", async ({ page }) => {
  const bodies = playBodies(page);
  await signedInWith(page, { audioMode: "preferred", preferredAudioLanguage: "fra", subtitleMode: "always", preferredSubtitleLanguage: "eng" });
  await page.goto(watchRooms);
  await startPlaying(page);

  expect(bodies).toHaveLength(1);
  expect(bodies[0]?.audioTrackId).toBe("rooms-fr");
  expect(bodies[0]?.preferredAudioLanguage).toBeUndefined();
  expect(bodies[0]?.preferredSubtitleLanguage).toBe("eng");
  expect(bodies[0]?.subtitleTrackId).toBeUndefined();
  await openTracks(page);
  expect(await checkedRows(subtitleGroup(page))).toEqual(["English"]);
  await expect(audioGroup(page).getByRole("menuitemradio", { name: "French 5.1, Opus", exact: true })).toHaveAttribute("aria-checked", "true");
  await expect(audioGroup(page).getByRole("menuitemradio", { name: "English 5.1, AAC", exact: true })).toHaveAttribute("aria-checked", "false");
  // A viewer whose languages were met sees no line.
  await expect(subtitleGroup(page).getByText(/subtitles (here|this)/)).toHaveCount(0);
});

test("a film the profile's audio already speaks gets no subtitle hint for when-needed, and the default film gets no audio hint", async ({ page }) => {
  const bodies = playBodies(page);
  await signedInWith(page, { ...original, subtitleMode: "when-needed", preferredSubtitleLanguage: "eng" });
  await page.goto(watchRooms);
  await startPlaying(page);

  expect(bodies).toHaveLength(1);
  expect(bodies[0]?.audioTrackId).toBeUndefined();
  expect(bodies[0]?.preferredAudioLanguage).toBeUndefined();
  expect(bodies[0]?.preferredSubtitleLanguage).toBeUndefined();
  await openTracks(page);
  expect(await checkedRows(subtitleGroup(page))).toEqual([words["tracks.off"]()]);
  expect(await checkedRows(audioGroup(page))).toEqual(["English 5.1, AAC"]);
});

test("a saved audio language the film doesn't have sends no sound, the film plays its own, and the menu says the film has none", async ({ page }) => {
  const bodies = playBodies(page);
  await signedInWith(page, { audioMode: "preferred", preferredAudioLanguage: "jpn", subtitleMode: "off", preferredSubtitleLanguage: null });
  await page.goto(watchRooms);
  await startPlaying(page);
  await openTracks(page);
  expect(bodies[0]?.audioTrackId).toBeUndefined();
  await expect(audioGroup(page).getByText(/^No Japanese /)).toHaveText("No Japanese audio for this film.");
  expect(await checkedRows(audioGroup(page))).toEqual(["English 5.1, AAC"]);
});

test("a saved audio language the film already plays by default is no pick, so the film goes out as it is", async ({ page }) => {
  const bodies = playBodies(page);
  await signedInWith(page, { audioMode: "preferred", preferredAudioLanguage: "eng", subtitleMode: "off", preferredSubtitleLanguage: null });
  await page.goto(watchRooms);
  await startPlaying(page);
  expect(bodies).toHaveLength(1);
  expect(bodies[0]?.audioTrackId).toBeUndefined();
});

test("a sound picked on the title page, even the film's own, wins over the saved audio language", async ({ page }) => {
  const bodies = playBodies(page);
  await signedInWith(page, { audioMode: "preferred", preferredAudioLanguage: "fra", subtitleMode: "off", preferredSubtitleLanguage: null });
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  // The pill opens on what Play would use, so the film's own sound is the change here.
  await page.getByRole("button", { name: "Audio French 5.1", exact: true }).click();
  await page.getByRole("menuitemradio", { name: /^English 5\.1/ }).click();
  await page.getByRole("button", { name: /^12 Rooms, Play, Ends at / }).click();
  await startPlaying(page);

  expect(bodies).toHaveLength(1);
  expect(bodies[0]?.audioTrackId).toBe("rooms-en");
  await openTracks(page);
  expect(await checkedRows(audioGroup(page))).toEqual(["English 5.1, AAC"]);
});

test("the sound the profile keeps for the title comes before its saved language", async ({ page }) => {
  const bodies = playBodies(page);
  const key = await signedInWith(page, { audioMode: "preferred", preferredAudioLanguage: "fra", subtitleMode: "off", preferredSubtitleLanguage: null });
  const kept = await page.request.put(`${fakeServerAddress}api/v1/titles/film-rooms/track-picks`, { headers: { "jellyscale-page-key": key }, data: { audioTrackId: "rooms-en" } });
  expect(kept.ok()).toBe(true);
  await page.goto(watchRooms);
  await startPlaying(page);

  expect(bodies).toHaveLength(1);
  expect(bodies[0]?.audioTrackId).toBe("rooms-en");
  await openTracks(page);
  expect(await checkedRows(audioGroup(page))).toEqual(["English 5.1, AAC"]);
});

test("a saved audio language the server can't send now leaves the film playing in its own sound, and the French row says so", async ({ page }) => {
  const bodies = playBodies(page);
  await signedInWith(page, { audioMode: "preferred", preferredAudioLanguage: "fra", subtitleMode: "off", preferredSubtitleLanguage: null }, { "fake-pick": "audio-too-slow" });
  await page.goto(watchRooms);
  await startPlaying(page);

  expect(bodies.map((body) => body.audioTrackId)).toEqual(["rooms-fr", undefined]);
  await openTracks(page);
  const french = audioGroup(page).getByRole("menuitemradio", { name: "French 5.1, Opus", exact: true });
  await expect(french).toHaveAccessibleDescription(words["tracks.soundNotPlayed"]());
  expect(await checkedRows(audioGroup(page))).toEqual(["English 5.1, AAC"]);
  // The film has French, so the heading says nothing; the row says all there is to say.
  await expect(audioGroup(page).getByText(/^No French /)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a server that lists no language hints is sent none", async ({ page }) => {
  const bodies = playBodies(page);
  await signedInWith(page, { audioMode: "preferred", preferredAudioLanguage: "fra", subtitleMode: "always", preferredSubtitleLanguage: "eng" }, { "fake-identity": "no-language-hints" });
  await page.goto(watchRooms);
  await startPlaying(page);

  // The second Play asks the French signs by name, once the first says which version plays.
  expect(bodies).toHaveLength(2);
  expect(bodies[1]).toMatchObject({ subtitleTrackId: "rooms-forced" });
  expect(bodies.flatMap((body) => Object.keys(body)).filter((field) => field.startsWith("preferred"))).toEqual([]);
});

test("a pick of the viewer's own wins over the hint, and the Play it starts sends the pick alone", async ({ page }) => {
  const bodies = playBodies(page);
  await signedInWith(page, { ...original, subtitleMode: "always", preferredSubtitleLanguage: "eng" });
  await page.goto(watchRooms);
  await startPlaying(page);
  await openTracks(page);

  const asked = page.waitForRequest(isPlay);
  await subtitleGroup(page).getByRole("menuitemradio", { name: "English · Deaf & hard of hearing", exact: true }).click();
  const body = (await asked).postDataJSON() as PlayBody;
  expect(body.subtitleTrackId).toBe("rooms-sdh");
  expect(body.preferredSubtitleLanguage).toBeUndefined();
  expect(bodies).toHaveLength(2);
  await expect(subtitleGroup(page).getByRole("menuitemradio", { checked: true })).toHaveText(/Deaf & hard of hearing/);
});

test("a hint never lands on a picture or a text copy of one: no row is checked, and the menu says what is missing", async ({ page }) => {
  const bodies = playBodies(page);
  await signedInWith(page, { audioMode: "preferred", preferredAudioLanguage: "fra", subtitleMode: "always", preferredSubtitleLanguage: "fra" });
  await page.goto(watchLines);
  await startPlaying(page);

  expect(bodies[0]?.preferredSubtitleLanguage).toBe("fra");
  // The button is offered though the film has one sound, because the menu has a line to say.
  await openTracks(page);
  await expect(subtitleGroup(page).getByText(/subtitles (here|this)/)).toHaveText(frenchTextCopy);
  await expect(audioGroup(page).getByText(/^No French /)).toHaveText(noFrenchAudio);
  // The group describes itself by the line, and the menu's one live note says both once, as the menu comes.
  await expect(subtitleGroup(page)).toHaveAccessibleDescription(frenchTextCopy);
  await expect(page.locator("[aria-live=polite]").filter({ hasText: /text copy/ })).toHaveText(`${frenchTextCopy} ${noFrenchAudio}`);
  await expect(page.getByRole("status").filter({ hasText: /text copy/ })).toHaveCount(0);
  expect(await checkedRows(subtitleGroup(page))).toEqual([words["tracks.off"]()]);
  expect(await audioGroup(page).getByRole("menuitemradio").count()).toBe(1);
  expect(await checkedRows(audioGroup(page))).toHaveLength(1);

  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
});

test("with no text copy at all, the line says no subtitle can be shown, and nothing is checked but Off", async ({ page }) => {
  await signedInWith(page, { ...original, subtitleMode: "always", preferredSubtitleLanguage: "deu" });
  await page.goto(watchRooms);
  await startPlaying(page);
  await openTracks(page);
  await expect(subtitleGroup(page).getByText(/subtitles (here|this)/)).toHaveText(noGermanSubtitles);
  expect(await checkedRows(subtitleGroup(page))).toEqual([words["tracks.off"]()]);
});

test("a language the film has only as pictures has a row to choose, so nothing is said against it", async ({ page }) => {
  await signedInWith(page, { ...original, subtitleMode: "always", preferredSubtitleLanguage: "jpn" });
  await page.goto(watchRooms);
  await startPlaying(page);
  await openTracks(page);
  await expect(subtitleGroup(page).getByRole("menuitemradio", { name: "Japanese", exact: true })).toBeVisible();
  await expect(subtitleGroup(page).getByText(/subtitles (here|this)/)).toHaveCount(0);
});

test("only the list with a line to say is drawn when the other has nothing to choose, and the film's default plays", async ({ page }) => {
  await signedInWith(page, { ...original, subtitleMode: "always", preferredSubtitleLanguage: "fra" });
  await page.goto(`${fakeServerAddress}#/watch/film-reels`);
  await startPlaying(page);
  await openTracks(page);
  // Reels has a French text subtitle, so the hint is met and nothing is said.
  await expect(subtitleGroup(page).getByText(/subtitles (here|this)/)).toHaveCount(0);
  await expect(audioGroup(page)).toHaveCount(0);
  await page.goto(`${fakeServerAddress}#/`);

  await page.goto(watchLines);
  await startPlaying(page);
  await openTracks(page);
  await expect(subtitleGroup(page).getByText(/subtitles (here|this)/)).toHaveText(frenchTextCopy);
  await expect(audioGroup(page)).toHaveCount(0);
});

for (const width of [390, 412, 599]) {
  test(`at ${width} wide the line shows in the sheet, in line with its heading, and every row can be reached with the keyboard`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await signedInWith(page, { audioMode: "preferred", preferredAudioLanguage: "fra", subtitleMode: "always", preferredSubtitleLanguage: "fra" });
    await page.goto(watchLines);
    await startPlaying(page);
    await showTheBand(page);
    await tracksButton(page).focus();
    await page.keyboard.press("Enter");
    const sheet = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
    await expect(sheet).toBeVisible();
    const line = subtitleGroup(page).getByText(frenchTextCopy);
    await expect(line).toBeVisible();
    await expect(audioGroup(page).getByText(noFrenchAudio)).toBeVisible();

    // Where the words start and end, not the box they sit in.
    const wordsOf = (locator: Locator) => locator.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const { left, right } = range.getBoundingClientRect();
      return { left, right };
    });
    const heading = await wordsOf(subtitleGroup(page).locator(".player-choices__heading"));
    const said = await wordsOf(line);
    expect(said.left).toBe(heading.left);
    const room = await sheet.boundingBox();
    expect(said.right).toBeLessThanOrEqual((room?.x ?? 0) + (room?.width ?? 0));

    await subtitleGroup(page).getByRole("menuitemradio").first().focus();
    await page.keyboard.press("ArrowDown");
    await expect(subtitleGroup(page).getByRole("menuitemradio").nth(1)).toBeFocused();
    expect(await sheet.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  });
}

// Paper Lanterns has an English dub as its default and the original in Japanese, which the server plays unasked.
const watchDubbed = `${fakeServerAddress}#/watch/film-dubbed`;
const titleDubbed = `${fakeServerAddress}#/title/film-dubbed`;
const japanese = "Japanese 5.1, AAC, original\nPlays in stereo";
const english = "English 5.1, AAC";

test("subtitles for when needed follow a foreign original that plays over the default dub, and the title page names it", async ({ page }) => {
  const bodies = playBodies(page);
  await signedInWith(page, { ...original, subtitleMode: "when-needed", preferredSubtitleLanguage: "eng" });
  await page.goto(titleDubbed);
  await expect(page.getByRole("button", { name: new RegExp(`${words["heading.audio"]()}.*Japanese`) })).toBeVisible();

  await page.goto(watchDubbed);
  await startPlaying(page);
  expect(bodies).toHaveLength(1);
  await openTracks(page);
  expect(await checkedRows(audioGroup(page))).toEqual([japanese]);
  expect(await checkedRows(subtitleGroup(page))).toEqual(["English"]);
});

test("an original in the viewer's language over a foreign default gets no subtitles for when needed", async ({ page }) => {
  const bodies = playBodies(page);
  await signedInWith(page, { ...original, subtitleMode: "when-needed", preferredSubtitleLanguage: "jpn" });
  await page.goto(watchDubbed);
  await startPlaying(page);
  expect(bodies).toHaveLength(1);
  await openTracks(page);
  expect(await checkedRows(audioGroup(page))).toEqual([japanese]);
  expect(await checkedRows(subtitleGroup(page))).toEqual([words["tracks.off"]()]);
  await expect(subtitleGroup(page).getByText(/^No Japanese /)).toHaveCount(0);
});

test("a saved audio language the default already plays keeps the dub, with no subtitles and one request", async ({ page }) => {
  const bodies = playBodies(page);
  await signedInWith(page, { audioMode: "preferred", preferredAudioLanguage: "eng", subtitleMode: "when-needed", preferredSubtitleLanguage: "eng" });
  await page.goto(titleDubbed);
  await expect(page.getByRole("button", { name: new RegExp(`${words["heading.audio"]()}.*English`) })).toBeVisible();

  await page.goto(watchDubbed);
  await startPlaying(page);
  expect(bodies).toHaveLength(1);
  expect(bodies[0]?.audioTrackId).toBeUndefined();
  await openTracks(page);
  expect(await checkedRows(audioGroup(page))).toEqual([english]);
  expect(await checkedRows(subtitleGroup(page))).toEqual([words["tracks.off"]()]);
});
