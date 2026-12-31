import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { appAddress } from "./servers.ts";
import { watchPolicy } from "./violations.ts";

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

// A film's and a show's page, and Home's card menus, in a window under 600 px wide, where a menu is a sheet; the stage at wide sizes is in titles-card.spec.ts.
const sheetWindow = { width: 599, height: 800 };
test.use({ viewport: sheetWindow });

// The narrowest window whose menus are small panels, which close on Tab and on a press beside them.
const panelWindow = { width: 600, height: 800 };

function titleAddress(id: string, season?: number) {
  return `${appAddress}#/title/${id}${season ? `/season/${season}` : ""}`;
}

async function openCardMenu(page: Page, name: string | RegExp) {
  const card = page.getByRole("link", { name, exact: true });
  await card.click({ button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
  return card;
}

test("a film opens with its heading, then Play, with its description, and offers nothing the first release hides", async ({ page }) => {
  const violations = await watchPolicy(page);
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  await page.goto(appAddress);
  await page.getByRole("region", { name: "Recently added" }).getByRole("link", { name: /^Paper Lanterns/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Paper Lanterns" })).toBeFocused();
  await page.keyboard.press("Tab");
  // The sample keeps a place in some titles, but the first release plays from the start and shows no place.
  await expect(page.getByRole("button", { name: /^Paper Lanterns, Play, (\d+ hours?, )?\d+ minutes?, ends at / })).toBeFocused();
  // Under 600 px the stage keeps a teaser of it, and the whole comes below.
  await expect(page.getByText(/A lantern maker’s three grown children come home/).first()).toBeVisible();
  for (const name of [/Resume/, "Start over", "Mark as watched", "More"]) {
    await expect(page.getByRole("button", { name, exact: typeof name === "string" })).toHaveCount(0);
  }
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  expect(await violations()).toEqual([]);
  expect(failures).toEqual([]);
});

test("a film's choices say what will play, and its tracks can be changed there", async ({ page }) => {
  await page.setViewportSize(panelWindow);
  await page.goto(titleAddress("the-long-quiet"));
  const subtitles = page.getByRole("button", { name: "Subtitles English" });
  await subtitles.click();
  await expect(page.getByRole("menuitemradio", { name: "English" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(subtitles).toBeFocused();
  await page.setViewportSize(sheetWindow);
  await subtitles.click();
  await page.getByRole("menuitemradio", { name: "French" }).click();
  await expect(page.getByRole("button", { name: "Subtitles French" })).toBeFocused();

  // A film with a single track names it without a menu, and with one version has no Version.
  await page.goto(titleAddress("browse-ash-and-amber"));
  await expect(page.getByRole("button", { name: /^Ash and Amber, Play, (\d+ hours?, )?\d+ minutes?, ends at \d/ })).toBeVisible();
  await expect(page.getByText("Audio", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Audio/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Version|^More$/ })).toHaveCount(0);
});

test("a film's page works from the keyboard alone, in screen order", async ({ page }) => {
  await page.goto(appAddress);
  await page.getByRole("region", { name: "Recently added" }).getByRole("link", { name: /^Paper Lanterns/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Paper Lanterns" })).toBeFocused();
  for (const name of [/^Paper Lanterns, Play/, "Audio English 5.1, Dolby Digital Plus", "Subtitles English"]) {
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name, exact: typeof name === "string" })).toBeFocused();
  }
  await page.getByRole("button", { name: "Audio English 5.1, Dolby Digital Plus" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio", { name: "English 5.1, Dolby Digital Plus" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Audio French 5.1, Dolby Digital Plus" })).toBeFocused();
});

test("a film's Play opens the player at the film's own address", async ({ page }) => {
  await page.goto(titleAddress("the-long-quiet"));
  await page.getByRole("button", { name: /^The Long Quiet, Play/ }).click();
  await expect(page).toHaveURL(/#\/watch\/the-long-quiet$/);
});

test("a card's menu opens without choosing, keeps its order and closes on Tab", async ({ page }) => {
  await page.setViewportSize(panelWindow);
  const violations = await watchPolicy(page);
  await page.goto(appAddress);
  const card = await openCardMenu(page, /^Paper Lanterns/);
  const items = page.getByRole("menuitem");
  await expect(items).toHaveText(["Details", "Open in new tab", "Play"]);
  await expect(items.first()).toBeFocused();
  await expect(page).toHaveURL(appAddress);

  await page.keyboard.press("ArrowUp");
  await expect(items.last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(card).toBeFocused();
  expect(await violations()).toEqual([]);
});

test("Open in new tab goes to the title's page without leaving this one", async ({ page }) => {
  await page.goto(appAddress);
  await openCardMenu(page, /^Paper Lanterns/);
  const link = page.getByRole("menuitem", { name: "Open in new tab" });
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("href", /#\/title\/paper-lanterns$/);
  await link.click();
  await expect(page).toHaveURL(appAddress);
});

test("a click outside a menu closes it without pressing what is underneath", async ({ page }) => {
  await page.setViewportSize(panelWindow);
  await page.goto(appAddress);
  const card = await openCardMenu(page, /^Paper Lanterns/);
  await page.getByRole("heading", { level: 2, name: "Recently added" }).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(page).toHaveURL(appAddress);
  await card.click();
  await expect(page.getByRole("heading", { level: 1, name: "Paper Lanterns" })).toBeFocused();
});

test("releasing a touch hold chooses nothing, but a key still opens the title", async ({ page }) => {
  await page.goto(appAddress);
  const card = page.getByRole("link", { name: /^Paper Lanterns/ });
  await card.dispatchEvent("pointerdown", { pointerType: "touch", clientX: 120, clientY: 120, bubbles: true });
  await page.waitForTimeout(600);
  await expect(page.getByRole("menu")).toBeVisible();
  await card.dispatchEvent("pointerup", { pointerType: "touch", clientX: 120, clientY: 120, bubbles: true });
  await card.dispatchEvent("click", { detail: 1, bubbles: true });
  await expect(page).toHaveURL(appAddress);
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await card.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Paper Lanterns" })).toBeFocused();
});

test("a show offers Play episode 1 from season 1, with no place, watched marks or menus", async ({ page }) => {
  const violations = await watchPolicy(page);
  await page.goto(`${appAddress}#/shows`);
  await page.getByRole("link", { name: /^Saltmarsh Radio/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Saltmarsh Radio" })).toBeFocused();
  await page.keyboard.press("Tab");
  // The sample's place is in season 2, episode 4; the first release starts at the first episode.
  const play = page.getByRole("button", { name: /^Saltmarsh Radio, Play episode 1, Season 1, episode 1 · 51 min$/ });
  await expect(play).toBeFocused();
  await expect(page.getByRole("tab", { name: "Season 1" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: /More/ })).toHaveCount(0);
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(page.getByText(/Watched|you stopped here|left, ends at/)).toHaveCount(0);
  await play.click();
  await expect(page).toHaveURL(/#\/watch\/saltmarsh-radio\?season=1&episode=1$/);
  expect(await violations()).toEqual([]);
});

test("changing season keeps focus on its tab and adds no history, so one Back returns to Shows", async ({ page }) => {
  await page.goto(`${appAddress}#/shows`);
  await page.getByRole("link", { name: /^Saltmarsh Radio/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Saltmarsh Radio" })).toBeFocused();
  await page.getByRole("tab", { name: "Season 3" }).click();
  await expect(page.getByRole("tab", { name: "Season 3" })).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Season 2" })).toBeFocused();
  await expect(page).toHaveURL(/#\/title\/saltmarsh-radio\/season\/2$/);
  await page.goBack();
  await expect(page).toHaveURL(/#\/shows$/);
});

test("under 600 px a film's page keeps Back at its top left, named for where it goes, and it returns to the card that opened it", async ({ page }) => {
  await page.goto(appAddress);
  const card = page.getByRole("region", { name: "Recently added" }).getByRole("link", { name: /^Paper Lanterns/ });
  await card.click();
  await expect(page.getByRole("heading", { level: 1, name: "Paper Lanterns" })).toBeFocused();

  const back = page.getByRole("link", { name: "Back to Home", exact: true });
  await expect(back).toBeVisible();
  const box = await back.boundingBox();
  if (!box) throw new Error("Back is not drawn");
  expect(Math.round(box.x)).toBe(16);
  expect(Math.round(box.y)).toBe(16);
  expect(Math.round(box.width)).toBe(44);
  expect(Math.round(box.height)).toBe(44);

  // Reached by the keyboard before the page's own words, and its name shows for the keyboard as for the pointer.
  await page.keyboard.press("Shift+Tab");
  await expect(back).toBeFocused();
  await expect(back.getByText("Back to Home", { exact: true })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(card).toBeFocused();
  await expect(page).toHaveURL(appAddress);
});

test("under 600 px a show's page names Back for Shows, and at 600 px it goes", async ({ page }) => {
  await page.goto(`${appAddress}#/shows`);
  await page.getByRole("link", { name: /^Saltmarsh Radio/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Saltmarsh Radio" })).toBeFocused();

  const back = page.getByRole("link", { name: "Back to Shows", exact: true });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page).toHaveURL(/#\/shows$/);
  await expect(page.getByRole("link", { name: /^Saltmarsh Radio/ }).first()).toBeFocused();

  // A window 600 px wide keeps the top bar, whose links leave, so the page draws no Back of its own.
  await page.setViewportSize({ width: 600, height: 800 });
  await page.getByRole("link", { name: /^Saltmarsh Radio/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Saltmarsh Radio" })).toBeFocused();
  await expect(page.locator(".title-page__back")).toHaveCount(0);
});

test("under 600 px a title's page that failed keeps Back at its top left too, and every Back it draws says where it goes", async ({ page }) => {
  await page.goto(`${appAddress}#/title/not-a-title`);
  await expect(page.getByRole("heading", { level: 1, name: "This isn’t available any more." })).toBeVisible();

  // A title whose kind is unknown goes Home, and both Backs are named for it.
  const back = page.getByRole("link", { name: "Back to Home", exact: true }).first();
  await expect(back).toBeVisible();
  const box = await back.boundingBox();
  if (!box) throw new Error("Back is not drawn");
  expect(Math.round(box.x)).toBe(16);
  expect(Math.round(box.y)).toBe(16);
  await expect(page.getByRole("link", { name: "Back to Home", exact: true })).toHaveCount(2);

  await back.click();
  await expect(page).toHaveURL(`${appAddress}#/`);
});

test("a season that doesn't exist shows the nearest one", async ({ page }) => {
  await page.goto(titleAddress("saltmarsh-radio", 9));
  await expect(page.getByRole("tab", { name: "Season 3" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("link", { name: /^Episode 1, \u2068After the Storm\u2069/ })).toBeVisible();
});

test("each season has its own address, and more than five use a Season menu", async ({ page }) => {
  await page.goto(titleAddress("saltmarsh-radio"));
  await page.getByRole("tab", { name: "Season 3" }).click();
  await expect(page).toHaveURL(/#\/title\/saltmarsh-radio\/season\/3$/);
  await expect(page.getByRole("link", { name: /^Episode 1, \u2068After the Storm\u2069/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("tab", { name: "Season 3" })).toHaveAttribute("aria-selected", "true");

  await page.goto(titleAddress("the-cartographer"));
  const seasonButton = page.getByRole("button", { name: "Season 1, 6 seasons" });
  await seasonButton.click();
  await expect(page.getByRole("menu", { name: "Seasons" }).getByRole("menuitemradio")).toHaveCount(6);
  await expect(page.getByRole("menuitemradio", { name: "Season 1", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(seasonButton).toBeFocused();
  await seasonButton.click();
  await page.getByRole("menuitemradio", { name: "Season 4", exact: true }).click();
  await expect(page).toHaveURL(/#\/title\/the-cartographer\/season\/4$/);
  await expect(page.getByRole("button", { name: "Season 4, 6 seasons" })).toBeFocused();
  await expect(page.getByRole("link", { name: /^Episode 1, / })).toBeVisible();
});

test("an episode card plays that episode, with its running time and description and no place or mark", async ({ page }) => {
  await page.goto(titleAddress("saltmarsh-radio", 2));
  await expect(page.getByRole("link", { name: "Episode 4, \u2068Storm Signal\u2069, 52 min" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Episode 2, \u2068Night Frequency\u2069, 49 min" })).toBeVisible();
  // The sample marks this episode new in its own data.
  await expect(page.getByRole("link", { name: "Episode 5, \u2068The Listener\u2069, 54 min, New" })).toBeVisible();
  await expect(page.getByText("54 min \u00b7 New", { exact: true })).toBeVisible();
  await expect(page.getByText("The storm cuts the coast road.")).toBeVisible();
  await page.getByRole("link", { name: /^Episode 5, \u2068The Listener\u2069/ }).click();
  await expect(page).toHaveURL(/#\/watch\/saltmarsh-radio\?season=2&episode=5$/);
});

test.describe("in a wide window", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("a season's episodes are one Tab stop, and the arrows move across and down the grid as drawn", async ({ page }) => {
    await page.goto(titleAddress("saltmarsh-radio", 2));
    const episode = (number: number) => page.getByRole("link", { name: new RegExp(`^Episode ${number}, `) });
    await expect(page.getByRole("tab", { name: "Season 2" })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: "Season 2" }).focus();
    await page.keyboard.press("Tab");
    await expect(episode(1)).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(episode(2)).toBeFocused();
    // Three across: down from the second is the fifth, and down again leads nowhere.
    await page.keyboard.press("ArrowDown");
    await expect(episode(5)).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(episode(5)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(episode(2)).toBeFocused();
    await page.keyboard.press("End");
    await expect(episode(5)).toBeFocused();
    await page.keyboard.press("Home");
    await expect(episode(1)).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByRole("tab", { name: "Season 2" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(episode(1)).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#\/watch\/saltmarsh-radio\?season=2&episode=1$/);
  });
});

// Season 2's episodes have stills and are cards; season 1's have none and are rows.
for (const { season, downs, name, after } of [
  { season: 2, downs: 2, name: /^Episode 3, \u2068Dead Air\u2069/, after: "Season 2" },
  { season: 1, downs: 1, name: /^Episode 2, \u2068A Long Wave\u2069/, after: "Season 1" },
]) {
  test(`after Back from season ${season}'s episode, the episode focused again keeps the one Tab stop`, async ({ page }) => {
    await page.goto(titleAddress("saltmarsh-radio", season));
    await page.getByRole("tab", { name: after }).focus();
    await page.keyboard.press("Tab");
    for (let step = 0; step < downs; step += 1) await page.keyboard.press("ArrowDown");
    const episode = page.getByRole("link", { name });
    await expect(episode).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#\/watch\//);
    await page.goBack();
    await expect(episode).toBeFocused();
    await expect(episode).toHaveAttribute("tabindex", "0");
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByRole("tab", { name: after })).toBeFocused();
  });
}

test.describe("in a short narrow window", () => {
  test.use({ viewport: { width: 320, height: 390 } });

  test("moving up the episodes brings each card's still and ring into view, not only its name", async ({ page }) => {
    await page.goto(titleAddress("saltmarsh-radio", 2));
    await page.getByRole("tab", { name: "Season 2" }).focus();
    await page.keyboard.press("Tab");
    for (let step = 0; step < 4; step += 1) await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("link", { name: /^Episode 5, / })).toBeFocused();
    for (const number of [4, 3, 2, 1]) {
      await page.keyboard.press("ArrowUp");
      await expect(page.getByRole("link", { name: new RegExp(`^Episode ${number}, `) })).toBeFocused();
      const still = page.locator(".episode-card:focus-within .episode-card__picture");
      await expect(still).toBeInViewport({ ratio: 1 });
      // The ring, 3 px wide and 2 px out, is in view above the still too.
      expect((await still.boundingBox())?.y).toBeGreaterThanOrEqual(5);
    }
  });
});

test("a show's page works from the keyboard alone: Play, choices, seasons, then the episodes", async ({ page }) => {
  await page.goto(titleAddress("saltmarsh-radio"));
  await page.getByRole("heading", { level: 1 }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: /^Saltmarsh Radio, Play episode 1/ })).toBeFocused();
  for (const name of ["Audio English 5.1, Dolby Digital Plus", "Subtitles Off"]) {
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name })).toBeFocused();
  }
  await page.keyboard.press("Tab");
  await expect(page.getByRole("tab", { name: "Season 1" })).toBeFocused();
  // The seasons are one Tab stop: Tab goes on to the open season's episodes, Shift+Tab comes back to its tab.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /^Episode 1, \u2068Low Water\u2069/ })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.getByRole("tab", { name: "Season 1" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Season 2" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Season 3" })).toBeFocused();
  await expect(page).toHaveURL(/#\/title\/saltmarsh-radio\/season\/3$/);
  // Another season open, Play still plays season 1's first episode, named once, on its second line.
  await expect(page.getByRole("button", { name: /^Saltmarsh Radio, Play episode 1, Season 1, episode 1 · 51 min$/ })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /^Episode 1, \u2068After the Storm\u2069/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/watch\/saltmarsh-radio\?season=3&episode=1$/);
});

test("a season with no episodes says so, and a film that is gone says why", async ({ page }) => {
  await page.goto(titleAddress("empty-show"));
  await expect(page.getByText("No episodes in this season yet")).toBeVisible();
  await expect(page.getByText("Episodes appear here as soon as they’re added to your library.")).toBeVisible();
  await page.goto(`${appAddress}#/title/not-a-title`);
  await expect(page.getByRole("heading", { level: 1, name: "This isn’t available any more." })).toBeVisible();
});

for (const address of [titleAddress("the-long-quiet"), titleAddress("saltmarsh-radio")]) {
  test(`${new URL(address).hash} has no serious accessibility finding`, async ({ page }) => {
    await page.goto(address);
    await screenReady(page);
    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
    expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
  });

}
