import { createHash } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// The title page of a phone, against the local fake of jellyscale: a film with a long description and two genres, and
// a wide picture, which the fake's titles do not have unless a test adds one.
test.use({ storageState: emptyBrowser, hasTouch: true });

const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const servedWide = `/api/stream/v1/pictures/film-1/poster/${createHash("sha256").update("birch").digest("base64url")}`;
const longDescription = [
  "A keeper returns to a coast lashed by storms, where the lamp has been dark for a year and the village will not say why.",
  "She finds the logbook torn, the boats pulled high up the shingle, and a light in the old signal house that no one lit.",
  "As the weather closes in she learns what the village traded for its calm, and what it will cost her to leave.",
].join(" ");
const sizes = [{ width: 390, height: 730 }, { width: 412, height: 780 }];

// Where the bar and the name are once the page has drawn the scroll: the picture is the wide one or the poster.
function readBar(page: Page) {
  return page.evaluate(() => new Promise<{ solid: boolean; edge: number; nameTop: number; nameBottom: number; picture: number }>((settled) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const bar = document.querySelector(".title-bar");
      const name = document.querySelector(".title-card__name")?.getBoundingClientRect();
      settled({
        solid: bar?.hasAttribute("data-shown") ?? false,
        edge: bar?.getBoundingClientRect().bottom ?? Number.NaN,
        nameTop: name?.top ?? Number.NaN,
        nameBottom: name?.bottom ?? Number.NaN,
        picture: document.querySelector(".title-card__art, .title-card__poster")?.getBoundingClientRect().bottom ?? Number.NaN,
      });
    }));
  }));
}

