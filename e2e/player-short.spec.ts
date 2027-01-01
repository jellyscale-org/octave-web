import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { appAddress } from "./servers.ts";
import { filmOpened, showTheBand } from "./ready.ts";

// A window under 500 px tall, such as a phone held sideways: the controls take a thin band at the top and one at
// the foot, and the middle of the picture carries nothing.
const film = `${appAddress}#/watch/glasshouse`;
const episode = `${appAddress}#/watch/saltmarsh-radio?season=1&episode=2`;
const longEpisode = `${appAddress}#/watch/the-cartographer?season=6&episode=1`;
const sideways = { width: 844, height: 390 };

const video = (page: Page) => page.locator("video");
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const episodeLine = (page: Page) => page.locator(".player-panel__episode");
const endsAt = (page: Page) => page.getByText(/^Ends at /);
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
}

// Paused, the bands stay showing to be measured. The film is paused the moment the key is pressed; the controls say
// so once the pause reaches them, which on a busy page comes after the next keys.
async function pauseWithBandsShown(page: Page) {
  await page.keyboard.press("k");
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
  await expect(page.getByRole("button", { name: words["action.play"](), exact: true })).toBeVisible();
  await expect(page.locator(".player")).toHaveAttribute("data-band", "shown");
}

// Whether the element is what a press at its middle reaches, so nothing covers it.
function topAtMiddle(locator: Locator) {
  return locator.evaluate((element) => {
    const place = element.getBoundingClientRect();
    const hit = document.elementFromPoint(place.left + place.width / 2, place.top + place.height / 2);
    return hit !== null && element.contains(hit);
  });
}

interface Drawn {
  name: string;
  top: number;
  bottom: number;
  left: number;
  right: number;
}

// Every control and every word the bands draw, where it is on the page.
function drawnThings(page: Page): Promise<Drawn[]> {
  return page.locator(".player__controls :is(a, button, input, h1, p, .timeline__ends, .timeline__time, .timeline__remaining)")
    .evaluateAll((elements) => elements.filter((element) => element.checkVisibility()).map((element) => {
      const box = element.getBoundingClientRect();
      const name = element.getAttribute("aria-label") ?? element.textContent?.trim() ?? "";
      return { name, top: box.top, bottom: box.bottom, left: box.left, right: box.right };
    }));
}

for (const [height, short] of [[499, true], [500, false]] as const) {
  test(`at ${height} px tall the title ${short ? "joins Back in the top band" : "stays with the bar at the foot"}`, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height });
    await page.goto(episode);
    await startPlaying(page);
    await pauseWithBandsShown(page);

    const back = await page.getByRole("link", { name: words["action.backToTitle"]({ title: "Saltmarsh Radio" }) }).boundingBox();
    const heading = await title(page).boundingBox();
    const ends = await endsAt(page).boundingBox();
    if (!back || !heading || !ends) throw new Error("Nothing to measure");
    const inTopBand = (box: { y: number; height: number }) => box.y + box.height <= back.y + back.height + 1;
    expect(inTopBand(heading)).toBe(short);
    expect(inTopBand(ends)).toBe(short);
  });
}

for (const address of [film, episode]) {
  test(`at 844×390 ${address === film ? "a film's" : "an episode's"} bands leave the middle of the picture clear`, async ({ page }) => {
    await page.setViewportSize(sideways);
    await page.goto(address);
    await startPlaying(page);
    await pauseWithBandsShown(page);

    // The middle third of the window, top to bottom.
    const middle = { top: sideways.height / 3, bottom: (sideways.height * 2) / 3 };
    const crossing = (await drawnThings(page)).filter((thing) => thing.bottom > middle.top && thing.top < middle.bottom);
    expect(crossing).toEqual([]);
    const atTheCenter = await page.evaluate(({ width, height }) => document.elementFromPoint(width / 2, height / 2)?.tagName, sideways);
    expect(atTheCenter).toBe("VIDEO");
  });
}

// Whether the words are cut short and on how many lines they are laid out, from where their text is drawn.
function lineShape(locator: Locator) {
  return locator.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
    return { cut: element.scrollWidth > element.clientWidth, lines: tops.size };
  });
}

// At 844 the episode line is the long one; at 320 the show's name is cut too.
for (const size of [sideways, { width: 320, height: 390 }]) {
  test(`at ${size.width}×${size.height} a long title and episode line each keep to one line, cut short`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(longEpisode);
    await startPlaying(page);
    await pauseWithBandsShown(page);

    await expect(title(page)).toHaveText("The Cartographer’s Daughter");
    await expect(episodeLine(page)).toHaveText(/The Map That Was Drawn on the Back of the Last Letter Home Before the Snow Came$/);
    expect(await lineShape(episodeLine(page))).toEqual({ cut: true, lines: 1 });
    expect((await lineShape(title(page))).lines).toBe(1);
    if (size.width < 400) expect((await lineShape(title(page))).cut).toBe(true);

    // The words give way to "Ends at", which stays whole and on one line.
    expect(await lineShape(endsAt(page))).toEqual({ cut: false, lines: 1 });
    const lineBox = await episodeLine(page).boundingBox();
    const ends = await endsAt(page).boundingBox();
    if (!lineBox || !ends) throw new Error("Nothing to measure");
    const besideOrUnder = lineBox.x + lineBox.width <= ends.x || ends.y >= lineBox.y + lineBox.height;
    expect(besideOrUnder).toBe(true);
  });
}

