import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { appAddress } from "./servers.ts";

// A film's and a show's page in a wide window: a stage edge to edge, the picture behind the words. The same page in a
// narrow window is in titles.spec.ts and titles-phone.spec.ts.
test.use({ viewport: { width: 1440, height: 900 } });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const film = `${appAddress}#/title/glasshouse`;
const show = `${appAddress}#/title/saltmarsh-radio`;

async function openCard(page: Page, address: string) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(address);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
}

test("a labeled cut keeps its label on its own page", async ({ page }) => {
  await openCard(page, `${appAddress}?crowd=1#/title/the-understudies-cut`);
  await expect(page.getByText(/Director's Cut/)).toBeVisible();
});

test("a film's stage says its facts, score, genres and description, its credits below, and nothing the first release hides", async ({ page }) => {
  await openCard(page, film);
  // The meta line keeps the title's own facts; the genre is a chip beneath the title, never repeated in the line.
  await expect(page.getByText("Film · 2022 · 1 h 43 min", { exact: true })).toBeVisible();
  await expect(page.getByText("TMDB rating 7.6 out of 10", { exact: true })).toBeAttached();
  await expect(page.getByRole("list", { name: "Genres" }).getByRole("listitem")).toHaveText(["\u2068Drama\u2069"]);
  await expect(page.getByText(/^\u2068A botanist inherits a greenhouse/)).toBeVisible();
  const credits = page.getByRole("region", { name: "Cast & Crew" });
  await expect(credits.getByRole("listitem")).toHaveText([
    /Mara Lindqvist\u2069 Director$/, /Ines Halvorsen/, /Tomas Adeyemi/, /Ruth Calloway/, /Jonah Okafor/, /Signe Vahl/,
  ]);
  await expect(page.getByRole("definition")).toHaveText(["\u2068Mara Lindqvist\u2069", "\u2068Fernhouse Pictures\u2069"]);
  await expect(page.getByText(`Facts and pictures come from ${new URL(appAddress).host}, which may take them from TMDB.`, { exact: true })).toBeVisible();
  // The sample keeps a place in this film; the first release shows none and plays from the start.
  await expect(page.getByRole("button", { name: /^Glasshouse, Play, .*ends at \d/ })).toBeVisible();
  await expect(page.getByText(/min left/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Mark as watched", exact: true })).toHaveCount(0);
  // Two versions: More holds the choice. No Quality anywhere on the page.
  await expect(page.getByRole("button", { name: "More", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Quality|^Version/ })).toHaveCount(0);
});

test.describe("at a known time", () => {
  test.use({ locale: "en-GB", timezoneId: "UTC" });

  test("a film the sample has a place in still offers Play, saying its running time and when it would end from the start", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-01T22:00:00Z") });
    await openCard(page, `${appAddress}#/title/copper-sky`);
    await expect(page.getByRole("button", { name: "Copper Sky, Play, 1 hour, 52 minutes, ends at 23:52", exact: true })).toBeVisible();
    await expect(page.getByText("1 h 52 min, ends at 23:52", { exact: true })).toBeVisible();
  });

  test("a film with no place offers Play, saying its running time and when it would end", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-01T22:00:00Z") });
    await openCard(page, `${appAddress}#/title/northbound`);
    await expect(page.getByRole("button", { name: "Northbound, Play, 1 hour, 38 minutes, ends at 23:38", exact: true })).toBeVisible();
    await expect(page.getByText("1 h 38 min, ends at 23:38", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /Resume/ })).toHaveCount(0);
  });
});

for (const { width, height } of [{ width: 1440, height: 900 }, { width: 2560, height: 1440 }, { width: 1001, height: 700 }]) {
  test(`at ${width} by ${height} the stage runs edge to edge under the top bar, and the page never scrolls sideways`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openCard(page, show);
    const stage = await page.locator(".title-card").boundingBox();
    const header = await page.locator(".header").boundingBox();
    const window = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scrolls: document.documentElement.scrollWidth > document.documentElement.clientWidth }));
    expect(stage?.x).toBe(0);
    expect(stage?.width).toBeCloseTo(window.width, 0);
    expect(stage?.y).toBeCloseTo(header?.y ?? 0, 0);
    expect(window.scrolls).toBe(false);
    await expect(page.getByRole("link", { name: "Shows" })).toHaveAttribute("aria-current", "page");
    // The seasons beneath peek above the fold.
    const below = await page.getByRole("tab", { name: "Season 1" }).boundingBox();
    expect(below?.y).toBeLessThan(height);
  });
}

test("a film's stage works from the keyboard alone, in screen order", async ({ page }) => {
  await openCard(page, film);
  await page.getByRole("heading", { level: 1, name: "Glasshouse" }).focus();
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const more = button("More");
  const order = [page.getByRole("button", { name: /^Glasshouse, Play/ }), more, button("Audio English 5.1"), button("Subtitles Off")];
  for (const control of order) {
    await page.keyboard.press("Tab");
    await expect(control).toBeFocused();
  }
  // More opens on its Version row, under the button, as Down does everywhere; Escape closes it back to the button.
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Version 4K" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Version 4K" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();

  // The choices open their menus as everywhere: focus on the one in use, Escape back to the button.
  const audio = page.getByRole("button", { name: "Audio English 5.1" });
  await audio.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio", { name: "English 5.1" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "Audio English stereo" })).toBeFocused();
});

test("a title with no picture keeps the same stage, and with no facts no credits, details or footnote", async ({ page }) => {
  await openCard(page, `${appAddress}#/title/northbound`);
  await expect(page.getByRole("heading", { level: 1, name: "Northbound" })).toBeVisible();
  await expect(page.locator(".title-card img")).toHaveCount(0);
  await expect(page.getByText("Film · 2026 · 1 h 38 min", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Cast/ })).toHaveCount(0);
  await expect(page.getByText(/TMDB/)).toHaveCount(0);
  await expect(page.locator(".genre-chips, .title-facts")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Northbound, Play/ })).toBeVisible();
});

test("the page keeps one layout at every width, keeping focus as the window changes", async ({ page }) => {
  await openCard(page, film);
  const play = page.getByRole("button", { name: /^Glasshouse, Play/ });
  await play.focus();
  for (const size of [{ width: 1000, height: 900 }, { width: 599, height: 900 }, { width: 900, height: 1000 }, { width: 320, height: 640 }]) {
    await page.setViewportSize(size);
    await expect(page.locator(".title-card")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Audio English 5.1" })).toBeVisible();
    await expect(play).toBeFocused();
  }
});

for (const size of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`with More open at ${size.width} px there is no serious accessibility finding`, async ({ page }) => {
    await page.setViewportSize(size);
    await openCard(page, film);
    await page.getByRole("button", { name: "More", exact: true }).click();
    await expect(page.getByRole("dialog").or(page.getByRole("menu"))).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
    expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
  });
}

for (const address of [film, show, `${appAddress}#/title/paper-lanterns`]) {
  test(`${new URL(address).hash} card has no serious accessibility finding`, async ({ page }) => {
    await openCard(page, address);
    const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
    expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
  });
}
