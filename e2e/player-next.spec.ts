import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { untrusted } from "../src/data/untrusted.ts";
import { fadesEnded, filmOpened, showTheBand } from "./ready.ts";
import { appAddress } from "./servers.ts";

// The sample's show is the only one with episodes to run on through: its second season has five.
const episode = (season: number, number: number) => `${appAddress}#/watch/saltmarsh-radio?season=${season}&episode=${number}`;
const next = `${appAddress}#/watch/saltmarsh-radio@2.5`;
const stillWatching = words["player.stillWatchingTitle"]();

const video = (page: Page) => page.locator("video");
const currentTime = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const isPaused = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.paused);
const nextOffer = (page: Page) => page.getByRole("group", { name: words["action.nextEpisode"]() });
// The player gives up on playback that makes no progress for this long, so a test waits no longer than that.
const appPatienceMs = 15_000;

async function startPlaying(page: Page) {
  const play = page.getByRole("button", { name: words["action.play"](), exact: true });
  await filmOpened(page);
  // The browser's own first frame, which the app itself gives up on after 15 s of no progress.
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState), { timeout: appPatienceMs }).toBeGreaterThan(0);
  if (await isPaused(page)) await play.click();
  await expect.poll(() => currentTime(page), { timeout: appPatienceMs }).toBeGreaterThan(0.5);
}

// The band hides after 5 s without a pointer; a hidden timeline can be neither read nor set, so the pointer shows it
// first. Setting the timeline's value presses nothing, so the run of pages played without a press is kept.
async function seekNearTheEnd(page: Page, secondsLeft = 12) {
  await showTheBand(page);
  await markTheVideoLeaving(page);
  const timeline = page.getByRole("slider", { name: words["player.timeline"]() });
  await timeline.waitFor();
  const length = Number(await timeline.getAttribute("max"));
  await timeline.fill(String(length - secondsLeft));
}

function seriousOrCritical(results: { violations: { impact?: string | null }[] }) {
  return results.violations.filter((violation) => ["serious", "critical"].includes(violation.impact ?? ""));
}

// The page the next episode opens on runs from its own beginning, playing. The URL turns over before React swaps the
// video, so the video just left, still playing, is marked before the swap and does not count: only a video that is not
// the marked one, playing, is the next page's. Until then its timeline has no length and a seek lands at the start.
async function markTheVideoLeaving(page: Page) {
  await video(page).evaluate((element) => {
    element.dataset.leaving = "";
  });
}

async function playingTheNewPage(page: Page) {
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.dataset.leaving === undefined && !element.paused && element.currentTime > 0)).toBe(true);
}

// Inside the window, and the top element at its middle is the control itself.
function insideWindow(control: Locator) {
  return control.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const within = box.left >= -1 && box.top >= -1 && box.right <= window.innerWidth + 1 && box.bottom <= window.innerHeight + 1;
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    return within && hit !== null && (element.contains(hit) || hit.contains(element));
  });
}

test("the next episode is offered near the end of an episode, and Play now takes it", async ({ page }) => {
  await page.goto(episode(2, 4));
  await startPlaying(page);
  await seekNearTheEnd(page);

  const offer = nextOffer(page);
  await expect(offer).toBeVisible();
  await expect(offer).toContainText(words["player.nextUp"]({ episode: words["format.episodeShort"]({ season: 2, episode: 5 }) }));
  await expect(offer).toContainText("The Listener");
  await expect(offer).toContainText(words["player.nextIn"]({ seconds: 10 }));
  await expect(offer.getByRole("button", { name: words["action.playNow"]() })).toBeFocused();
  expect(seriousOrCritical(await new AxeBuilder({ page }).analyze())).toEqual([]);
  const entries = await page.evaluate(() => window.history.length);

  await offer.getByRole("button", { name: words["action.playNow"]() }).click();
  await expect(page).toHaveURL(next);
  await playingTheNewPage(page);
  // The next episode takes this one's place in history.
  expect(await page.evaluate(() => window.history.length)).toBe(entries);
});

