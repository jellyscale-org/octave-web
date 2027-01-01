import { expect, test } from "@playwright/test";
import { screenReady } from "./ready.ts";
import { changesSent, chooseHarbourLights, chooseRow, field, film, heard, holdAnswers, loseAnswers, matchAndQuery, matchWindow, openAsOperator, openWindow, phone, row, show, steer, suggestionsAddress, useButton, windowButton } from "./rightFilm.ts";
import { fakeServerAddress } from "./servers.ts";
import { endAtServer, recordRequests, signInButton } from "./signIn.ts";
import { moreButton, moreRow } from "./titleMore.ts";

const alert = "alert";

test("two quick presses send one change, and it says so while it is out", async ({ page }) => {
  await openAsOperator(page);
  const sent = recordRequests(page);
  const release = await holdAnswers(page, ["PUT"]);
  await openWindow(page);
  await row(page, /^Harbour Lights 2019/).click();
  await useButton(page).dblclick();
  await expect(windowButton(page, "Changing…")).toBeFocused();
  await page.keyboard.press("Enter");
  // Another row can't be opened over the one being used.
  await row(page, /^Harbour Lights 2021/).click();
  await expect(windowButton(page, "Changing…")).toBeVisible();
  release();
  await expect(matchWindow(page)).toHaveCount(0);
  expect(changesSent(sent)).toHaveLength(1);
});

for (const [way, methods] of [["a choice", ["PUT"]], ["matching automatically", ["DELETE"]]] as const) {
  test(`${way} whose answer is lost but which worked is told as done`, async ({ page }) => {
    await openAsOperator(page, film, { "fake-match-file-id": "20002" });
    await openWindow(page);
    if (methods[0] === "PUT") await loseAnswers(page, methods, { after: true });
    await chooseHarbourLights(page);
    await expect(matchWindow(page)).toHaveCount(0);
    await screenReady(page, "Harbour Lights");
    if (methods[0] === "PUT") return;
    await loseAnswers(page, methods, { after: true });
    await openWindow(page);
    await windowButton(page, "Match automatically").click();
    await expect(heard(page, "Now shown as Harbour Lights, 2021")).toHaveCount(1);
  });
}

test("a choice whose answer is lost and which didn't work offers Try again, with the version read since", async ({ page }) => {
  const seed = await openAsOperator(page);
  await openWindow(page);
  await loseAnswers(page, ["PUT"]);
  // Someone else changes the match meanwhile, so the version this window opened with no longer counts.
  await page.request.post(`${fakeServerAddress}fake/match?session=${seed.session}&title=${film.id}&record=20004`);
  await chooseHarbourLights(page);
  await expect(matchWindow(page).getByRole(alert)).toHaveText("Couldn’t change the film. The page is as it was. Try again in a moment.");
  await expect(windowButton(page, "Try again")).toBeFocused();
  await page.unroute(matchAndQuery);
  await windowButton(page, "Try again").click();
  await screenReady(page, "Harbour Lights");
});

test("keeping the film already in use by hand is only told as done once the match says it was chosen", async ({ page }) => {
  await openAsOperator(page);
  await openWindow(page);
  await loseAnswers(page, ["PUT"]);
  await field(page).fill("the quiet coast 1961");
  await row(page, /^The Quiet Coast 1961/).click();
  await useButton(page).click();
  await expect(matchWindow(page).getByRole(alert)).toHaveText(/^Couldn’t change the film\./);
  await page.unroute(matchAndQuery);
  await windowButton(page, "Try again").click();
  await expect(matchWindow(page)).toHaveCount(0);
  await openWindow(page);
  await expect(matchWindow(page)).toContainText("You chose this.");
});

test("when nothing can say whether it changed, the window says so and checks again on request", async ({ page }) => {
  await openAsOperator(page);
  await openWindow(page);
  await expect(matchWindow(page)).toContainText("Shown now");
  await loseAnswers(page, ["PUT"], { after: true });
  await loseAnswers(page, ["GET"]);
  await chooseHarbourLights(page);
  const message = matchWindow(page).getByRole(alert);
  await expect(message).toHaveText("Octave can’t tell if the film changed. Check that this device is online, then check again.");
  await windowButton(page, "Check again").click();
  await expect(message).toHaveText(/^Octave can’t tell/);
  await page.unroute(matchAndQuery);
  await windowButton(page, "Check again").click();
  await expect(matchWindow(page)).toHaveCount(0);
  await expect(heard(page, "Now shown as Harbour Lights, 2019")).toHaveCount(1);
});

