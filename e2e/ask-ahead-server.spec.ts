import { expect, test, type Locator, type Page, type Response, type Route } from "@playwright/test";
import { emptyBrowser, fakeServerAddress } from "./servers.ts";
import { recordRequests, seedSignIn } from "./signIn.ts";
import { choose, putTabAway } from "./who.ts";

// A release build signed in to the local fake of jellyscale. Resting the pointer or focus on a title's card, a
// touch on it, and Home's lead ask for the title's details ahead, so its page draws them at once.
test.use({ storageState: emptyBrowser, viewport: { width: 1280, height: 800 } });

const pause = 200;
const roomsName = "12 Rooms, 2004, no picture";

function titlesAsked(sent: readonly { url: string }[]): string[] {
  return sent.map((request) => new URL(request.url).pathname).filter((path) => path.startsWith("/api/v1/titles/"));
}

function titleAsked(id: string) {
  return (response: Response) => new URL(response.url()).pathname === `/api/v1/titles/${id}`;
}

function grid(page: Page): Locator {
  return page.locator("#browse-grid").getByRole("link");
}

// Films, its cards drawn, with the page's clock stopped so that every pause is run through by the test.
async function openFilmsStill(page: Page): Promise<{ sent: { url: string }[]; session: string }> {
  const { session } = await seedSignIn(page, page.request);
  await page.clock.install();
  await page.goto(`${fakeServerAddress}#/films`);
  await expect(grid(page).first()).toBeVisible();
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1_000));
  return { sent: recordRequests(page), session };
}

