import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { chooseHarbourLights, chooseRow, field, film, heard, matchRequests, matchWindow, openAsOperator, openWindow, phone, row, show, steer, suggestionsAddress, useButton, windowButton } from "./rightFilm.ts";
import { fakeServerAddress } from "./servers.ts";
import { doubleText, expectNoSidewaysScroll } from "./sideways.ts";
import { expectKeyOnlyInHeaders, recordRequests, seedSignIn } from "./signIn.ts";
import { moreButton } from "./titleMore.ts";
import { watchPolicy } from "./violations.ts";

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

test("an operator picks the right film, and every screen shows it without a reload", async ({ page }) => {
  await steer(page, { "fake-continue": "yes" });
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  const sent = recordRequests(page);
  const violations = await watchPolicy(page);
  const seed = await openAsOperator(page);
  const address = page.url();
  await expect(page.getByRole("button", { name: /^The Quiet Coast, Resume/ })).toBeVisible();

  await moreButton(page).click();
  await chooseRow(page).click();
  await expect(windowButton(page, "Close")).toBeFocused();
  await expect(matchWindow(page)).toContainText("The.Quiet.Coast.1961.mkv");
  await expect(matchWindow(page)).toContainText("Shown now");
  await expect(matchWindow(page).getByRole("heading", { name: "Suggestions from TMDB" })).toBeVisible();
  // The film in use is not suggested again.
  await expect(matchWindow(page).getByRole("listitem")).toHaveCount(3);
  await expect(row(page, /^Harbour Lights 2019/)).toContainText("same as your file");
  await expect(row(page, /^Harbour Lights 2021/)).not.toContainText("same as your file");
  await expect(row(page, /^Harbour Lights 2019/)).toContainText("With Mara Quill, Tomas Reyes, Ada Lindqvist");
  await expect(row(page, /^Harbour Lights 2019/)).not.toContainText("Noor Haddad");

  // The first press only opens the row, and one row is open at a time.
  await row(page, /^Harbour Lights 2021/).click();
  await row(page, /^Harbour Lights 2019/).click();
  await expect(useButton(page)).toHaveCount(1);
  expect(sent.filter(({ method }) => method === "PUT")).toHaveLength(0);
  await useButton(page).click();

  await expect(matchWindow(page)).toHaveCount(0);
  await expect(heard(page, "Now shown as Harbour Lights, 2019")).toHaveCount(1);
  await expect(page.locator(".toast")).toHaveCount(0);
  await expect(moreButton(page)).toBeFocused();
  await screenReady(page, "Harbour Lights");
  expect(page.url()).toBe(address);
  // Its place is kept.
  await expect(page.getByRole("button", { name: /^Harbour Lights, Resume/ })).toBeVisible();
  expect(sent.filter(({ method }) => method === "PUT")).toHaveLength(1);
  expect(await violations()).toEqual([]);
  expectKeyOnlyInHeaders(sent, seed.key);
  expect(matchRequests(sent).every(({ pageKey }) => pageKey === seed.key)).toBe(true);

  const tabs = page.getByRole("navigation", { name: "Main" });
  await tabs.getByRole("link", { name: "Home", exact: true }).click();
  const continued = page.getByRole("region", { name: "Continue watching" });
  await expect(continued).toContainText("Harbour Lights");
  await expect(page.getByRole("main")).not.toContainText("The Quiet Coast");
  await page.getByRole("searchbox", { name: "Search" }).fill("harbour lights");
  await expect(page.getByRole("main").getByRole("link", { name: /^Harbour Lights/ })).toBeVisible();
});

test("the lists put a corrected film under its new name", async ({ page }) => {
  await openAsOperator(page);
  await openWindow(page);
  await chooseHarbourLights(page);
  await screenReady(page, "Harbour Lights");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Films", exact: true }).click();
  await screenReady(page, "Films");
  await page.getByRole("button", { name: "Jump to H" }).click();
  await expect(page.getByRole("link", { name: /^Harbour Lights/ })).toBeVisible();
});