test("checking again finds a change that never happened, and offers it once more", async ({ page }) => {
  await openAsOperator(page);
  await openWindow(page);
  await expect(matchWindow(page)).toContainText("Shown now");
  await loseAnswers(page, ["PUT", "GET"]);
  await chooseHarbourLights(page);
  await expect(windowButton(page, "Check again")).toBeVisible();
  await page.unroute(matchAndQuery);
  await windowButton(page, "Check again").click();
  await expect(matchWindow(page).getByRole(alert)).toHaveText(/^Couldn’t change the film\./);
  await windowButton(page, "Try again").click();
  await screenReady(page, "Harbour Lights");
});

const refusals = {
  "too-busy": "Try again in a moment.",
  "metadata-provider-unavailable": "TMDB may be busy. Try again in a moment.",
  "metadata-provider-not-configured": `${new URL(fakeServerAddress).host} has no TMDB key any more. Add one to its deployment, then try again.`,
  "invalid-request": "Try again in a moment.",
};
for (const [reason, why] of Object.entries(refusals)) {
  test(`a choice refused as ${reason} leaves the page as it was`, async ({ page }) => {
    await openAsOperator(page, film, { "fake-match-apply": reason });
    await openWindow(page);
    await chooseHarbourLights(page);
    await expect(matchWindow(page).getByRole(alert)).toHaveText(`Couldn’t change the film. The page is as it was. ${why}`);
    await expect(windowButton(page, "Try again")).toBeFocused();
    await page.keyboard.press("Escape");
    await screenReady(page, film.name);
  });
}

test("matching automatically that fails says so under its own button", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match-reset": "metadata-provider-unavailable" });
  await openWindow(page);
  await chooseHarbourLights(page);
  await expect(matchWindow(page)).toHaveCount(0);
  await openWindow(page);
  await windowButton(page, "Match automatically").click();
  await expect(matchWindow(page).getByRole(alert)).toHaveText("Couldn’t match it automatically. Nothing was changed. TMDB may be busy. Try again in a moment.");
  await expect(windowButton(page, "Match automatically")).toBeFocused();
});

test("a title changed meanwhile closes the open row and reads the match and the suggestions again", async ({ page }) => {
  const seed = await openAsOperator(page);
  await openWindow(page);
  await row(page, /^Harbour Lights 2019/).click();
  await page.request.post(`${fakeServerAddress}fake/match?session=${seed.session}&title=${film.id}&record=20004`);
  await useButton(page).click();
  const message = matchWindow(page).getByRole(alert);
  await expect(message).toHaveText("This title changed while you were choosing. Nothing was changed. These are new suggestions.");
  await expect(message).toBeFocused();
  await expect(useButton(page)).toHaveCount(0);
  await expect(matchWindow(page).getByRole("region", { name: "Shown now" })).toContainText("Signal Fires");
  await chooseHarbourLights(page);
  await screenReady(page, "Harbour Lights");
});

test("a film the provider no longer has leaves the list for good, a message stands in its place, and focus goes to the next", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match-apply": "match-not-found" });
  await openWindow(page);
  await chooseHarbourLights(page);
  const message = matchWindow(page).getByRole(alert);
  await expect(message).toHaveText("TMDB no longer has ⁨Harbour Lights (2019)⁩. Nothing was changed. Choose another.");
  await expect(matchWindow(page).getByRole("listitem")).toHaveText([/^TMDB no longer has/, /^Harbour Lights 2021/, /^The Quiet Coast 1994/]);
  await expect(row(page, /^Harbour Lights 2021/)).toBeFocused();
  await row(page, /^Harbour Lights 2021/).click();
  await expect(message).toHaveCount(0);
  await field(page).fill("harbour");
  await expect(matchWindow(page).getByRole("heading", { name: "Results from TMDB" })).toBeVisible();
  await expect(row(page, /^Harbour Lights 2019/)).toHaveCount(0);
  await expect(row(page, /^Harbour Lights 2021/)).toBeVisible();
});

