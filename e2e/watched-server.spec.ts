import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { fadesEnded } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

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

test("a film is marked and unmarked in place: focus and picks stay, and Resume turns into Play", async ({ page }) => {
  const sent = marks(page);
  // Play says when the film ends, so its width follows the clock: at this time the check once moved in Firefox.
  await page.clock.setFixedTime(new Date(2026, 0, 15, 9, 39));
  await open(page, "#/title/film-rooms");
  await expect(primary(page)).toContainText("Resume");
  await page.getByRole("button", { name: /^Audio/ }).click();
  await page.getByRole("menuitemradio", { name: /^French/ }).click();

  const check = page.getByRole("button", { name: "Mark as watched", exact: true });
  await check.focus();
  const stood = await check.boundingBox();
  await page.keyboard.press("Enter");
  await says(page, "Marked as watched.");
  const watched = page.getByRole("button", { name: "Watched", exact: true });
  await expect(watched).toBeFocused();
  await expect(watched).not.toHaveAttribute("aria-pressed");
  await expect(primary(page)).not.toContainText("Resume");
  // The same place for a second press, though Play's words are now shorter.
  expect(await watched.boundingBox()).toEqual(stood);
  await expect(page.getByRole("button", { name: /^Audio French/ })).toBeVisible();

  // A double press unmarks once, and marks nothing back.
  await watched.dblclick();
  await says(page, "Marked as not watched.");
  await expect(check).toBeVisible();
  expect(sent).toHaveLength(2);

  // In the narrowest window, where the check stands under Play, the failure line stays in the window.
  await page.setViewportSize({ width: 320, height: 700 });
  await fakeCookie(page, "fake-refuse-watching", "failed");
  await check.press("Enter");
  await expect(page.getByRole("alert")).toHaveText("Couldn’t mark it as watched. Try again.");
  await expect(page.getByRole("alert")).toBeInViewport({ ratio: 1 });
  await expect(check).toBeFocused();
});