test("someone who isn't an operator sees no change, and nothing about matches is asked", async ({ page }) => {
  await seedSignIn(page, page.request);
  const sent = recordRequests(page);
  await page.goto(`${fakeServerAddress}#/title/${show.id}`);
  await screenReady(page, show.name);
  await page.waitForLoadState("networkidle");
  await moreButton(page).click();
  await expect(page.getByRole("menuitem")).toHaveText([/^Mark episode /, "Mark season 1 as watched", "Mark whole show as watched", /^Audio/, /^Subtitles/, /^Picture limit/]);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  await screenReady(page, "12 Rooms");
  await moreButton(page).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Mark as watched", /^Audio/, /^Subtitles/, /^Version/, /^Picture limit/]);
  expect(matchRequests(sent)).toEqual([]);
});

test("an operator's More holds the match under everything else, and is there for a film that isn't ready", async ({ page }) => {
  await openAsOperator(page, { id: "film-rooms", name: "12 Rooms" });
  await moreButton(page).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Mark as watched", /^Audio/, /^Subtitles/, /^Version/, "Choose the right film", /^Picture limit/]);
  await page.keyboard.press("Escape");
  await page.route("**/api/v1/titles/film-rooms", async (route) => {
    const body = await (await route.fetch()).json();
    await route.fulfill({ json: { ...body, ready: false, versions: [{ id: "waits", state: "waiting", lengthMs: null, picture: null, tracks: null, chapters: null }] } });
  });
  await page.reload();
  await screenReady(page, "12 Rooms");
  await moreButton(page).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Mark as watched", "Choose the right film", /^Picture limit/]);
});

test("a search replaces the suggestions, a slow one never replaces a later one, and clearing brings them back", async ({ page }) => {
  await openAsOperator(page);
  let release = () => {};
  const slow = new Promise<void>((resolve) => {
    release = resolve;
  });
  const asked: (string | null)[] = [];
  await page.route(suggestionsAddress, async (route) => {
    const query = new URL(route.request().url()).searchParams.get("q");
    asked.push(query);
    if (query === "quiet") await slow;
    await route.fallback().catch(() => undefined);
  });
  await openWindow(page);
  await field(page).fill("quiet");
  await expect.poll(() => asked).toContain("quiet");
  await field(page).fill("  signal fires 2008 ");
  await expect(matchWindow(page).getByRole("heading", { name: "Results from TMDB" })).toBeVisible();
  await expect(matchWindow(page).getByRole("listitem")).toHaveCount(1);
  await expect(row(page, /^Signal Fires 2008/)).toBeVisible();
  expect(asked.at(-1)).toBe("signal fires 2008");
  release();
  await page.waitForLoadState("networkidle");
  await expect(row(page, /^Signal Fires 2008/)).toBeVisible();
  await expect(matchWindow(page).getByRole("listitem")).toHaveCount(1);

  await field(page).fill("harbor lihgts");
  await expect(matchWindow(page)).toContainText("Nothing matches “harbor lihgts”");
  await expect(matchWindow(page)).toContainText("Check the spelling, or try fewer words.");
  await matchWindow(page).getByRole("button", { name: "Clear", exact: true }).click();
  await expect(field(page)).toBeFocused();
  await expect(matchWindow(page).getByRole("heading", { name: "Suggestions from TMDB" })).toBeVisible();
  await expect(matchWindow(page).getByRole("listitem")).toHaveCount(3);
});

test("the ID in the file's name is told before the choice and after it, and matching automatically takes it back", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match-file-id": "20002" });
  await openWindow(page);
  // The match in use is the one the ID names, so nothing is said beside it.
  await expect(matchWindow(page)).not.toContainText("The ID in the file’s name");
  await row(page, /^Harbour Lights 2019/).click();
  await expect(matchWindow(page)).toContainText("The ID in the file’s name is for another film, ⁨Harbour Lights (2021)⁩. Your choice is used instead, and the file isn’t renamed.");
  await useButton(page).click();
  await expect(matchWindow(page)).toHaveCount(0);

  await openWindow(page);
  await expect(matchWindow(page)).toContainText("You chose this. The ID in the file’s name is for ⁨Harbour Lights (2021)⁩.");
  await windowButton(page, "Match automatically").click();
  await expect(matchWindow(page)).toHaveCount(0);
  await expect(heard(page, "Now shown as Harbour Lights, 2021")).toHaveCount(1);
  await openWindow(page);
  await expect(windowButton(page, "Match automatically")).toHaveCount(0);
});

