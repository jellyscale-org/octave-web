import { expect, test, type Page } from "@playwright/test";
import { serveArt } from "./lettered.ts";
import { brightBelow, faintRings, faintWords } from "./paintedWords.ts";
import { black, png, white } from "./pictures.ts";
import { fadesEnded, wordsInFont } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { widePicture } from "./sideways.ts";
import { seedSignIn } from "./signIn.ts";

// Home's lead over a wide picture: the scrim is only as strong as the pixels under what a viewer sees there need.
test.use({ storageState: emptyBrowser, viewport: { width: 1440, height: 900 } });

const weakest = 0.4;
const strongest = 0.94;
// Bright on the leading side, where the words stand, falling to black across the picture.
const mixed = png(1280, 720, (column) => {
  const tone = Math.max(0, Math.round(200 - column / 4));
  return [tone, tone, tone];
});

const scrimStrength = (page: Page) => page.locator(".title-card__scrim").evaluate((scrim) => Number(getComputedStyle(scrim).opacity));
const dots = (page: Page) => page.locator(".lead").getByRole("button", { name: "More for North 10" });
const label = (page: Page) => dots(page).getByText("More", { exact: true });

async function openHome(page: Page, picture: Buffer) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await serveArt(page, picture);
  await page.route((address) => address.pathname === "/api/v1/films", async (route) => {
    const body = await (await route.fetch()).json() as { films: Record<string, unknown>[] };
    await route.fulfill({ json: { ...body, films: body.films.map((film) => (film.name === "North 10" ? { ...film, widePicture } : film)) } });
  });
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
  await expect(page.locator(".lead").getByRole("heading", { name: "North 10" })).toBeVisible();
  await wordsInFont(page);
}

async function expectReadable(page: Page) {
  await fadesEnded(page);
  expect(await faintRings(page, ".lead")).toEqual([]);
  expect(await faintWords(page, ".lead")).toEqual([]);
}

test("over a black picture the lead's scrim rests at its floor, and all on it reads", async ({ page }) => {
  await openHome(page, black);
  await expect.poll(() => scrimStrength(page)).toBe(weakest);
  await expectReadable(page);
});

for (const { kind, picture } of [{ kind: "mixed", picture: mixed }, { kind: "white", picture: white }, { kind: "bright only at its foot", picture: brightBelow(580) }]) {
  test(`over a picture ${kind} the lead's words, icons and focus rings read, short of the strongest scrim`, async ({ page }) => {
    await openHome(page, picture);
    await expect.poll(() => scrimStrength(page)).toBeLessThan(strongest);
    expect(await scrimStrength(page)).toBeGreaterThan(weakest);
    await expectReadable(page);
  });
}

test("the label of the lead's dots reads while it shows, and the scrim stays as it was, on a resize and on coming back", async ({ page }) => {
  await openHome(page, white);
  await expect.poll(() => scrimStrength(page)).toBeLessThan(strongest);
  const before = await scrimStrength(page);
  await page.locator(".lead").getByRole("button", { name: /^Play/ }).focus();
  await page.keyboard.press("Tab");
  await expect(dots(page)).toBeFocused();
  await expect(label(page)).toBeVisible();
  await fadesEnded(page);
  expect(await faintWords(page, ".lead")).toEqual([]);

  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Details" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "North 10" })).toBeVisible();
  await page.goBack();
  await expect(dots(page)).toBeFocused();
  await expect(label(page)).toBeVisible();
  await expect.poll(() => scrimStrength(page)).toBe(before);

  // A size that moves no word: only the measuring runs again.
  await page.setViewportSize({ width: 1441, height: 900 });
  await page.waitForTimeout(500);
  expect(await scrimStrength(page)).toBe(before);
});
