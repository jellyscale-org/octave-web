import { expect, test } from "@playwright/test";
import { wordsInFont } from "./ready.ts";
import { appAddress } from "./servers.ts";

// Home's lead in its stacked form: a window under 600 px wide, or taller than wide. A title's own page keeps one stage
// at every width; in a narrow window its poster-only form is checked here too.
test.use({ viewport: { width: 390, height: 844 } });

const posterFilm = `${appAddress}#/title/paper-lanterns`;

test("in a narrow window a poster arriving moves nothing: its place is set by the list, before anything loads", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/p-paper-lanterns-*.webp", async (route) => {
    await held;
    await route.continue();
  });
  // The held poster stops the page's load event until it is released.
  await page.goto(posterFilm, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { level: 1, name: "Paper Lanterns" })).toBeVisible();
  // The words hold their places in their own font; the picture is what is still on its way.
  await wordsInFont(page);
  const before = await page.evaluate(() => ({
    heading: document.querySelector("h1")?.getBoundingClientRect().top,
    play: document.querySelector(".play-button")?.getBoundingClientRect().top,
    place: document.querySelector(".title-card__poster")?.getBoundingClientRect().height,
  }));
  release();
  await expect.poll(() => page.locator(".title-card__poster img").evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  const after = await page.evaluate(() => ({
    heading: document.querySelector("h1")?.getBoundingClientRect().top,
    play: document.querySelector(".play-button")?.getBoundingClientRect().top,
    place: document.querySelector(".title-card__poster")?.getBoundingClientRect().height,
  }));
  expect(after).toEqual(before);
});

test("Home's lead takes the stacked form, its Resume on the first screen and reached by keyboard", async ({ page }) => {
  await page.goto(appAddress);
  await expect(page.getByRole("heading", { level: 1, name: "Home" })).toBeVisible();
  const lead = page.getByRole("region", { name: "Saltmarsh Radio" });
  await expect(lead.locator(".stacked")).toBeVisible();
  await expect(lead.getByRole("button", { name: "Resume Saltmarsh Radio" })).toBeInViewport({ ratio: 1 });
  await page.getByRole("main").focus();
  await page.keyboard.press("Tab");
  await expect(lead.getByRole("button", { name: "Resume Saltmarsh Radio" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(lead.getByRole("link", { name: "Details" })).toBeFocused();
});

test("in a taller-than-wide window Home's lead is stacked, with no scrim over a picture", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 1000 });
  await page.goto(appAddress);
  const lead = page.getByRole("region", { name: "Saltmarsh Radio" });
  await expect(lead.locator(".stacked")).toBeVisible();
  await expect(lead.locator(".title-card__scrim")).toHaveCount(0);
  await expect(lead.getByRole("button", { name: "Resume Saltmarsh Radio" })).toBeVisible();
});

test("on Home's lead, at larger text, a description longer than two lines opens with More and closes with Less, keeping focus", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(appAddress);
  // The next lead, The Long Quiet, has the longer note; at larger text it is cut at two lines in this window.
  await page.getByRole("button", { name: "Resume Saltmarsh Radio" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Remove from Continue watching" }).click();
  await page.evaluate(() => {
    document.documentElement.style.fontSize = "150%";
  });
  const lead = page.getByRole("region", { name: "The Long Quiet" });
  const more = lead.getByRole("button", { name: "More", exact: true });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.focus();
  await page.keyboard.press("Enter");
  const less = lead.getByRole("button", { name: "Less", exact: true });
  await expect(less).toBeFocused();
  await expect(less).toHaveAttribute("aria-expanded", "true");
  await expect(lead.getByText("Two surveyors map a valley that is about to disappear under a new reservoir.")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(lead.getByRole("button", { name: "More", exact: true })).toBeFocused();
  await expect(lead.getByRole("button", { name: "More", exact: true })).toHaveAttribute("aria-expanded", "false");
});
