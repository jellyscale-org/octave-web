import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { initialScreenReady, screenReady } from "./ready.ts";
import { appAddress } from "./servers.ts";
import { watchPolicy } from "./violations.ts";

const wcagTags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

function row(page: Page, name: string) {
  return page.getByRole("region", { name });
}

function scrollOffsets(track: Locator) {
  return track.evaluate((element) => ({ page: Math.round(window.scrollY), row: Math.round(element.scrollLeft) }));
}

test("a keyboard-only journey reaches the lead's Play, then a title's page", async ({ page }) => {
  const violations = await watchPolicy(page);
  await page.goto(appAddress, { waitUntil: "networkidle" });
  await initialScreenReady(page, "Home");

  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();

  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Play Saltmarsh Radio" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Details" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Saltmarsh Radio" })).toBeFocused();

  await page.goBack();
  await expect(page.getByRole("link", { name: "Details" })).toBeFocused();
  expect(await violations()).toEqual([]);
});

test("in a wide window, a lead with a wide picture shows it, and its Play and Details are reached by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(appAddress);
  await initialScreenReady(page, "Home");
  const lead = page.getByRole("region", { name: "Saltmarsh Radio" });
  await expect.poll(() => lead.locator("img").evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);

  await page.getByRole("main").focus();
  await page.keyboard.press("Tab");
  await expect(lead.getByRole("button", { name: "Play Saltmarsh Radio" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(lead.getByRole("link", { name: "Details" })).toBeFocused();
});

test("in a sideways window the lead takes the compact stage, and its Play and Details are reached by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await page.goto(appAddress);
  await initialScreenReady(page, "Home");
  const lead = page.getByRole("region", { name: "Saltmarsh Radio" });
  // The stage's picture is drawn, not only asked for.
  await expect.poll(() => lead.locator("img").evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);

  await page.getByRole("main").focus();
  await page.keyboard.press("Tab");
  await expect(lead.getByRole("button", { name: "Play Saltmarsh Radio" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(lead.getByRole("link", { name: "Details" })).toBeFocused();
});

test("a classic scrollbar's width never draws the lead's compact stage before the wide one", async ({ page }) => {
  await page.setViewportSize({ width: 1015, height: 900 });
  // A classic scrollbar: the script's clientWidth leaves it out while the media queries count it, as real ones do.
  await page.addInitScript(() => {
    const drawn: string[] = [];
    (window as unknown as { drawnForms: string[] }).drawnForms = drawn;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          for (const card of [node, ...node.querySelectorAll(".title-card, .stacked")]) {
            if (card.classList.contains("stacked")) drawn.push("stacked");
            else if (card.classList.contains("title-card--compact")) drawn.push("compact");
            else if (card.classList.contains("title-card")) drawn.push("wide");
          }
        }
      }
    });
    observer.observe(document, { childList: true, subtree: true });
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, "clientWidth");
    Object.defineProperty(Element.prototype, "clientWidth", {
      get() {
        if (this === document.documentElement) return 1000;
        return descriptor?.get?.call(this);
      },
      configurable: true,
    });
  });
  await page.goto(appAddress);
  await expect(row(page, "Saltmarsh Radio").getByRole("button", { name: "Play Saltmarsh Radio" })).toBeVisible();
  const drawn = await page.evaluate(() => [...new Set((window as unknown as { drawnForms: string[] }).drawnForms)]);
  expect(drawn).toEqual(["wide"]);
});

test("Continue watching holds the titles after the lead's; a picture resumes and its title opens the page", async ({ page }) => {
  await page.goto(appAddress);
  const continueWatching = row(page, "Continue watching");
  await expect(continueWatching.getByText("7 more")).toBeVisible();
  await expect(continueWatching.getByRole("link", { name: /Saltmarsh Radio/ })).toHaveCount(0);

  await continueWatching.getByRole("link", { name: "Resume The Long Quiet 1 h 56 min, 24 min left" }).click();
  await expect(page).toHaveURL(/#\/watch\/the-long-quiet$/);

  await page.goBack();
  await continueWatching.getByRole("link", { name: "The Long Quiet", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "The Long Quiet" })).toBeVisible();
});

