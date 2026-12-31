import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { filmOpened, showTheBand } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { openList } from "./titleMore.ts";

// A release build signed in to the local fake of jellyscale. Accents has subtitle tracks told apart only by their
// files' titles, two English tracks alike in every way, and two alike French tracks only its second version has.
test.use({ storageState: emptyBrowser, locale: "en-US" });

const titleAccents = `${fakeServerAddress}#/title/film-accents`;
const deaf = "English · Deaf & hard of hearing";
const rows = ["Off", "English", deaf, "Spanish (Spain)", "Spanish (Latin America)", "Spanish (Latin America) · Commentary"];

// The checked row's name ends in its mark.
const checked = (page: Page) => page.getByRole("menuitemradio", { checked: true });
const openSubtitles = (page: Page, value: string) => openList(page, `${words["heading.subtitles"]()} ${value}`);

function isPlay(request: Request): boolean {
  return request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks";
}

async function openWithKept(page: Page, subtitleTrackId: string) {
  const { key } = await seedSignIn(page, page.request);
  const saved = await page.request.put(`${fakeServerAddress}api/v1/titles/film-accents/track-picks`, {
    headers: { "jellyscale-page-key": key },
    data: { subtitleTrackId },
  });
  expect(saved.ok()).toBe(true);
  await page.goto(titleAccents);
  await expect(page.getByRole("heading", { level: 1, name: "Accents" })).toBeVisible();
}

test("the title page and the player name the same rows, and the kept one of two alike tracks is the one row, checked", async ({ page }) => {
  await openWithKept(page, "accents-deaf-again");
  await openSubtitles(page, deaf);
  await expect(page.getByRole("menuitemradio")).toHaveText(rows);
  await expect(checked(page)).toHaveText(deaf);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  const asked = page.waitForRequest(isPlay);
  await page.getByRole("button", { name: /^Accents, Play, Ends at / }).click();
  expect(((await asked).postDataJSON() as { subtitleTrackId?: string }).subtitleTrackId).toBe("accents-deaf-again");

  await filmOpened(page);
  await showTheBand(page);
  await page.getByRole("button", { name: words["action.subtitlesAndAudio"](), exact: true }).click();
  const column = page.getByRole("group", { name: words["heading.subtitles"]() });
  await expect(column.getByRole("menuitemradio")).toHaveText(rows);
  await expect(column.getByRole("menuitemradio", { checked: true })).toHaveText(deaf);
});

test("a kept track only another version has, alike with one before it, is still offered and checked", async ({ page }) => {
  await openWithKept(page, "accents-french-again");
  await openSubtitles(page, "French");
  await expect(checked(page)).toHaveText("French");
});