test("the Next episode button in the bar advances with the transport focused and the episode announced", async ({ page }) => {
  await page.goto(episode(2, 4));
  await startPlaying(page);

  await markTheVideoLeaving(page);
  const nextButton = page.getByRole("button", { name: words["action.nextEpisode"](), exact: true });
  await nextButton.focus();
  await expect(nextButton.getByText(words["player.nextEpisodeTip"](), { exact: true })).toBeVisible();
  await nextButton.click();
  await expect(page).toHaveURL(next);
  await playingTheNewPage(page);

  // The keyboard is on the new episode's transport, never dropped to the page.
  const transport = page.getByRole("button", { name: words["action.pause"](), exact: true }).or(page.getByRole("button", { name: words["action.play"](), exact: true }));
  await expect(transport).toBeFocused();
  // And the episode is announced.
  await expect(page.getByRole("status").filter({ hasText: words["format.episodeLong"]({ season: 2, episode: 5, title: "The Listener" }) })).toBeVisible();
});

test("at zero the next episode plays by itself, and the offer is read out once at its start and once at its end", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(episode(2, 4));
  await startPlaying(page);
  // Ten seconds left, held still: the number is the episode's own seconds, not a count of its own.
  await seekNearTheEnd(page, 10);
  await page.getByRole("button", { name: words["action.pause"]() }).click();
  await expect.poll(() => isPaused(page)).toBe(true);
  const offer = nextOffer(page);
  await expect(offer).toBeVisible();
  await expect(offer).toContainText(words["player.nextIn"]({ seconds: 10 }));

  const label = words["format.episodeShortWithName"]({ season: 2, episode: 5, title: untrusted("The Listener") ?? "" });
  const opening = `${words["player.nextUp"]({ episode: label })}. ${words["player.nextIn"]({ seconds: 10 })}`;
  const readOut = page.getByRole("status").filter({ hasText: words["player.nextUp"]({ episode: words["format.episodeShort"]({ season: 2, episode: 5 }) }) });
  await expect(readOut).toHaveText(opening);

  // The picture runs on and the number follows it down, while what was read out stays as it was.
  await page.getByRole("button", { name: words["action.play"](), exact: true }).click();
  const before = await offer.textContent();
  await page.waitForTimeout(2000);
  expect(await offer.textContent()).not.toBe(before);
  await expect(readOut).toHaveText(opening);

  await seekNearTheEnd(page, 5);
  await expect(offer).toContainText(words["player.nextIn"]({ seconds: 5 }));

  await expect(page).toHaveURL(next, { timeout: 20_000 });
  await playingTheNewPage(page);
  // The episode now playing is read out, and the keyboard is on its transport, never on the page.
  await expect(page.getByRole("status").filter({ hasText: words["format.episodeLong"]({ season: 2, episode: 5, title: "The Listener" }) })).toBeVisible();
  const transport = page.getByRole("button", { name: words["action.pause"](), exact: true }).or(page.getByRole("button", { name: words["action.play"](), exact: true }));
  await expect(transport).toBeFocused();
});

test("a sheet over the offer keeps its Close pressable with the pointer", async ({ page }) => {
  // Subtitles and audio is a sheet with Close only in a narrow window.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(episode(2, 4));
  await startPlaying(page);
  // Twenty seconds left: the offer opens here and the whole window is left to act in.
  await seekNearTheEnd(page, 20);
  const offer = nextOffer(page);
  await expect(offer).toBeVisible();

  await page.getByRole("button", { name: words["action.subtitlesAndAudio"]() }).click();
  const sheet = page.getByRole("dialog", { name: words["heading.subtitlesAndAudio"]() });
  await expect(sheet).toBeVisible();
  await sheet.getByRole("button", { name: words["action.close"]() }).click();
  await expect(sheet).toBeHidden();
  await expect(offer).toBeVisible();
});

