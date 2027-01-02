import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import { untrusted } from "../src/data/untrusted.ts";
import { words } from "../src/words.ts";
import { appAddress, emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { expectInUse, moreButton, moreRow, openList } from "./titleMore.ts";

// What a title page does with the server's answer about which versions play on this device.
test.use({ storageState: emptyBrowser });

const cannot = words["title.cantPlay"]();
const why = words["title.cantConvert"]();
const goesBy = words["title.cantPlayGoesBy"]();
const episodeLine = words["format.seasonEpisode"]({ season: 1, episode: 1 });
const askPattern = "**/api/v1/titles/*/playability";
const no = { playable: false, reason: "device-cannot-play", action: "choose-another" };

// Each title has a 4K version listed first and a 1080p one.
const film = {
  kind: "film", address: `${fakeServerAddress}#/title/film-rooms`, asks: "film-rooms", name: "12 Rooms", line: undefined,
  first: "rooms-4k", second: "rooms-1080", heading: cannot,
};
const episode = {
  kind: "episode", address: `${fakeServerAddress}#/title/show-reef`, asks: "reef-1-1", name: "The Reef", line: episodeLine,
  first: "reef-4k", second: "reef-1080", heading: words["title.cantPlayEpisode"]({ episode: episodeLine }),
};

interface Sent {
  path: string;
  body: { versionId?: string; audioTrackId?: string; subtitleTrackId?: string; device: unknown };
}

function record(page: Page, matches: (path: string) => boolean): Sent[] {
  const sent: Sent[] = [];
  page.on("request", (request: Request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() === "POST" && matches(path)) sent.push({ path, body: request.postDataJSON() as Sent["body"] });
  });
  return sent;
}

const recordAsks = (page: Page) => record(page, (path) => path.endsWith("/playability"));
const recordPlays = (page: Page) => record(page, (path) => path === "/api/v1/playbacks");

const primary = (page: Page) => page.locator('[data-focus-key="title/primary"]');
const rows = (page: Page) => page.getByRole("menuitemradio");

async function cookie(page: Page, name: string, value: string) {
  await page.context().addCookies([{ name, value, url: fakeServerAddress }]);
}

// Opens the title signed in, with `noes` the versions the server says can't play, and waits for that answer.
async function open(page: Page, address: string, noes: readonly string[] = []) {
  await seedSignIn(page, page.request);
  if (noes.length > 0) await cookie(page, "fake-cannot-play", noes.join("|"));
  const answered = page.waitForEvent("requestfinished", (request) => request.url().endsWith("/playability"));
  await page.goto(address);
  await answered;
}

async function openVersions(page: Page) {
  await openList(page, new RegExp(`^${words["heading.version"]()}`));
}

async function closeVersions(page: Page) {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
}

async function expectNoSeriousViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
}

async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 20; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  await expect(target).toBeFocused();
}

// Keeps the server's answer back until the test lets it go.
async function holdAnswer(page: Page) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(askPattern, async (route) => {
    await released;
    await route.continue();
  });
  return async () => {
    const landed = page.waitForEvent("requestfinished", (request) => request.url().endsWith("/playability"));
    release();
    await landed;
  };
}

// Long enough for an answer that has landed to be drawn, where the test expects nothing to be.
const settle = (page: Page) => page.waitForTimeout(500);

