import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fadesEnded } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { expectInUse, moreButton, moreRow, openList } from "./titleMore.ts";

// Marking films, shows and episodes as watched from their pages and posters, against the local fake of jellyscale.
// 12 Rooms is a film stopped part-way, and The Harbour a show stopped in its second episode.
test.use({ storageState: emptyBrowser, viewport: { width: 1440, height: 900 } });

async function fakeCookie(page: Page, name: string, value: string) {
  await page.context().addCookies([{ name, value, url: fakeServerAddress }]);
}

async function open(page: Page, path: string) {
  await fakeCookie(page, "fake-continue", "yes");
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}${path}`);
}

// The marks asked of the server so far.
function marks(page: Page): string[] {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/watched") && request.method() === "PUT") sent.push(request.url());
  });
  return sent;
}

const says = (page: Page, message: string) => expect(page.getByRole("status").filter({ hasText: message })).toBeVisible();
const primary = (page: Page) => page.locator("[data-focus-key='title/primary']");

test("a film is marked and unmarked from More, which takes focus back and stays put, and Resume turns into Play", async ({ page }) => {
  const sent = marks(page);
  // Play says when the film ends, so its width follows the clock: at this time the button after it once moved in Firefox.
  await page.clock.setFixedTime(new Date(2026, 0, 15, 9, 39));
  await open(page, "#/title/film-rooms");
  await expect(primary(page)).toContainText("Resume");
  await openList(page, /^Audio /);
  await page.getByRole("menuitemradio", { name: /^French/ }).click();

  const more = moreButton(page);
  const stood = await more.boundingBox();
  await more.press("Enter");
  await expect(moreRow(page, "Start over")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(moreRow(page, "Mark as watched")).toBeFocused();
  await page.keyboard.press("Enter");
  await says(page, "Marked as watched.");
  await expect(more).toBeFocused();
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await expect(primary(page)).not.toContainText("Resume");
  // The same place for a second press, though Play's words are now shorter.
  expect(await more.boundingBox()).toEqual(stood);
  await expectInUse(page, /^Audio French/);

  // A double press unmarks once, and marks nothing back.
  await more.click();
  await moreRow(page, "Mark as not watched").dblclick();
  await says(page, "Marked as not watched.");
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  expect(sent).toHaveLength(2);

  // In the narrowest window, the failure line stays in the window and the menu stays open for another try.
  await page.setViewportSize({ width: 320, height: 700 });
  await fakeCookie(page, "fake-refuse-watching", "failed");
  await more.click();
  await moreRow(page, "Mark as watched").press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Couldn’t mark it as watched. Try again.");
  await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 });
  await expect(moreRow(page, "Mark as watched")).toBeFocused();
});

test("a film's refused mark leaves Play free to take another size", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 0, 15, 9, 39));
  await fakeCookie(page, "fake-refuse-watching", "failed");
  await open(page, "#/title/film-rooms");
  const size = async () => {
    const box = await primary(page).boundingBox();
    return [box?.width, box?.height];
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(primary(page)).toContainText("Resume");
  const unpressed = await size();
  await page.setViewportSize({ width: 1440, height: 844 });
  await moreButton(page).click();
  await moreRow(page, "Mark as watched").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(size).toEqual(unpressed);
});

test("a mark answered after More was closed says so in the menu open by then, and closes neither that nor a list", async ({ page }) => {
  await open(page, "#/title/film-rooms");
  const more = moreButton(page);
  // Each mark waits until it is let go.
  const waiting: (() => void)[] = [];
  await page.route("**/watched", async (route) => {
    await new Promise<void>((resolve) => waiting.push(resolve));
    await route.continue();
  });
  const markAndWait = async (count: number) => {
    await moreRow(page, "Mark as watched").click();
    await expect.poll(() => waiting.length).toBe(count);
  };

  await fakeCookie(page, "fake-refuse-watching", "failed");
  await more.click();
  await markAndWait(1);
  await page.keyboard.press("Escape");
  await more.click();
  waiting[0]?.();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t mark it as watched. Try again.");

  await page.context().clearCookies({ name: "fake-refuse-watching" });
  await markAndWait(2);
  await page.keyboard.press("Escape");
  await more.click();
  waiting[1]?.();
  await says(page, "Marked as watched.");
  await expect(moreRow(page, "Mark as not watched")).toBeFocused();

  await moreRow(page, "Mark as not watched").click();
  await expect.poll(() => waiting.length).toBe(3);
  await moreRow(page, /^Audio /).click();
  waiting[2]?.();
  await says(page, "Marked as not watched.");
  await expect(page.getByRole("menuitemradio", { name: /^French/ })).toBeVisible();
});

const item = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true });
const rows = ["Details", "Mark as watched", "Open in new tab", "Play"];
const unmarkRows = ["Details", "Mark as not watched", "Open in new tab", "Play"];

test("a film's poster is marked from its menu, which says so and closes, and a show's has no mark row", async ({ page }) => {
  await fakeCookie(page, "fake-genres", "yes");
  await open(page, "");
  const added = page.getByRole("region", { name: "Recently added" });
  await added.getByRole("link", { name: /^The Harbour/ }).click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await page.keyboard.press("Escape");

  const poster = added.getByRole("link", { name: /^North 10/ });
  await poster.press("Shift+F10");
  await expect(page.getByRole("menuitem")).toHaveText(rows);
  await item(page, "Mark as watched").press("Enter");
  await expect(item(page, "Watched")).toBeFocused();
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await expect(poster).toBeFocused();
  await says(page, "Marked as watched.");

  // The row is asked for again, and the poster's menu follows what the server now says. Unmarking closes it.
  await poster.press("Shift+F10");
  await expect(page.getByRole("menuitem")).toHaveText(unmarkRows);
  await item(page, "Mark as not watched").press("Enter");
  await says(page, "Marked as not watched.");
  await expect(poster).toBeFocused();

  // A genre row is not asked for again, so it keeps its titles; the one marked still offers the way back.
  const drama = page.getByRole("region", { name: /Drama.* you haven’t watched yet$/ });
  const cards = () => drama.getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
  const inRow = drama.getByRole("link").first();
  await expect(drama).toBeVisible();
  const before = await cards();
  await inRow.press("Shift+F10");
  await item(page, "Mark as watched").press("Enter");
  // Focus moved on while the row reads "Watched", as a screen reader can move it, is not pulled back when the menu
  // closes itself. A press outside or Tab would have closed the menu at once.
  await expect(item(page, "Watched")).toBeFocused();
  const search = page.getByRole("searchbox");
  await search.focus();
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await expect(search).toBeFocused();
  await inRow.press("Shift+F10");
  await expect(page.getByRole("menuitem")).toHaveText(unmarkRows);
  await item(page, "Mark as not watched").press("Enter");
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await inRow.press("Shift+F10");
  await expect(page.getByRole("menuitem")).toHaveText(rows);
  await page.keyboard.press("Escape");
  expect(await cards()).toEqual(before);

  await page.goto(`${fakeServerAddress}#/films`);
  const listed = page.getByRole("link", { name: /^12 Rooms/ });
  await listed.click({ button: "right" });
  await item(page, "Mark as watched").click();
  await expect(item(page, "Watched")).toBeVisible();
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await expect(listed).toBeFocused();
  await listed.click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveText(unmarkRows);
  await page.keyboard.press("Escape");

  // A search result carries no watched fact, so its row always marks, even for a film just marked.
  await page.goto(`${fakeServerAddress}#/search?q=rooms`);
  const found = page.getByRole("link", { name: /^12 Rooms/ });
  await found.click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveText(rows);
  await item(page, "Mark as watched").click();
  await expect(item(page, "Watched")).toBeVisible();
  await expect(page.getByRole("menuitem")).toHaveCount(0);
  await expect(found).toBeFocused();
});

