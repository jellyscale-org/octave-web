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
  await expect(page.getByRole("button", { name: "Play Glasshouse" })).toBeFocused();
  await page.keyboard.press("Tab");
  const dots = page.getByRole("button", { name: "More for Glasshouse" });
  await expect(dots).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem")).toHaveText(["Details", "Open in new tab", "Play"]);
  await expect(page.getByRole("menuitem", { name: "Details" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Glasshouse" })).toBeFocused();

  await page.goBack();
  await expect(dots).toBeFocused();
  expect(await violations()).toEqual([]);
});

test("the lead shows its wide picture, and its Play and dots are reached by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(appAddress);
  await initialScreenReady(page, "Home");
  const lead = page.getByRole("region", { name: "Glasshouse" });
  await expect(lead.locator("img").first()).toBeVisible();

  await page.getByRole("main").focus();
  await page.keyboard.press("Tab");
  await expect(lead.getByRole("button", { name: "Play Glasshouse" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(lead.getByRole("button", { name: "More for Glasshouse" })).toBeFocused();
});

test("in a sideways window the lead takes the compact stage, and its Play and dots are reached by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 700 });
  await page.goto(appAddress);
  await initialScreenReady(page, "Home");
  const lead = page.getByRole("region", { name: "Glasshouse" });
  await expect(lead.locator(".title-card--compact")).toBeVisible();

  await page.getByRole("main").focus();
  await page.keyboard.press("Tab");
  await expect(lead.getByRole("button", { name: "Play Glasshouse" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(lead.getByRole("button", { name: "More for Glasshouse" })).toBeFocused();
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
  await expect(row(page, "Glasshouse").getByRole("button", { name: "Play Glasshouse" })).toBeVisible();
  const drawn = await page.evaluate(() => [...new Set((window as unknown as { drawnForms: string[] }).drawnForms)]);
  expect(drawn).toEqual(["wide"]);
});

// The first release's Home is the lead and Recently added alone: no Continue watching, no Resume, no place line and no
// watched state anywhere on the page.
test("Home is the lead and Recently added alone, with no place line or watched state", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const regions = page.getByRole("region");
  await expect(regions).toHaveCount(2);
  const names = await regions.evaluateAll((elements) => elements.map((element) => document.getElementById(element.getAttribute("aria-labelledby") ?? "")?.textContent));
  expect(names).toEqual(["Glasshouse", "Recently added"]);
  await expect(page.getByText("Continue watching")).toHaveCount(0);

  const recent = row(page, "Recently added");
  // The lead keeps its card out of the row, so no picture repeats.
  await expect(recent.getByRole("link", { name: /^Glasshouse/ })).toHaveCount(0);
  await recent.getByRole("link", { name: "Paper Lanterns 1 h 47 min" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Paper Lanterns" })).toBeVisible();

  await page.goBack();
  await screenReady(page, "Home");
  await expect(page.locator(".place-line, [role='progressbar']")).toHaveCount(0);
  await expect(page.getByText(/min left|Watched/)).toHaveCount(0);
  // A title watched before in this browser shows no mark here, and its page still opens.
  const rowLinks = await recent.getByRole("link").all();
  const names2: string[] = [];
  for (const link of rowLinks) names2.push((await link.getAttribute("aria-label")) ?? "");
  expect(names2.join(" | ")).not.toMatch(/min left|Watched/);
});

test.describe("at a known time", () => {
  test.use({ locale: "en-GB", timezoneId: "UTC" });

  test("the lead's Play carries the running time and when it ends, and the time moves on each minute", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-01T22:30:00Z") });
    await page.goto(appAddress);
    const lead = page.getByRole("region", { name: "Glasshouse" });
    await expect(lead.getByText(/^1 h 43 min, ends at \d{1,2}:13$/)).toBeVisible();
    await expect(lead.getByRole("button", { name: /^Play Glasshouse, 1 hour, 43 minutes, ends at \d{1,2}:13$/ })).toBeVisible();
    // The first release's play button carries no place, so no progress ring stands on it.
    await expect(lead.getByRole("progressbar")).toHaveCount(0);

    await page.clock.runFor(60_000);
    await expect(lead.getByRole("button", { name: /^Play Glasshouse, 1 hour, 43 minutes, ends at \d{1,2}:14$/ })).toBeVisible();
  });

  test("the lead shows its title, its kind and year, its play button and its dots alone", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(appAddress);
    const lead = page.getByRole("region", { name: "Glasshouse" });
    await expect(lead.getByRole("heading", { level: 2, name: "Glasshouse" })).toBeVisible();
    // The first release's lead names its kind and year, and nothing else: no episode line, no note, no genre.
    await expect(lead.locator(".title-card__facts")).toHaveText("Film · 2022");
    await expect(lead.getByRole("button", { name: /^Play Glasshouse/ })).toBeVisible();
    await expect(lead.getByRole("button", { name: "More for Glasshouse" })).toBeVisible();
    await expect(lead.getByRole("link")).toHaveCount(0);
    await expect(lead.locator(".title-card__label")).toHaveCount(0);
    await expect(lead.getByText(/Season \d+, episode \d+:/)).toHaveCount(0);
    await expect(lead.getByText(/^Show ·/)).toHaveCount(0);
  });

  // The bar's words, the lead's title and button, and the rows start where the page does, never under the phone's own
  // side inset; and the rows begin below the stage rather than crowd its button.
  test("Home keeps one left edge and clears the rows under the stage", async ({ page }) => {
    for (const width of [320, 390, 412, 720, 900, 1440, 844]) {
      const height = width === 844 ? 390 : 800;
      await page.setViewportSize({ width, height });
      await page.goto(appAddress);
      await screenReady(page, "Home");
      const lefts = await page.evaluate(() => {
        const leftOf = (selector: string) => {
          const element = document.querySelector(selector);
          return element === null ? Number.NaN : Math.round(element.getBoundingClientRect().left);
        };
        const header = document.querySelector(".header");
        const heading = [...document.querySelectorAll("h2")].find((element) => element.className === "shelf__heading");
        const play = document.querySelector(".lead .play-button");
        return {
          edge: header === null ? Number.NaN : Math.round(header.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(header).paddingLeft)),
          title: leftOf(".lead .title-card__name"),
          note: leftOf(".lead .card-description"),
          play: leftOf(".lead .play-button"),
          rows: heading === undefined || heading === null ? Number.NaN : Math.round(heading.getBoundingClientRect().left),
          gapBelowPlay: heading === undefined || heading === null || play === null
            ? Number.NaN
            : Math.round(heading.getBoundingClientRect().top - play.getBoundingClientRect().bottom),
        };
      });
      const where = `${width} px`;
      // The design's one edge: 4% of the window, never under 16 px nor over 56 px. Under 600 px the tab bar takes the
      // top bar's place, so only the lead and the rows keep it.
      const edge = Math.min(56, Math.max(16, Math.round(width * 0.04)));
      if (width >= 600) expect(lefts.edge, where).toBe(edge);
      expect(lefts.title, where).toBe(edge);
      expect(lefts.play, where).toBe(edge);
      if (!Number.isNaN(lefts.note)) expect(lefts.note, where).toBe(edge);
      expect(lefts.rows, where).toBe(edge);
      // The rows keep at least 32 px from the stage's button.
      expect(lefts.gapBelowPlay, where).toBeGreaterThanOrEqual(32);
    }
  });

  // Only Chromium can stand in for a phone's own insets.
  test("on a sideways phone the lead clears the phone's own side inset", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "Only Chromium emulates the device's safe-area insets");
    for (const insets of [{ top: 0, bottom: 0, left: 0, right: 0 }, { top: 0, bottom: 21, left: 47, right: 47 }]) {
      await page.setViewportSize({ width: 844, height: 390 });
      const session = await page.context().newCDPSession(page);
      const withMaxima = { ...insets, topMax: insets.top, bottomMax: insets.bottom, leftMax: insets.left, rightMax: insets.right };
      await session.send("Emulation.setSafeAreaInsetsOverride", { insets: withMaxima });
      await page.goto(appAddress);
      await screenReady(page, "Home");
      const lefts = await page.evaluate(() => {
        const leftOf = (selector: string) => {
          const element = document.querySelector(selector);
          return element === null ? Number.NaN : Math.round(element.getBoundingClientRect().left);
        };
        const header = document.querySelector(".header");
        const play = document.querySelector(".lead .play-button");
        const row = [...document.querySelectorAll("h2")].find((element) => element.className === "shelf__heading");
        return {
          bar: header === null ? Number.NaN : Math.round(header.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(header).paddingLeft)),
          title: leftOf(".lead .title-card__name"),
          play: leftOf(".lead .play-button"),
          gapBelowPlay: row === undefined || row === null || play === null
            ? Number.NaN
            : Math.round(row.getBoundingClientRect().top - play.getBoundingClientRect().bottom),
        };
      });
      const where = `inset ${insets.left}`;
      const edge = Math.max(Math.min(56, Math.max(16, Math.round(844 * 0.04))), insets.left, insets.right);
      expect(lefts.bar, where).toBe(edge);
      expect(lefts.title, where).toBe(edge);
      expect(lefts.play, where).toBe(edge);
      expect(lefts.gapBelowPlay, where).toBeGreaterThanOrEqual(32);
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
  await recent.getByRole("link", { name: /^Paper Lanterns/ }).focus();
  // Keys only and nothing activated: along the row to the eighth card, Signal Fires.
  for (let press = 0; press < 7; press += 1) await page.keyboard.press("ArrowRight");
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
  await page.getByRole("link", { name: /^Paper Lanterns/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Paper Lanterns" })).toBeVisible();
});

test("the search box takes a query to the search page", async ({ page }) => {
  await page.goto(`${appAddress}#/search`);
  await screenReady(page, "Search");
  const box = page.getByRole("searchbox", { name: "Search films and shows" });
  await box.fill("low tide");
  await box.press("Enter");
  await expect(page).toHaveURL(/#\/search\?q=low(%20|\+)tide$/);
});

test("arrow keys move within Recently added, from its first card to its last", async ({ page }) => {
  await page.goto(appAddress);
  const recent = row(page, "Recently added");
  await recent.getByRole("link", { name: /^Northbound/ }).focus();

  await page.keyboard.press("ArrowRight");
  await expect(page.locator(":focus")).toHaveAccessibleName(/Paper Lanterns/);
  await page.keyboard.press("End");
  await expect(page.locator(":focus")).toHaveAccessibleName(/Midnight Laundromat/);
  await expect(page.locator(":focus")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(":focus")).toHaveAccessibleName(/Hum/);

  await page.keyboard.press("Home");
  await expect(page.locator(":focus")).toHaveAccessibleName(/Northbound/);
});

test("a row is one Tab stop: Tab leaves it, Shift+Tab returns to the card last focused, with the next card showing and the focused card no larger", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(appAddress);
  const recent = row(page, "Recently added");
  const blueHour = recent.getByRole("link", { name: /^Blue Hour/ });
  const widthBefore = (await blueHour.boundingBox())?.width;
  await recent.getByRole("link", { name: /^Northbound/ }).focus();
  for (let press = 0; press < 5; press += 1) await page.keyboard.press("ArrowRight");
  await expect(blueHour).toBeFocused();
  await expect(recent.locator("a[tabindex='0']")).toHaveCount(1);
  await expect.poll(async () => blueHour.evaluate((card) => {
    const item = card.closest("li");
    const track = card.closest(".shelf__track");
    if (!item || !track) return 0;
    const trackBox = track.getBoundingClientRect();
    const cardBox = item.getBoundingClientRect();
    const nextBox = item.nextElementSibling?.getBoundingClientRect();
    if (!nextBox) return 0;
    const fullyIn = cardBox.left >= trackBox.left - 1 && cardBox.right <= trackBox.right + 1;
    const peeking = Math.min(nextBox.right, trackBox.right) - Math.max(nextBox.left, trackBox.left);
    return fullyIn && peeking > 0 ? 1 : 0;
  })).toBe(1);
  expect((await blueHour.boundingBox())?.width).toBe(widthBefore);

  await page.keyboard.press("Tab");
  await expect.poll(() => blueHour.evaluate((card) => card === document.activeElement)).toBe(false);
  await page.keyboard.press("Shift+Tab");
  await expect(blueHour).toBeFocused();

  // Forward Tab from the control before the row also enters at the card last focused.
  await recent.getByRole("button", { name: "Scroll Recently added back" }).focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(blueHour).toBeFocused();
});

test("a scrolled row keeps every card name available", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto(appAddress);
  const recent = row(page, "Recently added");
  await recent.getByRole("button", { name: "Scroll Recently added forward" }).click();
  await expect(recent.getByRole("button", { name: "Scroll Recently added back" })).toBeEnabled();

  // Midnight Laundromat is beyond the edge but still there to be read and reached.
  const snapshot = await recent.ariaSnapshot();
  expect(snapshot).toContain('link "Midnight Laundromat 1 season"');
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
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto(appAddress);
  const track = row(page, "Recently added").getByRole("list");
  await page.mouse.move(640, 260);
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
    await expect(page.getByRole("button", { name: "Play Glasshouse" })).toBeInViewport({ ratio: 1 });

    // A row is one Tab stop, so the walk ends on its first card.
    const last = (await row(page, "Recently added").getByRole("list").getByRole("link").first().getAttribute("aria-label")) ?? "";
    const reached: string[] = [];
    while (!reached.includes(last) && reached.length < 30) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => {
        const element = document.activeElement;
        // Past the last control Tab leaves the page for the browser's own; the walk is over.
        if (!(element instanceof HTMLElement) || element === document.body || element === document.documentElement) {
          return { name: "", inside: true, gone: true };
        }
        const box = element.getBoundingClientRect();
        const inside = box.left >= -1 && box.top >= -1 && box.right <= window.innerWidth + 1 && box.bottom <= window.innerHeight + 1;
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        return {
          name: element.getAttribute("aria-label") ?? element.textContent?.trim() ?? "",
          inside: inside && hit !== null && (element.contains(hit) || hit.contains(element)),
          gone: false,
        };
      });
      if (focused.gone) break;
      reached.push(focused.name);
      if (focused.name === "Skip to content") continue;
      // Wholly in the window, to the pixel, and nothing sticky covers it.
      expect(focused.inside, focused.name).toBe(true);
    }
    expect(reached).toEqual(expect.arrayContaining([
      "Home", "Films", "Shows", expect.stringMatching(/Robin$/),
      expect.stringMatching(/^Play Glasshouse,\s?1 h 43 min, ends at /), "More for Glasshouse",
      "Scroll Recently added back", last,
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
    // Under 600 px the person's tab takes the account button's place.
    const account = width < 600
      ? page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Robin" })
      : page.getByRole("button", { name: "Account" });
    await expect(account).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("button", { name: "Play Glasshouse" })).toBeInViewport({ ratio: 1 });
  });
}

// The account button's disc is the control tone; a border would read as focus before the keyboard ever arrives.
test("the account button takes no ring until the keyboard reaches it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const account = page.getByRole("button", { name: "Account" });
  const atRest = await account.evaluate((element) => {
    const style = getComputedStyle(element);
    return { borderColor: style.borderColor, outlineStyle: style.outlineStyle, boxShadow: style.boxShadow };
  });
  expect(atRest).toEqual({ borderColor: "rgba(0, 0, 0, 0)", outlineStyle: "none", boxShadow: "none" });

  for (let press = 0; press < 12 && !(await account.evaluate((element) => element === document.activeElement)); press += 1) {
    await page.keyboard.press("Tab");
  }
  await expect(account).toBeFocused();
  expect(await account.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe("solid");
});

// The dots stay beside Play while it has room for its name; they are named for the screen reader, and in a tooltip for the
// pointer and the keyboard.
for (const width of [320, 390, 412]) {
  test(`at ${width} px the dots are a named round button on the play button's line`, async ({ page }) => {
    await page.setViewportSize({ width, height: 780 });
    await page.goto(appAddress);
    await screenReady(page, "Home");
    const play = page.getByRole("button", { name: /^Play Glasshouse/ });
    const dots = page.getByRole("button", { name: "More for Glasshouse" });
    await expect(dots).toBeVisible();
    const playBox = await play.boundingBox();
    const dotsBox = await dots.boundingBox();
    if (!playBox || !dotsBox) throw new Error("no play button or dots to measure");
    expect(Math.round(dotsBox.width)).toBe(44);
    expect(Math.round(dotsBox.height)).toBe(44);
    expect(dotsBox.x).toBeGreaterThanOrEqual(playBox.x + playBox.width);
    const playMiddle = playBox.y + playBox.height / 2;
    const dotsMiddle = dotsBox.y + dotsBox.height / 2;
    expect(Math.abs(playMiddle - dotsMiddle)).toBeLessThanOrEqual(2);

    await dots.hover();
    await expect(page.getByText("More", { exact: true })).toBeVisible();
    await page.getByRole("main").focus();
    await page.keyboard.press("Tab");
    await expect(play).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dots).toBeFocused();
    await expect(page.getByText("More", { exact: true })).toBeVisible();
  });
}

// The bar holds one row wherever it is drawn, from 600 px to a wide window; under 600 px the tab bar takes its place.
test("the top bar keeps one row from 600 px to 1440 px on Home, Films and Shows", async ({ page }) => {
  for (const width of [600, 700, 720, 900, 1200, 1440]) {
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
        const account = document.querySelector(".header__account");
        return {
          height: header?.getBoundingClientRect().height ?? 0,
          navHeight: nav?.getBoundingClientRect().height ?? 0,
          navMiddle: middleOf(nav),
          accountMiddle: middleOf(account),
          brandWidth: document.querySelector(".header__brandwrap")?.getBoundingClientRect().width ?? 0,
          // One ground: no part carries a box of its own, nor the bar a picture behind it.
          scrims: [".header__brandwrap", ".header__nav", ".header__account"]
            .map((selector) => getComputedStyle(document.querySelector(selector) as Element, "::before").content),
          barImage: header === null ? "none" : getComputedStyle(header).backgroundImage,
          overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      const where = `${width} px at ${route || "/"}`;
      expect(bar.overflow, where).toBeLessThanOrEqual(0);
      expect(bar.height, where).toBeLessThanOrEqual(64);
      expect(bar.navHeight, where).toBeLessThanOrEqual(48);
      expect(bar.navMiddle, where).toBe(bar.accountMiddle);
      expect(Math.round(bar.brandWidth), where).toBe(122);
      expect(bar.scrims, where).toEqual(["none", "none", "none"]);
      expect(bar.barImage, where).toBe("none");
    }
  }
});

// Under 600 px Search's field sits at the window's foot on the search screen, beside one round way back.
test("on a phone the search field sits at the foot of the search screen", async ({ page }) => {
  for (const width of [320, 390, 412]) {
    await page.setViewportSize({ width, height: 780 });
    await page.goto(`${appAddress}#/search`);
    await screenReady(page, "Search");
    const field = page.getByRole("search");
    const heading = page.getByRole("heading", { level: 1, name: "Search" });
    const fieldBox = await field.boundingBox();
    const headingBox = await heading.boundingBox();
    if (!fieldBox || !headingBox) throw new Error("no field or heading to measure");
    await expect(field).toBeInViewport({ ratio: 1 });
    expect(fieldBox.y).toBeGreaterThan(headingBox.y + headingBox.height);
    expect(Math.round(fieldBox.x)).toBe(96);
    expect(Math.round(width - (fieldBox.x + fieldBox.width))).toBe(16);
    await expect(page.getByRole("link", { name: "Back to Home" })).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  }
});

test("with reduced motion a row jumps instead of sliding", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(appAddress);
  const forward = row(page, "Recently added").getByRole("button", { name: "Scroll Recently added forward" });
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
  const recent = row(page, "Recently added");
  const track = recent.getByRole("list");
  const forward = recent.getByRole("button", { name: "Scroll Recently added forward" });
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
  await expect(recent.getByRole("link", { name: "A Field in Winter 1 season, no picture", exact: true })).toHaveCount(1);
  await expect(recent.getByRole("link", { name: "Blue Hour 1 h 34 min, no picture", exact: true })).toHaveCount(1);
  await expect(recent.getByRole("link", { name: "Paper Lanterns 1 h 47 min", exact: true })).toHaveCount(1);
});

test("the lead's menu holds no place action, since the first release keeps no place", async ({ page }) => {
  await page.goto(appAddress);
  await page.getByRole("button", { name: /^Play Glasshouse/ }).click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveText(["Details", "Open in new tab", "Play"]);
  await expect(page.getByRole("menuitem", { name: /Remove from Continue watching|Clear your place|Mark as watched/ })).toHaveCount(0);
});

test("Tab onto a Recently added card brings the whole card into view", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(appAddress);
  await initialScreenReady(page, "Home");
  const recent = row(page, "Recently added");
  const card = recent.getByRole("link", { name: /^Northbound/ });
  for (let press = 0; press < 20 && !(await card.evaluate((element) => element === document.activeElement)); press += 1) {
    await page.keyboard.press("Tab");
  }
  await expect(card).toBeFocused();
  const item = await recent.getByRole("listitem").first().boundingBox();
  const window = page.viewportSize();
  if (!item || !window) throw new Error("no card or window to measure");
  expect(item.y).toBeGreaterThanOrEqual(-1);
  expect(item.y + item.height).toBeLessThanOrEqual(window.height + 1);
});

test("Home has no serious accessibility finding", async ({ page }) => {
  await page.goto(appAddress);
  await screenReady(page, "Home");
  const results = await new AxeBuilder({ page }).withTags(wcagTags).analyze();
  const serious = results.violations.filter(({ impact }) => impact === "serious" || impact === "critical");
  expect(serious).toEqual([]);
});
