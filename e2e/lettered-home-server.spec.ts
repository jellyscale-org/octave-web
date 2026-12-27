import { expect, test, type Page } from "@playwright/test";
import { brightLowLeft, expectArtInstead, expectTitlePrinted, failArt, holdArt, letteredPicture, paintedContrast, printedTitle, serveArt } from "./lettered.ts";
import { faintWords } from "./paintedWords.ts";
import { black } from "./pictures.ts";
import { fadesEnded, wordsInFont } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { expectNoSidewaysScroll, widePicture } from "./sideways.ts";
import { seedSignIn } from "./signIn.ts";

// Home's lead over a wide picture whose own art shows the title, against the local fake of jellyscale.
test.use({ storageState: emptyBrowser });

// Windows that show the picture's full width, the second on the compact stage.
const wholeSizes = [{ width: 1440, height: 900 }, { width: 960, height: 540 }];
const printedSizes = [{ width: 844, height: 390 }, { width: 900, height: 700 }, { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 320, height: 700 }];

const heading = (page: Page) => page.locator(".lead").getByRole("heading", { level: 2 });
const play = (page: Page) => page.locator(".lead").getByRole("button", { name: /^(Play|Resume)/ });

// Where Play's foot stands in the lead, however far the page is scrolled.
async function playInLead(page: Page): Promise<number> {
  const [lead, button] = [await page.locator(".lead").boundingBox(), await play(page).boundingBox()];
  if (!lead || !button) throw new Error("the lead or its Play is not drawn");
  return button.y + button.height - lead.y;
}

// The lead with nothing to continue is the newest film.
async function openHome(page: Page) {
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    const body = await (await route.fetch()).json() as { films: Record<string, unknown>[] };
    await route.fulfill({ json: { ...body, films: body.films.map((film) => (film.name === "North 10" ? { ...film, widePicture: letteredPicture } : film)) } });
  });
  await seedSignIn(page, page.request);
  // Firefox tells of the page's load only once a picture held back has come.
  await page.goto(fakeServerAddress, { waitUntil: "domcontentloaded" });
  await expect(heading(page)).toHaveText("North 10");
  await wordsInFont(page);
}

for (const size of wholeSizes) {
  test.describe(`in a ${size.width} by ${size.height} window`, () => {
    test.use({ viewport: size });

    test("the lead prints its title until the picture comes, and Play doesn't move", async ({ page }) => {
      const art = await holdArt(page);
      await openHome(page);
      await expect(printedTitle(page)).toBeVisible();
      const waiting = await play(page).boundingBox();
      art.arrive();
      await expectArtInstead(page);
      expect(await play(page).boundingBox()).toEqual(waiting);
      await expect(heading(page)).toHaveAccessibleName("North 10");
      await expect(play(page)).toBeInViewport({ ratio: 1 });
      await expectNoSidewaysScroll(page);
    });

    test("every word reads over bright lettering behind it", async ({ page }) => {
      await serveArt(page, brightLowLeft);
      await openHome(page);
      await expectArtInstead(page);
      await fadesEnded(page);
      expect(await faintWords(page, ".lead")).toEqual([]);
    });
  });
}

for (const size of wholeSizes) {
  test(`in a ${size.width} by ${size.height} window a picture that fails leaves the lead's title printed, and its words readable`, async ({ page }) => {
    await page.setViewportSize(size);
    await failArt(page);
    await openHome(page);
    await expect(printedTitle(page)).toBeVisible();
    await expect(printedTitle(page)).toHaveText("North 10");
    await fadesEnded(page);
    expect(await paintedContrast(printedTitle(page))).toBeGreaterThanOrEqual(4.5);
    expect(await paintedContrast(page.locator(".lead .title-card__facts"))).toBeGreaterThanOrEqual(4.5);
  });
}

for (const size of printedSizes) {
  test(`in a ${size.width} by ${size.height} window the lead prints its title, as over any picture, and nothing moves as it comes`, async ({ page }) => {
    await page.setViewportSize(size);
    const art = await holdArt(page, brightLowLeft);
    await openHome(page);
    const waiting = [await heading(page).boundingBox(), await play(page).boundingBox()];
    art.arrive();
    await expectTitlePrinted(page, heading(page));
    expect([await heading(page).boundingBox(), await play(page).boundingBox()]).toEqual(waiting);
    await expect(play(page)).toBeInViewport({ ratio: 1 });
    await expectNoSidewaysScroll(page);
    await fadesEnded(page);
    expect(await faintWords(page, ".lead")).toEqual([]);
  });
}

// Continue watching fails at first, so the newest film leads; Try again gives a title to continue, which takes its place.
for (const next of [{ kind: "without lettering", picture: widePicture, printed: 0 }, { kind: "with its own lettering", picture: letteredPicture, printed: 1 }]) {
  test(`a lead that changes to a title ${next.kind} leaves nothing of the title before it, and Play stays`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
    await serveArt(page, black);
    let fails = true;
    await page.route((address) => address.pathname === "/api/v1/continue-watching", async (route) => {
      if (fails) return route.fulfill({ status: 500, body: "" });
      const answer = await (await route.fetch()).text();
      return route.fulfill({ contentType: "application/json", body: answer.replaceAll('"widePicture":null', `"widePicture":${JSON.stringify(next.picture)}`) });
    });
    await openHome(page);
    await expectArtInstead(page);
    const before = await playInLead(page);
    fails = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(play(page)).toHaveAccessibleName(/^Resume/);
    await expect(heading(page)).not.toHaveText("North 10");
    await expect(printedTitle(page)).toHaveCount(next.printed);
    await expect(page.locator(".lead").getByText("North 10")).toHaveCount(0);
    if (next.printed > 0) await expectArtInstead(page);
    expect(await playInLead(page)).toBeCloseTo(before, 0);
  });
}
