import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { untrusted } from "../src/data/untrusted.ts";
import { filmOpened } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale, which refuses Play, or a report mid-film, with the reason
// a cookie names.
test.use({ storageState: emptyBrowser });

const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const host = new URL(fakeServerAddress).host;
const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const title = untrusted("The Quiet Coast") ?? "";
const back = `Back to ${title}`;
const again = ["Try again", back];
const alone = [back];

// The approved copy, written out so a change to the app's wording fails here unless the expectation changes too.
const rightNow = `${title} can’t play right now`;
const cannot = `${title} can’t play`;
const unnamedFailure = `Something went wrong at ${host}. Try again in a moment. If it keeps happening, whoever runs it can find the reason in its log.`;
const trackLine = "The audio or subtitles chosen for it can’t be sent to this device. Choose others, then play it again.";

const refusals: readonly (readonly [reason: string, heading: string, line: string, buttons: readonly string[]])[] = [
  ["cannot-convert-now", rightNow, `${host} can’t convert it for this device right now. If trying again doesn’t help, whoever runs it can find the reason in its log.`, again],
  ["machines-busy", rightNow, `${host} is too busy to convert it for this device. Try again later.`, again],
  ["not-ready", rightNow, `${host} is still getting it ready. Try again in a few minutes.`, again],
  ["unavailable", rightNow, `${host} isn’t ready yet. It may be starting up. Try again in a few minutes.`, again],
  ["film-gone", cannot, `Its file can’t be found at ${host}. It may have been moved or removed.`, alone],
  ["film-unreadable", cannot, `${host} can’t read its file, which may be damaged. Whoever runs it can repair or replace the file.`, alone],
  ["cannot-play-yet", cannot, "It’s a copy of a whole disc, and Octave can’t play those yet.", alone],
  ["version-not-found", cannot, "The version asked for is no longer there. It may have been replaced.", alone],
  ["rendition-unavailable", cannot, "The picture asked for can’t be made for this device.", alone],
  ["track-unavailable", cannot, trackLine, alone],
  ["track-not-found", cannot, trackLine, alone],
  ["failed", rightNow, unnamedFailure, again],
  ["wrong-origin", rightNow, unnamedFailure, again],
  ["version-not-served", rightNow, unnamedFailure, again],
  ["pin-required", rightNow, unnamedFailure, again],
  ["made-up-reason", rightNow, unnamedFailure, again],
];

async function cookie(page: Page, name: string, value: string) {
  await page.context().addCookies([{ name, value, url: fakeServerAddress }]);
}

const alert = (page: Page) => page.getByRole("alert");
const buttons = (page: Page) => page.locator(".player__cant-play .sign-in__actions > *");

async function expectScreen(page: Page, heading: string, line: string, offered: readonly (string | RegExp)[]) {
  await expect(alert(page).getByRole("heading", { level: 1 })).toHaveText(heading);
  await expect(alert(page).locator(".sign-in__address")).toHaveText(line);
  await expect(buttons(page)).toHaveText([...offered]);
  await expect(buttons(page).first()).toBeFocused();
}

test("every refused Play says which film, why, and what helps", async ({ page }) => {
  await seedSignIn(page, page.request);
  for (const [reason, heading, line, offered] of refusals) {
    await test.step(reason, async () => {
      await cookie(page, "fake-play", reason);
      await page.goto(`${fakeServerAddress}#/watch/${quietCoast}`);
      await page.reload();
      await expectScreen(page, heading, line, offered);
    });
  }

  // Try again asks once more, and the film plays once the server can.
  await cookie(page, "fake-play", "machines-busy");
  await page.reload();
  await expect(alert(page)).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
  await page.context().clearCookies({ name: "fake-play" });
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page.locator("video")).toHaveCount(1);
});

test("a picture that can't be made offers the title's other version", async ({ page }) => {
  await seedSignIn(page, page.request);
  await cookie(page, "fake-play", "rendition-unavailable");
  await page.goto(`${fakeServerAddress}#/watch/film-rooms`);
  const rooms = untrusted("12 Rooms") ?? "";
  await expectScreen(page, `${rooms} can’t play`, "The picture asked for can’t be made for this device. Another version may play.", ["Choose another version", `Back to ${rooms}`]);
});

for (const [reason, line, offer] of [
  ["film-changed", "Its file was changed while it was playing. Try again in a few minutes.", /^Play from \d+:\d\d$/],
  ["film-gone", `Its file can’t be found at ${host}. It may have been moved or removed.`, undefined],
] as const) {
  test(`a film stopped mid-film by ${reason} says it stopped`, async ({ page }) => {
    await seedSignIn(page, page.request);
    await cookie(page, "fake-report-every", "1000");
    await page.goto(`${fakeServerAddress}#/watch/${quietCoast}`);
    await filmOpened(page);
    await cookie(page, "fake-report-refusal", reason);
    await expectScreen(page, `${title} stopped`, line, offer ? [offer, back] : alone);
  });
}
