// Counts animation frames where an active cue on the showing track is still snapped to lines (the default foot), on the converted stream, with captions turned on mid-play and a seek, without forcing the bar.
import { firefox } from "@playwright/test";
const base = "http://127.0.0.1:4373";
const storage = { cookies: [], origins: [{ origin: new URL(base).origin, localStorage: [{ name: "octave.web.preferences", value: JSON.stringify({ goStraight: "robin", withOthers: false }) }] }] };
const browser = await firefox.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: "dark", storageState: storage });
const page = await context.newPage();
await page.goto(`${base}/#/watch/saltmarsh-radio`);
await page.waitForFunction(() => document.querySelector("video")?.readyState > 1);
await page.waitForFunction(() => !document.querySelector(".loader"));
if (await page.locator("video").evaluate((element) => element.paused)) await page.getByRole("button", { name: "Play", exact: true }).click().catch(() => {});
await page.waitForFunction(() => document.querySelector("video").currentTime > 0.5);
await page.evaluate(() => {
  const video = document.querySelector("video");
  window.__frames = { total: 0, withActive: 0, snapped: 0, placed: 0 };
  const tick = () => {
    const track = [...video.textTracks].find((candidate) => candidate.mode === "showing");
    window.__frames.total += 1;
    if (track && track.activeCues && track.activeCues.length > 0) {
      window.__frames.withActive += 1;
      const cues = [...track.activeCues];
      if (cues.some((cue) => cue.snapToLines === true)) window.__frames.snapped += 1;
      else window.__frames.placed += 1;
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
await page.keyboard.press("c");
const snapshot = () => page.evaluate(() => { const video = document.querySelector("video"); const track = [...video.textTracks].find((candidate) => candidate.mode === "showing"); return { time: Math.round(video.currentTime * 10) / 10, duration: video.duration, tracks: video.textTracks.length, showing: Boolean(track), cues: track ? track.cues.length : 0, frames: { ...window.__frames } }; });
console.log("start", JSON.stringify(await snapshot()));
await page.waitForTimeout(3000);
console.log("before seek 1", JSON.stringify(await snapshot()));
await page.evaluate(() => { const video = document.querySelector("video"); video.currentTime = Math.min(video.currentTime + 8, video.duration - 3); });
await page.waitForTimeout(500);
console.log("after seek 1", JSON.stringify(await snapshot()));
await page.waitForTimeout(5000);
console.log("after wait", JSON.stringify(await snapshot()));
console.log(JSON.stringify(await page.evaluate(() => {
  const video = document.querySelector("video");
  const track = [...video.textTracks].find((candidate) => candidate.mode === "showing");
  return { frames: window.__frames, time: video.currentTime, paused: video.paused, tracks: [...video.textTracks].map((candidate) => [candidate.mode, candidate.cues ? candidate.cues.length : null]), band: document.querySelector(".player").dataset.band, sample: track ? [...track.cues].slice(0, 3).map((cue) => [cue.snapToLines, cue.line, cue.lineAlign]) : null };
})));
await context.close();
await browser.close();