// Title answers wait until let go.
async function holdTitles(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/titles/**", async (route: Route) => {
    await held;
    await route.continue();
  });
  return release;
}

function idOf(link: Locator): Promise<string> {
  return link.evaluate((element) => decodeURIComponent((element as HTMLAnchorElement).hash.split("/").pop() ?? ""));
}

test("resting on a card asks for its title once, after a pause, and changes nothing on screen", async ({ page }) => {
  const { sent } = await openFilmsStill(page);
  const card = page.getByRole("link", { name: roomsName, exact: true });
  await card.focus();
  const address = page.url();

  await page.clock.runFor(pause - 1);
  const answered = page.waitForResponse(titleAsked("film-rooms"));
  await page.clock.runFor(1);
  await answered;
  await page.clock.runFor(5_000);
  await expect(card).toBeFocused();
  expect(page.url()).toBe(address);
  await expect(page.getByRole("alert")).toHaveCount(0);

  // The next card rested on is the next asked for: the first was asked for only once.
  const next = grid(page).nth(1);
  await next.hover();
  await page.clock.runFor(pause);
  await expect.poll(() => titlesAsked(sent)).toEqual(["/api/v1/titles/film-rooms", `/api/v1/titles/${await idOf(next)}`]);
});

test("a title asked for ahead opens with its details drawn at once, then asks for itself again", async ({ page }) => {
  const { sent } = await openFilmsStill(page);
  const card = page.getByRole("link", { name: roomsName, exact: true });
  await card.hover();
  const answered = page.waitForResponse(titleAsked("film-rooms"));
  await page.clock.runFor(pause);
  await answered;
  await page.clock.resume();

  const release = await holdTitles(page);
  await card.click();
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
  await expect(page.getByText("Film · 2004 · 1 h 52 min", { exact: true })).toBeVisible();
  await expect(page.getByText("Loading…")).toHaveCount(0);
  release();
  await expect.poll(() => titlesAsked(sent)).toEqual(["/api/v1/titles/film-rooms", "/api/v1/titles/film-rooms"]);
});

test("a pointer sweeping across cards asks for none of them; only the card it rests on is asked for", async ({ page }) => {
  const { sent } = await openFilmsStill(page);
  const cards = grid(page);
  const first = await cards.nth(0).boundingBox();
  const last = await cards.nth(4).boundingBox();
  if (!first || !last) throw new Error("the first row's cards are not drawn");
  const row = first.y + first.height / 2;
  await page.mouse.move(first.x + first.width / 2, row);
  await page.mouse.move(last.x + last.width / 2, row, { steps: 40 });
  await expect(cards.nth(4)).toBeVisible();

  await page.clock.runFor(pause);
  await expect.poll(() => titlesAsked(sent)).toEqual([`/api/v1/titles/${await idOf(cards.nth(4))}`]);
});

test("focus moved quickly through cards from the keyboard asks only for the card it stops on", async ({ page }) => {
  const { sent } = await openFilmsStill(page);
  const cards = grid(page);
  await cards.first().focus();
  for (let press = 0; press < 4; press += 1) await page.keyboard.press("ArrowRight");
  await expect(cards.nth(4)).toBeFocused();

  await page.clock.runFor(pause);
  await expect.poll(() => titlesAsked(sent)).toEqual([`/api/v1/titles/${await idOf(cards.nth(4))}`]);
});

test("while the server is too busy nothing is asked for ahead, nothing shows, and nothing is kept", async ({ page }) => {
  const { sent } = await openFilmsStill(page);
  await page.route("**/api/v1/titles/**", (route: Route) => route.fulfill({ status: 429, json: { service: "jellyscale", reason: "too-busy", action: "retry" } }));
  const cards = grid(page);
  const [first, second, third] = [cards.nth(0), cards.nth(1), cards.nth(2)];

  await first.hover();
  const refused = page.waitForResponse(titleAsked(await idOf(first)));
  await page.clock.runFor(pause);
  await refused;
  await second.hover();
  await page.clock.runFor(pause);
  // The wait after a first refusal is at least half a second and at most a second.
  await page.clock.runFor(1_000);
  await third.hover();
  await page.clock.runFor(pause);
  await expect.poll(() => titlesAsked(sent)).toEqual([`/api/v1/titles/${await idOf(first)}`, `/api/v1/titles/${await idOf(third)}`]);
  await expect(page.getByRole("alert")).toHaveCount(0);

  // The hold goes on over the refusal before the page's timers run again, so no ask can pass between them.
  const release = await holdTitles(page);
  await page.clock.resume();
  await first.click();
  await expect(page.getByRole("status")).toHaveText("Loading…");
  release();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

test("a card left before its turn comes is never asked for", async ({ page }) => {
  const { sent } = await openFilmsStill(page);
  const release = await holdTitles(page);
  const cards = grid(page);
  const [first, second, third] = [cards.nth(0), cards.nth(1), cards.nth(2)];

  const firstAsked = page.waitForRequest((request) => new URL(request.url()).pathname.startsWith("/api/v1/titles/"));
  await first.hover();
  await page.clock.runFor(pause);
  await firstAsked;
  // The second waits for the first, and is left while it waits.
  await second.hover();
  await page.clock.runFor(pause);
  await page.mouse.move(1, 1);
  release();
  await third.hover();
  await page.clock.runFor(pause);
  await expect.poll(() => titlesAsked(sent)).toEqual([`/api/v1/titles/${await idOf(first)}`, `/api/v1/titles/${await idOf(third)}`]);
});

test.describe("on a touch screen", () => {
  test.use({ hasTouch: true });

  async function touch(card: Locator, moveBy: number) {
    const box = await card.boundingBox();
    if (!box) throw new Error("the card is not drawn");
    const at = (offset: number) => [{ identifier: 1, clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 + offset }];
    await card.dispatchEvent("touchstart", { touches: at(0), changedTouches: at(0) });
    if (moveBy !== 0) await card.dispatchEvent("touchmove", { touches: at(moveBy), changedTouches: at(moveBy) });
    await card.dispatchEvent("touchend", { touches: [], changedTouches: at(moveBy) });
  }

  test("a tap on a card asks for its title once, as the finger lifts", async ({ page }) => {
    const { sent } = await openFilmsStill(page);
    const card = page.getByRole("link", { name: roomsName, exact: true });
    await touch(card, 0);
    await expect.poll(() => titlesAsked(sent)).toEqual(["/api/v1/titles/film-rooms"]);
    await touch(card, 0);
    await touch(grid(page).nth(1), 0);
    await expect.poll(() => titlesAsked(sent)).toEqual(["/api/v1/titles/film-rooms", `/api/v1/titles/${await idOf(grid(page).nth(1))}`]);
  });

  test("a swipe that starts on a card asks for nothing", async ({ page }) => {
    const { sent } = await openFilmsStill(page);
    await touch(page.getByRole("link", { name: roomsName, exact: true }), 60);
    // The next tap is the first title asked for.
    const tapped = grid(page).nth(1);
    await touch(tapped, 0);
    await expect.poll(() => titlesAsked(sent)).toEqual([`/api/v1/titles/${await idOf(tapped)}`]);
  });
});

function postersServed(page: Page, session: string): Promise<string[]> {
  return page.request.get(`${fakeServerAddress}fake/posters-asked?session=${session}`)
    .then((answer) => answer.json() as Promise<{ path: string; served: boolean }[]>)
    .then((asked) => asked.filter((poster) => poster.served).map((poster) => poster.path));
}

const cinderName = "Cinder 1, 1952, no picture";
const isCinderPoster = (path: string) => path.startsWith("/api/stream/v1/pictures/film-2/");

test("a title asked for ahead when who is watching changes is never kept, nor its poster loaded, for the next", async ({ page }) => {
  const { session } = await seedSignIn(page, page.request, { goStraight: false });
  await page.goto(`${fakeServerAddress}#/films`);
  await choose(page, "This account");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Films" }).click();
  const release = await holdTitles(page);
  const cinder = page.getByRole("link", { name: cinderName, exact: true });
  const asked = page.waitForRequest((request) => new URL(request.url()).pathname === "/api/v1/titles/film-2");
  await cinder.hover();
  await asked;

  // Watching with others is chosen on the question, reached by putting the tab away.
  await putTabAway(page);
  await page.getByRole("button", { name: "Options for this account" }).click();
  await page.getByRole("menuitem", { name: /^Watch with others/ }).click();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Films" }).click();
  // Asked for once Cinder 1's answer has come and been dealt with: one at a time.
  const after = page.getByRole("link", { name: roomsName, exact: true });
  const afterAnswered = page.waitForResponse(titleAsked("film-rooms"));
  await after.hover();
  release();
  await afterAnswered;
  expect((await postersServed(page, session)).filter(isCinderPoster)).toEqual([]);

  const holdAgain = await holdTitles(page);
  await cinder.click();
  await expect(page.getByRole("status").filter({ hasText: "Loading…" })).toHaveText("Loading…");
  // Only what its card shows: no details from the first viewer's asking ahead.
  await expect(page.getByRole("button", { name: /^Cinder 1, Play/ })).toHaveCount(0);
  holdAgain();
  await expect(page.getByRole("button", { name: /^Cinder 1, Play/ })).toBeVisible();
});

test("after signing out, a title asked for ahead never shows from memory", async ({ page }) => {
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/films`);
  const answered = page.waitForResponse(titleAsked("film-rooms"));
  await page.getByRole("link", { name: roomsName, exact: true }).hover();
  await answered;

  await page.getByRole("button", { name: /^Account/ }).click();
  await page.getByRole("menuitem", { name: "Sign out", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("link", { name: roomsName, exact: true })).toHaveCount(0);

  const release = await holdTitles(page);
  await seedSignIn(page, page.request);
  await page.goto(`${fakeServerAddress}#/title/film-rooms`);
  await expect(page.getByRole("status")).toHaveText("Loading…");
  release();
  await expect(page.getByRole("heading", { level: 1, name: "12 Rooms" })).toBeVisible();
});

// Home itself never asks for its lead's details; only asking ahead does. The lead is the newest film.
test("Home's lead is asked for ahead once, and its Details opens drawn at once", async ({ page }) => {
  const sent = recordRequests(page);
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
  await page.waitForResponse(titleAsked("film-229"));
  const details = page.locator("[data-focus-key='lead/details']");
  await expect(details).toBeVisible();
  expect(titlesAsked(sent).filter((path) => path === "/api/v1/titles/film-229")).toHaveLength(1);

  const release = await holdTitles(page);
  await details.click();
  await expect(page.getByRole("heading", { level: 1, name: "North 10" })).toBeVisible();
  release();
  await expect.poll(() => titlesAsked(sent).filter((path) => path === "/api/v1/titles/film-229")).toHaveLength(2);
});

// No routes here: a page with routes skips the browser's cache, which is what this measures. Cinder 1's list gives no
// poster and its details one, so only asking ahead can load that poster before its page opens.
test("a poster asked for ahead is fetched once, and never again through its page, Back, a revisit and Home", async ({ page }) => {
  const { session } = await openFilmsStill(page);
  const cinder = page.getByRole("link", { name: cinderName, exact: true });
  await cinder.hover();
  const answered = page.waitForResponse(titleAsked("film-2"));
  await page.clock.runFor(pause);
  await answered;
  await expect.poll(async () => (await postersServed(page, session)).filter(isCinderPoster)).toHaveLength(1);

  await page.clock.resume();
  const picture = page.locator(".title-card__poster img");
  for (let visit = 0; visit < 2; visit += 1) {
    await cinder.click();
    await expect(page.getByRole("heading", { level: 1, name: "Cinder 1" })).toBeVisible();
    await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
    await page.goBack();
    await expect(cinder).toBeVisible();
  }

  // Home's lead and rows, a show's page and Back. The lead is the newest film, which the server gives no picture for.
  await page.getByRole("link", { name: "Octave" }).click();
  const lead = page.locator(".lead .type-card");
  await expect(lead).toBeVisible();
  const harbourCard = page.getByRole("region", { name: "Recently added" }).getByRole("link", { name: "The Harbour 2012", exact: true });
  await harbourCard.click();
  await expect(page.getByRole("heading", { level: 1, name: "The Harbour" })).toBeVisible();
  await page.goBack();
  await expect(harbourCard).toBeVisible();

  const served = await postersServed(page, session);
  expect(served.filter(isCinderPoster)).toHaveLength(1);
  expect(served.filter((path, index) => served.indexOf(path) !== index)).toEqual([]);
});
