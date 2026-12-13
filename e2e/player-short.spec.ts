import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { appAddress } from "./servers.ts";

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

// Where the browser will not start a film with sound, the player waits on Play.
async function startPlaying(page: Page) {
  const play = page.getByRole("button", { name: words["action.play"](), exact: true });
  const pause = page.getByRole("button", { name: words["action.pause"](), exact: true });
  await expect(play.or(pause)).toBeVisible();
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThan(0);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await play.click();
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.5);
}

// Paused, the bands stay showing to be measured.
async function pauseWithBandsShown(page: Page) {
  await page.keyboard.press("k");
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
  await expect(page.locator(".player")).toHaveAttribute("data-band", "shown");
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

test("at 844×390 a long title and episode line each keep to one line, cut short", async ({ page }) => {
  await page.setViewportSize(sideways);
  await page.goto(longEpisode);
  await startPlaying(page);
  await pauseWithBandsShown(page);

  const line = episodeLine(page);
  await expect(line).toHaveText(/The Map That Was Drawn on the Back of the Last Letter Home/);
  const shape = await line.evaluate((element) => ({
    cut: element.scrollWidth > element.clientWidth,
    oneLine: element.getBoundingClientRect().height < 2 * parseFloat(getComputedStyle(element).fontSize),
  }));
  expect(shape).toEqual({ cut: true, oneLine: true });

  // The words give way to "Ends at", which stays whole at the trailing edge.
  const lineBox = await line.boundingBox();
  const ends = await endsAt(page).boundingBox();
  if (!lineBox || !ends) throw new Error("Nothing to measure");
  expect(lineBox.x + lineBox.width).toBeLessThanOrEqual(ends.x);
  expect(await endsAt(page).evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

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
      return { name: element.getAttribute("aria-label") ?? "", top: box.top, bottom: box.bottom, ringed: getComputedStyle(element).outlineStyle !== "none" };
    });
    reached.push(place.name);
    expect(place.ringed, place.name).toBe(true);
    expect(place.bottom <= sideways.height / 3 || place.top >= (sideways.height * 2) / 3, place.name).toBe(true);
  }
  expect(reached).toEqual(expected);
});

for (const size of [sideways, { width: 600, height: 240 }]) {
  test(`at ${size.width}×${size.height} Subtitles and audio opens between the bands and every choice can be reached`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(episode);
    await startPlaying(page);
    await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
    const menu = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
    await expect(menu).toBeVisible();

    const box = await menu.boundingBox();
    const back = await page.getByRole("link", { name: words["action.backToTitle"]({ title: "Saltmarsh Radio" }) }).boundingBox();
    const timeline = await page.getByRole("slider", { name: words["player.timeline"]() }).boundingBox();
    if (!box || !back || !timeline) throw new Error("Nothing to measure");
    expect(box.y).toBeGreaterThanOrEqual(back.y + back.height);
    expect(box.y + box.height).toBeLessThanOrEqual(timeline.y);
    expect(box.x + box.width).toBeLessThanOrEqual(size.width);

    // The last choice, scrolled to where the list is short, still takes a press.
    const audio = menu.getByRole("group", { name: words["heading.audio"]() });
    await audio.getByRole("menuitemradio", { name: "French" }).click();
    await expect(audio.getByRole("menuitemradio", { name: "French" })).toHaveAttribute("aria-checked", "true");
  });
}
