import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, screenReady, showTheBand } from "./ready.ts";
import { appAddress } from "./servers.ts";

// Opening the player adds one history entry and leaving it takes that entry away, so no back ever lands in a film.
const home = `${appAddress}#/`;
const films = `${appAddress}#/films`;
const filmPage = `${appAddress}#/title/glasshouse`;
const showPage = `${appAddress}#/title/saltmarsh-radio`;
const film = `${appAddress}#/watch/glasshouse`;

const video = (page: Page) => page.locator("video");
const playedTo = (page: Page) => video(page).evaluate((element: HTMLVideoElement) => element.currentTime);
const historyLength = (page: Page) => page.evaluate(() => window.history.length);
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const leadPlay = (page: Page) => page.getByRole("region", { name: "Glasshouse" }).getByRole("button", { name: /^Play Glasshouse/ });
const filmPlay = (page: Page) => page.getByRole("button", { name: /^Glasshouse, Play/ });
const backTo = (page: Page, screen: string) => page.getByRole("link", { name: words["action.backToTitle"]({ title: screen }), exact: true });
const filmBack = (page: Page) => backTo(page, "Glasshouse");
const homeBack = (page: Page) => backTo(page, words["nav.home"]());

// Where the browser will not start a film with sound, the player waits on Play, which it shows in the bar. A start that
// comes a moment after the O opens leaves no Play to press, so the press is made only while the player offers one.
async function startPlaying(page: Page) {
  await filmOpened(page);
  const play = button(page, words["action.play"]());
  if (await play.isVisible()) await play.click();
  await expect.poll(() => playedTo(page)).toBeGreaterThan(0.5);
}

// Films, then Home by its tab, then the lead's Play: two screens of Octave behind the player.
async function playFromHomesLead(page: Page) {
  await page.goto(films);
  await screenReady(page);
  await page.getByRole("link", { name: words["nav.home"](), exact: true }).first().click();
  await expect(page).toHaveURL(home);
  await leadPlay(page).click();
  await expect(page).toHaveURL(film);
  await startPlaying(page);
}

// Films, then Home by its tab, then the lead's Play, which can't play.
async function playFromHomesLeadUntilItFails(page: Page) {
  await page.goto(films);
  await screenReady(page);
  await page.getByRole("link", { name: words["nav.home"](), exact: true }).first().click();
  await leadPlay(page).click();
  await expect(page).toHaveURL(film);
  await expect(page.getByRole("alert")).toBeVisible();
}

// Home, then the film's page, then its Play.
async function playFromFilmPage(page: Page) {
  await page.goto(home);
  await leadPlay(page).waitFor();
  await page.getByRole("region", { name: "Glasshouse" }).getByRole("link", { name: words["action.details"]() }).click();
  await expect(page).toHaveURL(filmPage);
  await filmPlay(page).click();
  await expect(page).toHaveURL(film);
  await startPlaying(page);
}

async function onTheFilmPageNotPlaying(page: Page) {
  await expect(page).toHaveURL(filmPage);
  await expect(filmPlay(page)).toBeVisible();
  await expect(video(page)).toHaveCount(0);
}

const leaving = [
  { route: "the player's Back", leave: (page: Page) => homeBack(page).click() },
  { route: "the browser's back", leave: (page: Page) => page.goBack() },
];
for (const { route, leave } of leaving) {
  test(`leaving the player by ${route} returns to Home's lead with focus on Play, and back again goes to the screen before`, async ({ page }) => {
    await playFromHomesLead(page);
    const opened = await historyLength(page);
    await showTheBand(page);

    await leave(page);
    await expect(page).toHaveURL(home);
    await expect(leadPlay(page)).toBeFocused();
    expect(await historyLength(page)).toBe(opened);

    await page.goBack();
    await expect(page).toHaveURL(films);
    await expect(video(page)).toHaveCount(0);
  });
}

test("the player's Back is named, in its tooltip too, for where it goes: Home from Home's lead, the film from its page", async ({ page }) => {
  await playFromHomesLead(page);
  await showTheBand(page);
  await homeBack(page).hover();
  await expect(homeBack(page).getByText(words["action.backToTitle"]({ title: words["nav.home"]() }), { exact: true })).toBeVisible();
  await homeBack(page).click();
  await expect(page).toHaveURL(home);

  await page.getByRole("region", { name: "Glasshouse" }).getByRole("link", { name: words["action.details"]() }).click();
  await filmPlay(page).click();
  await startPlaying(page);
  await showTheBand(page);
  await filmBack(page).hover();
  await expect(filmBack(page).getByText("Back to Glasshouse", { exact: true })).toBeVisible();
  await filmBack(page).click();
  await expect(page).toHaveURL(filmPage);
});

