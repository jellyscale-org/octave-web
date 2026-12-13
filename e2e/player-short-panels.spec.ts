import { expect, test, type Locator, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { showTheBand } from "./ready.ts";
import { appAddress } from "./servers.ts";

// What opens over the short player (Subtitles and audio, How it plays, the next episode's offer) stays between the
// top band and the foot band, and leaves room for the caption in use.
const episode = `${appAddress}#/watch/saltmarsh-radio?season=1&episode=2`;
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
  const pause = page.getByRole("button", { name: words["action.pause"](), exact: true });
  await expect(play.or(pause)).toBeVisible();
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState)).toBeGreaterThan(0);
  if (await video(page).evaluate((element: HTMLVideoElement) => element.paused)) await play.click();
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.5);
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

// Where the browser draws the caption on the page: the box of the cue inside the video's own shadow tree, which
// only Chrome's DevTools protocol can reach.
async function captionBox(page: Page): Promise<{ top: number; bottom: number } | undefined> {
  const session = await page.context().newCDPSession(page);
  const { root } = await session.send("DOM.getDocument", { depth: -1, pierce: true });
  type Node = { backendNodeId: number; attributes?: string[]; children?: Node[]; shadowRoots?: Node[] };
  const find = (node: Node): Node | undefined => {
    const attributes = node.attributes ?? [];
    if (attributes[attributes.indexOf("pseudo") + 1] === "cue" && attributes.includes("pseudo")) return node;
    return [...(node.children ?? []), ...(node.shadowRoots ?? [])].map(find).find(Boolean);
  };
  const cue = find(root as Node);
  if (!cue) return undefined;
  const { model } = await session.send("DOM.getBoxModel", { backendNodeId: cue.backendNodeId });
  const ys = model.border.filter((_value: number, index: number) => index % 2 === 1);
  return { top: Math.min(...ys), bottom: Math.max(...ys) };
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
  test(`at ${size.width}×${size.height} the caption chosen in Subtitles and audio shows between the top band and the menu`, async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Only Chrome's DevTools protocol reaches the caption's drawn box");
    await page.setViewportSize(size);
    await page.goto(episode);
    await startPlaying(page);
    await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
    const menu = tracksMenu(page);
    await menu.getByRole("group", { name: words["heading.subtitles"]() }).getByRole("menuitemradio", { name: "English" }).click();
    await expect.poll(() => shownCue(page)).toContain("English subtitle");
    await video(page).evaluate((element: HTMLVideoElement) => element.pause());

    const band = await box(topBand(page));
    const room = await box(menu);
    const caption = await captionBox(page);
    if (!caption) throw new Error("No caption drawn");
    expect(caption.top).toBeGreaterThanOrEqual(band.y + band.height);
    expect(caption.bottom).toBeLessThanOrEqual(room.y);
  });
}

// The phone's sideways height, the height where a short window's panel used to fill the whole height, and an upright
// window as short.
for (const size of [sideways, { width: 844, height: 480 }, { width: 390, height: 390 }]) {
  test(`at ${size.width}×${size.height} How it plays leaves Back, the words and "Ends at" uncovered, and Close in reach`, async ({ page }) => {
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
    expect(await uncovered(close)).toBe(true);
    await close.click();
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