test("episode: a press on Play begun before the episode's versions are known goes ahead", async ({ page }) => {
  const plays = recordPlays(page);
  await seedSignIn(page, page.request);
  await cookie(page, "fake-cannot-play", `${episode.first}|${episode.second}`);
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route(`**/api/v1/titles/${episode.asks}`, async (route) => {
    await released;
    await route.continue();
  });
  await page.goto(episode.address);
  await primary(page).focus();
  await page.keyboard.down("Space");
  const answered = page.waitForEvent("requestfinished", (request) => request.url().endsWith("/playability"));
  release();
  await answered;
  await settle(page);
  await expect(primary(page)).not.toHaveAccessibleName(new RegExp(cannot));
  await page.keyboard.up("Space");
  await expect(page).toHaveURL(/#\/watch\//);
  await expect.poll(() => plays.length).toBe(1);
});

for (const title of [film, episode]) {
  test(`${title.kind}: where every version plays nothing changes, and the question states the device as Play does`, async ({ page }) => {
    const asks = recordAsks(page);
    const plays = recordPlays(page);
    await open(page, title.address);
    await expect(primary(page)).not.toHaveAccessibleName(/1080p|4K/);
    await openVersions(page);
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).and(page.locator("[aria-disabled='true']"))).toHaveCount(0);
    await closeVersions(page);

    await primary(page).click();
    await expect.poll(() => plays.length).toBe(1);
    expect(plays[0]?.body.versionId).toBeUndefined();
    expect(asks.map((ask) => ask.path)).toEqual([`/api/v1/titles/${title.asks}/playability`]);
    expect(asks[0]?.body.device).toEqual(plays[0]?.body.device);
  });

  test(`${title.kind}: where the first version can't play, Play takes and names the next, and its row can't be chosen`, async ({ page }) => {
    const plays = recordPlays(page);
    await open(page, title.address, [title.first]);
    await expect(primary(page)).toHaveAccessibleName(new RegExp(`, 1080p · ${title.line ?? ""}`));
    await openVersions(page);
    const unplayable = page.getByRole("menuitemradio", { name: "4K" });
    await expect(unplayable).toHaveAttribute("aria-disabled", "true");
    await expect(unplayable).toHaveAttribute("aria-checked", "false");
    await expect(unplayable).toHaveAccessibleDescription(`${words["title.cantPlayRow"]()} ${why}`);
    await expect(page.getByRole("menuitemradio", { name: "1080p" })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByRole("menuitemradio", { name: "1080p" })).toBeFocused();
    await expectNoSeriousViolations(page);

    await page.keyboard.press("ArrowUp");
    await expect(unplayable).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(unplayable).toBeFocused();
    await unplayable.click({ force: true });
    await expect(unplayable).toHaveAttribute("aria-checked", "false");
    await closeVersions(page);

    await primary(page).click();
    await expect.poll(() => plays.length).toBe(1);
    // The viewer chose no version, so the server does.
    expect(plays[0]?.body.versionId).toBeUndefined();
  });

  test(`${title.kind}: where no version plays, a pill stands in Play's place and opens the reason`, async ({ page }) => {
    await open(page, title.address, [title.first, title.second]);
    const pill = page.getByRole("button", { name: [title.name, cannot, title.line].filter(Boolean).join(", "), exact: true });
    await expect(pill).toBeVisible();
    await expect(primary(page)).toHaveCount(1);
    await expect(pill).toHaveAttribute("data-focus-key", "title/primary");

    await tabTo(page, pill);
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: title.heading });
    await expect(dialog.getByRole("heading", { name: title.heading })).toBeVisible();
    await expect(dialog).toContainText(why);
    await expect(dialog).toContainText(goesBy);
    await expect(dialog).toHaveAccessibleDescription(new RegExp(why));
    await expect.poll(() => dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    await expectNoSeriousViolations(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(pill).toBeFocused();

    await page.keyboard.press("Space");
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Tab");
    await expect(dialog).toBeHidden();
    await expect(pill).toBeFocused();

    await pill.click();
    await page.mouse.click(5, 400);
    await expect(dialog).toBeHidden();
    await expect(pill).toBeFocused();

    await openVersions(page);
    await expect(rows(page).and(page.locator("[aria-disabled='true']"))).toHaveCount(2);
    await expect(rows(page).and(page.locator("[aria-checked='true']"))).toHaveCount(0);
  });

  test(`${title.kind}: a late answer that leaves nothing to play hands Play's focus to the pill`, async ({ page }) => {
    await seedSignIn(page, page.request);
    await cookie(page, "fake-cannot-play", `${title.first}|${title.second}`);
    const answer = await holdAnswer(page);
    await page.goto(title.address);
    await primary(page).focus();
    await answer();
    await expect(primary(page)).toHaveAccessibleName(new RegExp(cannot));
    await expect(primary(page)).toBeFocused();
  });

  for (const press of ["pointer", "Space"] as const) {
    test(`${title.kind}: a press on Play under way when the answer lands goes ahead (${press})`, async ({ page }) => {
      const plays = recordPlays(page);
      await seedSignIn(page, page.request);
      await cookie(page, "fake-cannot-play", `${title.first}|${title.second}`);
      const answer = await holdAnswer(page);
      await page.goto(title.address);
      await expect(primary(page)).toBeVisible();
      if (press === "pointer") {
        await primary(page).hover();
        await page.mouse.down();
      } else {
        await primary(page).focus();
        await page.keyboard.down("Space");
      }
      await answer();
      await settle(page);
      await expect(primary(page)).not.toHaveAccessibleName(new RegExp(cannot));
      if (press === "pointer") await page.mouse.up();
      else await page.keyboard.up("Space");
      await expect(page).toHaveURL(/#\/watch\//);
      await expect.poll(() => plays.length).toBe(1);
    });
  }

  test(`${title.kind}: a press that ends off Play lets the late answer in`, async ({ page }) => {
    await seedSignIn(page, page.request);
    await cookie(page, "fake-cannot-play", `${title.first}|${title.second}`);
    const answer = await holdAnswer(page);
    await page.goto(title.address);
    await primary(page).hover();
    await page.mouse.down();
    await answer();
    await page.mouse.move(5, 400);
    await page.mouse.up();
    await expect(primary(page)).toHaveAccessibleName(new RegExp(cannot));
  });

  test(`${title.kind}: a version chosen before the answer gives way when it turns out unable to play`, async ({ page }) => {
    const plays = recordPlays(page);
    await seedSignIn(page, page.request);
    await cookie(page, "fake-cannot-play", title.second);
    const answer = await holdAnswer(page);
    await page.goto(title.address);
    await openVersions(page);
    await page.getByRole("menuitemradio", { name: "1080p" }).click();
    await answer();
    await page.getByRole("button", { name: words["action.more"](), exact: true }).click();
    await expect(page.getByRole("menuitem", { name: new RegExp(`^${words["heading.version"]()} 4K`) })).toBeVisible();
    await page.keyboard.press("Escape");
    await primary(page).click();
    await expect.poll(() => plays.length).toBe(1);
    expect(plays[0]?.body.versionId).toBeUndefined();
  });

  const unknown = [
    { what: "a refusal", status: 404, json: { service: "jellyscale", reason: "not-offered", action: "update" } },
    { what: "a malformed answer", status: 200, json: { versions: [{ id: title.first, playableHere: { playable: false } }] } },
    { what: "an empty answer", status: 200, json: { versions: [] } },
    { what: "no answer", status: 0, json: {} },
  ];
  for (const { what, status, json } of unknown) {
    test(`${title.kind}: ${what} leaves Play as it was`, async ({ page }) => {
      const plays = recordPlays(page);
      await page.route(askPattern, (route) => (status === 0 ? route.abort() : route.fulfill({ status, json })));
      await seedSignIn(page, page.request);
      const asked = page.waitForRequest((request) => request.url().endsWith("/playability"));
      await page.goto(title.address);
      await asked;
      await settle(page);
      await expect(primary(page)).not.toHaveAccessibleName(new RegExp(`${cannot}|1080p|4K`));
      await primary(page).click();
      await expect.poll(() => plays.length).toBe(1);
      expect(plays[0]?.body.versionId).toBeUndefined();
    });
  }

  test(`${title.kind}: a version the answer leaves out still counts as playable`, async ({ page }) => {
    const plays = recordPlays(page);
    await page.route(askPattern, (route) => route.fulfill({ json: { versions: [{ id: title.second, playableHere: no }] } }));
    await open(page, title.address);
    await openVersions(page);
    await expect(page.getByRole("menuitemradio", { name: "1080p" })).toHaveAttribute("aria-disabled", "true");
    await expect(page.getByRole("menuitemradio", { name: "4K" })).toHaveAttribute("aria-disabled", "false");
    await closeVersions(page);
    await primary(page).click();
    await expect.poll(() => plays.length).toBe(1);
    expect(plays[0]?.body.versionId).toBeUndefined();
  });

  test(`${title.kind}: Play still decides, and a refusal after a playable answer says it can't play`, async ({ page }) => {
    await cookie(page, "fake-play", "device-cannot-play");
    await open(page, title.address);
    await primary(page).click();
    await expect(page.getByRole("alert")).toContainText(words["reason.server.device-cannot-play.body"]());
  });

  test(`${title.kind}: in a narrow window the pill opens a sheet, and its rows are reached by arrows`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await open(page, title.address, [title.first, title.second]);
    const pill = primary(page);
    await pill.focus();
    await page.keyboard.press("Enter");
    const sheet = page.getByRole("dialog", { name: title.heading });
    await expect(sheet).toContainText(why);
    await expect(sheet).toContainText(goesBy);
    await expect(sheet).toHaveAccessibleDescription(new RegExp(why));
    await sheet.getByRole("button", { name: words["action.close"]() }).click();
    await expect(sheet).toBeHidden();
    await expect(pill).toBeFocused();

    await openVersions(page);
    await expect(rows(page).first()).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(rows(page).last()).toBeFocused();
    await expect(rows(page).last()).toHaveAccessibleDescription(`${words["title.cantPlayRow"]()} ${why}`);
  });
}

