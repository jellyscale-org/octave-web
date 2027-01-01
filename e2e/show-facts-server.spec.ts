import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A show's own facts on its page, against the local fake of jellyscale, whose shows have none unless a test adds them.
test.use({ storageState: emptyBrowser });

const harbour = "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11";
const wide = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
// Two lines of a 599 px window hold it; two lines of a 320 px one don't.
const description = "A harbour town holds its secrets, until the winter a stranger starts asking who owned the last boat out.";

async function openHarbour(page: Page, facts: Record<string, unknown>) {
  await page.route(`**/api/v1/titles/${harbour}`, async (route) => {
    const body = await (await route.fetch()).json();
    await route.fulfill({ status: 200, json: { ...body, ...facts } });
  });
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/${harbour}`);
  await screenReady(page, "The Harbour");
}

test("a show says its facts as a film does, with its creators in the director's place and never on the stage", async ({ page }) => {
  await page.setViewportSize(wide);
  await openHarbour(page, {
    description, genres: ["Drama", "Mystery"], creator: "Creator A, Creator B", cast: ["Performer A", "Performer B"], rating: 8.4, studio: "Studio Two",
  });
  const stage = page.locator(".title-card");
  await expect(stage.getByText("Show · 2012 · 3 seasons", { exact: true })).toBeVisible();
  await expect(stage.getByRole("list", { name: "Genres" }).getByRole("listitem")).toHaveText(["\u2068Drama\u2069", "\u2068Mystery\u2069"]);
  await expect(stage.getByText(`\u2068${description}\u2069`, { exact: true })).toBeVisible();

  for (const size of [wide, phone]) {
    await page.setViewportSize(size);
    const people = page.getByRole("region", { name: "Cast & Crew" }).getByRole("listitem");
    await expect(people).toHaveText([/Creator A, Creator B\u2069 Creator$/, /Performer A/, /Performer B/]);
    await expect(page.getByRole("term")).toHaveText(["Created by", "Studio"]);
    await expect(page.getByRole("definition")).toHaveText(["\u2068Creator A, Creator B\u2069", "\u2068Studio Two\u2069"]);
    await expect(page.getByText(/^Facts and pictures come from /)).toHaveCount(1);
    await expect(stage.getByText(/Creator/)).toHaveCount(0);
    await expect(page.getByText(/8\.4|\/ 10/)).toHaveCount(0);
  }
  // On a phone the genres are in the one line under the title.
  await expect(stage.getByText("\u2068Drama\u2069, \u2068Mystery\u2069 · 2012 · 3 seasons", { exact: true })).toBeVisible();
});

test("a fact the server doesn't give a show is left out", async ({ page }) => {
  await page.setViewportSize(wide);
  await openHarbour(page, { cast: ["Performer A"], studio: "Studio Two" });
  await expect(page.getByRole("region", { name: "Cast", exact: true }).getByRole("listitem")).toHaveText([/Performer A\u2069$/]);
  await expect(page.getByRole("term")).toHaveText(["Studio"]);
  await expect(page.locator(".genre-chips, .title-card__description")).toHaveCount(0);
  await expect(page.getByText(/Unknown|Creat/)).toHaveCount(0);
});

test("on a phone a show's whole description follows its episodes only when the stage doesn't show all of it, and is read once", async ({ page }) => {
  await page.setViewportSize({ width: 599, height: 800 });
  await openHarbour(page, { description });
  const onStage = page.locator(".title-card__description");
  const below = page.locator(".title-facts__description");
  // What a screen reader meets: a copy for the eye alone is no paragraph to it.
  const read = page.getByRole("paragraph").filter({ hasText: description });
  await expect(onStage).toBeVisible();
  await expect(below).toHaveCount(0);
  await expect(read).toHaveCount(1);

  // Two lines cut it.
  await page.setViewportSize({ width: 320, height: 800 });
  await expect(below).toHaveText(`\u2068${description}\u2069`);
  await expect(read).toHaveCount(1);
  const episodes = await page.getByRole("tabpanel").boundingBox();
  const whole = await below.boundingBox();
  expect(whole?.y).toBeGreaterThanOrEqual((episodes?.y ?? Number.NaN) + (episodes?.height ?? Number.NaN));

  await page.setViewportSize({ width: 599, height: 800 });
  await expect(below).toHaveCount(0);
  await expect(read).toHaveCount(1);

  // A short window has no room for it on the stage.
  await page.setViewportSize({ width: 599, height: 540 });
  await expect(onStage).toBeHidden();
  await expect(below).toBeVisible();
  await expect(read).toHaveCount(1);
});
