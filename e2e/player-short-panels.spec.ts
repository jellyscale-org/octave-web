import { expect, test, type Locator, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { appAddress } from "./servers.ts";

// What opens over the short player (Subtitles and audio, How it plays, the next episode's offer) stays between the
// top band and the foot band, and leaves room for the caption in use.
const episode = `${appAddress}#/watch/saltmarsh-radio?season=1&episode=2`;
// The film with a French sound and French subtitles to fail.
const stream = `${appAddress}#/watch/saltmarsh-radio`;
// The last episode has nothing after it, so no offer opens in the film's last 20 s and holds the bar shown.
const lastEpisode = `${appAddress}#/watch/saltmarsh-radio?season=3&episode=1`;
const nearAnEnd = `${appAddress}#/watch/saltmarsh-radio?season=2&episode=4`;
const longEpisode = `${appAddress}#/watch/the-cartographer?season=6&episode=1`;
const sideways = { width: 844, height: 390 };

const video = (page: Page) => page.locator("video");
const topBand = (page: Page) => page.locator(".player-top");
const endsAt = (page: Page) => page.getByText(/^Ends at /);
const tracksMenu = (page: Page) => page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
const shownCue = (page: Page) =>
  video(page).evaluate((element: HTMLVideoElement) => {
    const showing = [...element.textTracks].find((track) => track.mode === "showing");
    const cue = showing?.activeCues?.[0];
    return cue instanceof VTTCue ? cue.text : "";
  });

// Where the browser will not start a film with sound, the player waits on Play.
async function startPlaying(page: Page) {
  const play = page.getByRole("button", { name: words["action.play"](), exact: true });
  await filmOpened(page);
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThan(0);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await play.click();
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.5);
  // The bar stays hidden as a film starts; these tests begin with it showing.
  await showTheBand(page);
}

async function box(locator: Locator) {
  const found = await locator.boundingBox();
  if (!found) throw new Error("Nothing to measure");
  return found;
}

// Back, the title, the episode line and "Ends at": what the top band shows.
function bandThings(page: Page): Locator[] {
  return [
    page.getByRole("link", { name: words["action.backToTitle"]({ title: "Saltmarsh Radio" }) }),
    page.getByRole("heading", { level: 1 }),
    page.locator(".player-panel__episode"),
    endsAt(page),
  ];
}

// Nothing drawn over it: the top element at its middle is the element itself or inside it.
function uncovered(locator: Locator) {
  return locator.evaluate((element) => {
    const place = element.getBoundingClientRect();
    const hit = document.elementFromPoint(place.left + place.width / 2, place.top + place.height / 2);
    return hit !== null && (element.contains(hit) || hit.contains(element));
  });
}

function apart(one: { x: number; y: number; width: number; height: number }, other: { x: number; y: number; width: number; height: number }) {
  return one.x >= other.x + other.width || one.x + one.width <= other.x || one.y >= other.y + other.height || one.y + one.height <= other.y;
}

// Where the browser draws each caption on the page, top down: the boxes of the cues inside the video's own shadow
// tree, which only Chrome's DevTools protocol can reach.
async function captionBoxes(page: Page): Promise<{ top: number; bottom: number }[]> {
  const session = await page.context().newCDPSession(page);
  const { root } = await session.send("DOM.getDocument", { depth: -1, pierce: true });
  type Node = { backendNodeId: number; attributes?: string[]; children?: Node[]; shadowRoots?: Node[] };
  const find = (node: Node): Node[] => {
    const attributes = node.attributes ?? [];
    const own = attributes[attributes.indexOf("pseudo") + 1] === "cue" && attributes.includes("pseudo") ? [node] : [];
    return [...own, ...[...(node.children ?? []), ...(node.shadowRoots ?? [])].flatMap(find)];
  };
  const boxes = [];
  for (const cue of find(root as Node)) {
    const { model } = await session.send("DOM.getBoxModel", { backendNodeId: cue.backendNodeId });
    const ys = model.border.filter((_value: number, index: number) => index % 2 === 1);
    boxes.push({ top: Math.min(...ys), bottom: Math.max(...ys) });
  }
  return boxes.sort((one, other) => one.top - other.top);
}