async function openCoast(page: Page) {
  await page.route(`**/api/v1/titles/${quietCoast}`, async (route) => {
    const body = await (await route.fetch()).json();
    await route.fulfill({ status: 200, json: { ...body, description: longDescription, widePicture: { link: servedWide, width: 1280, height: 720, lettering: false } } });
  });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${quietCoast}`);
  await screenReady(page, "The Quiet Coast");
  const picture = page.locator(".title-card__picture");
  await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
}

// Whole in the window, and the control at its middle is what a finger would meet there, not the tab bar over it.
async function expectUncovered(page: Page, name: string | RegExp) {
  const control = page.getByRole("button", { name });
  await expect(control).toBeInViewport({ ratio: 1 });
  const box = await control.boundingBox();
  if (!box) throw new Error("the control is not drawn");
  const touches = await control.evaluate((element, point) => element.contains(document.elementFromPoint(point.x, point.y)), { x: box.x + box.width / 2, y: box.y + box.height / 2 });
  expect(touches).toBe(true);
}

for (const size of sizes) {
  test.describe(`on a ${size.width} by ${size.height} phone`, () => {
    test.use({ viewport: size });

    test("the hero is the title, one meta line, a two-line description, then Play and the choices, with no chips", async ({ page }) => {
      await openCoast(page);
      const title = page.getByRole("heading", { level: 1, name: "The Quiet Coast" });
      const meta = page.getByText(/^⁨Drama⁩, ⁨Mystery⁩ · 1961$/);
      const description = page.locator(".title-card__description");
      const play = page.getByRole("button", { name: /^The Quiet Coast, Play/ });
      const audio = page.getByRole("button", { name: /^Audio / });
      await expect(meta).toBeVisible();
      // The meta line leaves the running time out, so Play carries it with when the film would end.
      await expect(play).toHaveAccessibleName(/^The Quiet Coast, Play, 1 hour, 35 minutes, ends at \d/);
      await expect(page.getByText(/^1 h 35 min, ends at \d/)).toBeVisible();

      const tops = await Promise.all([title, meta, description, play, audio].map(async (part) => (await part.boundingBox())?.y ?? Number.NaN));
      expect(tops).toEqual([...tops].sort((first, second) => first - second));
      expect(new Set(tops).size).toBe(tops.length);

      // No chips and no rating pill: the genres are in the meta line, and the score waits below with the details.
      await expect(page.getByRole("list", { name: "Genres" })).toHaveCount(0);
      await expect(page.getByText("TMDB rating 7.8 out of 10", { exact: true })).toHaveCount(0);

      // Two lines of the description, cut, not its whole.
      const lines = await description.evaluate((element) => {
        const style = getComputedStyle(element);
        return { shown: Math.round(element.clientHeight / Number.parseFloat(style.lineHeight)), cut: element.scrollHeight > element.clientHeight + 1 };
      });
      expect(lines).toEqual({ shown: 2, cut: true });
    });

    test("at the top, Play and both choices are whole and clear of the tab bar", async ({ page }) => {
      await openCoast(page);
      await expectUncovered(page, /^The Quiet Coast, Play/);
      await expectUncovered(page, /^Audio /);
      await expectUncovered(page, /^Subtitles /);
      const bar = await page.locator(".header__nav").boundingBox();
      const last = await page.getByRole("button", { name: /^Subtitles / }).boundingBox();
      if (!bar || !last) throw new Error("the tab bar or the choice is not drawn");
      // The stack's last row stands 20 px above the bar, which is where the first screen's foot leaves it.
      expect(Math.abs(bar.y - (last.y + last.height) - 20)).toBeLessThanOrEqual(2);
    });

    test("Back stands alone until the title's name has scrolled under the bar, and the bar never cuts through the name", async ({ page }) => {
      await openCoast(page);
      const back = page.getByRole("link", { name: "Back to Films", exact: true });
      await expect(back).toBeVisible();
      await expect(page.locator(".title-bar")).toBeHidden();

      let everSolid = false;
      for (let at = 0; at <= 700; at += 20) {
        await page.evaluate((top) => window.scrollTo(0, top), at);
        const now = await readBar(page);
        // Never in the middle of the name: it is wholly below the bar's edge or wholly under it.
        if (now.solid) expect(now.nameTop >= now.edge || now.nameBottom <= now.edge, `at ${at}`).toBe(true);
        // Until the name has gone under, with the picture still there, Back is alone.
        if (now.nameBottom > now.edge && now.picture > now.edge) expect(now.solid, `at ${at}`).toBe(false);
        // Once it has, the bar is there, and stays.
        if (now.nameBottom <= now.edge) expect(now.solid, `at ${at}`).toBe(true);
        if (everSolid) expect(now.solid, `at ${at}`).toBe(true);
        everSolid ||= now.solid;
      }
      expect(everSolid).toBe(true);
      await expect(page.locator(".title-bar")).toHaveText("The Quiet Coast");
      await expect(back).toBeVisible();

      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(page.locator(".title-bar")).toBeHidden();
    });

    test("below the fold come the whole description, then Cast & Crew, then Details with the score", async ({ page }) => {
      await openCoast(page);
      const whole = page.locator(".title-facts__description");
      await whole.scrollIntoViewIfNeeded();
      await expect(whole).toHaveText(`\u2068${longDescription.replaceAll(/\s+/g, " ")}\u2069`);
      const lines = await whole.evaluate((element) => Math.round(element.clientHeight / Number.parseFloat(getComputedStyle(element).lineHeight)));
      expect(lines).toBeGreaterThan(2);
      expect(await whole.evaluate((element) => element.scrollHeight <= element.clientHeight + 1)).toBe(true);

      // It starts a plain gap under the choices, with no empty band between.
      const gap = await whole.evaluate((element) => element.getBoundingClientRect().top - (document.querySelector(".card-choices")?.getBoundingClientRect().bottom ?? Number.NaN));
      expect(Math.abs(gap - 32)).toBeLessThanOrEqual(4);

      const heading = page.getByRole("heading", { name: "Cast & Crew" });
      const details = page.getByRole("region", { name: "Details" });
      const [wholeBox, castBox, detailsBox] = await Promise.all([whole.boundingBox(), heading.boundingBox(), details.boundingBox()]);
      expect(wholeBox?.y).toBeLessThan(castBox?.y ?? Number.NaN);
      expect(castBox?.y).toBeLessThan(detailsBox?.y ?? Number.NaN);
      // The same plain gap lies between the whole description and Cast & Crew as between the other parts.
      const toCast = (castBox?.y ?? Number.NaN) - ((wholeBox?.y ?? Number.NaN) + (wholeBox?.height ?? Number.NaN));
      expect(Math.abs(toCast - 32)).toBeLessThanOrEqual(4);
      await expect(details.getByRole("term")).toHaveText(["Directed by", "Studio", "TMDB rating"]);
      await expect(details.getByRole("definition").last()).toHaveText("7.8 / 10");
    });
  });
}

test.describe("on a phone", () => {
  test.use({ viewport: sizes[0] });

  test("a show's one line gives its year and seasons, with no kind word", async ({ page }) => {
    await seedSignIn(page, page.request);
    await page.goto(`${fakeServerAddress}#/title/show-atlas`);
    await screenReady(page, "Atlas");
    await expect(page.getByText("2019 · 6 seasons", { exact: true })).toBeVisible();
    await expect(page.getByText(/^Show · /)).toHaveCount(0);
  });
});

