import { expect, test, type Page } from "@playwright/test";
import { serveArt } from "./lettered.ts";
import { brightBelow, faintRings, faintWords } from "./paintedWords.ts";
import { png, white } from "./pictures.ts";
import { fadesEnded, wordsInFont } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { widePicture } from "./sideways.ts";
import { seedSignIn } from "./signIn.ts";

// Home's lead in a window under 600 px wide: its words read over any picture, darkened no more than they need.
test.use({ storageState: emptyBrowser, viewport: { width: 390, height: 844 } });

const strongest = 0.94;
const dark = png(1280, 720, (column, row) => [20 + (column % 30), 24, 30 + (row % 20)]);
// White at the leading edge of the part this window shows, where the words stand, falling to black across it.
const mixed = png(1280, 720, (column) => {
  const tone = Math.min(255, Math.max(0, Math.round(255 - (column - 535) / 1.8)));
  return [tone, tone, tone];
});

const ground = (page: Page) => page.locator(".stacked__ground");
// 0 with no such layer: then nothing is laid over the picture either.
const groundStrength = (page: Page) => page.evaluate(() => {
  const layer = document.querySelector(".stacked__ground");
  return layer ? Number(getComputedStyle(layer).opacity) : 0;
});

async function openHome(page: Page, picture: Buffer, art: Record<string, unknown> = { widePicture }) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await serveArt(page, picture);
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    const body = await (await route.fetch()).json() as { films: Record<string, unknown>[] };
    await route.fulfill({ json: { ...body, films: body.films.map((film) => (film.name === "North 10" ? { ...film, ...art } : film)) } });
  });
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
  await expect(page.locator(".lead").getByRole("heading", { name: "North 10" })).toBeVisible();
  await expect(page.locator(".lead img")).toHaveJSProperty("complete", true);
  await wordsInFont(page);
}

async function expectReadable(page: Page) {
  await fadesEnded(page);
  expect(await faintWords(page, ".lead")).toEqual([]);
  expect(await faintRings(page, ".lead")).toEqual([]);
}

const poster = { widePicture: null, poster: widePicture.link };
const pictures = [
  { kind: "a mixed picture", picture: mixed },
  { kind: "a white picture", picture: white },
  { kind: "a picture bright only at its foot", picture: brightBelow(420) },
  { kind: "a white poster", picture: png(600, 900, () => [255, 255, 255]), art: poster },
];

for (const { kind, picture, art } of pictures) {
  test(`over ${kind} the lead's words read, with less than the full ground behind them`, async ({ page }) => {
    await openHome(page, picture, art);
    // Checking hides the words for a moment, so the app takes its own reading first.
    await expect.poll(() => groundStrength(page)).toBeLessThan(strongest);
    await expectReadable(page);
  });
}

const readAlready = [
  { kind: "a dark picture", picture: dark },
  { kind: "a gray picture its words already read over", picture: png(1280, 720, () => [110, 110, 110]) },
];

for (const { kind, picture } of readAlready) {
  test(`${kind} stays as it is: nothing is laid over it`, async ({ page }) => {
    await openHome(page, picture);
    await expect.poll(() => groundStrength(page)).toBe(0);
    await fadesEnded(page);
    const drawn = await page.locator(".lead").screenshot();
    await ground(page).evaluate((layer) => layer.remove());
    expect(await page.locator(".lead").screenshot()).toEqual(drawn);
    await expectReadable(page);
  });
}

test("over a picture that can't be read the lead's words stand on the full ground", async ({ page }) => {
  await page.addInitScript(() => {
    const make = window.createImageBitmap.bind(window);
    window.createImageBitmap = (source: ImageBitmapSource) => {
      if (!(source instanceof HTMLImageElement)) return make(source);
      document.documentElement.dataset.refused = "yes";
      return Promise.reject(new DOMException("The picture could not be decoded.", "InvalidStateError"));
    };
  });
  await openHome(page, white);
  await expect(page.locator("html")).toHaveAttribute("data-refused", "yes");
  expect(await groundStrength(page)).toBe(strongest);
  await expectReadable(page);
});
