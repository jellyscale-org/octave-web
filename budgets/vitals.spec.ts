// Lab Core Web Vitals in installed Chrome: the median of five cold loads at 10 Mbit/s, 40 ms and a 4x slower CPU.
// Interaction to Next Paint needs something to interact with, so each load then drives two trusted interactions:
// ArrowRight along Recently added, and opening Films. Each is reported and gated on its own.
import { devices, expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { appAddress, goesStraightToRobin } from "../e2e/servers.ts";

declare global {
  interface Window {
    vitals: {
      largestPaint: number;
      layoutShift: number;
      firstInput: number;
      interactions: { startTime: number; interactionId: number; duration: number }[];
    };
  }
}

const bytesPerSecond = 10_000_000 / 8;

async function measureColdLoad(browser: Browser, options: BrowserContextOptions) {
  const context = await browser.newContext({ storageState: goesStraightToRobin, ...options });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send("Network.enable");
  await session.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 40,
    downloadThroughput: bytesPerSecond,
    uploadThroughput: bytesPerSecond,
  });
  await session.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.addInitScript(() => {
    window.vitals = { largestPaint: 0, layoutShift: 0, firstInput: 0, interactions: [] };
    // The option is current in Chrome but not yet in the DOM types this project pins.
    const eventTimingOptions = { type: "event", buffered: true, durationThreshold: 16 };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.vitals.largestPaint = entry.startTime;
    }).observe({ type: "largest-contentful-paint", buffered: true });
    // The sum of all shifts: never less than the windowed score the metric reports.
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
        if (!entry.hadRecentInput) window.vitals.layoutShift += entry.value;
      }
    }).observe({ type: "layout-shift", buffered: true });
    // The default 104 ms threshold would hide every interaction under the gate; 16 ms is the floor the API allows.
    // Entries below it still leave the first-input entry web.dev recommends keeping as the fallback.
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as PerformanceEventTiming[]) {
        if (entry.interactionId > 0) {
          window.vitals.interactions.push({ startTime: entry.startTime, interactionId: entry.interactionId, duration: entry.duration });
        }
      }
    }).observe(eventTimingOptions);
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & { processingStart: number })[]) {
        window.vitals.firstInput = Math.max(window.vitals.firstInput, entry.processingStart - entry.startTime);
      }
    }).observe({ type: "first-input", buffered: true });
  });
  await page.goto(appAddress, { waitUntil: "networkidle" });
  // On a busy machine the first frame can be shown after the network goes quiet; read the paint once it is reported.
  await page.waitForFunction(() => window.vitals.largestPaint > 0, undefined, { timeout: 10_000 });
  const interactions = await driveInteractions(page);
  const vitals = await page.evaluate(() => window.vitals);
  await context.close();
  return { ...vitals, ...interactions };
}

// An interaction's latency is the longest event in its group; the entry list is kept raw so each phase is read apart.
function worstInteraction(interactions: { startTime: number; interactionId: number; duration: number }[], since: number, until: number) {
  const longestByInteraction = new Map<number, number>();
  for (const interaction of interactions) {
    if (interaction.startTime < since || interaction.startTime >= until) continue;
    const longest = longestByInteraction.get(interaction.interactionId) ?? 0;
    longestByInteraction.set(interaction.interactionId, Math.max(longest, interaction.duration));
  }
  return Math.max(0, ...longestByInteraction.values());
}

async function driveInteractions(page: Page) {
  const recent = page.getByRole("region", { name: "Recently added" });
  const firstCard = recent.getByRole("link", { name: /^Northbound/ });
  await firstCard.focus();
  const focusedBefore = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
  for (let press = 0; press < 3; press += 1) {
    await page.keyboard.press("ArrowRight");
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }
  const focusedAfter = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
  expect(focusedAfter).not.toBe(focusedBefore);
  const clickSince = await page.evaluate(() => performance.now());
  await page.getByRole("link", { name: "Films", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Films" })).toBeVisible();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const vitals = await page.evaluate(() => window.vitals);
  const keys = worstInteraction(vitals.interactions, 0, clickSince);
  const click = worstInteraction(vitals.interactions, clickSince, Number.POSITIVE_INFINITY);
  // Below the observer's 16 ms floor no event entry exists; the first key press still left its input delay, if any.
  return { keys: keys || vitals.firstInput, click };
}

function median(values: number[]) {
  const sorted = values.toSorted((first, second) => first - second);
  return sorted[Math.floor(sorted.length / 2)] ?? Number.NaN;
}

const screens = { mobile: devices["Pixel 7"], desktop: devices["Desktop Chrome"] };

for (const [name, options] of Object.entries(screens)) {
  test(`Core Web Vitals on ${name}`, async ({ browser }) => {
    const runs = [];
    for (let run = 0; run < 5; run += 1) runs.push(await measureColdLoad(browser, options));
    const largestPaint = median(runs.map((vitals) => vitals.largestPaint));
    const layoutShift = median(runs.map((vitals) => vitals.layoutShift));
    const keysInp = median(runs.map((vitals) => vitals.keys));
    const clickInp = median(runs.map((vitals) => vitals.click));
    // No entry at all means the interaction stayed under the 16 ms reporting floor, not that it was never measured:
    // the focus and Films heading assertions in driveInteractions are what prove the interactions landed.
    const keysLabel = keysInp === 0 ? "under 16 ms" : `${Math.round(keysInp)} ms`;
    const clickLabel = clickInp === 0 ? "under 16 ms" : `${Math.round(clickInp)} ms`;
    console.log(`${name}: LCP ${Math.round(largestPaint)} ms, CLS ${layoutShift.toFixed(3)}, INP keys ${keysLabel}, INP Films ${clickLabel}`);

    expect(largestPaint).toBeGreaterThan(0);
    expect(largestPaint).toBeLessThanOrEqual(2500);
    expect(layoutShift).toBeLessThanOrEqual(0.1);
    expect(keysInp).toBeLessThanOrEqual(200);
    expect(clickInp).toBeLessThanOrEqual(200);
  });
}
