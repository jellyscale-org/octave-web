import { expect, test, type Page } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { changesSent, chooseHarbourLights, chooseRow, field, film, holdAnswers, loseAnswers, matchAndQuery, matchWindow, openAsOperator, openWindow, row, show, steer, suggestionsAddress, useButton, windowButton } from "./rightFilm.ts";
import { fakeServerAddress } from "./servers.ts";
import { recordRequests, seedSignIn } from "./signIn.ts";
import { moreButton, moreRow } from "./titleMore.ts";

// Answers that come late, out of turn or not at all while an operator corrects a title's match.

const notKnown = "You can’t change this any more. Octave can’t tell if the film changed.";

const shownNow = (page: Page) => matchWindow(page).getByRole("region", { name: "Shown now" });
const tab = (page: Page, name: string) => page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true });

// The server makes the change, its answer is lost, and from then on this account is no operator.
async function loseAnswerAndRights(page: Page) {
  await page.route(matchAndQuery, async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    await route.fetch();
    await steer(page, { "fake-operator": "no" });
    await route.abort();
  });
}

test("a change whose answer is lost, by someone no longer an operator, is never told as not made", async ({ page }) => {
  await openAsOperator(page);
  await openWindow(page);
  await loseAnswerAndRights(page);
  await chooseHarbourLights(page);
  await expect(matchWindow(page).getByRole("alert")).toHaveText(notKnown);
  await expect(windowButton(page, "Check again")).toHaveCount(0);
  const close = windowButton(page, "Close").last();
  await expect(close).toBeFocused();
  await close.click();
  // It was made, and the page asked again by itself.
  await screenReady(page, "Harbour Lights");
  await moreButton(page).click();
  await expect(moreRow(page, "Mark as watched")).toBeVisible();
  await expect(chooseRow(page)).toHaveCount(0);
});

test("a show's window says the same of a show", async ({ page }) => {
  await openAsOperator(page, show);
  await openWindow(page);
  await loseAnswerAndRights(page);
  await row(page, /^Harbour Town/).click();
  await useButton(page).click();
  await expect(matchWindow(page).getByRole("alert")).toHaveText("You can’t change this any more. Octave can’t tell if the show changed.");
});

test("a change nothing could tell of is still not told as not made when a later search is refused", async ({ page }) => {
  await openAsOperator(page);
  await openWindow(page);
  await expect(shownNow(page)).toBeVisible();
  await loseAnswers(page, ["PUT"], { after: true });
  await loseAnswers(page, ["GET"]);
  await chooseHarbourLights(page);
  await expect(windowButton(page, "Check again")).toBeVisible();
  await steer(page, { "fake-operator": "no" });
  await field(page).fill("signal");
  await expect(matchWindow(page).getByRole("alert")).toHaveText(notKnown);
});

test("a change whose answer and rights are lost after the window closes says where to look", async ({ page }) => {
  await openAsOperator(page);
  await openWindow(page);
  await expect(shownNow(page)).toBeVisible();
  await loseAnswerAndRights(page);
  const release = await holdAnswers(page, ["PUT"]);
  await chooseHarbourLights(page);
  await page.keyboard.press("Escape");
  await expect(matchWindow(page)).toHaveCount(0);
  // A window opened again meanwhile knows no more than the first.
  await openWindow(page);
  release();
  await expect(page.locator(".toast")).toHaveText("Octave can’t tell if the film for ⁨The Quiet Coast⁩ changed. Open its page to check.");
  await expect(matchWindow(page).getByRole("alert")).toHaveText(notKnown);
});

test("a window opened again during a change stays open, and waits to show what came of it", async ({ page }) => {
  await openAsOperator(page);
  const sent = recordRequests(page);
  const release = await holdAnswers(page, ["PUT"]);
  await openWindow(page);
  await chooseHarbourLights(page);
  await page.keyboard.press("Escape");
  await expect(matchWindow(page)).toHaveCount(0);

  const suggested = page.waitForResponse(suggestionsAddress);
  await openWindow(page);
  await (await suggested).finished();
  // Nothing to choose, or to read as the film in use, that the change under way would make untrue.
  await expect(shownNow(page)).toHaveCount(0);
  await expect(matchWindow(page).getByRole("listitem")).toHaveCount(0);

  release();
  await expect(shownNow(page)).toContainText("Harbour Lights 2019");
  await expect(shownNow(page)).toContainText("You chose this.");
  await expect(row(page, /^Harbour Lights 2021/)).toBeVisible();
  await expect(row(page, /^Harbour Lights 2019/)).toHaveCount(0);
  expect(changesSent(sent)).toHaveLength(1);

  // It works as any other window does.
  await row(page, /^Harbour Lights 2021/).click();
  await useButton(page).click();
  await expect(matchWindow(page)).toHaveCount(0);
  expect(changesSent(sent)).toHaveLength(2);
});