test("a started film names the version it resumes with, and shows no place where none plays", async ({ page }) => {
  await cookie(page, "fake-continue", "yes");
  await open(page, film.address, [film.first]);
  await expect(primary(page)).toHaveAccessibleName(new RegExp(`^12 Rooms, ${words["action.resume"]()}, 1080p · `));
  await cookie(page, "fake-cannot-play", `${film.first}|${film.second}`);
  await page.reload();
  await expect(primary(page)).toHaveAccessibleName(`12 Rooms, ${cannot}`);
});

test("a reason the app doesn't know names no cause, only where it may play", async ({ page }) => {
  const later = { playable: false, reason: "a-reason-from-later", action: "an-action-from-later" };
  await page.route(askPattern, (route) => route.fulfill({ json: { versions: [{ id: film.first, playableHere: later }, { id: film.second, playableHere: later }] } }));
  await open(page, film.address);
  await primary(page).click();
  const dialog = page.getByRole("dialog", { name: cannot });
  await expect(dialog.getByRole("heading", { name: cannot })).toBeVisible();
  await expect(dialog).toHaveAccessibleDescription(words["title.cantPlayElsewhere"]());
  await page.keyboard.press("Escape");
  await openVersions(page);
  await expect(page.getByRole("menuitemradio", { name: "4K" })).toHaveAccessibleDescription(words["title.cantPlayRow"]());
});