test("on a phone with a notch, the bands keep every control and word inside the safe area", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "Only Chrome's DevTools protocol sets the safe area's insets");
  await page.setViewportSize(sideways);
  const session = await page.context().newCDPSession(page);
  const insets = { top: 24, left: 47, right: 47, bottom: 21 };
  await session.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { ...insets, topMax: insets.top, leftMax: insets.left, rightMax: insets.right, bottomMax: insets.bottom },
  });
  await page.goto(episode);
  await startPlaying(page);
  await pauseWithBandsShown(page);

  const outside = (await drawnThings(page)).filter((thing) =>
    thing.top < insets.top || thing.left < insets.left || thing.right > sideways.width - insets.right || thing.bottom > sideways.height - insets.bottom);
  expect(outside).toEqual([]);
});

test("at 844×390 the keyboard goes from Back through the timeline and the row, each control outside the middle", async ({ page }) => {
  await page.setViewportSize(sideways);
  await page.goto(episode);
  await startPlaying(page);
  await pauseWithBandsShown(page);

  const expected = [
    words["action.backToTitle"]({ title: "Saltmarsh Radio" }),
    words["player.timeline"](),
    words["action.startOver"](),
    words["action.skipBack"]({ count: 10 }),
    words["action.play"](),
    words["action.skipForward"]({ count: 10 }),
    words["action.mute"](),
    words["player.volume"](),
    words["action.subtitlesAndAudio"](),
    words["action.nextEpisode"](),
    words["action.howItPlays"](),
    ...(await page.getByRole("button", { name: words["action.pictureInPicture"]() }).count() > 0 ? [words["action.pictureInPicture"]()] : []),
    words["action.fullScreen"](),
  ];
  await page.getByRole("link", { name: expected[0] }).focus();
  const reached: string[] = [];
  for (const [index] of expected.entries()) {
    if (index > 0) await page.keyboard.press("Tab");
    const place = await page.locator(":focus").evaluate((element) => {
      const box = element.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      const onTop = hit !== null && (element.contains(hit) || hit.contains(element));
      return { name: element.getAttribute("aria-label") ?? "", top: box.top, bottom: box.bottom, shown: element.matches(":focus-visible") && onTop };
    });
    reached.push(place.name);
    expect(place.shown, place.name).toBe(true);
    expect(place.bottom <= sideways.height / 3 || place.top >= (sideways.height * 2) / 3, place.name).toBe(true);
  }
  expect(reached).toEqual(expected);
});