test.describe("at a known time", () => {
  test.use({ locale: "en-GB", timezoneId: "UTC" });

  test("the lead's Play carries the running time and when it ends, and the time moves on each minute", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-01T22:30:00Z") });
    await page.goto(appAddress);
    const lead = page.getByRole("region", { name: "Saltmarsh Radio" });
    await expect(lead.getByText("52 min, ends at 23:22", { exact: true })).toBeVisible();
    await expect(lead.getByRole("button", { name: "Play Saltmarsh Radio, 52 minutes, ends at 23:22", exact: true })).toBeVisible();
    // The first release's play button carries no place, so no progress ring stands on it.
    await expect(lead.getByRole("progressbar")).toHaveCount(0);

    await page.clock.runFor(60_000);
    await expect(lead.getByRole("button", { name: "Play Saltmarsh Radio, 52 minutes, ends at 23:23", exact: true })).toBeVisible();
  });

  test("the lead shows its title, its one-line note, its play button and Details alone", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(appAddress);
    const lead = page.getByRole("region", { name: "Saltmarsh Radio" });
    await expect(lead.getByRole("heading", { level: 2, name: "Saltmarsh Radio" })).toBeVisible();
    await expect(lead.getByText("The storm cuts the coast road.")).toBeVisible();
    await expect(lead.getByRole("button", { name: /^Play Saltmarsh Radio/ })).toBeVisible();
    await expect(lead.getByRole("link", { name: "Details", exact: true })).toBeVisible();
    // No episode line and no fact line: the episode and the facts belong on the title's own page.
    await expect(lead.locator(".title-card__label, .title-card__facts")).toHaveCount(0);
    await expect(lead.getByText(/Season \d+, episode \d+:/)).toHaveCount(0);
    await expect(lead.getByText(/^Show ·/)).toHaveCount(0);
  });

  test("the lead's words, the top bar's words and the rows share one left edge, and the rows begin below the stage", async ({ page }) => {
    for (const width of [320, 390, 412, 720, 900, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(appAddress);
      await screenReady(page, "Home");
      const lefts = await page.evaluate(() => {
        const leftOf = (selector: string) => {
          const element = document.querySelector(selector);
          return element === null ? Number.NaN : Math.round(element.getBoundingClientRect().left);
        };
        const header = document.querySelector(".header");
        const heading = [...document.querySelectorAll("h2")].find((element) => element.textContent === "Continue watching");
        const play = document.querySelector(".lead .play-button");
        return {
          edge: header === null ? Number.NaN : Math.round(header.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(header).paddingLeft)),
          title: leftOf(".lead .title-card__name"),
          note: leftOf(".lead .card-description"),
          play: leftOf(".lead .play-button"),
          rows: heading === undefined ? Number.NaN : Math.round(heading.getBoundingClientRect().left),
          gapBelowPlay: heading === undefined || play === null
            ? Number.NaN
            : Math.round(heading.getBoundingClientRect().top - play.getBoundingClientRect().bottom),
        };
      });
      const where = `${width} px`;
      // The design's one edge: 4% of the window, never under 16 px nor over 56 px.
      expect(lefts.edge, where).toBe(Math.min(56, Math.max(16, Math.round(width * 0.04))));
      expect(lefts.title, where).toBe(lefts.edge);
      expect(lefts.note, where).toBe(lefts.edge);
      expect(lefts.play, where).toBe(lefts.edge);
      expect(lefts.rows, where).toBe(lefts.edge);
      // Under a stage, the design's 48 px inside its foot and the rows' own 16 px above their heading; stacked, the
      // words end the lead and the section's gap below them is its foot.
      if (width >= 900) expect(lefts.gapBelowPlay, where).toBe(64);
      if (width < 900) expect(lefts.gapBelowPlay, where).toBeGreaterThanOrEqual(32);
    }
  });
});

for (const input of ["keyboard", "mouse"] as const) {
  test(`Back returns to the same card and scroll position after using the ${input}`, async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 500 });
    await page.goto(appAddress);
    // Signal Fires is also on Continue watching, with the same page address.
    const recent = row(page, "Recently added");
    const track = recent.getByRole("list");
    const card = recent.getByRole("link", { name: /^Signal Fires/ });
    await card.evaluate((element) => element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }));
    await expect.poll(async () => (await scrollOffsets(track)).row).toBeGreaterThan(0);
    const before = await scrollOffsets(track);
    expect(before.page).toBeGreaterThan(0);

    if (input === "mouse") await card.click();
    if (input === "keyboard") {
      await card.focus();
      await page.keyboard.press("Enter");
    }
    await expect(page.getByRole("heading", { level: 1, name: "Signal Fires" })).toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    // A reload forgets everything the page held in memory.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Signal Fires" })).toBeVisible();

    await page.goBack();
    await expect(card).toBeFocused();
    await expect.poll(() => scrollOffsets(track)).toEqual(before);

    await page.goForward();
    await expect(page.getByRole("heading", { level: 1, name: "Signal Fires" })).toBeVisible();
    await page.goBack();
    await expect(card).toBeFocused();
    await expect.poll(() => scrollOffsets(track)).toEqual(before);
  });
}