test("Watch the credits stops the offer and the episode plays on, and it is not offered again", async ({ page }) => {
  await page.goto(episode(2, 4));
  await startPlaying(page);
  await seekNearTheEnd(page);
  const offer = nextOffer(page);
  await expect(offer).toBeVisible();

  await offer.getByRole("button", { name: words["action.watchCredits"]() }).click();
  await expect(offer).toBeHidden();
  expect(await isPaused(page)).toBe(false);

  // Back out of the credits and in again: the viewer already said these credits play on.
  await page.getByRole("slider", { name: words["player.timeline"]() }).fill("2");
  await expect(offer).toBeHidden();
  await seekNearTheEnd(page);
  await expect(offer).toBeHidden();
  await expect(page).toHaveURL(episode(2, 4));
});

test("Escape stops the offer as soon as it opens, before it hides the band", async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto(episode(2, 4));
  await startPlaying(page);
  // Twenty seconds left, the whole window: stopping it holds for all of it.
  await seekNearTheEnd(page, 20);
  const offer = nextOffer(page);
  await expect(offer).toBeVisible();
  // The offer takes the focus once the page has settled on it; a key pressed before that reaches a handler that has not seen the offer yet.
  await expect(offer.getByRole("button", { name: words["action.playNow"]() })).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(offer).toBeHidden();
  // The offer's own buttons went with it: the transport takes the keyboard, and the band stays.
  await expect(page.getByRole("button", { name: words["action.pause"]() })).toBeFocused();
  await expect(page.locator(".player")).toHaveAttribute("data-band", "shown");
  expect(await isPaused(page)).toBe(false);

  await page.waitForTimeout(3000);
  await expect(offer).toBeHidden();
  await expect(page).toHaveURL(episode(2, 4));
});

test("Still watching? asks before a fourth episode starts, and Play takes the one it names", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(episode(2, 1));
  await startPlaying(page);

  // Three pages started by themselves with nothing pressed; the fourth waits for an answer.
  for (const number of [2, 3, 4]) {
    await seekNearTheEnd(page);
    await expect(nextOffer(page)).toBeVisible();
    await expect(page).toHaveURL(`${appAddress}#/watch/saltmarsh-radio@2.${number}`, { timeout: 25_000 });
    await playingTheNewPage(page);
  }
  await seekNearTheEnd(page);
  await expect(nextOffer(page)).toBeVisible();

  const dialog = page.getByRole("dialog", { name: stillWatching });
  await expect(dialog).toBeVisible({ timeout: 25_000 });
  await expect(dialog).toContainText(words["player.stillWatchingBody"]());
  const play = dialog.getByRole("button", { name: words["action.playEpisode"]({ season: 2, episode: 5 }) });
  await expect(play).toBeFocused();
  await expect(dialog.getByRole("button", { name: words["action.backToShow"]() })).toBeVisible();
  await fadesEnded(page);
  expect(seriousOrCritical(await new AxeBuilder({ page }).analyze())).toEqual([]);

  await play.click();
  await expect(page).toHaveURL(next);
  await playingTheNewPage(page);
});

test("Space or K on each of three episodes is a press, so the fourth plays without asking", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto(episode(2, 1));
  await startPlaying(page);

  // A viewer pausing with the keyboard on each of three episodes that started by themselves, and playing on again.
  const pauses: [number, string][] = [[2, "Space"], [3, "k"], [4, "Space"]];
  for (const [number, key] of pauses) {
    // The keyboard is on the page itself, as it is after the countdown took it there.
    await page.keyboard.press(key);
    await expect.poll(() => isPaused(page), { message: key }).toBe(true);
    await page.keyboard.press(key);
    await expect.poll(() => isPaused(page), { message: key }).toBe(false);

    await seekNearTheEnd(page);
    await expect(nextOffer(page)).toBeVisible();
    await expect(page).toHaveURL(`${appAddress}#/watch/saltmarsh-radio@2.${number}`, { timeout: 25_000 });
    await playingTheNewPage(page);
  }

  // Three presses behind it, the fourth episode plays on by itself, with no question.
  await seekNearTheEnd(page);
  await expect(nextOffer(page)).toBeVisible();
  await expect(page).toHaveURL(next, { timeout: 25_000 });
  await expect(page.getByRole("dialog", { name: stillWatching })).toHaveCount(0);
});