const harbour = "#/title/0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11";

test("an episode is marked from its dots, reached by Tab, and pressing them never plays it", async ({ page }) => {
  await open(page, harbour);
  const episode = page.getByRole("link", { name: /^Episode 2, .*Low Tide/ });
  const dots = page.getByRole("button", { name: /^More for .?Low Tide/ });
  await expect(primary(page)).toContainText("Low Tide");

  await episode.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: /^Details, .?Low Tide/ })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dots).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem")).toHaveText(["Details", "Mark as watched"]);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await says(page, "Marked as watched.");
  await expect(dots).toBeFocused();
  await expect(episode).toHaveAccessibleName(/Watched/);
  await expect(primary(page)).not.toContainText("Low Tide");
  await expect(page).toHaveURL(/#\/title\//);

  // An arrow on the dots moves among the episodes, as on the episode's own link.
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("link", { name: /^Episodes 4 and 5, / })).toBeFocused();

  await episode.click({ button: "right" });
  await item(page, "Mark as not watched").click();
  await says(page, "Marked as not watched.");
  await expect(episode).not.toHaveAccessibleName(/Watched/);

  // One that isn't ready offers nothing.
  await expect(page.getByRole("button", { name: /^More for .?Unfinished/ })).toHaveCount(0);
  await page.getByText("Unfinished", { exact: false }).last().click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveCount(0);

  // A card with a still has the same dots.
  await page.goto(`${fakeServerAddress}#/title/show-tidewater`);
  const card = page.getByRole("link", { name: /^Episode 1, .*Slack Water/ });
  await expect(page.locator(".episode-cards")).toBeVisible();
  await page.getByRole("button", { name: /^More for .?Slack Water/ }).click();
  await expect(page).toHaveURL(/#\/title\/show-tidewater$/);
  await item(page, "Mark as watched").click();
  await expect(card).toHaveAccessibleName(/Watched/);
});

