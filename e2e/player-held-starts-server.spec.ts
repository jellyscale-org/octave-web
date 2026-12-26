import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { button, cookie, currentTime, expectBarSaysResumed, expectOpenedInFull, forgetStarts, french, holdFilm, holdPlace, isPaused, openAudio, opened, resumedLine, rooms, signInWithPlace, starts, streamStartSeconds, video, watch } from "./filmStarts.ts";
import { emptyBrowser } from "./servers.ts";

// Until the O has opened the film is held on its first frame. What is asked of it meanwhile, and what takes its place,
// still ends as the viewer last asked.
test.use({ storageState: emptyBrowser });

// Chooses French the moment the O turns rose; the menu is open by then.
async function chooseFrenchAsItTurnsRose(page: Page) {
  await page.evaluate(() => {
    const player = document.querySelector<HTMLElement>(".player");
    const rows = [...document.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
    const other = rows.find((row) => row.textContent?.includes("French 5.1"));
    if (!player || !other) throw new Error("No sound to choose");
    const choose = () => {
      if (player.dataset["opening"] !== "rose") return false;
      other.click();
      return true;
    };
    if (choose()) return;
    const observer = new MutationObserver(() => {
      if (choose()) observer.disconnect();
    });
    observer.observe(player, { attributes: true, attributeFilter: ["data-opening"] });
  });
}

const hasSource = (page: Page) => expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.src)).not.toBe("");

test("a film replaced while the O opens goes back to the turning lights, then opens in full onto its place and plays", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  await watch(page, rooms);
  await expect(video(page)).toBeAttached();
  // The menu is open before the film is ready, so the sound changes the moment the O turns rose.
  await openAudio(page);
  await chooseFrenchAsItTurnsRose(page);

  await expect.poll(async () => (await starts(page)).steps.map((each) => each.step), { timeout: 20_000 }).toEqual(expect.arrayContaining(["rose", undefined]));
  await expectOpenedInFull(page, 7 - streamStartSeconds);
  expect((await starts(page)).steps.map((each) => each.step).slice(-5)).toEqual(["waiting", "rose", "waiting", "rose", undefined]);
  await expect.poll(() => isPaused(page)).toBe(false);
  await expect(french(page)).toHaveAttribute("aria-checked", "true");
});

for (const [film, name, value, startsAt] of [
  ["an original file", "fake-film", "film", 0],
  ["a converted stream", "fake-film", "converted", streamStartSeconds],
  ["a film of unknown length", "fake-length", "0", 0],
] as const) {
  for (const [way, key, place] of [["forward", "ArrowRight", 22], ["back", "ArrowLeft", 2]] as const) {
    test(`a skip ${way} while ${film} loads counts from where it was about to resume`, async ({ page }) => {
      await cookie(page, name, value);
      await signInWithPlace(page, rooms, 12);
      const release = await holdFilm(page);
      await watch(page, rooms);
      await hasSource(page);
      await page.keyboard.press(key);
      release();

      await expectOpenedInFull(page, place - startsAt);
    });
  }
}

test("a place picked while a film loads is kept through two changes of sound before its first picture", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  const release = await holdFilm(page);
  const asked: unknown[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().endsWith("/api/v1/playbacks")) asked.push((request.postDataJSON() as { startMs?: number }).startMs);
  });
  await watch(page, rooms);
  await hasSource(page);
  await page.keyboard.press("ArrowRight");
  await openAudio(page);
  await french(page).click();
  await expect(french(page)).toHaveAttribute("aria-checked", "true");
  const english = page.getByRole("menuitemradio", { name: "English 5.1, AAC", exact: true });
  await english.click();
  await expect(english).toHaveAttribute("aria-checked", "true");
  release();

  await expectOpenedInFull(page, 17);
  expect(asked).toEqual([undefined, 17_000, 17_000]);
});

test("Play pressed while a resumed film is on its way still opens in full, onto its place", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  const release = await holdFilm(page);
  await watch(page, rooms);
  await hasSource(page);
  await page.keyboard.press("Space");
  expect(await isPaused(page)).toBe(false);
  release();

  await expectOpenedInFull(page, 7);
  expect(await isPaused(page)).toBe(false);
});

test("a film put in place of one paused before its first frame waits paused too, saying nothing of resuming", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  const release = await holdFilm(page);
  await watch(page, rooms);
  await hasSource(page);
  await page.keyboard.press("Space");
  await page.keyboard.press("Space");
  expect(await isPaused(page)).toBe(true);
  await openAudio(page);
  await french(page).click();
  await expect(french(page)).toHaveAttribute("aria-checked", "true");
  release();

  await opened(page);
  expect((await starts(page)).playedAt.length).toBeLessThanOrEqual(1);
  expect(await isPaused(page)).toBe(true);
  expect(await currentTime(page)).toBeCloseTo(7 - streamStartSeconds, 1);
  await expect(button(page, words["action.play"]())).toBeVisible();
  await expect(resumedLine(page)).toHaveCount(0);
});

test("Play and Pause pressed at once before the first frame leave the film waiting once it has opened", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  const release = await holdFilm(page);
  await watch(page, rooms);
  await hasSource(page);
  // Both in one go, so the film is paused again before it can say that it played.
  await page.evaluate(() => {
    for (let press = 0; press < 2; press += 1) document.body.dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", bubbles: true, cancelable: true }));
  });
  release();

  await opened(page);
  expect((await starts(page)).steps.map((each) => each.step).slice(-3)).toEqual(["waiting", "rose", undefined]);
  expect(await isPaused(page)).toBe(true);
  expect(await currentTime(page)).toBeCloseTo(7, 1);
  await expectBarSaysResumed(page, "0:07");
});

test("a film played while it still looks for its place, then replaced while the O opens, plays", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  const arrive = await holdPlace(page);
  await watch(page, rooms);
  await expect.poll(() => video(page).evaluate((element: HTMLVideoElement) => element.readyState), { timeout: 20_000 }).toBeGreaterThan(1);
  await openAudio(page);
  await chooseFrenchAsItTurnsRose(page);
  await video(page).evaluate((element: HTMLVideoElement) => new Promise((resolve) => {
    element.addEventListener("play", resolve, { once: true });
    document.querySelector<HTMLElement>("[aria-label=Play]")?.click();
  }));
  await arrive();

  await expect(french(page)).toHaveAttribute("aria-checked", "true", { timeout: 20_000 });
  await opened(page);
  expect((await starts(page)).steps.map((each) => each.step).slice(-5)).toEqual(["waiting", "rose", "waiting", "rose", undefined]);
  await expect.poll(() => isPaused(page)).toBe(false);
});

test("a browser that refuses to play a resumed film opens onto its place, the bar with Play and where it resumed, and another sound leaves it waiting", async ({ page }) => {
  await signInWithPlace(page, rooms, 7);
  await page.addInitScript(() => {
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = () => {
      HTMLMediaElement.prototype.play = play;
      return Promise.reject(new DOMException("Refused", "NotAllowedError"));
    };
  });
  await watch(page, rooms);
  await opened(page);
  expect(await isPaused(page)).toBe(true);
  expect(await currentTime(page)).toBeCloseTo(7, 1);
  await expect(button(page, words["action.play"]())).toBeVisible();
  await expectBarSaysResumed(page, "0:07");

  await openAudio(page);
  await forgetStarts(page);
  await french(page).click();
  await opened(page);
  expect((await starts(page)).steps.map((each) => each.step)).toEqual(["waiting", "fade", undefined]);
  expect(await isPaused(page)).toBe(true);
});
