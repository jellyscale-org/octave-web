import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { isolate } from "../src/data/untrusted.ts";
import { words } from "../src/words.ts";
import { fadesEnded, filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, playing its converted film: a 4K HDR10 film with an English
// Dolby TrueHD Atmos 7.1 track. `fake-how` changes only what the Play answer says the server did, so How it plays can
// be read for each case while the same small stream plays.
test.use({ storageState: emptyBrowser });

const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
// The film's version that failed to scan: asked for, the server plays its other version instead.
const failedVersion = "c4e6a8b0-2d4f-4a6c-8e0a-2c4e6a8b0d1f";
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

const wide = { width: 1440, height: 1000 };
const technicalRow = (page: Page) => panel(page).getByRole("button", { name: words["info.technicalDetails"](), exact: true });
const technicalBack = (page: Page) => panel(page).getByRole("button", { name: words["info.technicalDetailsBack"](), exact: true });

const opener = (page: Page) => page.getByRole("button", { name: words["action.howItPlays"]() });
const panel = (page: Page) => page.getByRole("dialog", { name: words["heading.howItPlays"]() });

async function openHowItPlays(page: Page, how?: string, version?: string) {
  const cookies = [{ name: "fake-film", value: "converted" }, ...(how ? [{ name: "fake-how", value: how }] : [])];
  await page.context().addCookies(cookies.map((cookie) => ({ ...cookie, url: fakeServerAddress })));
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/${quietCoast}${version ? `?version=${version}` : ""}`);
  await filmOpened(page);
  await showTheBand(page);
  await opener(page).click();
  await expect(panel(page)).toBeVisible();
  return panel(page);
}

async function expectNoSeriousFinding(page: Page) {
  await fadesEnded(page);
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
}

function row(page: Page, part: string) {
  return panel(page).getByRole("row", { name: new RegExp(`^${part}`) });
}

// Each press scrolls the menu a step; the row comes whole into view, clipped by nothing. The presses keep a steady pace:
// a poll's own waits grow to a second, which spends most of its time limit between presses.
async function arrowDownTo(page: Page, target: Locator) {
  await expect.poll(async () => {
    await page.keyboard.press("ArrowDown");
    return target.evaluate((element) => new Promise<number>((resolve) => {
      const watch = new IntersectionObserver(([entry]) => {
        watch.disconnect();
        resolve(entry?.intersectionRatio ?? 0);
      });
      watch.observe(element);
    }));
  }, { intervals: [100] }).toBe(1);
}

// The menu marks each edge that facts are hidden past.
async function expectHidden(menu: Locator, { above, below }: { above: boolean; below: boolean }) {
  await expect(menu.and(menu.page().locator("[data-more-above]"))).toHaveCount(above ? 1 : 0);
  await expect(menu.and(menu.page().locator("[data-more-below]"))).toHaveCount(below ? 1 : 0);
}

test("beside its button How it plays sets the film beside this device, each reason under the row it explains", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const menu = await openHowItPlays(page, "picture-and-sound");

  await expect(menu).toContainText(words["info.convertsPictureAndSound"]());
  await expect(menu.getByRole("columnheader")).toHaveText([words["info.theFilm"](), words["info.onThisDevice"]()]);
  await expect(menu.getByRole("rowheader")).toHaveText([words["info.picture"](), words["info.range"](), words["info.sound"](), words["heading.subtitles"]()]);
  await expect(row(page, words["info.picture"]()).getByRole("cell")).toHaveText(["4K", "4K"]);
  await expect(row(page, words["info.range"]()).getByRole("cell")).toHaveText([
    "HDR10",
    `${words["info.standardRange"]()}${words["info.rangeNotPlayed"]({ range: "HDR10" })} ${words["info.standardRangeMade"]()}`,
  ]);
  await expect(row(page, words["info.sound"]()).getByRole("cell")).toHaveText([
    "English 7.1, Dolby TrueHD Atmos",
    `English 5.1${words["info.soundNotPlayed"]({ format: "Dolby TrueHD" })}`,
  ]);
  await expect(row(page, words["heading.subtitles"]()).getByRole("cell")).toHaveText([words["tracks.off"](), words["tracks.off"]()]);
  // The container's reason sits under the summary; nothing the design leaves out shows, and no fact reads Unknown.
  await expect(menu).not.toContainText(words["info.containerNotPlayed"]());
  await expect(menu).not.toContainText(/Unknown|frames a second|Mbit\/s|truehd|eac3|hevc|fewer-channels/);
  await expectNoSeriousFinding(page);

  // A click outside closes it, and the keyboard goes back to its button.
  await page.mouse.click(720, 200);
  await expect(menu).toBeHidden();
  await expect(opener(page)).toBeFocused();
});

// The test browser's screen shows no HDR. Its decoder is made to take every picture, as on a computer whose screen has
// HDR switched off, whatever this machine decodes.
test("where the screen wasn't showing HDR at Play, How it plays says so, not that the device can't", async ({ page }) => {
  await page.addInitScript(() => {
    const capabilities = navigator.mediaCapabilities;
    const decodingInfo = capabilities.decodingInfo.bind(capabilities);
    capabilities.decodingInfo = (configuration) =>
      configuration.video ? Promise.resolve({ supported: true, smooth: true } as MediaCapabilitiesDecodingInfo) : decodingInfo(configuration);
  });
  await page.setViewportSize(wide);
  await openHowItPlays(page, "picture-and-sound");

  // A browser that can't draw HDR on a page, as Firefox can't, keeps the device's reason.
  const pageShowsHdr = await page.evaluate(() => CSS.supports("dynamic-range-limit", "standard"));
  const device = words["info.rangeNotPlayed"]({ range: "HDR10" });
  const screen = words["info.screenNotHdrConverted"]();
  await expect(row(page, words["info.range"]())).toContainText(pageShowsHdr ? screen : device);
  await expect(panel(page)).not.toContainText(pageShowsHdr ? device : screen);
});

test("in a narrow window How it plays is the sheet, each row read in the order it shows: the part, here, the reason, the film", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const sheet = await openHowItPlays(page, "picture-and-sound");

  await expect(sheet.getByRole("heading", { name: words["heading.howItPlays"]() })).toBeVisible();
  await expect(sheet.getByRole("table")).toHaveCount(0);
  await expect(sheet.getByRole("term")).toHaveText([words["info.picture"](), words["info.range"](), words["info.sound"](), words["heading.subtitles"]()]);
  await expect(sheet.getByRole("definition")).toHaveText([
    `4K${words["info.filmValue"]({ value: "4K" })}`,
    `${words["info.standardRange"]()}${words["info.rangeNotPlayed"]({ range: "HDR10" })} ${words["info.standardRangeMade"]()}${words["info.filmValue"]({ value: "HDR10" })}`,
    `English 5.1${words["info.soundNotPlayed"]({ format: "Dolby TrueHD" })}${words["info.filmValue"]({ value: "English 7.1, Dolby TrueHD Atmos" })}`,
    `${words["tracks.off"]()}${words["info.filmValue"]({ value: words["tracks.off"]() })}`,
  ]);
  await expectNoSeriousFinding(page);

  await sheet.getByRole("button", { name: words["action.close"]() }).click();
  await expect(sheet).toBeHidden();
  await expect(opener(page)).toBeFocused();
});

test("on a short screen the keyboard scrolls How it plays' facts into view, though none takes focus", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const menu = await openHowItPlays(page, "picture-and-sound");
  const subtitles = row(page, words["heading.subtitles"]());

  await expect(menu).toBeFocused();
  expect(await menu.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await expect(subtitles).not.toBeInViewport({ ratio: 1 });
  await expectHidden(menu, { above: false, below: true });
  await arrowDownTo(page, subtitles);
  await expect(subtitles).toBeInViewport({ ratio: 1 });
  await expect(menu).toBeFocused();
  await expectNoSeriousFinding(page);

  // Technical details scrolls the same way, with the keyboard on its back row.
  // Picture limit is the first row, Technical details the second.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(technicalRow(page)).toBeFocused();
  await expectHidden(menu, { above: true, below: false });
  await page.keyboard.press("Enter");
  await expect(technicalBack(page)).toBeFocused();
  await expect(subtitles).not.toBeInViewport({ ratio: 1 });
  await expectHidden(menu, { above: false, below: true });
  await arrowDownTo(page, subtitles);
  await expect(technicalBack(page)).toBeFocused();

  // A window that gets shorter still keeps the row in focus clear of the edge.
  await page.keyboard.press("Escape");
  await expect(technicalRow(page)).toBeFocused();
  await page.setViewportSize({ width: 844, height: 340 });
  await expectHidden(menu, { above: true, below: false });
});

test("a reason about the file sits under the summary, and the summary names what the server converts", async ({ page }) => {
  const menu = await openHowItPlays(page);

  await expect(menu.locator("p")).toHaveText([words["info.convertsSound"](), words["info.containerNotPlayed"]()]);
  await expect(row(page, words["info.sound"]()).getByRole("cell")).toHaveText([
    "English 7.1, Dolby TrueHD Atmos",
    `English stereo${words["info.soundNotPlayed"]({ format: "Dolby TrueHD" })}`,
  ]);
});

test("values and reasons no release knows yet say the general sentence, never a code, and leave out what isn't known", async ({ page }) => {
  const menu = await openHowItPlays(page, "future");

  await expect(menu.locator("p")).toHaveText([words["info.convertsPictureAndSound"](), words["info.convertedToPlay"](), words["info.containerNotPlayed"]()]);
  // The range shown here has no name yet, and the sound sent no channels: each is left out.
  await expect(row(page, words["info.range"]()).getByRole("cell")).toHaveText([words["info.standardRange"](), ""]);
  await expect(row(page, words["info.sound"]()).getByRole("cell")).toHaveText(["English 7.1, Dolby TrueHD Atmos", ""]);
  await expect(menu).not.toContainText(/rebuilt|to-come|Unknown/);
});

test("where the server plays another version than the one asked for, How it plays says so", async ({ page }) => {
  const menu = await openHowItPlays(page, undefined, failedVersion);

  await expect(menu.locator("p")).toHaveText([words["info.convertsSound"](), words["info.containerNotPlayed"](), words["info.anotherVersion"]()]);
});

test("with the keyboard alone, Technical details opens in place, and Escape goes back to it before it closes the menu", async ({ page }) => {
  await page.setViewportSize(wide);
  const menu = await openHowItPlays(page, "picture-and-sound");
  await expect(menu).toBeFocused();
  // Picture limit is the first row, Technical details the second.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(technicalRow(page)).toBeFocused();
  await page.keyboard.press("Enter");

  await expect(technicalBack(page)).toBeFocused();
  await expect(technicalRow(page)).toHaveCount(0);
  await expect(menu.locator("p")).toHaveCount(0);
  await expect(menu.getByRole("columnheader")).toHaveText([words["info.original"](), words["info.delivered"]()]);
  await expect(row(page, words["info.delivery"]()).getByRole("cell")).toHaveText(["Original file", "HLS streamContainer repackaged"]);
  await expect(row(page, words["info.video"]()).getByRole("cell")).toHaveText(["HEVC · 3840 × 2160HDR10", "H.264 · 3840 × 2160Standard range · re-encoded"]);
  await expect(row(page, words["heading.audio"]()).getByRole("cell")).toHaveText([
    `Dolby TrueHD Atmos${isolate("truehd")} · 8 channels (7.1)`,
    `Dolby Digital Plus${isolate("eac3")} · 6 channels (5.1) · converted`,
  ]);
  await expect(row(page, words["heading.subtitles"]()).getByRole("cell")).toHaveText(["", words["tracks.off"]()]);
  await expectNoSeriousFinding(page);

  await page.keyboard.press("Escape");
  await expect(technicalRow(page)).toBeFocused();
  await expect(menu.getByRole("columnheader")).toHaveText([words["info.theFilm"](), words["info.onThisDevice"]()]);
  // Space opens it as Enter does, and its back row goes back as Escape does.
  await page.keyboard.press("Space");
  await expect(technicalBack(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(technicalRow(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(opener(page)).toBeFocused();
});

test("beside its button, Tab past Technical details closes How it plays, and Shift+Tab goes back to its facts", async ({ page }) => {
  await page.setViewportSize(wide);
  const menu = await openHowItPlays(page, "picture-and-sound");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  await expect(menu).toBeFocused();
  // Picture limit is the first row, Technical details the second.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(technicalRow(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(menu).toBeHidden();
  await expect(opener(page)).toBeFocused();
});

test("on the narrowest screen Technical details stacks in the sheet, which keeps the keyboard inside", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const sheet = await openHowItPlays(page, "picture-and-sound");
  const close = sheet.getByRole("button", { name: words["action.close"]() });
  // Picture limit is the first row, Technical details the second.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(technicalRow(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(sheet).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(close).toBeFocused();

  await technicalRow(page).click();
  await expect(technicalBack(page)).toBeFocused();
  // The row pressed was at the sheet's foot; the view it opens starts at its top, with Close in sight.
  await expect(close).toBeInViewport({ ratio: 1 });
  await expect(sheet.getByRole("table")).toHaveCount(0);
  await expect(sheet.getByRole("term")).toHaveText([words["info.delivery"](), words["info.video"](), words["heading.audio"](), words["heading.subtitles"]()]);
  await expect(sheet.getByRole("definition")).toHaveText([
    "HLS streamContainer repackaged",
    "H.264 · 3840 × 2160Standard range · re-encodedOriginal: HEVC · 3840 × 2160 · HDR10",
    `Dolby Digital Plus${isolate("eac3")} · 6 channels (5.1) · convertedOriginal: Dolby TrueHD Atmos · ${isolate("truehd")} · 8 channels (7.1)`,
    words["tracks.off"](),
  ]);
  // Nothing runs past the sheet's sides.
  expect(await sheet.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expectNoSeriousFinding(page);

  await technicalBack(page).click();
  await expect(technicalRow(page)).toBeFocused();
});

test("Technical details names the subtitle showing by its format and place in the film, beside how it arrives", async ({ page }) => {
  await page.setViewportSize(wide);
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/watch/film-reels`);
  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  await page.getByRole("menuitemradio", { name: "French", exact: true }).click();
  await expect(page.getByRole("menuitemradio", { name: "French", exact: true, checked: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await showTheBand(page);
  await opener(page).click();
  await expect(row(page, words["heading.subtitles"]()).getByRole("cell").last()).toContainText("French");
  await technicalRow(page).click();
  await expect(row(page, words["info.delivery"]()).getByRole("cell")).toHaveText(["Original file", "Direct file"]);
  await expect(row(page, words["heading.subtitles"]()).getByRole("cell")).toHaveText(["SubRip (SRT)In file", "WebVTT"]);
});