// Types a search and then chooses a suggestion before the search is sent, on a clock that stands still. The search
// comes back while the change is out.
async function searchLandsDuringChange(page: Page, refusal: string): Promise<() => void> {
  await page.clock.install();
  await openAsOperator(page, film, { "fake-match-apply": refusal });
  const release = await holdAnswers(page, ["PUT"]);
  await openWindow(page);
  await expect(row(page, /^Harbour Lights 2019/)).toBeVisible();
  await page.clock.pauseAt(new Date(Date.now() + 60_000));
  await field(page).fill("signal");
  await chooseHarbourLights(page);
  const found = page.waitForResponse(suggestionsAddress);
  await field(page).press("Enter");
  await page.clock.runFor(400);
  await (await found).finished();
  await page.clock.runFor(1000);
  await expect(windowButton(page, "Changing…")).toBeVisible();
  return release;
}

test("a search that lands during a change waits, so its failure and Try again stay in view until the next step", async ({ page }) => {
  const release = await searchLandsDuringChange(page, "too-busy");
  release();
  await expect(matchWindow(page).getByRole("alert")).toHaveText("Couldn’t change the film. The page is as it was. Try again in a moment.");
  await expect(windowButton(page, "Try again")).toBeVisible();
  await expect(row(page, /^Harbour Lights 2019/)).toBeVisible();
  // Enter in the field asks for what is typed there after all.
  await field(page).press("Enter");
  await expect(matchWindow(page).getByRole("heading", { name: "Results from TMDB" })).toBeVisible();
  await expect(row(page, /^Signal Fires/)).toBeVisible();
  await expect(matchWindow(page).getByRole("alert")).toHaveCount(0);
});

test("a film that is gone is told of in the list it was chosen from, whatever a search found meanwhile", async ({ page }) => {
  const release = await searchLandsDuringChange(page, "match-not-found");
  release();
  await expect(matchWindow(page).getByRole("listitem")).toHaveText([/^TMDB no longer has ⁨Harbour Lights \(2019\)/, /^Harbour Lights 2021/, /^The Quiet Coast 1994/]);
  await expect(row(page, /^Harbour Lights 2021/)).toBeFocused();
});

test("suggestions asked for again for their pictures don't replace the one being changed to", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match-tokens": "first-expired", "fake-match-apply": "too-busy" });
  const release = await holdAnswers(page, ["PUT"]);
  let renew = () => {};
  const renewed = new Promise<void>((resolve) => {
    renew = resolve;
  });
  let asked = 0;
  await page.route(suggestionsAddress, async (route) => {
    asked += 1;
    if (asked === 1) return route.fallback();
    await renewed;
    const answer = await (await route.fetch()).json();
    await route.fulfill({ json: { ...answer, suggestions: answer.suggestions.filter(({ year }: { year: number }) => year !== 2019) } });
  });
  await openWindow(page);
  await expect.poll(() => asked).toBe(2);
  await chooseHarbourLights(page);
  const answered = page.waitForResponse(suggestionsAddress);
  renew();
  await (await answered).finished();
  await expect(windowButton(page, "Changing…")).toBeVisible();
  release();
  await expect(matchWindow(page).getByRole("alert")).toHaveText(/^Couldn’t change the film\./);
  await expect(windowButton(page, "Try again")).toBeVisible();
});

test("Home, Shows and Search, each seen before a change, show the new name after it without a reload", async ({ page }) => {
  await steer(page, { "fake-operator": "yes" });
  await seedSignIn(page, page.request);
  await page.goto(fakeServerAddress);
  await screenReady(page, "Home");
  let loads = 0;
  page.on("load", () => {
    loads += 1;
  });
  const listed = (name: RegExp) => page.getByRole("main").getByRole("link", { name });
  const search = page.getByRole("searchbox", { name: "Search" });
  const before = /^The Harbour\b/;
  const after = /^Harbour Town\b/;
  await expect(listed(before)).toBeVisible();
  await tab(page, "Shows").click();
  await screenReady(page, "Shows");
  await expect(listed(before)).toBeVisible();
  await search.fill("harbour");
  await expect(page).toHaveURL(/harbour/);
  await expect(listed(before)).toBeVisible();
  await expect(listed(after)).toHaveCount(0);
  await listed(before).click();
  await screenReady(page, show.name);

  await openWindow(page);
  await row(page, /^Harbour Town/).click();
  await useButton(page).click();
  await screenReady(page, "Harbour Town");

  await tab(page, "Home").click();
  await screenReady(page, "Home");
  await expect(listed(after)).toBeVisible();
  await expect(listed(before)).toHaveCount(0);
  await tab(page, "Shows").click();
  await screenReady(page, "Shows");
  await expect(listed(after)).toBeVisible();
  await expect(listed(before)).toHaveCount(0);
  await search.fill("harbour");
  await expect(page).toHaveURL(/harbour/);
  await expect(listed(after)).toBeVisible();
  await expect(listed(before)).toHaveCount(0);
  expect(loads).toBe(0);
});