test("with nothing focused in the page, Space or K is still a press, so Still watching? is not asked", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto(episode(2, 1));
  await startPlaying(page);

  // Three pages ran on with nothing pressed: the next one would ask.
  for (const number of [2, 3, 4]) {
    await seekNearTheEnd(page);
    await expect(nextOffer(page)).toBeVisible();
    await expect(page).toHaveURL(`${appAddress}#/watch/saltmarsh-radio@2.${number}`, { timeout: 25_000 });
    await playingTheNewPage(page);
    // The page gives the keyboard to its transport once it has opened, a moment after it plays; the keyboard is
    // taken off the page only after that.
    await expect(page.getByRole("button", { name: words["action.pause"](), exact: true })).toBeFocused();
  }

  // On the third of them the keyboard is on the page itself, as it is after the countdown took it there.
  await seekNearTheEnd(page);
  await expect(nextOffer(page)).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect.poll(() => page.evaluate(() => document.activeElement?.tagName)).toBe("BODY");

  await page.keyboard.press("k");
  await expect.poll(() => isPaused(page)).toBe(true);
  await page.keyboard.press("k");
  await expect.poll(() => isPaused(page)).toBe(false);

  await expect(page).toHaveURL(next, { timeout: 25_000 });
  await expect(page.getByRole("dialog", { name: stillWatching })).toHaveCount(0);
});

test("the end of an episode with nothing next opens the show's page", async ({ page }) => {
  await page.goto(episode(3, 1));
  await startPlaying(page);
  await page.mouse.move(120, 120);
  const timeline = page.getByRole("slider", { name: words["player.timeline"]() });
  await timeline.fill(String(Number(await timeline.getAttribute("max")) - 1));

  await expect(page).toHaveURL(`${appAddress}#/title/saltmarsh-radio`, { timeout: 15_000 });
});

// A phone held sideways and upright.
for (const size of [{ width: 844, height: 390 }, { width: 390, height: 844 }]) {
  test(`on a phone at ${size.width}×${size.height} the offer and every control are inside the window and reached with the keyboard`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(episode(2, 4));
    await startPlaying(page);
    await seekNearTheEnd(page);
    const offer = nextOffer(page);
    await expect(offer).toBeVisible();

    const playNow = offer.getByRole("button", { name: words["action.playNow"]() });
    const watchCredits = offer.getByRole("button", { name: words["action.watchCredits"]() });
    await expect(playNow).toBeFocused();
    // Both of the offer's buttons are inside the window before anything is focused to bring them into view.
    expect(await insideWindow(playNow)).toBe(true);
    expect(await insideWindow(watchCredits)).toBe(true);
    // The offer opens on Play now, and Tab keeps to its own two buttons.
    await page.keyboard.press("Tab");
    await expect(watchCredits).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(playNow).toBeFocused();

    // Closed, it leaves the transport its keyboard; every control of the band is inside the window before it is focused.
    await page.keyboard.press("Escape");
    await expect(offer).toBeHidden();
    await expect(page.getByRole("button", { name: words["action.pause"]() })).toBeFocused();

    const names = [
      words["action.backToTitle"]({ title: "Saltmarsh Radio" }),
      words["player.timeline"](),
      words["action.startOver"](),
      words["action.skipBack"]({ count: 10 }),
      words["action.pause"](),
      words["action.skipForward"]({ count: 10 }),
      words["action.mute"](),
      words["player.volume"](),
      words["action.subtitlesAndAudio"](),
      words["action.howItPlays"](),
    ];
    for (const name of names) {
      const control = page.getByRole("button", { name, exact: true }).or(page.getByRole("slider", { name, exact: true })).or(page.getByRole("link", { name, exact: true }));
      expect(await control.count(), name).toBeGreaterThan(0);
      expect(await insideWindow(control.first()), name).toBe(true);
      await control.first().focus();
      await expect(control.first(), name).toBeFocused();
    }
  });
}
