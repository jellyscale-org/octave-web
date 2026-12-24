import { callServer, type Answer } from "../signIn/client.ts";

// Code that didn't arrive is asked for again by loading the page again: React keeps a lazy screen's failure, some
// browsers keep a failed import, and only a page loaded again learns a new release's file names.

// A page that came from a reload this recently fails the same way again: it shows the failure, so code truly missing
// never loads the page forever.
const settleMs = 10_000;

export function justReloaded(): boolean {
  const [navigation] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return navigation?.type === "reload" && performance.now() < settleMs;
}

// A page on its way somewhere else has its code loads stopped by the browser: loading it again would undo that going.
let leaving = false;
window.addEventListener("beforeunload", () => (leaving = true));
window.addEventListener("pageshow", () => (leaving = false));

export function isLeaving(): boolean {
  return leaving;
}

// Failures a screen's own loader shows, so the page-wide handler leaves them alone.
const claimed = new WeakSet<object>();

export function claim(error: unknown): void {
  if (error instanceof Error) claimed.add(error);
}

export function isClaimed(error: Error): boolean {
  return claimed.has(error);
}

// A history entry the page was loaded again on keeps a mark, which survives the reload: a file truly missing from the
// release loads it by itself once, however slowly the page starts.
export function reloadedHere(): boolean {
  const state: { reloadedForCode?: boolean } | null = window.history.state;
  return state?.reloadedForCode === true;
}

function markReloaded(reloadedForCode: boolean): void {
  window.history.replaceState({ ...window.history.state, reloadedForCode }, "");
}

// Code that arrived: the next release may load this entry again.
export function forgetReload(): void {
  if (reloadedHere()) markReloaded(false);
}

// Loads the page again only once the server answers well, and only while the viewer is still where they asked from:
// without a server, or with an error page in its place, loading again would lose the app itself.
export async function reloadIfServerAnswers(address = window.location.href): Promise<Answer["kind"] | "reloading"> {
  const answer = await callServer("identity");
  if (answer.kind !== "ok" || leaving || window.location.href !== address) return answer.kind;
  markReloaded(true);
  window.location.reload();
  return "reloading";
}