// A tapped button need not take focus, as in Safari, so the line can't wait for focus to leave: a dispatched click
// presses without focusing.
test("a film's refused mark is said under Play, until the next press or ten seconds", async ({ page }) => {
  await page.clock.install();
  await fakeCookie(page, "fake-refuse-watching", "failed");
  await open(page, "#/title/film-rooms");
  const check = page.getByRole("button", { name: "Mark as watched", exact: true });
  const line = page.getByRole("alert");

  const drawn = async (part: Locator) => {
    const box = await part.boundingBox();
    if (!box) throw new Error("the part is not drawn");
    return box;
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(primary(page)).toContainText("Resume");
  const unpressed = await drawn(primary(page));
  // 8 px under Play, and ending where the check it came from ends.
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await check.dispatchEvent("click");
    await expect(line).toBeVisible();
    const [said, play, from] = await Promise.all([drawn(line), drawn(primary(page)), drawn(check)]);
    expect(said.y).toBeCloseTo(play.y + play.height + 8, 0);
    expect(said.x + said.width).toBeCloseTo(from.x + from.width, 0);
    if (width === 390) break;
    await page.getByRole("heading", { level: 1 }).click();
    await expect(line).toHaveCount(0);
  }
  // A refused mark holds no size: pressed wide, Play is as it was on the phone.
  const after = await drawn(primary(page));
  expect([after.width, after.height]).toEqual([unpressed.width, unpressed.height]);
  // Turned narrower while it shows, the check goes under Play, and the line back to where the row starts.
  await page.setViewportSize({ width: 320, height: 844 });
  await expect.poll(async () => (await drawn(line)).x - (await drawn(primary(page))).x).toBeCloseTo(0, 0);
  await page.getByRole("heading", { level: 1 }).click();
  await expect(line).toHaveCount(0);

  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  await check.dispatchEvent("click");
  await expect(line).toBeVisible();
  await page.clock.runFor(9_999);
  await expect(line).toBeVisible();
  await page.clock.runFor(1);
  await expect(line).toHaveCount(0);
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
  const episode = page.getByRole("link", { name: /Low Tide/ });
  const dots = page.getByRole("button", { name: /^More for .?Low Tide/ });
  await expect(primary(page)).toContainText("Low Tide");

  await episode.focus();
  await page.keyboard.press("Tab");
  await expect(dots).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem")).toHaveText(["Mark as watched"]);
  await page.keyboard.press("Enter");
  await says(page, "Marked as watched.");
  await expect(dots).toBeFocused();
  await expect(episode).toHaveAccessibleName(/Watched/);
  await expect(primary(page)).not.toContainText("Low Tide");
  await expect(page).toHaveURL(/#\/title\//);

  // An arrow on the dots moves among the episodes, as on the episode's own link.
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("link", { name: /The Long Night/ })).toBeFocused();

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
  const card = page.getByRole("link", { name: /Slack Water/ });
  await expect(page.locator(".episode-cards")).toBeVisible();
  await page.getByRole("button", { name: /^More for .?Slack Water/ }).click();
  await expect(page).toHaveURL(/#\/title\/show-tidewater$/);
  await item(page, "Mark as watched").click();
  await expect(card).toHaveAccessibleName(/Watched/);
});

test("a show's button marks an episode at once, and a season or the whole show after a question", async ({ page }) => {
  const sent = marks(page);
  await open(page, harbour);
  const check = page.getByRole("button", { name: "Mark as watched", exact: true });
  const watched = page.getByRole("button", { name: "Watched", exact: true });
  const rows = page.getByRole("menuitemcheckbox");
  const question = page.getByRole("dialog");
  const cancel = question.getByRole("button", { name: "Cancel" });
  const firstSeason = page.getByRole("tab", { name: "Season 1" });
  await expect(primary(page)).toContainText("Low Tide");

  await check.focus();
  await page.keyboard.press("Enter");
  await expect(rows).toHaveText([/^2 · .?Low Tide/, "Season 1", "Whole show"]);
  await rows.filter({ hasText: "Season 1" }).press("Enter");
  await expect(question.getByRole("heading")).toHaveText("Mark all of season 1 as watched?");
  await expect(question).toContainText(/Octave will forget your place in .?Low Tide.?\./);
  await expect(cancel).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(question).toHaveCount(0);
  await expect(check).toBeFocused();
  expect(sent).toHaveLength(0);

  // With nothing to forget there is no line under the question, and nothing is named as describing it.
  // The press focuses a season's tab at once, and the page focuses it again as it draws the season and selects the tab,
  // so each choice waits for the selected tab before moving focus on.
  const lastWinter = page.getByRole("tab", { name: "The Last Winter" });
  await lastWinter.click();
  await expect(lastWinter).toHaveAttribute("aria-selected", "true");
  await expect(lastWinter).toBeFocused();
  await check.click();
  await rows.filter({ hasText: "The Last Winter" }).click();
  await expect(cancel).toBeFocused();
  await expect(question).not.toHaveAttribute("aria-describedby");
  await cancel.click();
  await firstSeason.click();
  await expect(firstSeason).toHaveAttribute("aria-selected", "true");
  await expect(firstSeason).toBeFocused();
  await check.focus();

  await page.keyboard.press("Enter");
  await rows.first().press("Enter");
  await says(page, "Marked as watched.");
  await expect(check).toBeFocused();
  // The menu's first row is the episode Play now names.
  await expect(primary(page)).toContainText("Season 1, episode 4");
  await check.press("Enter");
  await expect(rows.first()).toHaveText(/The Long Night/);

  // With no place left, the question leaves it out. The season's tab stays, though Play moves to the next season.
  await rows.filter({ hasText: "Season 1" }).click();
  await expect(question).toContainText("Octave will forget which episodes you had already watched.");
  await question.getByRole("button", { name: "Mark as watched" }).click();
  await expect(question).toHaveCount(0);
  await expect(check).toBeFocused();
  await expect(primary(page)).toContainText("Season 2, episode 1");
  await expect(firstSeason).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("link", { name: /The Long Night/ })).toHaveAccessibleName(/Watched/);
  await check.press("Enter");
  await expect(rows.filter({ hasText: "Season 1" })).toHaveAttribute("aria-checked", "true");
  await expect(rows.filter({ hasText: "Whole show" })).toHaveAttribute("aria-checked", "false");

  await rows.filter({ hasText: "Whole show" }).click();
  await question.getByRole("button", { name: "Mark as watched" }).click();
  await expect(watched).toBeFocused();
  await expect(firstSeason).toHaveAttribute("aria-selected", "true");

  // A refused unmark is said in the question, and nothing changes.
  await fakeCookie(page, "fake-refuse-watching", "failed");
  await watched.press("Enter");
  await rows.first().click();
  await expect(page.getByRole("alert")).toHaveText("Couldn’t mark it as not watched. Try again.");
  await rows.filter({ hasText: "Season 1" }).click();
  await expect(question.getByRole("heading")).toHaveText("Mark all of season 1 as not watched?");
  await expect(question).toContainText("Octave will forget which episodes you have watched.");
  await question.getByRole("button", { name: "Mark as not watched" }).click();
  await expect(question.getByRole("alert")).toHaveText("Couldn’t mark it as not watched. Try again.");
  await expect(question.getByRole("button", { name: "Mark as not watched" })).toBeFocused();
  await fadesEnded(page);
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.filter((violation) => violation.impact === "serious" || violation.impact === "critical")).toEqual([]);
  await cancel.click();
  await expect(watched).toBeFocused();
});

// The check and More stay beside Play only while Play has 200 px and its whole name: else both move under it, together.
test("a show's check and More share Play's row from 360 px, and at 320 move under it together, the check first", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await open(page, "#/title/show-reef");
  const more = page.getByRole("button", { name: "More", exact: true });
  await expect(more).toBeVisible();
  const name = primary(page).locator(".play-button__action");
  await expect(name).toContainText("Play episode 1");
  const boxes = async () => {
    const [play, check, rest] = await Promise.all([primary(page), page.getByRole("button", { name: "Mark as watched", exact: true }), more].map((part) => part.boundingBox()));
    if (!play || !check || !rest) throw new Error("the action row is not drawn");
    return { play, check, rest };
  };

  const beside = await boxes();
  expect(beside.check.x).toBeGreaterThan(beside.play.x + beside.play.width);
  expect(beside.check.y).toBeLessThan(beside.play.y + beside.play.height);
  expect(beside.rest.y).toBe(beside.check.y);

  await page.setViewportSize({ width: 320, height: 700 });
  const under = await boxes();
  expect(under.check.y).toBeGreaterThanOrEqual(under.play.y + under.play.height);
  expect(under.rest.y).toBe(under.check.y);
  expect(under.rest.x).toBeGreaterThan(under.check.x);
  expect(await name.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});