test("a late answer that moves Play to another version drops the track picked in the first", async ({ page }) => {
  const plays = recordPlays(page);
  await seedSignIn(page, page.request);
  await cookie(page, "fake-cannot-play", film.first);
  const answer = await holdAnswer(page);
  await page.goto(film.address);
  // With no answer yet, the row names no sound.
  await openList(page, words["heading.audio"]());
  await page.getByRole("menuitemradio", { name: /French/ }).click();
  await answer();
  await expect(primary(page)).toHaveAccessibleName(/1080p/);
  await primary(page).click();
  await expect.poll(() => plays.length).toBe(1);
  expect(plays[0]?.body.versionId).toBeUndefined();
  expect(plays[0]?.body.audioTrackId).toBeUndefined();
});

test("a late answer that moves Play to another version keeps Subtitles Off", async ({ page }) => {
  // The version Play moves to has signs of its own, which Play would name had Off been forgotten.
  await page.route(`**/api/v1/titles/${film.asks}`, async (route) => {
    const response = await route.fetch();
    const details = (await response.json()) as { versions: { id: string; tracks: { id: string; forced: boolean; language: string }[] }[] };
    const signs = details.versions.flatMap((version) => version.tracks ?? []).find((track) => track.forced);
    details.versions.find((version) => version.id === film.second)?.tracks.push({ ...signs, id: "rooms-1080-signs", forced: true, language: "eng" });
    await route.fulfill({ response, json: details });
  });
  const plays = recordPlays(page);
  await seedSignIn(page, page.request);
  await cookie(page, "fake-cannot-play", film.first);
  const answer = await holdAnswer(page);
  await page.goto(film.address);
  await openList(page, words["heading.subtitles"]());
  await page.getByRole("menuitemradio", { name: new RegExp(`^${words["tracks.off"]()}`) }).click();
  await answer();
  await expect(primary(page)).toHaveAccessibleName(/1080p/);
  await expectInUse(page, `${words["heading.subtitles"]()} ${words["tracks.off"]()}`);
  await primary(page).click();
  await expect.poll(() => plays.length).toBe(1);
  expect(plays[0]?.body.versionId).toBeUndefined();
  expect(plays[0]?.body.subtitleTrackId).toBeUndefined();
});