for (const size of [{ width: 1440, height: 900 }, phone]) {
  test(`at ${size.width} px, far down a long list, what became of a film and the row focus goes to are both in view`, async ({ page }) => {
    await page.setViewportSize(size);
    await openAsOperator(page, film, { "fake-match-apply": "match-not-found", "fake-match-suggestions": "many" });
    await openWindow(page);
    await row(page, /^Ferry Night 8 /).click();
    await useButton(page).click();
    const items = matchWindow(page).getByRole("listitem");
    await expect(items.filter({ hasText: "TMDB no longer has" })).toBeInViewport({ ratio: 0.99 });
    await expect(row(page, /^Ferry Night 9 /)).toBeFocused();
    await expect(row(page, /^Ferry Night 9 /)).toBeInViewport({ ratio: 0.99 });

    // The last one has none after it, so focus goes to the one before.
    await row(page, /^Ferry Night 12 /).click();
    await useButton(page).click();
    await expect(items.last()).toHaveText(/^TMDB no longer has ⁨Ferry Night 12 /);
    await expect(items.last()).toBeInViewport({ ratio: 0.99 });
    await expect(row(page, /^Ferry Night 11 /)).toBeFocused();
    await expect(row(page, /^Ferry Night 11 /)).toBeInViewport({ ratio: 0.99 });
  });
}

test("when the only film suggested is no longer there, focus goes to the search field", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match-apply": "match-not-found", "fake-match-suggestions": "one" });
  await openWindow(page);
  await chooseHarbourLights(page);
  await expect(field(page)).toBeFocused();
  await expect(matchWindow(page).getByRole("listitem")).toHaveText([/^TMDB no longer has/]);
  // It was suggested, so nothing says or reads out that there were no suggestions.
  await expect(matchWindow(page)).not.toContainText("No suggestions");
});

test("someone no longer an operator is told so, and the row leaves More", async ({ page }) => {
  await openAsOperator(page);
  await openWindow(page);
  await row(page, /^Harbour Lights 2019/).click();
  await steer(page, { "fake-operator": "no" });
  await useButton(page).click();
  await expect(matchWindow(page).getByRole(alert)).toHaveText("You can’t change this any more. Nothing was changed.");
  await expect(matchWindow(page).getByRole("listitem")).toHaveCount(0);
  const close = matchWindow(page).getByRole("button", { name: "Close", exact: true }).last();
  await expect(close).toBeFocused();
  await close.click();
  await expect(moreButton(page)).toBeFocused();
  await moreButton(page).click();
  await expect(moreRow(page, "Mark as watched")).toBeVisible();
  await expect(chooseRow(page)).toHaveCount(0);
});

test("a match that doesn't load takes the window's place, and Try again brings it", async ({ page }) => {
  await openAsOperator(page, show, { "fake-match-get": "failed" });
  await openWindow(page);
  await expect(matchWindow(page).getByRole(alert)).toHaveText("Couldn’t load this show’s match");
  await expect(matchWindow(page)).toContainText("Nothing on the page has changed.");
  await expect(field(page)).toHaveCount(0);
  await page.context().clearCookies({ name: "fake-match-get" });
  await windowButton(page, "Try again").click();
  await expect(row(page, /^Harbour Town/)).toBeVisible();
  await expect.poll(() => matchWindow(page).evaluate((dialog) => dialog.contains(document.activeElement))).toBe(true);
});

test("suggestions and results that don't load say so in their place, and Try again asks again", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match-suggest": "metadata-provider-unavailable", "fake-match-search": "metadata-provider-unavailable" });
  await openWindow(page);
  const message = matchWindow(page).getByRole(alert);
  await expect(message).toHaveText("Couldn’t load suggestions");
  await expect(matchWindow(page)).toContainText("TMDB may be busy. Nothing on the page has changed.");
  await expect(matchWindow(page).getByRole("region", { name: "Shown now" })).toContainText("The Quiet Coast");
  await field(page).fill("signal");
  await expect(message).toHaveText("Couldn’t load results");
  await page.context().clearCookies({ name: "fake-match-search" });
  await windowButton(page, "Try again").click();
  await expect(row(page, /^Signal Fires/)).toBeVisible();
  await expect(field(page)).toHaveValue("signal");
});

