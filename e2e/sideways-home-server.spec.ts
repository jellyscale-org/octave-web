import { expect, test, type Page } from "@playwright/test";
import { wordsInFont } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { doubleText, expectNoSidewaysScroll, expectOnFirstScreen, expectPosterWhole, footOf, lineCount, sidewaysPhones, twoLineName, widePicture, wordsBelowBar } from "./sideways.ts";
import { seedSignIn } from "./signIn.ts";

// Home on a phone held sideways, against the local fake of jellyscale: at least 600 px wide and under 500 px tall, the
// lead's title starts below the top bar, and its Play or Resume is on the first screen.
test.use({ storageState: emptyBrowser });

// The lead with nothing to continue is the newest film, here under another name.
async function openNewest(page: Page, name: string) {
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    const body = await (await route.fetch()).json() as { films: Record<string, unknown>[] };
    const films = body.films.map((film) => (film.name === "North 10" ? { ...film, name } : film));
    await route.fulfill({ status: 200, json: { ...body, films } });
  });
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
  await expect(title(page)).toHaveText(name);
  await wordsInFont(page);
}

function title(page: Page) {
  return page.locator(".lead").getByRole("heading", { level: 2 });
}

function play(page: Page) {
  return page.locator(".lead").getByRole("button", { name: /^(Play|Resume)/ });
}

for (const size of sidewaysPhones) {
  test.describe(`in a ${size.width} by ${size.height} window`, () => {
    test.use({ viewport: size });

    for (const [lines, name] of [[1, "North Star"], [2, twoLineName]] as const) {
      test(`the newest title, on ${lines === 1 ? "one line" : "two lines"}, and its Play are whole on the first screen`, async ({ page }) => {
        await openNewest(page, name);
        expect(await lineCount(title(page))).toBe(lines);
        await expectOnFirstScreen(page, title(page), play(page));
      });
    }

    test("a title to continue, on one line beside its poster, and its Resume are whole on the first screen", async ({ page }) => {
      await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
      await seedSignIn(page, page.request);
      await page.goto(fakeServerAddress);
      await expect(play(page)).toHaveAccessibleName(/^Resume/);
      await wordsInFont(page);
      await expectOnFirstScreen(page, title(page), play(page));
      await expectPosterWhole(page);
      expect(await footOf(page.locator(".title-card__poster .picture"))).toBeCloseTo(await footOf(play(page)), 0);
    });

    test("the next row stands in the same place beside a poster as under a wide picture", async ({ page }) => {
      await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
      await seedSignIn(page, page.request);
      await page.goto(fakeServerAddress);
      const row = page.getByRole("heading", { name: "Continue watching" });
      await expect(page.locator(".title-card__poster")).toBeVisible();
      await wordsInFont(page);
      await expect(row).toBeInViewport({ ratio: 1 });
      const besidePoster = await footOf(row);
      await page.route((address) => address.pathname === "/api/v1/continue-watching", async (route) => {
        const answer = await (await route.fetch()).text();
        await route.fulfill({ status: 200, contentType: "application/json", body: answer.replaceAll('"widePicture":null', `"widePicture":${JSON.stringify(widePicture)}`) });
      });
      await page.reload();
      await expect(page.locator(".title-card__art")).toBeVisible();
      await wordsInFont(page);
      expect(await footOf(row)).toBeCloseTo(besidePoster, 0);
    });

    test("a title to continue, on two lines beside its poster, and its Resume are whole on the first screen", async ({ page }) => {
      await page.context().addCookies([{ name: "fake-continue", value: "yes", url: fakeServerAddress }]);
      await page.route((address) => address.pathname === "/api/v1/continue-watching", async (route) => {
        const body = await (await route.fetch()).json() as { entries: { show: Record<string, unknown> }[] };
        const [first, ...rest] = body.entries;
        await route.fulfill({ status: 200, json: { ...body, entries: [{ ...first, show: { ...first?.show, name: twoLineName } }, ...rest] } });
      });
      await seedSignIn(page, page.request);
      await page.goto(fakeServerAddress);
      await expect(title(page)).toHaveText(twoLineName);
      await expect(play(page)).toHaveAccessibleName(/^Resume/);
      await wordsInFont(page);
      expect(await lineCount(title(page))).toBe(2);
      await expectOnFirstScreen(page, title(page), play(page));
      await expectPosterWhole(page);
    });

    test("a very long title, and twice the text size, start below the bar and keep to the window's width", async ({ page }) => {
      await openNewest(page, `${twoLineName}, and What the Keeper Found There When the Sea at Last Went Quiet and the Lamps Were Lit Again`);
      expect(await wordsBelowBar(page)).toBeGreaterThanOrEqual(8);
      await expectNoSidewaysScroll(page);
      await doubleText(page);
      expect(await wordsBelowBar(page)).toBeGreaterThanOrEqual(8);
      await expectNoSidewaysScroll(page);
    });
  });
}