async function captionBox(page: Page): Promise<{ top: number; bottom: number } | undefined> {
  return (await captionBoxes(page))[0];
}

// Where the picture starts below the top of the window: the black above it when it is narrower than the window is tall.
async function pictureTop(page: Page): Promise<number> {
  return video(page).evaluate((element: HTMLVideoElement) => {
    const shown = Math.min(element.clientHeight, (element.clientWidth * element.videoHeight) / element.videoWidth);
    return (element.clientHeight - shown) / 2;
  });
}

// Turned between tall and short with Subtitles and audio open, the menu moves with the bar and keeps the keyboard.
for (const [from, to] of [[390, 500], [500, 390], [390, 650]] as const) {
  test(`resized from ${from} to ${to} px tall, the open Subtitles and audio menu stays clear of the title and episode`, async ({ page }) => {
    await page.setViewportSize({ width: sideways.width, height: from });
    await page.goto(longEpisode);
    await startPlaying(page);
    await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
    const menu = tracksMenu(page);
    await expect(menu).toBeVisible();

    await page.setViewportSize({ width: sideways.width, height: to });
    const named = [page.getByRole("heading", { level: 1 }), page.locator(".player-panel__episode")];
    // The title row is a new element once it moves bands, so a measure taken as it moves finds nothing and waits.
    for (const line of named) {
      await expect.poll(async () => {
        const [menuBox, lineBox] = [await menu.boundingBox(), await line.boundingBox()];
        return menuBox !== null && lineBox !== null && apart(menuBox, lineBox);
      }).toBe(true);
    }
    expect(await menu.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    const menuBox = await box(menu);
    expect(menuBox.y).toBeGreaterThanOrEqual(0);
    expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(to);
    if (to >= 500) return;
    // Short: between the top band and the timeline.
    const band = await box(topBand(page));
    const timeline = await box(page.getByRole("slider", { name: words["player.timeline"]() }));
    expect(menuBox.y).toBeGreaterThanOrEqual(band.y + band.height);
    expect(menuBox.y + menuBox.height).toBeLessThanOrEqual(timeline.y);
  });
}

// The inline menu at 844 wide, and the bottom sheet under 600. Under 320 px tall the sheet covers the picture on
// purpose, caption and all (player-short.spec.ts).
for (const size of [sideways, { width: 320, height: 390 }]) {
  test(`at ${size.width}×${size.height} the caption chosen in Subtitles and audio shows below the top band's words and Back, and above the menu`, async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Only Chrome's DevTools protocol reaches the caption's drawn box");
    await page.setViewportSize(size);
    await page.goto(episode);
    await startPlaying(page);
    await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
    const menu = tracksMenu(page);
    await menu.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name: "English" }).click();
    await expect.poll(() => shownCue(page)).toContain("English subtitle");
    await video(page).evaluate((element: HTMLVideoElement) => element.pause());

    // It may sit in the top band's fading scrim, never over its words or Back.
    const room = await box(menu);
    const caption = await captionBox(page);
    if (!caption) throw new Error("No caption drawn");
    for (const shown of bandThings(page)) {
      const place = await box(shown);
      expect(caption.top).toBeGreaterThanOrEqual(place.y + place.height);
    }
    expect(caption.bottom).toBeLessThanOrEqual(room.y);
  });
}