test("refreshing Home keeps the focused card and both scroll positions, also after Back and Forward", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 500 });
  await page.goto(appAddress);
  const recent = row(page, "Recently added");
  const track = recent.getByRole("list");
  await recent.getByRole("link", { name: /^Northbound/ }).focus();
  // Keys only and nothing activated: along the row to the second link to Signal Fires.
  for (let press = 0; press < 8; press += 1) await page.keyboard.press("ArrowRight");
  const card = recent.getByRole("link", { name: /^Signal Fires/ });
  await expect(card).toBeFocused();
  // Wait for the sliding row to come to rest.
  let last = -1;
  await expect.poll(async () => {
    const previous = last;
    last = (await scrollOffsets(track)).row;
    return last > 0 && last === previous;
  }).toBe(true);
  const before = await scrollOffsets(track);
  expect(before.page).toBeGreaterThan(0);

  await page.reload();
  await expect(card).toBeFocused();
  await expect.poll(() => scrollOffsets(track)).toEqual(before);

  await page.getByRole("link", { name: "Films", exact: true }).evaluate((link) => {
    if (link instanceof HTMLElement) link.click();
  });
  await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeFocused();
  await page.goBack();
  await expect.poll(() => scrollOffsets(track)).toEqual(before);
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeVisible();
  await page.reload();
  await screenReady(page, "Films");
  await page.goBack();
  await expect(card).toBeFocused();
  await expect.poll(() => scrollOffsets(track)).toEqual(before);
});

test("a poster opens its title's page", async ({ page }) => {
  await page.goto(appAddress);
  await page.getByRole("link", { name: /^Northbound / }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Northbound" })).toBeVisible();
});

test("the search box takes a query to the search page", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const box = page.getByRole("combobox", { name: "Search films and shows" });
  await box.fill("low tide");
  await box.press("Enter");
  await expect(page).toHaveURL(/#\/search\?q=low(%20|\+)tide$/);
});

test("arrow keys move within a row and Down reaches the next row", async ({ page }) => {
  await page.goto(appAddress);
  await row(page, "Continue watching").getByRole("link", { name: /^Resume The Long Quiet/ }).focus();

  await page.keyboard.press("ArrowRight");
  await expect(page.locator(":focus")).toHaveAccessibleName(/Signal Fires/);
  await page.keyboard.press("End");
  await expect(page.locator(":focus")).toHaveAccessibleName(/Winter Light/);
  await expect(page.locator(":focus")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(":focus")).toHaveAccessibleName(/Under the Same Roof/);

  await page.keyboard.press("ArrowDown");
  await expect(row(page, "Recently added").locator(":focus")).toHaveCount(1);
});

test("a scrolled row keeps every card name available", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto(appAddress);
  const continueWatching = row(page, "Continue watching");
  await continueWatching.getByRole("button", { name: "Scroll Continue watching forward" }).click();
  await expect(continueWatching.getByRole("button", { name: "Scroll Continue watching back" })).toBeEnabled();

  // Winter Light is beyond the edge but still there to be read and reached.
  const snapshot = await continueWatching.ariaSnapshot();
  expect(snapshot).toContain('link "Winter Light"');
});

test("the arrows page a row by the whole cards in view, and are dimmed at its ends", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(appAddress);
  const recent = row(page, "Recently added");
  const back = recent.getByRole("button", { name: "Scroll Recently added back" });
  const forward = recent.getByRole("button", { name: "Scroll Recently added forward" });
  // One evaluate on the row: in Firefox, evaluateAll inside a role locator crashes the page after a scroll.
  const wholeInView = () => recent.evaluate((section) => Array.from(section.querySelectorAll("li")).flatMap((item, index) => {
    const box = item.getBoundingClientRect();
    return box.left >= 0 && box.right <= window.innerWidth ? [index] : [];
  }));

  await recent.scrollIntoViewIfNeeded();
  await expect(back).toBeDisabled();
  const first = await wholeInView();
  expect(first[0]).toBe(0);
  // One card is always cut at the window's edge while more follow.
  await expect(recent.getByRole("listitem").nth(first.length)).not.toBeInViewport({ ratio: 1 });
  await expect(recent.getByRole("listitem").nth(first.length)).toBeInViewport();

  await forward.click();
  await expect.poll(async () => (await wholeInView())[0]).toBe(first.length);
  await expect(back).toBeEnabled();

  // Page to the end, letting each scroll settle before reading the arrows again.
  const settle = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await settle();
  while (await forward.isEnabled()) {
    const previous = (await wholeInView())[0];
    await forward.click();
    await expect.poll(async () => (await wholeInView())[0]).not.toBe(previous);
    await settle();
  }
  await expect(recent.getByRole("listitem").last()).toBeInViewport({ ratio: 1 });
  await back.click();
  await expect(forward).toBeEnabled();
});