test("a show's window speaks of its folder, never of a file", async ({ page }) => {
  await openAsOperator(page, show, { "fake-match-file-id": "30002" });
  await openWindow(page);
  await row(page, /^Harbour Town 2015/).click();
  await expect(matchWindow(page)).toContainText("The ID in the folder’s name is for another show, ⁨The Harbour (1987)⁩. Your choice is used instead, and the folder isn’t renamed.");
  await useButton(page).click();
  await expect(matchWindow(page)).toHaveCount(0);
  await openWindow(page);
  await expect(matchWindow(page)).toContainText("You chose this. The ID in the folder’s name is for ⁨The Harbour (1987)⁩.");
});

test("a show with no match and nothing suggested speaks of its folder too", async ({ page }) => {
  await openAsOperator(page, show, { "fake-match": "none", "fake-match-suggestions": "none" });
  await openWindow(page);
  await expect(matchWindow(page)).toContainText("No match yet, so the page has only the folder’s name.");
  await expect(matchWindow(page).getByRole("heading", { name: "No suggestions for this folder" })).toBeVisible();
  await expect(heard(page, "No suggestions for this folder")).toHaveCount(1);
});

test("an ID no film is known for says nothing", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match-file-id": "unnamed" });
  await openWindow(page);
  await chooseHarbourLights(page);
  await expect(matchWindow(page)).toHaveCount(0);
  await openWindow(page);
  await expect(matchWindow(page)).toContainText("You chose this.");
  await expect(matchWindow(page)).not.toContainText("The ID in the file’s name");
});

test("an older match takes its title from the suggestion it is, and otherwise says it isn't known", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match": "older", "fake-match-files": "3" });
  await openWindow(page);
  const shownNow = matchWindow(page).getByRole("region", { name: "Shown now" });
  await expect(shownNow).toContainText("The Quiet Coast");
  await expect(shownNow).toContainText("1961");
  await expect(shownNow).toContainText("1 h 54 min");
  await expect(matchWindow(page)).toContainText("and 2 more");
  await page.keyboard.press("Escape");

  await steer(page, { "fake-match": "older-unlisted" });
  await openWindow(page);
  await expect(shownNow).toContainText("Title not known yet");
  await expect(shownNow).toContainText("Directed by Director A");
  await expect(shownNow).not.toContainText("The Quiet Coast");
});

test("a film with no match and nothing suggested can still be searched for", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match": "none", "fake-match-suggestions": "none" });
  await openWindow(page);
  await expect(matchWindow(page)).toContainText("No match yet, so the page has only the file’s name.");
  await expect(matchWindow(page)).toContainText("No suggestions for this file");
  await expect(matchWindow(page)).toContainText("Search for the title, with its year if you know it.");
  await field(page).fill("signal");
  await row(page, /^Signal Fires/).click();
  await useButton(page).click();
  await screenReady(page, "Signal Fires");
});

test("with no key at the server the window says suggestions are off, and offers only Close", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match-suggest": "metadata-provider-not-configured" });
  await openWindow(page);
  await expect(matchWindow(page)).toContainText("Suggestions are off");
  await expect(matchWindow(page)).toContainText(`${new URL(fakeServerAddress).host} has no TMDB key yet`);
  await expect(field(page)).toHaveCount(0);
  await expect(matchWindow(page).getByRole("button")).toHaveCount(2);
  await matchWindow(page).getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(moreButton(page)).toBeFocused();
});

const chooseAtServer = (page: Page, session: string, titleId: string, record: string) =>
  page.request.post(`${fakeServerAddress}fake/match?session=${session}&title=${titleId}&record=${record}`);

for (const [title, record, named] of [[film, "20001", "file"], [show, "30001", "folder"]] as const) {
  test(`with no key at the server, a ${title.kind} chosen by hand says matching it automatically leaves only the ${named}’s name`, async ({ page }) => {
    const seed = await openAsOperator(page, title, { "fake-match-suggest": "metadata-provider-not-configured" });
    await chooseAtServer(page, seed.session, title.id, record);
    await openWindow(page);
    await expect(matchWindow(page).getByRole("region", { name: "Shown now" })).toMatchAriaSnapshot(`
      - paragraph: With no TMDB key, this leaves only the ${named}’s name.
      - button "Match automatically"
    `);
  });
}