// Where leaving the caption its room would leave the menu less than both headings and two rows, the menu keeps
// those and covers the caption, rather than push it under the top band.
// With a mouse the rows are 40 px, and on a touch screen 48.
for (const touch of [false, true]) {
  test.describe(touch ? "on a touch screen" : "with a mouse", () => {
    test.use({ hasTouch: touch });

    for (const size of [{ width: 600, height: 320 }, { width: 844, height: 320 }]) {
      test(`at ${size.width}×${size.height} Subtitles and audio keeps both headings and two rows of each list, covering the caption`, async ({ page, browserName }) => {
        await page.setViewportSize(size);
        await page.goto(episode);
        await startPlaying(page);
        await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
        const menu = tracksMenu(page);
        const subtitles = menu.getByRole("group", { name: words["heading.subtitles"]() });
        await subtitles.getByRole("menuitemradio", { name: "English" }).click();
        await expect.poll(() => shownCue(page)).toContain("English subtitle");
        await video(page).evaluate((element: HTMLVideoElement) => element.pause());
        await subtitles.getByRole("menuitemradio", { name: words["tracks.off"](), exact: true }).scrollIntoViewIfNeeded();

        const room = await box(menu);
        for (const group of [subtitles, menu.getByRole("group", { name: words["heading.audio"]() })]) {
          const shown = [group.getByText(/^(Subtitles|Audio)$/), group.getByRole("menuitemradio").nth(0), group.getByRole("menuitemradio").nth(1)];
          for (const part of shown) {
            const place = await box(part);
            expect(place.y).toBeGreaterThanOrEqual(room.y);
            expect(place.y + place.height).toBeLessThanOrEqual(room.y + room.height);
          }
        }
        if (browserName !== "chromium") return;
        // Only Chrome's DevTools protocol reaches the caption's drawn box.
        const caption = await captionBox(page);
        if (!caption) throw new Error("No caption drawn");
        expect(caption.top).toBeGreaterThanOrEqual(room.y);
        expect(caption.bottom).toBeLessThanOrEqual(room.y + room.height);
      });
    }
  });
}

// English subtitles chosen in Subtitles and audio, and the picture paused there, so the caption stays to be measured.
async function chooseEnglish(page: Page, address = episode) {
  await page.goto(address);
  await startPlaying(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  await tracksMenu(page).getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name: "English" }).click();
  await expect.poll(() => shownCue(page)).toContain("English subtitle");
  await video(page).evaluate((element: HTMLVideoElement) => element.pause());
}

// A caption the subtitle file puts at the top of the picture stays where the file puts it, on the screen, with the bar
// hidden, and below the top band while it shows; the lift that clears the bar is for lines at the foot.
const atTheTop = [
  { place: "on line 0", snapToLines: true, line: 0 },
  { place: "10% down", snapToLines: false, line: 10 },
];
for (const { place, snapToLines, line } of atTheTop) {
  for (const size of [sideways, { width: 1280, height: 720 }, { width: 390, height: 844 }]) {
    test(`at ${size.width}×${size.height} a caption the file puts ${place} shows on the screen with the bar hidden and shown`, async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "Only Chrome's DevTools protocol reaches the caption's drawn box");
      await page.setViewportSize(size);
      await chooseEnglish(page, lastEpisode);
      await video(page).evaluate(
        (element: HTMLVideoElement, placing: { snapToLines: boolean; line: number }) => {
          const showing = [...element.textTracks].find((track) => track.mode === "showing");
          for (const cue of showing?.cues ?? []) {
            if (!(cue instanceof VTTCue)) continue;
            cue.snapToLines = placing.snapToLines;
            cue.line = placing.line;
          }
          void element.play();
        },
        { snapToLines, line },
      );
      // Subtitles and audio closes, and the bar hides on its own once the picture plays and nothing in it has focus.
      await page.keyboard.press("Escape");
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await expect(page.locator(".player")).toHaveAttribute("data-band", "hidden", { timeout: 15_000 });
      const picture = await pictureTop(page);
      await expect.poll(async () => (await captionBox(page))?.top ?? Number.NEGATIVE_INFINITY).toBeGreaterThanOrEqual(picture - 1);
      expect((await captionBox(page))?.bottom).toBeLessThan(size.height / 2);

      await page.mouse.move(size.width / 2, size.height / 2);
      await expect(page.locator(".player")).toHaveAttribute("data-band", "shown");
      const band = await box(topBand(page));
      await expect.poll(async () => (await captionBox(page))?.top ?? Number.NEGATIVE_INFINITY).toBeGreaterThanOrEqual(Math.max(picture - 1, band.y + band.height));
      expect((await captionBox(page))?.bottom).toBeLessThan(size.height / 2);
    });
  }
}

// Lines are put wherever the file asks and showing together: each is drawn from the highest down however the file
// lists them, none is hidden behind the top band, and a line at the foot never pushes one up behind it.
async function putCues(page: Page, cues: { text: string; line?: number }[]) {
  await video(page).evaluate((element: HTMLVideoElement, wanted: { text: string; line?: number }[]) => {
    const showing = [...element.textTracks].find((track) => track.mode === "showing");
    [...(showing?.cues ?? [])].forEach((cue, index) => {
      if (!(cue instanceof VTTCue)) return;
      const want = wanted[index];
      cue.startTime = want ? 0 : 5000 + index;
      cue.endTime = want ? 5000 : 5001 + index;
      cue.snapToLines = true;
      cue.line = want?.line ?? "auto";
      if (want) cue.text = want.text;
    });
  }, cues);
}