// Titles whose picture is a poster, or that have no description, end their picture early: the bar must still wait for the
// name, and on a page too short to scroll the name under it, Back stays alone.
const harbour = { id: "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11", name: "The Harbour" };
const plainCoast = { id: quietCoast, name: "The Quiet Coast" };
for (const size of [{ width: 412, height: 780 }, { width: 390, height: 844 }]) {
  for (const title of [harbour, plainCoast]) {
    test(`on ${size.width}x${size.height}, ${title.name} with only its poster or no description: the bar never cuts through the name`, async ({ page }) => {
      await page.setViewportSize(size);
      await seedSignIn(page, page.request);
      await page.goto(`${fakeServerAddress}#/title/${title.id}`);
      await screenReady(page, title.name);
      let everSolid = false;
      for (let at = 0; at <= 900; at += 10) {
        await page.evaluate((top) => window.scrollTo(0, top), at);
        const now = await readBar(page);
        if (now.solid) expect(now.nameTop >= now.edge || now.nameBottom <= now.edge, `at ${at}`).toBe(true);
        if (now.nameBottom <= now.edge) expect(now.solid, `at ${at}`).toBe(true);
        if (everSolid) expect(now.solid, `at ${at}`).toBe(true);
        everSolid ||= now.solid;
      }
    });
  }
}

test.describe("on a window that crosses 600 px", () => {
  test("the title stays the same heading, with the viewer's focus, as the window narrows and widens", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openCoast(page);
    const title = page.getByRole("heading", { level: 1, name: "The Quiet Coast" });
    await title.focus();

    await page.setViewportSize({ width: 390, height: 730 });
    await expect(page.getByText(/^⁨Drama⁩, ⁨Mystery⁩ · 1961$/)).toBeVisible();
    await expect(title).toBeFocused();

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(page.getByText("Film · 1961 · 1 h 35 min", { exact: true })).toBeVisible();
    await expect(title).toBeFocused();
  });
});

test.describe("on a phone opening a film from the list", () => {
  test.use({ viewport: sizes[0] });

  test("the page that waited for the film's details keeps Play and the choices clear of the tab bar once they arrive", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/v1/titles/*", async (route) => {
      await held;
      const body = await (await route.fetch()).json();
      await route.fulfill({ status: 200, json: { ...body, description: longDescription } });
    });
    await seedSignIn(page, page.request);
    await page.goto(`${fakeServerAddress}#/films`);
    await page.getByRole("link", { name: /^Amber 1, / }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    release();
    await screenReady(page, "Amber 1");
    await expect(page.locator(".title-card__description")).toBeVisible();

    await expectUncovered(page, /^Amber 1, Play/);
    const bar = await page.locator(".header__nav").boundingBox();
    const last = await page.locator(".card-choices").boundingBox();
    if (!bar || !last) throw new Error("the tab bar or the choice is not drawn");
    expect(Math.abs(bar.y - (last.y + last.height) - 20)).toBeLessThanOrEqual(2);
  });
});

test.describe("on a short phone window", () => {
  test.use({ viewport: { width: 390, height: 540 } });

  test("the description gives way, so Play and both choices stay clear of the tab bar", async ({ page }) => {
    await openCoast(page);
    await expect(page.locator(".title-card__description")).toBeHidden();
    await expectUncovered(page, /^The Quiet Coast, Play/);
    await expectUncovered(page, /^Audio /);
    await expectUncovered(page, /^Subtitles /);
  });
});