test("a sound picked in the version the page moved to goes with that version", async ({ page }) => {
  const plays = recordPlays(page);
  await open(page, film.address, [film.first]);
  await openList(page, new RegExp(`^${words["heading.audio"]()} `));
  await page.getByRole("menuitemradio", { name: /English/ }).first().click();
  await primary(page).click();
  await expect.poll(() => plays.length).toBe(1);
  expect(plays[0]?.body.versionId).toBe(film.second);
  expect(plays[0]?.body.audioTrackId).toBeDefined();
});

test("after this browser fails to play a film, its page and Play still state the same device", async ({ page }) => {
  const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
  const asks = recordAsks(page);
  const plays = recordPlays(page);
  await cookie(page, "fake-film", "broken");
  await open(page, `${fakeServerAddress}#/title/${quietCoast}`);
  await primary(page).click();
  // The player has its way back before the film has failed.
  await expect(page.getByRole("alert")).toContainText(words["reason.server.device-cannot-play.body"]());
  // Back inside the app, so that what failed here is still known.
  await page.getByRole("link", { name: words["action.backToTitle"]({ title: untrusted("The Quiet Coast") ?? "" }) }).click();
  await expect.poll(() => asks.length).toBe(2);
  expect(plays.at(-1)?.body.device).toMatchObject({ cannotPlay: [{ versionId: "7d2a4f10-5c3e-4b9a-8f61-0e2d3c4b5a69", trackId: null }] });
  expect(asks[1]?.body.device).toEqual(plays.at(-1)?.body.device);
});

test("a film's Audio and Subtitles go where nothing plays, and a show's stay for its episode cards", async ({ page }) => {
  const audio = moreRow(page, new RegExp(`^${words["heading.audio"]()}`));
  await open(page, film.address, [film.first, film.second]);
  await expect(primary(page)).toHaveAccessibleName(new RegExp(cannot));
  await moreButton(page).click();
  await expect(moreRow(page, new RegExp(`^${words["heading.version"]()}`))).toBeVisible();
  await expect(audio).toHaveCount(0);

  await cookie(page, "fake-cannot-play", `${episode.first}|${episode.second}`);
  await page.goto(episode.address);
  await expect(primary(page)).toHaveAccessibleName(new RegExp(cannot));
  await expect(page.getByRole("link", { name: /^Episode 1, .*High Water/ })).toBeVisible();
  await moreButton(page).click();
  await expect(audio).toBeVisible();
});

test("an episode with no number is named by its name, and a season change asks nothing again", async ({ page }) => {
  const asks = recordAsks(page);
  await open(page, `${fakeServerAddress}#/title/show-unnumbered`, ["loose-pilot-version"]);
  await expect(primary(page)).toHaveAccessibleName(`Loose Ends, ${cannot}, ${untrusted("Pilot")}`);
  await primary(page).click();
  await expect(page.getByRole("dialog", { name: words["title.cantPlayEpisode"]({ episode: untrusted("Pilot") ?? "" }) })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { selected: false }).first().click();
  await settle(page);
  expect(asks.map((ask) => ask.path)).toEqual(["/api/v1/titles/loose-pilot/playability"]);
});

test("an episode with neither number nor name is still named by the pill", async ({ page }) => {
  await page.route("**/api/v1/titles/show-unnumbered", async (route) => {
    const response = await route.fetch();
    const details = (await response.json()) as { seasons: { episodes: { name: string | null }[] }[] };
    for (const each of details.seasons.flatMap((season) => season.episodes)) each.name = null;
    await route.fulfill({ response, json: details });
  });
  await open(page, `${fakeServerAddress}#/title/show-unnumbered`, ["loose-pilot-version"]);
  const unnumbered = words["episode.unnumbered"]();
  await expect(primary(page)).toHaveAccessibleName(`Loose Ends, ${cannot}, ${unnumbered}`);
  await primary(page).click();
  await expect(page.getByRole("dialog", { name: words["title.cantPlayEpisode"]({ episode: unnumbered }) })).toBeVisible();
});

test("a sample title is asked about nowhere", async ({ page }) => {
  const asks = recordAsks(page);
  await page.goto(`${appAddress}#/title/glasshouse`);
  await expect(primary(page)).toBeVisible();
  await settle(page);
  expect(asks).toEqual([]);
});
