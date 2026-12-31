import { expect, test, type Page, type Request } from "@playwright/test";
import { words } from "../src/words.ts";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";

// A release build signed in to the local fake of jellyscale: what a title page's Audio and Subtitles pills say Play
// will start with, before anything is chosen there.
test.use({ storageState: emptyBrowser, locale: "en-US" });

interface PlayBody {
  audioTrackId?: string;
  subtitleTrackId?: string;
  preferredSubtitleLanguage?: string;
}

interface Languages {
  audioMode: "original" | "preferred";
  preferredAudioLanguage: string | null;
  subtitleMode: "off" | "when-needed" | "always";
  preferredSubtitleLanguage: string | null;
}

const none: Languages = { audioMode: "original", preferredAudioLanguage: null, subtitleMode: "off", preferredSubtitleLanguage: null };
const always = (language: string): Languages => ({ ...none, subtitleMode: "always", preferredSubtitleLanguage: language });
const whenNeeded = (language: string): Languages => ({ ...none, subtitleMode: "when-needed", preferredSubtitleLanguage: language });
const sounding = (language: string): Partial<Languages> => ({ audioMode: "preferred", preferredAudioLanguage: language });

const titleOf = (id: string) => `${fakeServerAddress}#/title/${id}`;
const pill = (page: Page, heading: "audio" | "subtitles", value: string) =>
  page.getByRole("button", { name: `${words[`heading.${heading}`]()} ${value}`, exact: true });
const choice = (page: Page, name: string) => page.getByRole("menuitemradio", { name, exact: true });

async function keepLanguages(page: Page, key: string, languages: Languages) {
  const saved = await page.request.put(`${fakeServerAddress}api/v1/preferences/languages`, {
    headers: { "jellyscale-page-key": key },
    data: languages,
  });
  expect(saved.ok()).toBe(true);
}

async function signedInWith(page: Page, languages: Languages) {
  const seed = await seedSignIn(page, page.request);
  await keepLanguages(page, seed.key, languages);
}

