import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page, type Request } from "@playwright/test";
import { isolate } from "../src/data/untrusted.ts";
import { words } from "../src/words.ts";
import { fadesEnded, filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale. "12 Rooms" has a 4K and a 1080p version, both larger than
// a 720p limit; the `fake-renditions` cookie makes the fake list renditions of them.
test.use({ storageState: emptyBrowser });

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const upTo = (lines: string) => words["limit.upTo"]({ size: words["limit.size"]({ lines }) });

interface PlayBody {
  maxBitrate?: number;
  renditionId?: string;
  startMs?: number;
}

async function expectNoSeriousFinding(page: Page) {
  await fadesEnded(page);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
}

function playsSent(page: Page): PlayBody[] {
  const bodies: PlayBody[] = [];
  page.on("request", (request: Request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks") bodies.push(request.postDataJSON() as PlayBody);
  });
  return bodies;
}

async function setLimit(page: Page, lines: string) {
  await page.goto(`${fakeServerAddress}#/settings`);
  await page.getByRole("button", { name: new RegExp(`^${words["limit.name"]()}`) }).click();
  await page.getByRole("menuitemradio", { name: upTo(lines) }).click();
}

async function openFilm(page: Page) {
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  return page.getByRole("button", { name: new RegExp(`^12 Rooms, ${words["action.play"]()}`) });
}

test("a limit set in Settings stays, holds every Play, and can be changed while the film plays", async ({ page }) => {
  const sent = playsSent(page);
  await page.context().addCookies([{ name: "fake-renditions", value: "1", url: fakeServerAddress }]);
  await seedSignIn(page, page.request);
  await setLimit(page, "720");
  await expectNoSeriousFinding(page);
  await page.reload();
  await expect(page.getByRole("button", { name: new RegExp(`^${words["limit.name"]()}`) })).toContainText(upTo("720"));

  const play = await openFilm(page);
  await expect(play).toContainText(upTo("720"));
  await play.click();
  await filmOpened(page);
  expect(sent.at(-1)).toMatchObject({ maxBitrate: 7_152_000, renditionId: "rendition-720" });

  await expect.poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(1);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.howItPlays"]() }).click();
  const panel = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
  const row = panel.getByRole("button", { name: new RegExp(`^${words["limit.name"]()}`) });
  await expect(row).toContainText(upTo("720"));
  await row.press("Enter");
  await expect(page.getByText(words["limit.kept"]())).toBeVisible();
  // Escape closes the choices alone.
  await page.keyboard.press("Escape");
  await expect(panel).toBeVisible();
  await expect(row).toBeFocused();

  await row.press("Enter");
  // One line a choice: no speed beneath it.
  await expect(page.getByRole("menuitemradio")).toHaveText([words["limit.best"](), ...["1080", "720", "540", "360", "240"].map(upTo)]);
  await expectNoSeriousFinding(page);
  // The answer is held, so the film is still starting again while the panel is looked at.
  let answer = () => {};
  const held = new Promise<void>((resolve) => { answer = resolve; });
  await page.route("**/api/v1/playbacks", async (route) => {
    await held;
    await route.continue();
  });
  const summary = panel.locator(".player-how__summary");
  const here = panel.locator(".player-how__value").first();
  await expect(here).toBeVisible();
  const height = (await panel.boundingBox())?.height;
  await page.getByRole("menuitemradio", { name: upTo("360") }).click();
  await expect(row).toContainText(upTo("360"));
  await expect(row).toBeFocused();
  await expect(here).toBeHidden();
  await expect(summary).toBeHidden();
  await expect(panel.getByRole("columnheader", { name: words["info.theFilm"]() })).toBeVisible();
  await expect(page.locator(".loader")).toBeVisible();
  expect((await panel.boundingBox())?.height).toBe(height);
  answer();
  await expect(here).toBeVisible();
  await expect(row).toBeFocused();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toMatchObject({ maxBitrate: 1_968_000, renditionId: "rendition-360" });
  expect(sent[1]?.startMs).toBeGreaterThan(0);
});

test("in a narrow window the choices are a list in the facts' place", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies([{ name: "fake-renditions", value: "1", url: fakeServerAddress }]);
  await seedSignIn(page, page.request);
  const sent = playsSent(page);
  await (await openFilm(page)).click();
  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.howItPlays"]() }).click();
  const sheet = page.getByRole("dialog", { name: words["heading.howItPlays"]() });
  const row = sheet.getByRole("button", { name: new RegExp(`^${words["limit.name"]()}`) });
  await row.click();
  await expect(sheet.getByRole("term")).toHaveCount(0);
  await expect(sheet.getByRole("menuitemradio", { name: new RegExp(`^${words["limit.best"]()}`) })).toBeFocused();
  await expectNoSeriousFinding(page);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(row).toBeFocused();
  await expect(row).toContainText(upTo("1080"));
  await expect.poll(() => sent.at(-1)?.maxBitrate).toBe(15_792_000);
});

test("a limit that can't be met is said, and the film can play without it this once", async ({ page }) => {
  const sent = playsSent(page);
  await page.context().addCookies([{ name: "fake-renditions", value: "own", url: fakeServerAddress }]);
  await seedSignIn(page, page.request);
  await setLimit(page, "720");
  await (await openFilm(page)).click();
  await expect(page.getByRole("heading", { name: words["reason.server.data-cap-not-met.title"]({ kind: "film", titleNamed: "yes", title: isolate("12 Rooms") }) })).toBeVisible();
  await expectNoSeriousFinding(page);
  const without = page.getByRole("button", { name: words["limit.playWithout"]() });
  await expect(without).toBeFocused();
  expect(sent).toHaveLength(0);

  await without.press("Enter");
  await filmOpened(page);
  expect(sent.at(-1)?.maxBitrate).toBeUndefined();
  await (await openFilm(page)).getByText(upTo("720")).waitFor();
});

test("an HDR picture the server can't make plays in SDR at the same size, with nothing said", async ({ page }) => {
  const sent = playsSent(page);
  // A display that shows HDR, which the browser under test does not report.
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query: string) =>
      query === "(dynamic-range: high)" ? Object.defineProperty(original(query), "matches", { value: true }) : original(query);
  });
  await page.context().addCookies([{ name: "fake-renditions", value: "hdr", url: fakeServerAddress }]);
  await seedSignIn(page, page.request);
  await setLimit(page, "720");
  await (await openFilm(page)).click();
  await filmOpened(page);
  expect(sent.map((body) => [body.maxBitrate, body.renditionId])).toEqual([[7_152_000, "rendition-720-hdr"], [7_152_000, "rendition-720"]]);
});