test("at 844×390 Subtitles and audio opens between the bands and every choice can be reached", async ({ page }) => {
  await page.setViewportSize(sideways);
  await page.goto(episode);
  await startPlaying(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  const menu = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
  await expect(menu).toBeVisible();

  const box = await menu.boundingBox();
  const back = await page.getByRole("link", { name: words["action.backToTitle"]({ title: "Saltmarsh Radio" }) }).boundingBox();
  const timeline = await page.getByRole("slider", { name: words["player.timeline"]() }).boundingBox();
  if (!box || !back || !timeline) throw new Error("Nothing to measure");
  expect(box.y).toBeGreaterThanOrEqual(back.y + back.height);
  expect(box.y + box.height).toBeLessThanOrEqual(timeline.y);
  expect(box.x + box.width).toBeLessThanOrEqual(sideways.width);

  // With the keyboard, English subtitles come on and play; the last choice, scrolled to where the list is short,
  // still takes a press.
  const subtitles = menu.getByRole("group", { name: words["heading.subtitles"]() });
  await subtitles.getByRole("menuitemradio", { name: words["tracks.off"](), exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(subtitles.getByRole("menuitemradio", { name: "English" })).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => shownCue(page)).toContain("English subtitle");
  const audio = menu.getByRole("group", { name: words["heading.audio"]() });
  await audio.getByRole("menuitemradio", { name: "French" }).click();
  await expect(audio.getByRole("menuitemradio", { name: "French" })).toHaveAttribute("aria-checked", "true");
});

// Under 320 px tall, where the menu would show one row and lose its headings, Subtitles and audio is a sheet the
// window's height over the bands and the bar.
for (const size of [{ width: 600, height: 240 }, { width: 422, height: 195 }]) {
  test(`at ${size.width}×${size.height} Subtitles and audio is a full-height sheet that keeps the keyboard until it closes`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(episode);
    await startPlaying(page);
    const button = page.getByRole("button", { name: words["action.subtitlesAndAudio"]() });
    await button.click();
    const sheet = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
    await expect(sheet).toBeVisible();
    // The bands and the bar are out of reach behind it.
    await expect(page.locator(".player-top")).toBeHidden();
    expect(await topAtMiddle(page.getByRole("slider", { name: words["player.timeline"]() }))).toBe(false);

    // Each list shows under its heading with more than one row in view, and a choice applies with the sheet open.
    const subtitles = sheet.getByRole("group", { name: words["heading.subtitles"]() });
    await expect(subtitles.getByText(words["heading.subtitles"](), { exact: true })).toBeInViewport();
    await expect(subtitles.getByRole("menuitemradio", { name: words["tracks.off"](), exact: true })).toBeInViewport();
    await subtitles.getByRole("menuitemradio", { name: "English" }).click();
    await expect(subtitles.getByRole("menuitemradio", { name: "English" })).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => shownCue(page)).toContain("English subtitle");
    const audio = sheet.getByRole("group", { name: words["heading.audio"]() });
    await audio.getByText(words["heading.audio"](), { exact: true }).scrollIntoViewIfNeeded();
    await expect(audio.getByRole("menuitemradio").first()).toBeInViewport();
    await audio.getByRole("menuitemradio", { name: "French" }).click();
    await expect(audio.getByRole("menuitemradio", { name: "French" })).toHaveAttribute("aria-checked", "true");
    await expect(sheet).toBeVisible();

    // Escape closes it onto its button; opened again from the keyboard, it starts on the subtitle in use.
    await page.keyboard.press("Escape");
    await expect(sheet).toBeHidden();
    await expect(button).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(subtitles.getByRole("menuitemradio", { name: "English" })).toBeFocused();

    // Tab and Shift+Tab go round between the choices and Close, never out of the sheet.
    const close = sheet.getByRole("button", { name: words["action.close"]() });
    for (const key of ["Tab", "Tab", "Shift+Tab", "Shift+Tab"]) {
      await page.keyboard.press(key);
      expect(await sheet.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press("Tab");
    await expect(close).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(sheet).toBeHidden();
    await expect(button).toBeFocused();
  });
}

// Resized across 320 px tall with a row focused, the menu changes shape around it: the row keeps the focus and
// stays in view.
for (const turn of [
  { from: { width: 844, height: 319 }, to: { width: 844, height: 320 }, group: "subtitles", keys: ["ArrowDown", "ArrowDown"] },
  { from: { width: 844, height: 390 }, to: { width: 422, height: 195 }, group: "audio", keys: ["ArrowRight", "ArrowDown"] },
] as const) {
  test(`resized from ${turn.from.width}×${turn.from.height} to ${turn.to.width}×${turn.to.height}, the focused French ${turn.group} row stays in view`, async ({ page }) => {
    await page.setViewportSize(turn.from);
    await page.goto(episode);
    await startPlaying(page);
    await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
    const menu = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
    await menu.getByRole("menuitemradio", { name: words["tracks.off"](), exact: true }).focus();
    for (const key of turn.keys) await page.keyboard.press(key);
    const french = menu.getByRole("group", { name: words[`heading.${turn.group}`]() }).getByRole("menuitemradio", { name: "French" });
    await expect(french).toBeFocused();

    await page.setViewportSize(turn.to);
    await expect(french).toBeFocused();
    await expect.poll(async () => {
      const [room, row] = [await menu.boundingBox(), await french.boundingBox()];
      if (!room || !row) return false;
      return row.y >= room.y && row.y + row.height <= Math.min(room.y + room.height, turn.to.height);
    }).toBe(true);
  });
}

test("at 600×240 the open Subtitles and audio sheet has no serious or critical accessibility finding", async ({ page }) => {
  await page.setViewportSize({ width: 600, height: 240 });
  await page.goto(episode);
  await startPlaying(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  await expect(page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() })).toBeVisible();
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""))).toEqual([]);
});

// The approved 36 px targets are for windows under 320 px tall alone; from 320 up a target is 48 on touch and 44
// with a mouse.
async function smallTargets(page: Page, least: number): Promise<string[]> {
  return page.locator(".player__controls :is(a, button, input)").evaluateAll((elements, size) => elements
    .filter((element) => element.checkVisibility())
    .filter((element) => {
      const place = element.getBoundingClientRect();
      return place.width < size || place.height < size;
    })
    .map((element) => element.getAttribute("aria-label") ?? ""), least);
}

test("at 640×320 with a mouse every control is at least 44 px", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 320 });
  await page.goto(episode);
  await startPlaying(page);
  await pauseWithBandsShown(page);
  expect(await smallTargets(page, 44)).toEqual([]);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });
  test.skip(({ browserName }) => browserName === "firefox", "Firefox switches no pointer media query for a touch screen, so its targets stay the mouse's 44 px");

  test("at 640×320 every control is at least 48 px", async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 320 });
    await page.goto(episode);
    await startPlaying(page);
    await pauseWithBandsShown(page);
    expect(await smallTargets(page, 48)).toEqual([]);
  });
});
