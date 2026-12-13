import { expect, type Page } from "@playwright/test";

declare global {
  interface Window {
    seenScreens: { text: string; title: string }[];
  }
}

// What only Robin's viewing in the sample can show: places, Continue watching, Resume.
export const robinsHistory = /Continue watching|min left|Resume|You stopped here/;

// Reads the screen and the tab's name on every change and every frame, from before the page's first script.
export async function recordScreens(page: Page) {
  await page.addInitScript(() => {
    window.seenScreens = [];
    const note = () => window.seenScreens.push({ text: document.body?.innerText ?? "", title: document.title });
    new MutationObserver(note).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
    const everyFrame = () => {
      note();
      requestAnimationFrame(everyFrame);
    };
    requestAnimationFrame(everyFrame);
  });
}

// Everything seen since the last call.
export function seenScreens(page: Page) {
  return page.evaluate(() => window.seenScreens.splice(0));
}

export function question(page: Page) {
  return page.getByRole("heading", { level: 1, name: "Who’s watching?" });
}

export async function choose(page: Page, name: string) {
  await expect(question(page)).toBeVisible();
  await page.getByRole("list", { name: "Who’s watching?" }).getByRole("button", { name, exact: true }).click();
}

export async function openAccountMenu(page: Page) {
  await page.getByRole("button", { name: "Account", exact: true }).click();
  return page.getByRole("menu", { name: "Account", exact: true });
}

// Watching with others is chosen on the question, from a name's Options: the account menu no longer offers it.
export async function watchWithOthersFromQuestion(page: Page, name: string) {
  await page.getByRole("button", { name: `Options for ${name}` }).click();
  await page.getByRole("menuitem", { name: /^Watch with others/ }).click();
}

// The tab put away: another tab chosen, or the window minimized.
export async function putTabAway(page: Page) {
  return page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    const video = document.querySelector("video");
    // Where the film was as the tab went away: once the page is cleared, the element has no film and reads 0.
    const time = video?.currentTime;
    document.dispatchEvent(new Event("visibilitychange"));
    // Read before anything else runs: what the browser would keep a picture of.
    const seen = {
      videos: document.querySelectorAll("video").length,
      paused: video?.paused,
      time,
      heading: document.querySelector("h1")?.textContent,
      address: window.location.hash,
      text: document.body.innerText,
    };
    Reflect.deleteProperty(document, "visibilityState");
    return seen;
  });
}
