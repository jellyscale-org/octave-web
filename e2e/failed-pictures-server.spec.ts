import { expect, test, type Locator, type Page } from "@playwright/test";
import { ambientBin, nameBin } from "../src/data/ambientHue.ts";
import { faintWords } from "./paintedWords.ts";
import { png } from "./pictures.ts";
import { fadesEnded, screenReady, wordsInFont } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { changeTitle, widePicture } from "./sideways.ts";
import { seedSignIn } from "./signIn.ts";

// Pictures the server lists and can't send, against the local fake of jellyscale: each counts as one the title doesn't
// have until it comes.
test.use({ storageState: emptyBrowser });

// A test can end while the page still asks for a picture.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const rooms = "film-rooms";
const poster = { link: "/api/stream/v1/pictures/film-rooms/poster/invented", body: png(600, 900, () => [150, 60, 40]) };
const wide = { link: widePicture.link, body: png(1280, 720, () => [40, 70, 150]) };
const desktop = { width: 1440, height: 900 };

type Answer = "held" | "busy" | "sent";

// Answers one picture as the test says, each time it is asked for; what was held is answered once that changes.
async function answerPicture(page: Page, { link, body }: typeof poster, first: Answer) {
  let answer = first;
  const waiting: (() => void)[] = [];
  await page.route((address) => address.pathname === link, async (route) => {
    while (answer === "held") await new Promise<void>((resolve) => waiting.push(resolve));
    if (answer === "sent") return route.fulfill({ body, contentType: "image/png" });
    return route.fulfill({ status: 429, json: { service: "jellyscale", reason: "too-busy", action: "retry" } });
  });
  return (next: Answer) => {
    answer = next;
    for (const ask of waiting.splice(0)) ask();
  };
}

async function expectDrawn(picture: Locator) {
  await expect(picture).toBeVisible();
  await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
}

const places = (parts: Locator[]) => Promise.all(parts.map((part) => part.boundingBox()));

async function changeFilms(page: Page, name: string, changes: Record<string, unknown>) {
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    const body = await (await route.fetch()).json() as { films: Record<string, unknown>[] };
    await route.fulfill({ json: { ...body, films: body.films.map((film) => (film.name === name ? { ...film, ...changes } : film)) } });
  });
}

test("a poster with no answer shows its title's card after 10 seconds, never before, and the picture still takes its place", async ({ page }) => {
  const start = new Date("2026-06-01T20:00:00");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  const answer = await answerPicture(page, poster, "held");
  await changeFilms(page, "12 Rooms", { poster: poster.link });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/films`, { waitUntil: "domcontentloaded" });
  const card = page.getByRole("link", { name: "12 Rooms, 2004", exact: true });
  await card.scrollIntoViewIfNeeded();
  // Seen by the browser as on screen, so the app's own watch, set earlier, has been told as well.
  await card.locator("img").evaluate((image) => new Promise<void>((resolve) => {
    new IntersectionObserver(([entry]) => entry?.isIntersecting && resolve()).observe(image);
  }));
  await page.clock.runFor(9_999);
  await expect(card.locator(".type-card__title")).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(card.locator(".type-card__title")).toBeVisible();

  answer("sent");
  await expectDrawn(card.locator("img"));
  await expect(card.locator(".type-card__title")).toBeHidden();
});

test("a Continue watching card whose wide picture fails names the title above its place line, until the picture comes", async ({ page }) => {
  const answer = await answerPicture(page, wide, "busy");
  await page.route((address) => address.pathname === "/api/v1/continue-watching", async (route) => {
    const body = await (await route.fetch()).json() as { entries: { film?: Record<string, unknown> }[] };
    for (const { film } of body.entries) if (film?.name === "The Quiet Coast") film.widePicture = widePicture;
    await route.fulfill({ json: body });
  });
  await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
  const card = page.getByRole("region", { name: "Continue watching" }).getByRole("link", { name: /^Resume The Quiet Coast/ });
  await card.scrollIntoViewIfNeeded();
  const title = card.locator(".type-card__title");
  await expect(title).toBeVisible();
  // What a screen reader hears goes by the pictures the server lists, whatever loads.
  await expect(card).toHaveAccessibleName("Resume The Quiet Coast 1961, 1 h 2 min left");
  const [words, line] = await places([title, card.getByRole("progressbar")]);
  expect((words?.y ?? 0) + (words?.height ?? 0)).toBeLessThan(line?.y ?? 0);

  answer("sent");
  await expectDrawn(card.locator("img"));
  await expect(title).toBeHidden();
});

const stage = (page: Page) => page.locator(".title-card");
const wideImage = (page: Page) => page.locator(".title-card__picture");
const posterImage = (page: Page) => page.locator(".title-card__poster img");
const play = (page: Page) => page.locator(".title-card .play-button");

async function openRooms(page: Page, name = "12 Rooms") {
  await changeTitle(page, rooms, { name, poster: poster.link, widePicture });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${rooms}`, { waitUntil: "domcontentloaded" });
  await screenReady(page, name);
  await wordsInFont(page);
}