test("a change goes on after the window closes, and the page shows it", async ({ page }) => {
  await openAsOperator(page);
  const release = await holdAnswers(page, ["PUT"]);
  await openWindow(page);
  await chooseHarbourLights(page);
  await page.keyboard.press("Escape");
  await expect(matchWindow(page)).toHaveCount(0);
  await expect(moreButton(page)).toBeFocused();
  release();
  await screenReady(page, "Harbour Lights");
  await expect(heard(page, "Now shown as Harbour Lights, 2019")).toHaveCount(1);
  await expect(page.locator(".toast")).toHaveCount(0);
});

test("a change that fails after the window closes is told in a notice that names the title", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match-apply": "too-busy" });
  const release = await holdAnswers(page, ["PUT"]);
  await openWindow(page);
  await chooseHarbourLights(page);
  await page.keyboard.press("Escape");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home", exact: true }).click();
  await screenReady(page, "Home");
  release();
  await expect(page.locator(".toast")).toHaveText("Couldn’t change the film for ⁨The Quiet Coast⁩. Its page is as it was.");
});

test("a change nothing can tell of after the window closes says where to look", async ({ page }) => {
  await openAsOperator(page, show);
  await openWindow(page);
  await expect(matchWindow(page)).toContainText("Shown now");
  await loseAnswers(page, ["GET"]);
  await loseAnswers(page, ["PUT"]);
  const release = await holdAnswers(page, ["PUT"]);
  await row(page, /^Harbour Town/).click();
  await useButton(page).click();
  await page.keyboard.press("Escape");
  release();
  await expect(page.locator(".toast")).toHaveText("Octave can’t tell if the show for ⁨The Harbour⁩ changed. Open its page to check.");
});

test("a change that lands while Home is open renames the title there", async ({ page }) => {
  await openAsOperator(page, film, { "fake-continue": "yes" });
  const release = await holdAnswers(page, ["PUT"]);
  await openWindow(page);
  await chooseHarbourLights(page);
  await page.keyboard.press("Escape");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home", exact: true }).click();
  const continued = page.getByRole("region", { name: "Continue watching" });
  await expect(continued).toContainText("The Quiet Coast");
  release();
  await expect(continued).toContainText("Harbour Lights");
  await expect(page.getByRole("main")).not.toContainText("The Quiet Coast");
});

test("a title gone from the server shows the page's own words for it", async ({ page }) => {
  await openAsOperator(page, film, { "fake-match-apply": "title-not-found" });
  await openWindow(page);
  await page.route(`**/api/v1/titles/${film.id}`, (route) => route.fulfill({ status: 404, json: { service: "jellyscale", reason: "title-not-found", action: "reload" } }));
  await chooseHarbourLights(page);
  await expect(matchWindow(page)).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Home|Films/ }).first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: film.name })).toHaveCount(0);
});

test("a sign-in the server ended leads to signing in again", async ({ page }) => {
  const seed = await openAsOperator(page);
  await openWindow(page);
  await row(page, /^Harbour Lights 2019/).click();
  await endAtServer(page.request, seed);
  await useButton(page).click();
  await expect(signInButton(page)).toBeVisible();
});

test("a window that can't be opened says so, and focus stays on More", async ({ page }) => {
  await openAsOperator(page);
  await page.route(/assets\/MatchWindow.*\.(js|css)$/, (route) => route.abort());
  // The app reloads once by itself for a part a newer release has replaced; this one has just done so.
  await page.context().setOffline(true);
  await moreButton(page).click();
  await chooseRow(page).click();
  await expect(page.locator(".toast")).toHaveText("Couldn’t open “Choose the right film”. Check that this device is online, then try again.");
  await expect(moreButton(page)).toBeFocused();
  await page.context().setOffline(false);
  await page.unroute(/assets\/MatchWindow.*\.(js|css)$/);
  await openWindow(page);
});

test("nothing arrives into a window opened again", async ({ page }) => {
  await openAsOperator(page);
  let release = () => {};
  const slow = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(suggestionsAddress, async (route) => {
    if (new URL(route.request().url()).searchParams.get("q") === "signal") await slow;
    await route.fallback().catch(() => undefined);
  });
  await openWindow(page);
  await field(page).fill("signal");
  await page.waitForRequest(suggestionsAddress);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(matchWindow(page)).toHaveCount(0);
  await openWindow(page);
  release();
  await page.waitForLoadState("networkidle");
  await expect(field(page)).toHaveValue("");
  await expect(matchWindow(page).getByRole("listitem")).toHaveCount(3);
});