test("Shift and the wheel scroll a row, and the plain wheel scrolls the page", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(appAddress);
  const track = row(page, "Continue watching").getByRole("list");
  await track.hover();
  const start = await scrollOffsets(track);

  await page.mouse.wheel(0, 200);
  await expect.poll(async () => (await scrollOffsets(track)).page).toBeGreaterThan(start.page);
  expect((await scrollOffsets(track)).row).toBe(0);

  await track.hover();
  const before = await scrollOffsets(track);
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 300);
  await page.keyboard.up("Shift");
  await expect.poll(async () => (await scrollOffsets(track)).row).toBeGreaterThan(0);
  expect((await scrollOffsets(track)).page).toBe(before.page);
});

// At 390 wide, Tab reaches every control, each wholly in view and clear of the header.
for (const size of [{ width: 390, height: 844 }]) {
  test(`at ${size.width} by ${size.height} Tab reaches every Home control in view`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize(size);
    await page.goto(appAddress);
    await initialScreenReady(page, "Home");
    // The lead's note is one short line above the button, so Play is on the first screen.
    await expect(page.getByRole("button", { name: "Play Saltmarsh Radio" })).toBeInViewport({ ratio: 1 });

    const last = "Northbound 1 h 38 min, no picture";
    const reached: string[] = [];
    while (!reached.includes(last) && reached.length < 30) {
      await page.keyboard.press("Tab");
      const focused = page.locator(":focus");
      const name = await focused.evaluate((element) => {
        const label = element instanceof HTMLInputElement ? element.labels?.[0]?.textContent : null;
        return element.getAttribute("aria-label") ?? label ?? element.textContent?.trim() ?? "";
      });
      reached.push(name);
      if (name === "Skip to content") continue;
      // Wholly in the window, to the pixel, and nothing sticky covers it.
      await expect.poll(() => focused.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const inside = box.left >= -1 && box.top >= -1 && box.right <= window.innerWidth + 1 && box.bottom <= window.innerHeight + 1;
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return inside && hit !== null && (element.contains(hit) || hit.contains(element));
      }), name).toBe(true);
    }
    expect(reached).toEqual(expect.arrayContaining([
      "Home", "Films", "Shows", "Search", "Account: Robin",
      expect.stringMatching(/^Play Saltmarsh Radio,\s?52 min, ends at /), "Details",
      "Scroll Continue watching forward", "Resume The Long Quiet 1 h 56 min, 24 min left", "The Long Quiet",
      "See all Recently added", "Scroll Recently added forward", last,
    ]));
    const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(pageOverflow).toBeLessThanOrEqual(0);
  });
}

for (const width of [320, 640]) {
  test(`at ${width} px the page never scrolls sideways and keeps every header control`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await page.goto(appAddress);
    await screenReady(page, "Home");
    const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(pageOverflow).toBeLessThanOrEqual(0);
    await expect(page.getByRole("button", { name: "Account: Robin" })).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "Play Saltmarsh Radio" })).toBeInViewport({ ratio: 1 });
  });
}