for (const size of [sideways, { width: 390, height: 844 }]) {
  test(`at ${size.width}×${size.height} two lines at the top, the lower one listed first, are drawn from the higher down`, async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Only Chrome's DevTools protocol reaches the caption's drawn box");
    await page.setViewportSize(size);
    await chooseEnglish(page, lastEpisode);
    await putCues(page, [{ text: "Listed first, on line 2", line: 2 }, { text: "Listed second, on line 0", line: 0 }]);
    await video(page).evaluate((element: HTMLVideoElement) => void element.play());
    await page.keyboard.press("Escape");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await expect(page.locator(".player")).toHaveAttribute("data-band", "hidden", { timeout: 15_000 });
    const picture = await pictureTop(page);
    await expect.poll(async () => (await captionBoxes(page)).length).toBe(2);
    const [higher, lower] = await captionBoxes(page);
    if (!higher || !lower) throw new Error("Two captions were not drawn");
    expect(higher.top).toBeGreaterThanOrEqual(picture - 1);
    expect(higher.top).toBeLessThan(picture + 4);
    expect(lower.top).toBeGreaterThanOrEqual(higher.bottom - 1);
  });
}

// With Subtitles and audio open on a short screen, the lines at the top and at the foot cannot all fit between the
// top band and the menu; the menu covers the foot lines and the lines at the top stay clear of the band.
test.describe("on a touch screen with the menu open", () => {
  test.use({ hasTouch: true });

  for (const size of [sideways, { width: 667, height: 375 }]) {
    test(`at ${size.width}×${size.height} lines at the top and the foot together leave the top lines clear of the band`, async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "Only Chrome's DevTools protocol reaches the caption's drawn box");
      await page.setViewportSize(size);
      await chooseEnglish(page);
      await putCues(page, [{ text: "At the foot\nin two lines" }, { text: "At the top\nin three\nlines", line: 0 }]);
      await expect.poll(async () => (await captionBoxes(page)).length).toBe(2);
      const band = await box(topBand(page));
      await expect.poll(async () => (await captionBoxes(page))[0]?.top ?? Number.NEGATIVE_INFINITY).toBeGreaterThanOrEqual(band.y + band.height);
    });
  }
});

// A window 500 px tall is the first with the bar layout, and the same holds there: the top lines stay on the screen.
for (const size of [{ width: 600, height: 500 }, { width: 844, height: 500 }]) {
  test(`at ${size.width}×${size.height} lines at the top and the foot with the menu open leave the top lines on the screen, below the band`, async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Only Chrome's DevTools protocol reaches the caption's drawn box");
    await page.setViewportSize(size);
    await chooseEnglish(page);
    await putCues(page, [{ text: "At the foot\nin two lines" }, { text: "At the top\nin three\nlines", line: 0 }]);
    await expect.poll(async () => (await captionBoxes(page)).length).toBe(2);
    const band = await box(topBand(page));
    await expect.poll(async () => (await captionBoxes(page))[0]?.top ?? Number.NEGATIVE_INFINITY).toBeGreaterThanOrEqual(band.y + band.height);
  });
}

// On a phone held sideways, touch rows leave the menu at its headings and two rows; the caption still rises above
// it, into the top band's fading scrim if need be, and never reaches the band's words or Back.
test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  for (const size of [sideways, { width: 667, height: 375 }]) {
    test(`at ${size.width}×${size.height} the caption chosen shows above Subtitles and audio, clear of the top band's words and Back`, async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "Only Chrome's DevTools protocol reaches the caption's drawn box");
      await page.setViewportSize(size);
      await chooseEnglish(page);

      const room = await box(tracksMenu(page));
      const caption = await captionBox(page);
      if (!caption) throw new Error("No caption drawn");
      for (const shown of bandThings(page)) {
        const place = await box(shown);
        expect(caption.top).toBeGreaterThanOrEqual(place.y + place.height);
      }
      expect(caption.bottom).toBeLessThanOrEqual(room.y);
    });
  }
});

