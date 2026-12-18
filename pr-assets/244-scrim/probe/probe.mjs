// Scripted probe: where each browser draws the showing cue, found by diffing two screenshots of the same paused
// frame, one with the subtitle track showing and one with it hidden. Usage: node probe.mjs <firefox|chromium> <base>
import { chromium, firefox } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

const [browserName, base, only] = process.argv.slice(2);
const engine = browserName === "firefox" ? firefox : chromium;
const outDir = new URL(`./shots/${browserName}/`, import.meta.url).pathname;
mkdirSync(outDir, { recursive: true });

const sizes = [
  { width: 1280, height: 720 },
  { width: 844, height: 390 },
  { width: 390, height: 844 },
];
const storage = {
  cookies: [],
  origins: [{ origin: new URL(base).origin, localStorage: [{ name: "octave.web.preferences", value: JSON.stringify({ goStraight: "robin", withOthers: false }) }] }],
};

const browser = await engine.launch(browserName === "chromium" ? { channel: "chrome" } : {});
const results = [];
console.log(browserName, browser.version());

for (const size of sizes) {
  if (only && only !== `${size.width}x${size.height}`) continue;
  const context = await browser.newContext({ viewport: size, colorScheme: "dark", storageState: storage, deviceScaleFactor: 1 });
  const page = await context.newPage();
  await page.goto(`${base}/#/watch/glasshouse`);
  const video = page.locator("video");
  await page.waitForFunction(() => document.querySelector("video")?.readyState > 1, null, { timeout: 30000 });
  await page.waitForFunction(() => !document.querySelector(".loader"), null, { timeout: 30000 });
  const play = page.getByRole("button", { name: "Play", exact: true });
  if (await video.evaluate((element) => element.paused)) await play.click().catch(() => {});
  await page.waitForFunction(() => document.querySelector("video").currentTime > 0.5, null, { timeout: 30000 });
  // Subtitles on: pick the English track through the app's own key.
  await page.mouse.move(1, 1);
  await page.mouse.move(120, 120);
  await page.keyboard.press("c");
  await page.waitForFunction(() => [...document.querySelector("video").textTracks].some((track) => track.mode === "showing"), null, { timeout: 15000 });
  await video.evaluate((element) => { element.pause(); element.currentTime = 5; });
  await page.waitForFunction(() => {
    const track = [...document.querySelector("video").textTracks].find((candidate) => candidate.mode === "showing");
    return (track?.activeCues?.length ?? 0) > 0;
  }, null, { timeout: 15000 });
  await page.waitForTimeout(500);

  for (const band of ["shown", "hidden"]) {
    if (band === "shown") {
      await page.mouse.move(1, 1);
      await page.mouse.move(130, 130);
      await page.waitForTimeout(700);
    } else {
      await video.evaluate((element) => { element.currentTime = 4.1; return element.play(); });
      await page.keyboard.press("Escape");
      await page.waitForTimeout(450);
      // The app shows its bar whenever the film pauses; the page gets no pause event, so the bar stays hidden.
      await page.evaluate(() => window.addEventListener("pause", (event) => event.stopImmediatePropagation(), true));
      await video.evaluate((element) => element.pause());
      await page.waitForTimeout(300);
      // A paused film always shows the bar, so the resting state is set on the attribute the styles read.
      await page.evaluate(() => { document.querySelector(".player").dataset.band = "hidden"; });
      await page.waitForTimeout(700);
    }
    const state = await page.evaluate(async () => {
      const element = document.querySelector("video");
      const track = [...element.textTracks].find((candidate) => candidate.mode === "showing");
      const rect = (node) => {
        const box = node?.getBoundingClientRect();
        return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : null;
      };
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      window.__track = track;
      await frame();
      const cue = track.activeCues[0];
      return {
        band: document.querySelector(".player").dataset.band,
        video: rect(element),
        videoWidth: element.videoWidth,
        videoHeight: element.videoHeight,
        panel: rect(document.querySelector(".player-panel")),
        top: rect(document.querySelector(".player-top")),
        cue: { text: cue.text, line: cue.line, snapToLines: cue.snapToLines, lineAlign: cue.lineAlign, position: cue.position, size: cue.size },
        foot: getComputedStyle(document.querySelector(".player")).getPropertyValue("--subtitle-foot"),
        lift: getComputedStyle(document.querySelector(".player")).getPropertyValue("--foot-lift"),
        panelBlock: getComputedStyle(document.querySelector(".player")).getPropertyValue("--panel-block-size"),
      };
    });
    const name = `${size.width}x${size.height}-${band}`;
    await page.screenshot({ path: `${outDir}${name}-cue.png` });
    await page.evaluate(async () => {
      window.__track.mode = "hidden";
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await page.screenshot({ path: `${outDir}${name}-nocue.png` });
    await page.evaluate(async () => {
      window.__track.mode = "showing";
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    results.push({ size, bandWanted: band, name, ...state });
  }
  await context.close();
}
writeFileSync(`${outDir}geometry${only ? `-${only}` : ""}.json`, JSON.stringify(results, null, 2));
await browser.close();