test("a show's More marks an episode at once, and a season or the whole show after a question", async ({ page }) => {
  const sent = marks(page);
  await open(page, harbour);
  const more = moreButton(page);
  const rows = page.getByRole("menuitem");
  const question = page.getByRole("dialog");
  const cancel = question.getByRole("button", { name: "Cancel" });
  const firstSeason = page.getByRole("tab", { name: "Season 1" });
  await expect(primary(page)).toContainText("Low Tide");

  await more.focus();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveText(["Start episode 2 over", "Mark episode 2 as watched", "Mark season 1 as watched", "Mark whole show as watched", /^Audio/, /^Subtitles/, /^Picture limit/]);
  await moreRow(page, "Mark season 1 as watched").press("Enter");
  await expect(question.getByRole("heading")).toHaveText("Mark all of season 1 as watched?");
  await expect(question).toContainText(/Octave will forget your place in .?Low Tide.?\./);
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(question).toHaveCount(0);
  await expect(more).toBeFocused();
  expect(sent).toHaveLength(0);

  // With nothing to forget there is no line under the question, and nothing is named as describing it.
  // The press focuses a season's tab at once, and the page focuses it again as it draws the season and selects the tab,
  // so each choice waits for the selected tab before moving focus on.
  const lastWinter = page.getByRole("tab", { name: "The Last Winter" });
  await lastWinter.click();
  await expect(lastWinter).toHaveAttribute("aria-selected", "true");
  await expect(lastWinter).toBeFocused();
  await more.click();
  await moreRow(page, /^Mark .?The Last Winter.? as watched$/).click();
  await expect(cancel).toBeFocused();
  await expect(question).not.toHaveAttribute("aria-describedby");
  await cancel.click();
  await firstSeason.click();
  await expect(firstSeason).toHaveAttribute("aria-selected", "true");
  await expect(firstSeason).toBeFocused();
  await more.focus();

  await page.keyboard.press("Enter");
  await moreRow(page, "Mark episode 2 as watched").press("Enter");
  await says(page, "Marked as watched.");
  await expect(more).toBeFocused();
  // The menu's first row is for the episode Play now names, whose file holds the next one too.
  await expect(primary(page)).toContainText("Season 1, episode 4");
  await more.press("Enter");
  await expect(rows.first()).toHaveText("Mark episodes 4 and 5 as watched");

  // With no place left, the question leaves it out. The season's tab stays, though Play moves to the next season.
  await moreRow(page, "Mark season 1 as watched").click();
  await expect(question).toContainText("Octave will forget which episodes you had already watched.");
  await question.getByRole("button", { name: "Mark as watched" }).click();
  await expect(question).toHaveCount(0);
  await expect(more).toBeFocused();
  await expect(primary(page)).toContainText("Season 2, episode 1");
  await expect(firstSeason).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("link", { name: /^Episodes 4 and 5, / })).toHaveAccessibleName(/Watched/);
  await more.press("Enter");
  await expect(moreRow(page, "Mark season 1 as not watched")).toBeVisible();

  await moreRow(page, "Mark whole show as watched").click();
  await question.getByRole("button", { name: "Mark as watched" }).click();
  await expect(question).toHaveCount(0);
  await expect(more).toBeFocused();
  await expect(firstSeason).toHaveAttribute("aria-selected", "true");

  // A refused unmark is said in the menu for an episode and in the question for a season, and nothing changes.
  await fakeCookie(page, "fake-refuse-watching", "failed");
  await more.press("Enter");
  await rows.first().click();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t mark it as not watched. Try again.");
  await moreRow(page, "Mark season 1 as not watched").click();
  await expect(question.getByRole("heading")).toHaveText("Mark all of season 1 as not watched?");
  await expect(question).toContainText("Octave will forget which episodes you have watched.");
  await question.getByRole("button", { name: "Mark as not watched" }).click();
  await expect(question.getByRole("alert")).toHaveText("Couldn’t mark it as not watched. Try again.");
  await expect(question.getByRole("button", { name: "Mark as not watched" })).toBeFocused();
  await fadesEnded(page);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical")).toEqual([]);
  await cancel.click();
  await expect(more).toBeFocused();
});

// More stays beside Play only while Play has 200 px and its whole name: else it moves under it.
test("a show's More shares Play's row at 360 px, and moves under a name that needs the line at 320", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, harbour);
  await expect(moreButton(page)).toBeVisible();
  const name = primary(page).locator(".play-button__action");
  await expect(name).toContainText("Low Tide");
  const boxes = async () => {
    const [play, more] = await Promise.all([primary(page), moreButton(page)].map((part) => part.boundingBox()));
    if (!play || !more) throw new Error("the action row is not drawn");
    return { play, more };
  };

  const beside = await boxes();
  expect(beside.more.x).toBeGreaterThan(beside.play.x + beside.play.width);
  expect(beside.more.y).toBeLessThan(beside.play.y + beside.play.height);

  await page.setViewportSize({ width: 320, height: 700 });
  const under = await boxes();
  expect(under.more.y).toBeGreaterThanOrEqual(under.play.y + under.play.height);
  expect(await name.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});
