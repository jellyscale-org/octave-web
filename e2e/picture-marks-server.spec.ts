import { expect, test, type Page } from "@playwright/test";
import { words } from "../src/words.ts";
import { screenReady } from "./ready.ts";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { seedSignIn } from "./signIn.ts";
import { openList } from "./titleMore.ts";

// A release build signed in to the local fake of jellyscale, which answers which pictures play unconverted as the
// cookie fake-pictures names them. Its Continue watching leads with an episode of The Harbour and holds The Quiet Coast.
test.use({ storageState: emptyBrowser });

const quietCoast = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const pictures = `${quietCoast}:4k:hdr10+harbour-1-2:1080p:dolby-vision+saltmarsh-1-1:720p:hlg+saltmarsh-1-2:1080p:sdr+film-rooms:4k:sdr`;

interface MarksBody {
  titleIds: string[];
  preferredAudioLanguage?: string;
}

const isMarks = (url: string) => new URL(url).pathname === "/api/v1/unconverted-pictures";

function marksAsked(page: Page): MarksBody[] {
  const bodies: MarksBody[] = [];
  page.on("request", (request) => {
    if (isMarks(request.url())) bodies.push(request.postDataJSON() as MarksBody);
  });
  return bodies;
}

const timesAsked = (bodies: readonly MarksBody[], id: string) => bodies.filter((body) => body.titleIds.includes(id)).length;

async function signedIn(page: Page) {
  const cookies = { "fake-continue": "yes", "fake-pictures": pictures };
  await page.context().addCookies(Object.entries(cookies).map(([name, value]) => ({ name, value, url: fakeServerAddress })));
  return { "jellyscale-page-key": (await seedSignIn(page, page.request)).key };
}

async function go(page: Page, path: string, screen: string) {
  await page.goto(`${fakeServerAddress}#${path}`);
  await screenReady(page, screen);
}

const continueRow = (page: Page) => page.getByRole("region", { name: words["heading.continueWatching"]() });
const resume = (page: Page) => page.getByRole("region", { name: "The Harbour" }).getByRole("button", { name: /^Resume/ });

test("films and episodes that play in 4K, HDR or Dolby Vision here say so wherever they are listed, asked once", async ({ page }) => {
  const asked = marksAsked(page);
  await signedIn(page);
  await go(page, "/", "Home");

  await expect(continueRow(page)).toContainText("1961 · 4K HDR");
  await expect(continueRow(page).getByRole("link", { name: /^Resume The Quiet Coast 1961, 4K HDR/ })).toBeVisible();
  // Home's lead is asked about first, and its button, already drawn, is left as it is.
  expect(asked[0]?.titleIds).toContain("harbour-1-2");
  await expect(resume(page)).not.toContainText("Dolby Vision");

  await go(page, "/films", "Films");
  await expect(page.getByRole("link", { name: /12 Rooms.* 2004, 4K/ })).toContainText("2004 · 4K");

  await page.goto(`${fakeServerAddress}#/search?q=quiet`);
  await expect(page.getByRole("link", { name: /The Quiet Coast/ })).toContainText("1961 · 4K HDR");

  await go(page, "/", "Home");
  await expect(resume(page)).toContainText("· Dolby Vision");
  expect(timesAsked(asked, quietCoast)).toBe(1);
  expect(timesAsked(asked, "harbour-1-2")).toBe(1);
  expect(Math.max(...asked.map((body) => body.titleIds.length))).toBeLessThanOrEqual(50);

  await go(page, "/title/show-saltmarsh", "Saltmarsh Radio");
  await expect(page.getByRole("link", { name: /Low Water.*, HDR/ })).toContainText("· HDR");
  await expect(page.getByRole("link", { name: /^Episode 2, .*Storm Signal/ })).not.toContainText("HDR");
});

test("no mark where the server can't be asked, Play carries the profile's tracks, or a picture limit is set", async ({ page }) => {
  const asked = marksAsked(page);
  const headers = await signedIn(page);
  await page.request.put(`${fakeServerAddress}api/v1/preferences/languages`, { headers, data: { audioMode: "preferred", preferredAudioLanguage: "fra", subtitleMode: "off", preferredSubtitleLanguage: null } });
  await page.route((url) => isMarks(url.href), (route) => route.abort());
  await go(page, "/", "Home");
  await expect.poll(() => asked.length).toBeGreaterThan(0);
  await expect(continueRow(page)).toContainText("1961");
  await expect(continueRow(page)).not.toContainText("4K");
  expect(asked[0]?.preferredAudioLanguage).toBe("fra");

  // Asked again the next time the list is shown, now with kept tracks for 12 Rooms.
  await page.unrouteAll();
  await page.request.put(`${fakeServerAddress}api/v1/titles/film-rooms/track-picks`, { headers, data: { audioTrackId: "kept" } });
  const picksRead = page.waitForResponse((response) => response.url().endsWith("/titles/film-rooms/track-picks"));
  await go(page, "/films", "Films");
  await picksRead;
  await expect(page.getByRole("link", { name: /12 Rooms/ })).not.toContainText("4K");

  await go(page, "/settings", "Settings");
  await page.getByRole("button", { name: new RegExp(`^${words["limit.name"]()}`) }).click();
  await page.getByRole("menuitemradio", { name: words["limit.upTo"]({ size: words["limit.size"]({ lines: "720" }) }) }).click();
  const before = asked.length;
  await go(page, "/title/show-saltmarsh", "Saltmarsh Radio");
  await expect(page.getByRole("link", { name: /^Episode 1, .*Low Water/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Episode 1, .*Low Water/ })).not.toContainText("HDR");
  expect(asked.length).toBe(before);
});

test("a show's episodes lose their marks as a picture limit is chosen in its More, and regain them with Best", async ({ page }) => {
  await signedIn(page);
  await go(page, "/title/show-saltmarsh", "Saltmarsh Radio");
  const episode = page.getByRole("link", { name: /^Episode 1, .*Low Water/ });
  await expect(episode).toContainText("· HDR");
  const choose = async (name: string) => {
    await openList(page, new RegExp(`^${words["limit.name"]()}`));
    await page.getByRole("menuitemradio", { name, exact: true }).click();
  };
  await choose(words["limit.upTo"]({ size: words["limit.size"]({ lines: "720" }) }));
  await expect(episode).not.toContainText("HDR");
  await choose(words["limit.best"]());
  await expect(episode).toContainText("· HDR");
});