test("with a key at the server, a film chosen by hand has no such warning", async ({ page }) => {
  const seed = await openAsOperator(page);
  await chooseAtServer(page, seed.session, film.id, "20001");
  await openWindow(page);
  await expect(row(page, /^The Quiet Coast 1961/)).toBeVisible();
  await expect(windowButton(page, "Match automatically")).toBeVisible();
  await expect(matchWindow(page)).not.toContainText("this leaves only");
});

test("an operator picks the right show, and its episodes are read again", async ({ page }) => {
  await openAsOperator(page, show);
  await openWindow(page);
  await expect(matchWindow(page)).toContainText("The Harbour (2012)");
  await expect(row(page, /^Harbour Town 2015/)).toContainText("5 seasons, 41 episodes");
  await expect(row(page, /^Harbour Town 2015/)).toContainText("Created by Mara Quill");
  await row(page, /^Harbour Town 2015/).click();
  const sent = recordRequests(page);
  await useButton(page).click();
  await expect(heard(page, "Now shown as Harbour Town, 2015")).toHaveCount(1);
  await screenReady(page, "Harbour Town");
  await expect(page.getByRole("link", { name: /^Episode 2, .*Low Tide/ })).toBeVisible();
  await expect.poll(() => sent.some(({ url }) => url.endsWith("/api/v1/titles/harbour-1-2"))).toBe(true);
});

test("suggestion pictures are drawn as local copies, and let go when they are replaced and when the window closes", async ({ page }) => {
  await page.addInitScript(() => {
    const held = new Set<string>();
    const make = URL.createObjectURL.bind(URL);
    const drop = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (source: Blob | MediaSource) => {
      const address = make(source);
      held.add(address);
      return address;
    };
    URL.revokeObjectURL = (address: string) => {
      held.delete(address);
      drop(address);
    };
    (window as unknown as { heldCopies: () => number }).heldCopies = () => held.size;
  });
  await openAsOperator(page);
  const held = () => page.evaluate(() => (window as unknown as { heldCopies: () => number }).heldCopies());
  const before = await held();
  const sent = recordRequests(page);
  await openWindow(page);
  const pictures = matchWindow(page).getByRole("listitem").locator("img");
  await expect(pictures).toHaveCount(2);
  for (const picture of await pictures.all()) await expect(picture).toHaveAttribute("src", /^blob:/);
  expect(await held()).toBe(before + 2);
  expect(sent.every(({ url }) => new URL(url).origin === new URL(fakeServerAddress).origin || url.startsWith("blob:"))).toBe(true);

  await field(page).fill("signal");
  await expect(matchWindow(page).getByRole("listitem")).toHaveCount(1);
  await expect.poll(held).toBe(before + 1);
  await windowButton(page, "Close").click();
  await expect(matchWindow(page)).toHaveCount(0);
  await expect.poll(held).toBe(before);
});

test("expired pictures come back by asking for the suggestions once more, keeping the open row", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match-tokens": "first-expired" });
  await openWindow(page);
  await row(page, /^Harbour Lights 2019/).click();
  await expect(matchWindow(page).getByRole("listitem").locator("img")).toHaveCount(2);
  await expect(useButton(page)).toBeVisible();
});

test("pictures that never come leave their rows whole, and are not asked for without end", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match-tokens": "expired" });
  const sent = recordRequests(page);
  await openWindow(page);
  await expect(matchWindow(page).getByRole("listitem")).toHaveCount(3);
  await page.waitForLoadState("networkidle");
  await expect(matchWindow(page).getByRole("listitem").locator("img")).toHaveCount(0);
  expect(matchRequests(sent).filter(({ url }) => suggestionsAddress.test(url))).toHaveLength(2);
  await chooseHarbourLights(page);
  await screenReady(page, "Harbour Lights");
});