// A choice that didn't load is said in full under the lists, with both lists' headings still in view and the row
// just chosen between them and the note.
for (const size of [sideways, { width: 600, height: 320 }]) {
  for (const failing of [
    { group: "subtitles", path: "**/hls/subtitles-fr/**" },
    { group: "audio", path: "**/hls/audio-fr/**" },
  ] as const) {
    test(`at ${size.width}×${size.height} French ${failing.group} that didn't load is said in full, under both headings and the row in view`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.route(failing.path, (route) => route.fulfill({ status: 404 }));
      await page.goto(stream);
      await startPlaying(page);
      await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
      const menu = tracksMenu(page);
      const french = menu.getByRole("group", { name: words[`heading.${failing.group}`]() }).getByRole("menuitemradio", { name: "French" });
      // Subtitles are chosen with the keyboard, so the row carries its focus ring; audio with a press.
      if (failing.group === "subtitles") {
        await french.focus();
        await page.keyboard.press("Enter");
      } else {
        await french.click();
      }
      const note = menu.getByRole("status");
      await expect(note).toContainText("French didn’t load");

      const room = await box(menu);
      const said = await box(note);
      const row = await box(french);
      await expect(french).toBeFocused();
      expect(said.y).toBeGreaterThanOrEqual(room.y);
      expect(said.y + said.height).toBeLessThanOrEqual(room.y + room.height);
      // Within a pixel's rounding of where the headings end and the note starts.
      for (const heading of [words["heading.subtitles"](), words["heading.audio"]()]) {
        const place = await box(menu.getByText(heading, { exact: true }));
        expect(place.y).toBeGreaterThanOrEqual(room.y - 1);
        expect(place.y + place.height).toBeLessThanOrEqual(row.y + 1);
      }
      expect(row.y + row.height).toBeLessThanOrEqual(said.y + 1);
      // Every word wraps inside the note, none cut off at its side.
      expect(await note.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    });
  }
}

// The phone's sideways height and the height where a short window's panel used to fill the whole height, where How it
// plays is the menu above its button; and an upright window as short, where it is the sheet with Close.
for (const { size, sheet: asSheet } of [{ size: sideways, sheet: false }, { size: { width: 844, height: 480 }, sheet: false }, { size: { width: 390, height: 390 }, sheet: true }]) {
  test(`at ${size.width}×${size.height} How it plays leaves Back, the words and "Ends at" uncovered, and closes`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(episode);
    await startPlaying(page);
    await page.getByRole("button", { name: words["action.howItPlays"]() }).click();
    const sheet = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
    await expect(sheet).toBeVisible();

    const band = await box(topBand(page));
    const room = await box(sheet);
    expect(room.y).toBeGreaterThanOrEqual(band.y + band.height);
    for (const shown of bandThings(page)) expect(apart(await box(shown), room)).toBe(true);
    const close = sheet.getByRole("button", { name: words["action.close"]() });
    if (asSheet) {
      expect(await uncovered(close)).toBe(true);
      await close.click();
    } else {
      await expect(close).toBeHidden();
      await page.keyboard.press("Escape");
    }
    await expect(sheet).toBeHidden();
  });
}

test("at 844×390 the next episode's offer leaves \"Ends at\" and the top band uncovered, and Play now has the keyboard", async ({ page }) => {
  await page.setViewportSize(sideways);
  await page.goto(nearAnEnd);
  await startPlaying(page);
  await showTheBand(page);
  const timeline = page.getByRole("slider", { name: words["player.timeline"]() });
  await timeline.fill(String(Number(await timeline.getAttribute("max")) - 12));
  const offer = page.getByRole("group", { name: words["action.nextEpisode"]() });
  await expect(offer).toBeVisible();
  await expect(offer.getByRole("button", { name: words["action.playNow"]() })).toBeFocused();

  await showTheBand(page);
  const band = await box(topBand(page));
  const room = await box(offer);
  expect(room.y).toBeGreaterThanOrEqual(band.y + band.height);
  for (const shown of bandThings(page)) expect(apart(await box(shown), room)).toBe(true);
});