// The body of the Play the title page's button asks for.
async function played(page: Page, title: string): Promise<PlayBody> {
  const asked = page.waitForRequest((request: Request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/playbacks");
  await page.getByRole("button", { name: new RegExp(`^${title}, Play`) }).click();
  return (await asked).postDataJSON() as PlayBody;
}

const alike = [
  { language: "eng", title: "Discs", saved: "English (2)", starts: "discs-english-pictures", pictures: true },
  { language: "fra", title: "Discs", saved: "French", starts: "discs-french", pictures: false },
  { language: "eng", title: "Reels", saved: "English", starts: "reels-pictures", pictures: true },
];

for (const { language, title, saved, starts, pictures } of alike) {
  test(`${title} in ${saved}: the pill names the subtitle a converted Play starts, ${pictures ? "pictures" : "text"}`, async ({ page }) => {
    await page.context().addCookies([{ name: "fake-film", value: "converted", url: fakeServerAddress }]);
    await signedInWith(page, always(language));
    await page.goto(titleOf(`film-${title.toLowerCase()}`));
    await pill(page, "subtitles", saved).click();
    const named = page.getByRole("menuitemradio", { checked: true });
    await expect(named).toHaveAccessibleDescription(pictures ? words["tracks.subtitlesAsPictures"]() : "");
    await page.keyboard.press("Escape");

    const answered = page.waitForResponse((response) => response.request().method() === "POST" && response.url().endsWith("/api/v1/playbacks"));
    expect((await played(page, title)).subtitleTrackId).toBeUndefined();
    expect(((await (await answered).json()) as { selectedSubtitleTrackId?: string }).selectedSubtitleTrackId).toBe(starts);
  });
}

test("Subtitles reads Off where the profile wants none, although the file marks a default, and Play picks nothing", async ({ page }) => {
  await signedInWith(page, none);
  await page.goto(titleOf("film-reels"));
  await expect(pill(page, "subtitles", words["tracks.off"]())).toBeVisible();
  const body = await played(page, "Reels");
  expect(body.subtitleTrackId).toBeUndefined();
  expect(body.preferredSubtitleLanguage).toBeUndefined();
});

test("Subtitles names the saved language's track where the film has it, and Play carries it as a hint, not a pick", async ({ page }) => {
  await signedInWith(page, always("eng"));
  await page.goto(titleOf("film-rooms"));
  await expect(pill(page, "subtitles", "English")).toBeVisible();
  const body = await played(page, "12 Rooms");
  expect(body.preferredSubtitleLanguage).toBe("eng");
  expect(body.subtitleTrackId).toBeUndefined();
});

test("Subtitles reads Off where the film lacks the saved language, although the file marks a default", async ({ page }) => {
  await signedInWith(page, always("deu"));
  await page.goto(titleOf("film-reels"));
  await expect(pill(page, "subtitles", words["tracks.off"]())).toBeVisible();
  expect((await played(page, "Reels")).subtitleTrackId).toBeUndefined();
});

test("a saved language the film lacks leaves Subtitles Off and Audio on the server's choice", async ({ page }) => {
  await signedInWith(page, { ...always("deu"), ...sounding("kor") });
  await page.goto(titleOf("film-dubbed"));
  await expect(page.getByRole("button", { name: new RegExp(`^${words["heading.audio"]()} Japanese`) })).toBeVisible();
  await expect(pill(page, "subtitles", words["tracks.off"]())).toBeVisible();
});

test("the Audio pill and its menu call the marked Japanese sound original, not the default English dub, on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signedInWith(page, none);
  await page.goto(titleOf("film-dubbed"));
  const audio = pill(page, "audio", "Japanese 5.1, AAC, original");
  await audio.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitemradio", { checked: true })).toContainText("Japanese 5.1, AAC, original");
  await expect(choice(page, "English 5.1, AAC")).toHaveAttribute("aria-checked", "false");
  await page.keyboard.press("Escape");
  await expect(audio).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("subtitles for when needed follow the sound on the page, as it is changed there", async ({ page }) => {
  await signedInWith(page, whenNeeded("eng"));
  await page.goto(titleOf("film-dubbed"));
  const audio = page.getByRole("button", { name: new RegExp(`^${words["heading.audio"]()} `) });
  await expect(audio).toContainText("Japanese");
  await expect(pill(page, "subtitles", "English")).toBeVisible();

  await audio.click();
  await page.getByRole("menuitemradio", { name: /^English/ }).click();
  await expect(pill(page, "subtitles", words["tracks.off"]())).toBeVisible();

  await audio.click();
  await page.getByRole("menuitemradio", { name: /^Japanese/ }).click();
  await expect(pill(page, "subtitles", "English")).toBeVisible();
  expect((await played(page, "Paper Lanterns")).subtitleTrackId).toBeUndefined();
});

test("a kept subtitle choice is named before the saved language, and an Off picked here holds for this Play", async ({ page }) => {
  await signedInWith(page, always("eng"));
  await page.goto(titleOf("film-rooms"));
  await pill(page, "subtitles", "English").click();
  const kept = page.waitForResponse((response) => response.request().method() === "PUT" && response.url().endsWith("/track-picks"));
  await choice(page, "French · Signs & foreign").click();
  await kept;
  await page.reload();
  await expect(pill(page, "subtitles", "French · Signs & foreign")).toBeVisible();

  await pill(page, "subtitles", "French · Signs & foreign").click();
  await choice(page, words["tracks.off"]()).click();
  await expect(pill(page, "subtitles", words["tracks.off"]())).toBeVisible();
  const body = await played(page, "12 Rooms");
  expect(body.subtitleTrackId).toBeUndefined();
  expect(body.preferredSubtitleLanguage).toBeUndefined();
});

test("another profile's page shows that profile's own", async ({ page }) => {
  await page.context().addCookies([{ name: "fake-profiles", value: "Maya,Sam", url: fakeServerAddress }]);
  await signedInWith(page, always("eng"));
  await page.goto(titleOf("film-rooms"));
  await expect(pill(page, "subtitles", "English")).toBeVisible();

  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Switch profile/ }).click();
  await choice(page, "Sam").click();
  await screenReady(page, "Home");
  await expect(page.getByRole("button", { name: "Account", exact: true })).toHaveText("S");
  await page.goto(titleOf("film-rooms"));
  await expect(pill(page, "subtitles", words["tracks.off"]())).toBeVisible();
});

test("a show's pills name what its next episode would start: the saved sound, and subtitles for it when needed", async ({ page }) => {
  await signedInWith(page, { ...whenNeeded("eng"), ...sounding("fra") });
  await page.goto(titleOf("show-saltmarsh"));
  await expect(page.getByRole("button", { name: new RegExp(`^${words["heading.audio"]()} French`) })).toBeVisible();
  await expect(pill(page, "subtitles", "English")).toBeVisible();
});

test("each of a film's versions names what it would start itself", async ({ page }) => {
  await signedInWith(page, always("fra"));
  await page.goto(titleOf("film-accents"));
  // The first version has no French subtitle.
  await expect(pill(page, "subtitles", words["tracks.off"]())).toBeVisible();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: /^Version / }).click();
  await page.getByRole("menuitemradio", { name: /^720p/ }).click();
  await expect(page.getByRole("button", { name: new RegExp(`^${words["heading.subtitles"]()} French`) })).toBeVisible();
});