test("a picture's link is followed only to the server's own suggestion pictures, and only a picture is drawn", async ({ page }) => {
  await openAsOperator(page);
  const picturePath = "/api/v1/titles/match/posters/not-a-picture";
  const links = [`https://elsewhere.example${picturePath}`, "/api/v1/titles/match/posters/../../elsewhere", picturePath];
  await page.route(suggestionsAddress, async (route) => {
    const body = await (await route.fetch()).json() as { suggestions: { id: string }[] };
    const [inUse, ...others] = body.suggestions;
    await route.fulfill({ json: { ...body, suggestions: [inUse, ...others.map((other, at) => ({ ...other, poster: links[at] }))] } });
  });
  await page.route(`**${picturePath}`, (route) => route.fulfill({ contentType: "image/svg+xml", body: "<svg xmlns='http://www.w3.org/2000/svg'/>" }));
  const sent = recordRequests(page);
  const answered = page.waitForResponse(`**${picturePath}`);
  await openWindow(page);
  await answered;
  await expect(matchWindow(page).getByRole("listitem")).toHaveCount(3);
  await page.waitForLoadState("networkidle");
  expect(sent.filter(({ url }) => url.includes("elsewhere"))).toEqual([]);
  await expect(matchWindow(page).getByRole("listitem").locator("img")).toHaveCount(0);
});

async function chooseByKeyboard(page: Page) {
  await moreButton(page).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp");
  await expect(chooseRow(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(windowButton(page, "Close")).toBeFocused();
  await expect(row(page, /^Harbour Lights 2019/)).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(field(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(row(page, /^Harbour Lights 2019/)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row(page, /^Harbour Lights 2019/)).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(useButton(page)).toBeFocused();
  await page.keyboard.press("Enter");
}

test("the keyboard alone picks a film, and focus never leaves the window until it closes", async ({ page }) => {
  await openAsOperator(page);
  await moreButton(page).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(row(page, /^Harbour Lights 2019/)).toBeVisible();
  await page.keyboard.press("Shift+Tab");
  await expect(matchWindow(page).getByRole("listitem").last().getByRole("button")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(windowButton(page, "Close")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(moreButton(page)).toBeFocused();
  await chooseByKeyboard(page);
  await expect(moreButton(page)).toBeFocused();
  await screenReady(page, "Harbour Lights");
});

test("Escape in the search field clears what is typed first, and then closes the window", async ({ page }) => {
  await openAsOperator(page);
  await openWindow(page);
  await field(page).fill("signal");
  await expect(row(page, /^Signal Fires/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(field(page)).toHaveValue("");
  await expect(field(page)).toBeFocused();
  await expect(row(page, /^Harbour Lights 2019/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(moreButton(page)).toBeFocused();

  // From anywhere else in the window it closes at once, whatever is typed.
  await openWindow(page);
  await field(page).fill("signal");
  await row(page, /^Signal Fires/).focus();
  await page.keyboard.press("Escape");
  await expect(matchWindow(page)).toHaveCount(0);
});

for (const width of [phone.width, 320]) {
  test(`at ${width} px, the text doubled, the window is reached from More's sheet and every control works`, async ({ page }) => {
    await page.setViewportSize({ width, height: phone.height });
    await openAsOperator(page, film, { "fake-match-file-id": "20002" });
    await doubleText(page);
    await openWindow(page);
    await expect(windowButton(page, "Close")).toBeFocused();
    await row(page, /^Harbour Lights 2019/).click();
    await expect(useButton(page)).toBeVisible();
    await expectNoSidewaysScroll(page);
    expect(await matchWindow(page).evaluate((dialog) => [dialog, ...dialog.querySelectorAll("*")]
      .filter((part) => getComputedStyle(part).overflowX !== "visible" && part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 1).length)).toBe(0);
    await useButton(page).scrollIntoViewIfNeeded();
    await expect(windowButton(page, "Close")).toBeInViewport({ ratio: 1 });
    await useButton(page).click();
    await expect(matchWindow(page)).toHaveCount(0);
    await expect(moreButton(page)).toBeFocused();
  });
}

test("the window has no serious accessibility findings", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match-file-id": "20002" });
  await openWindow(page);
  await row(page, /^Harbour Lights 2019/).click();
  await expect(useButton(page)).toBeVisible();
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  expect(results.violations.filter(({ impact }) => impact === "serious" || impact === "critical")).toEqual([]);
});