test("the next episode, subtitles, seeking and Escape add no entries, and Back still returns to the show's page", async ({ page }) => {
  await page.goto(home);
  await leadPlay(page).waitFor();
  await page.goto(showPage);
  await page.getByRole("button", { name: /^Saltmarsh Radio, Play episode 1/ }).click();
  await startPlaying(page);
  const opened = await historyLength(page);

  await page.getByRole("button", { name: words["action.nextEpisode"](), exact: true }).click();
  await expect(page).toHaveURL(/#\/watch\/saltmarsh-radio@1\.2$/);
  // The address changes before the next episode's own player replaces the last one's.
  await expect(page.getByText("Season 1, episode 2: A Long Wave", { exact: true }).first()).toBeAttached();
  await startPlaying(page);
  for (const key of ["c", "ArrowRight", "ArrowLeft", "Escape"]) await page.keyboard.press(key);
  expect(await historyLength(page)).toBe(opened);

  await showTheBand(page);
  await page.getByRole("link", { name: words["action.backToTitle"]({ title: "Saltmarsh Radio" }) }).click();
  await expect(page).toHaveURL(showPage);
  await page.goBack();
  await expect(page).toHaveURL(home);

  // Forward past the show's page, onto the episode that was left, opens the show's page without playing.
  await page.goForward();
  await expect(page).toHaveURL(showPage);
  await page.goForward();
  await expect(page).toHaveURL(/#\/title\/saltmarsh-radio(\/season\/1)?$/);
  await expect(page.getByRole("button", { name: /^Saltmarsh Radio, Play episode 1/ })).toBeVisible();
  await expect(video(page)).toHaveCount(0);
});

test("arriving at the player directly, its Back opens the film's page in the same entry", async ({ page }) => {
  await page.goto(film);
  await startPlaying(page);
  const arrived = await historyLength(page);
  await showTheBand(page);

  await filmBack(page).click();
  await onTheFilmPageNotPlaying(page);
  expect(await historyLength(page)).toBe(arrived);
});

test("Forward onto a player that was left opens the film's page ready to play, before and after a reload", async ({ page }) => {
  await playFromFilmPage(page);
  await page.goBack();
  await expect(page).toHaveURL(filmPage);

  await page.goForward();
  await onTheFilmPageNotPlaying(page);

  await filmPlay(page).click();
  await startPlaying(page);
  await page.goBack();
  await expect(page).toHaveURL(filmPage);
  await page.reload();
  await expect(filmPlay(page)).toBeVisible();
  await page.goForward();
  await onTheFilmPageNotPlaying(page);
});

test("Settings opened from the player's shortcut list goes back to the film's page, never into the film", async ({ page }) => {
  await playFromFilmPage(page);
  await page.keyboard.press("?");
  await page.getByRole("dialog", { name: words["heading.shortcuts"]() }).getByRole("link", { name: words["nav.settings"]() }).click();
  await expect(page).toHaveURL(`${appAddress}#/settings`);

  await page.goBack();
  await onTheFilmPageNotPlaying(page);
  await page.goBack();
  await expect(page).toHaveURL(home);
});

test("Can't play's Back to the title opens the film's page in the player's place, and goes back to the page it started from", async ({ page }) => {
  await page.route("**/films/file/film.webm", (route) => route.abort());

  await playFromHomesLeadUntilItFails(page);
  const opened = await historyLength(page);
  await filmBack(page).click();
  await onTheFilmPageNotPlaying(page);
  expect(await historyLength(page)).toBe(opened);
  await page.goBack();
  await expect(page).toHaveURL(home);
  await expect(leadPlay(page)).toBeFocused();

  await page.getByRole("region", { name: "Glasshouse" }).getByRole("link", { name: words["action.details"]() }).click();
  await filmPlay(page).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await filmBack(page).click();
  await onTheFilmPageNotPlaying(page);
  await expect(filmPlay(page)).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(home);
});

test("a player address typed into the same tab plays", async ({ page }) => {
  await page.goto(home);
  await leadPlay(page).waitFor();
  await page.getByRole("region", { name: "Glasshouse" }).getByRole("link", { name: words["action.details"]() }).click();
  await expect(page).toHaveURL(filmPage);

  // What the HTML Standard asks of an address typed into the same page: a new entry carrying the film page's history
  // state, then popstate. The browser's own history call, not the page's.
  await page.evaluate((address) => {
    History.prototype.pushState.call(window.history, window.history.state, "", address);
    window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
  }, film);
  await expect(page).toHaveURL(film);
  await startPlaying(page);

  // Keys stamp the entry Octave now shows; it stays a live player.
  await page.keyboard.press("k");
  await page.keyboard.press("k");
  await startPlaying(page);
});

test("a reload while the film plays keeps playing it", async ({ page }) => {
  await playFromFilmPage(page);
  await page.reload();
  await expect(page).toHaveURL(film);
  await startPlaying(page);
});

test("when a film ends, the player closes back to Home's lead it was opened from", async ({ page }) => {
  await playFromHomesLead(page);
  await showTheBand(page);
  const timeline = page.getByRole("slider", { name: words["player.timeline"]() });
  await timeline.fill(String(Number(await timeline.getAttribute("max")) - 1));

  await expect(page).toHaveURL(home, { timeout: 15_000 });
  await expect(leadPlay(page)).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(films);
});