// Narrow, the wordmark goes, and the links, the search and the account share one row on one ground: no part carries a
// box of its own, and the account button takes no ring until the keyboard reaches it.
test("at 390 px the top bar is one 64 px row with every control", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const header = await page.locator(".header").boundingBox();
  expect(header?.height).toBe(64);
  await expect(page.locator(".header__brandwrap")).toBeHidden();
  await expect(page.getByRole("link", { name: "Home" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("link", { name: "Films" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("link", { name: "Shows" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("link", { name: "Search", exact: true })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole("button", { name: "Account: Robin" })).toBeInViewport({ ratio: 1 });
  // The links, the search and the account sit on the same line.
  const line = await page.evaluate(() => {
    const middleOf = (selector: string) => {
      const box = document.querySelector(selector)?.getBoundingClientRect();
      return box === undefined ? Number.NaN : Math.round(box.top + box.height / 2);
    };
    return { nav: middleOf(".header__nav"), search: middleOf(".header__search-link"), account: middleOf(".header__account") };
  });
  expect(line.search).toBe(line.nav);
  expect(line.account).toBe(line.nav);
});

// The account button's disc is the control tone; a border would read as focus before the keyboard ever arrives.
test("the account button takes no ring until the keyboard reaches it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const account = page.getByRole("button", { name: "Account: Robin" });
  const atRest = await account.evaluate((element) => {
    const style = getComputedStyle(element);
    return { borderColor: style.borderColor, outlineStyle: style.outlineStyle, boxShadow: style.boxShadow };
  });
  expect(atRest).toEqual({ borderColor: "rgba(0, 0, 0, 0)", outlineStyle: "none", boxShadow: "none" });

  await page.getByRole("link", { name: "Shows" }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Search", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(account).toBeFocused();
  expect(await account.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
});

// Details stays beside Play and never drops to a line of its own; it is named for the screen reader, in a tooltip for
// the pointer and the keyboard.
for (const width of [320, 390, 412]) {
  test(`at ${width} px Details is a named round button on the play button's line`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await page.goto(appAddress);
    await screenReady(page, "Home");
    const play = page.getByRole("button", { name: /^Play Saltmarsh Radio/ });
    const details = page.getByRole("link", { name: "Details", exact: true });
    await expect(details).toBeVisible();
    const playBox = await play.boundingBox();
    const detailsBox = await details.boundingBox();
    if (!playBox || !detailsBox) throw new Error("no play button or Details to measure");
    expect(Math.round(detailsBox.width)).toBe(44);
    expect(Math.round(detailsBox.height)).toBe(44);
    expect(detailsBox.x).toBeGreaterThanOrEqual(playBox.x + playBox.width);
    const playMiddle = playBox.y + playBox.height / 2;
    const detailsMiddle = detailsBox.y + detailsBox.height / 2;
    expect(Math.abs(playMiddle - detailsMiddle)).toBeLessThanOrEqual(2);

    await details.hover();
    await expect(page.getByText("Details", { exact: true })).toBeVisible();
    await page.getByRole("main").focus();
    await page.keyboard.press("Tab");
    await expect(play).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(details).toBeFocused();
    await expect(page.getByText("Details", { exact: true })).toBeVisible();
  });
}

// The bar holds one row from the smallest phone to a wide window, with the wordmark only where there is room for it.
test("the top bar keeps one row from 320 px to 1440 px on Home, Films and Shows", async ({ page }) => {
  for (const width of [320, 360, 390, 412, 480, 599, 600, 700, 720, 900, 1200, 1440]) {
    for (const route of ["", "#/films", "#/shows"]) {
      await page.setViewportSize({ width, height: 780 });
      await page.goto(`${appAddress}${route}`);
      await screenReady(page);
      const bar = await page.evaluate(() => {
        const middleOf = (element: Element | null) => {
          if (element === null) return Number.NaN;
          const rect = element.getBoundingClientRect();
          return Math.round(rect.top + rect.height / 2);
        };
        const header = document.querySelector(".header");
        const nav = document.querySelector(".header__nav");
        const search = document.querySelector(".header__search-link");
        const account = document.querySelector(".header__account");
        return {
          height: header?.getBoundingClientRect().height ?? 0,
          navHeight: nav?.getBoundingClientRect().height ?? 0,
          navMiddle: middleOf(nav),
          searchMiddle: middleOf(search),
          accountMiddle: middleOf(account),
          searchWidth: search?.getBoundingClientRect().width ?? 0,
          brandWidth: document.querySelector(".header__brandwrap")?.getBoundingClientRect().width ?? 0,
          // One ground: no part carries a box of its own, nor the bar a picture behind it.
          scrims: [".header__brandwrap", ".header__nav", ".header__search-link", ".header__account"]
            .map((selector) => getComputedStyle(document.querySelector(selector) as Element, "::before").content),
          barImage: header === null ? "none" : getComputedStyle(header).backgroundImage,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      const where = `${width} px at ${route || "/"}`;
      expect(bar.overflow, where).toBeLessThanOrEqual(0);
      expect(bar.height, where).toBeLessThanOrEqual(64);
      expect(bar.navHeight, where).toBeLessThanOrEqual(48);
      expect(bar.navMiddle, where).toBe(bar.searchMiddle);
      expect(bar.navMiddle, where).toBe(bar.accountMiddle);
      // A search button on every page, so search is one press away on a phone.
      expect(Math.round(bar.searchWidth), where).toBe(44);
      expect(Math.round(bar.brandWidth), where).toBe(width < 600 ? 0 : 122);
      expect(bar.scrims, where).toEqual(["none", "none", "none", "none"]);
      expect(bar.barImage, where).toBe("none");
    }
  }
});

// The search screen's field takes a row of its own where the links leave no room for it, and the bar's search button
// steps aside for it.
test("the search field keeps a row of its own on a narrow window", async ({ page }) => {
  for (const width of [320, 390, 412]) {
    await page.setViewportSize({ width, height: 780 });
    await page.goto(`${appAddress}#/search`);
    await screenReady(page, "Search");
    const field = page.getByRole("search");
    const nav = page.locator(".header__nav");
    const fieldBox = await field.boundingBox();
    const navBox = await nav.boundingBox();
    if (!fieldBox || !navBox) throw new Error("no field or links to measure");
    expect(fieldBox.y).toBeGreaterThanOrEqual(navBox.y + navBox.height);
    expect(navBox.height).toBeLessThanOrEqual(48);
    await expect(page.locator(".header__search-link")).toHaveCount(0);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
});

test("with reduced motion a row jumps instead of sliding", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(appAddress);
  const forward = row(page, "Continue watching").getByRole("button", { name: "Scroll Continue watching forward" });
  // Read in the same task as the click: a sliding row would not have moved yet.
  const moved = await forward.evaluate((button) => {
    if (!(button instanceof HTMLButtonElement)) return 0;
    button.click();
    return button.closest("section")?.querySelector("ul")?.scrollLeft ?? 0;
  });
  expect(moved).toBeGreaterThan(200);
});

test("paging to a row's end with the keyboard keeps focus on the dimmed arrow", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(appAddress);
  const continueWatching = row(page, "Continue watching");
  const track = continueWatching.getByRole("list");
  const forward = continueWatching.getByRole("button", { name: "Scroll Continue watching forward" });
  await forward.focus();
  for (let press = 0; press < 10 && (await forward.getAttribute("aria-disabled")) !== "true"; press += 1) {
    await page.keyboard.press("Enter");
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }
  await expect(forward).toHaveAttribute("aria-disabled", "true");
  await expect(forward).toBeFocused();

  // A dimmed arrow does nothing.
  const atEnd = await scrollOffsets(track);
  await page.keyboard.press("Enter");
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(await scrollOffsets(track)).toEqual(atEnd);
  await expect(forward).toBeFocused();
});

test("a card with no picture says so in its name", async ({ page }) => {
  await page.goto(appAddress);
  const recent = row(page, "Recently added");
  await expect(recent.getByRole("link", { name: "Northbound 1 h 38 min, no picture", exact: true })).toHaveCount(1);
  await expect(recent.getByRole("link", { name: "Paper Lanterns 1 h 47 min", exact: true })).toHaveCount(1);
  await expect(row(page, "Continue watching").getByRole("link", { name: "Resume Under the Same Roof S3 E1, 21 min left, no picture", exact: true })).toHaveCount(1);
});

test("removing every title from Continue watching through the lead keeps focus on the page", async ({ page }) => {
  await page.goto(appAddress);
  for (let removed = 0; removed < 8; removed += 1) {
    await page.getByRole("button", { name: /^Play / }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Remove from Continue watching" }).click();
    if (removed < 7) await expect(page.locator(":focus")).toHaveAccessibleName(/^Play /);
  }
  await expect(page.getByRole("heading", { name: "Nothing to continue yet" })).toBeVisible();
  await expect(row(page, "Recently added").getByRole("link", { name: /^Northbound/ })).toBeFocused();
});

test("Tab onto a Continue watching card brings the whole card into view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(appAddress);
  await initialScreenReady(page, "Home");
  const picture = row(page, "Continue watching").getByRole("link", { name: /^Resume The Long Quiet/ });
  for (let press = 0; press < 20 && !(await picture.evaluate((element) => element === document.activeElement)); press += 1) {
    await page.keyboard.press("Tab");
  }
  await expect(picture).toBeFocused();
  const card = row(page, "Continue watching").getByRole("listitem").filter({ has: page.getByRole("link", { name: /^Resume The Long Quiet/ }) });
  await expect(card).toBeInViewport({ ratio: 1 });
});

test("Home has no serious accessibility finding", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  const serious = results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
  expect(serious).toEqual([]);
});
