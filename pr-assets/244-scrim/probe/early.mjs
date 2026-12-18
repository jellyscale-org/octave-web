// Logs the foot scrim's height and the player's picture margin from the first frames after the player opens.
import { firefox } from "@playwright/test";
const base = "http://127.0.0.1:4373";
const storage = { cookies: [], origins: [{ origin: new URL(base).origin, localStorage: [{ name: "octave.web.preferences", value: JSON.stringify({ goStraight: "robin", withOthers: false }) }] }] };
const browser = await firefox.launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, colorScheme: "dark", storageState: storage });
const page = await context.newPage();
await page.addInitScript(() => {
  window.__log = [];
  const tick = () => {
    const scrim = document.querySelector(".player-foot-scrim");
    const player = document.querySelector(".player");
    const video = document.querySelector("video");
    if (scrim && player) window.__log.push([Math.round(performance.now()), Math.round(scrim.getBoundingClientRect().height), player.style.getPropertyValue("--picture-margin"), video ? video.videoWidth : null]);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
});
await page.goto(`${base}/#/watch/glasshouse`);
await page.waitForFunction(() => document.querySelector("video")?.readyState > 1);
await page.waitForTimeout(1500);
const log = await page.evaluate(() => window.__log);
const heights = [...new Set(log.map((entry) => entry[1]))];
const tall = log.filter((entry) => entry[1] === 364); console.log("tall frames", tall.length, "from", tall[0]?.[0], "to", tall.at(-1)?.[0], "of", log.length); console.log("frames", log.length, "distinct scrim heights", heights.join(","), "first", JSON.stringify(log[0]), "last", JSON.stringify(log[log.length - 1]));
await browser.close();