// The third is a phone held sideways, the last a title too long to leave the poster its whole place.
for (const { width, height, name } of [
  { ...desktop, name: "12 Rooms" },
  { width: 390, height: 844, name: "12 Rooms" },
  { width: 844, height: 390, name: "12 Rooms" },
  { ...desktop, name: "The Lighthouse at the End of Every Long and Bitter Northern Winter" },
]) {
  test(`at ${width} by ${height}, behind "${name}" a wide picture that fails gives way to the poster and comes back, every word stays readable, and no word, button or focus moves`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const answerWide = await answerPicture(page, wide, "held");
    await answerPicture(page, { ...poster, body: png(600, 900, () => [255, 255, 255]) }, "sent");
    await openRooms(page, name);
    await play(page).focus();
    const parts = [page.getByRole("heading", { level: 1 }), play(page), stage(page)];
    const before = await places(parts);
    await expect(posterImage(page)).toHaveCount(0);

    answerWide("busy");
    await expectDrawn(posterImage(page));
    expect(await places(parts)).toEqual(before);
    await expect(play(page)).toBeFocused();
    // The words keep their places, so a long title runs over the poster, here as bright as one can be.
    expect(await faintWords(page, ".title-card")).toEqual([]);

    answerWide("sent");
    await expect(posterImage(page)).toBeHidden();
    await expectDrawn(wideImage(page));
    await fadesEnded(page);
    expect(await places(parts)).toEqual(before);
    await expect(play(page)).toBeFocused();
  });
}

test("with every picture failing, a title's page is its own color alone, with no shade, and takes the poster's color once that comes", async ({ page }) => {
  await page.setViewportSize(desktop);
  await answerPicture(page, wide, "busy");
  const answerPoster = await answerPicture(page, poster, "held");
  const color = () => page.evaluate(() => document.documentElement.dataset.titleColor);
  await openRooms(page);
  await expect(page.locator(".title-card__poster")).toBeVisible();
  expect(await color()).toBeUndefined();

  answerPoster("busy");
  await expect.poll(color).toMatch(/^\d+$/);
  const named = await color();
  await expect(page.locator(".title-card__scrim")).toBeHidden();
  await expect(stage(page).locator("[data-words]")).toHaveCount(0);

  answerPoster("sent");
  await expectDrawn(posterImage(page));
  await expect.poll(color).not.toBe(named);
});

// Every color the page has had since it opened, neutral left out.
async function watchColors(page: Page) {
  await page.addInitScript(() => {
    const seen: string[] = [];
    Object.assign(window, { colorsSeen: seen });
    new MutationObserver(() => {
      const color = document.documentElement.dataset.titleColor;
      if (color !== undefined && color !== seen.at(-1)) seen.push(color);
    }).observe(document, { subtree: true, attributeFilter: ["data-title-color"] });
  });
  return () => page.evaluate(() => (window as unknown as { colorsSeen: string[] }).colorsSeen);
}

const posterColor = String(ambientBin(Array.from({ length: 24 * 36 }, () => [150, 60, 40, 255]).flat()));
const nameColor = String(nameBin("12 Rooms"));

for (const { answer, source, color } of [
  { answer: "sent", source: "its poster", color: posterColor },
  { answer: "busy", source: "its name where the poster fails", color: nameColor },
] as const) {
  test(`opened by its address, a title's page showing its wide picture takes its color once, from ${source}`, async ({ page }) => {
    await page.setViewportSize(desktop);
    const colors = await watchColors(page);
    const answerPoster = await answerPicture(page, poster, "held");
    await answerPicture(page, wide, "sent");
    await openRooms(page);
    await expectDrawn(wideImage(page));
    expect(await colors()).toEqual([]);

    answerPoster(answer);
    await expect.poll(colors).toEqual([color]);
    await fadesEnded(page);
    expect(await colors()).toEqual([color]);
    await expect(posterImage(page)).toHaveCount(0);
  });
}

test("a title's page whose poster, behind its wide picture, gives no answer takes its name's color after 10 seconds, never before", async ({ page }) => {
  const start = new Date("2026-06-01T20:00:00");
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  const colors = await watchColors(page);
  await answerPicture(page, poster, "held");
  await answerPicture(page, wide, "sent");
  const asked = page.waitForRequest((request) => new URL(request.url()).pathname === poster.link);
  await changeTitle(page, rooms, { poster: poster.link, widePicture });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${rooms}`, { waitUntil: "domcontentloaded" });
  await asked;
  await page.clock.runFor(9_999);
  expect(await colors()).toEqual([]);
  await page.clock.runFor(1);
  await expect.poll(colors).toEqual([nameColor]);
});

// Each window draws Home's lead its own way: the wide stage, and the picture above the words.
for (const size of [desktop, { width: 390, height: 844 }, { width: 768, height: 1024 }]) {
  test(`at ${size.width} by ${size.height}, Home's lead shows its poster while its wide picture fails, and nothing moves`, async ({ page }) => {
    await page.setViewportSize(size);
    const answerWide = await answerPicture(page, wide, "held");
    await answerPicture(page, poster, "sent");
    await changeFilms(page, "North 10", { poster: poster.link, widePicture });
    await seedSignIn(page, page.request);
    await page.goto(fakeServerAddress, { waitUntil: "domcontentloaded" });
    const lead = page.getByRole("region", { name: "North 10" });
    await expect(lead.getByRole("heading", { level: 2 })).toBeVisible();
    await wordsInFont(page);
    const parts = [lead.getByRole("heading", { level: 2 }), lead.locator(".play-button"), lead];
    const before = await places(parts);
    const drawn = (link: string) => lead.locator(`img[src$="${link}"]`);

    answerWide("busy");
    await expectDrawn(drawn(poster.link));
    expect(await places(parts)).toEqual(before);

    answerWide("sent");
    await expect(drawn(poster.link)).toBeHidden();
    await expectDrawn(drawn(wide.link));
    expect(await places(parts)).toEqual(before);
  });
}
