// A page that is left pauses its film, so the page drawn again from the back-forward cache waits at that place. The
// place outlives the moment the restored page is checked with the server, which draws the player afresh.
let start: { path: string; time: number } | undefined;
let leaving: (() => number) | undefined;

function currentPath(): string {
  return window.location.hash.replace(/^#/, "") || "/";
}

// The player on the page pauses and gives its place as the page is left.
export function onPageLeft(pauseInPlace: () => number): () => void {
  leaving = pauseInPlace;
  return () => {
    if (leaving === pauseInPlace) leaving = undefined;
  };
}

// Where the film on this page was paused as the page was left, taken once.
export function takePlayerStart(path: string): number | undefined {
  const kept = start;
  start = undefined;
  return kept?.path === path ? kept.time : undefined;
}

// The film played on in place, so a place kept for its page is out of date.
export function forgetPlayerStart(): void {
  start = undefined;
}

// The page is being left: the film on it pauses and its place is kept. Called before the page is cleared.
export function keepPlayerPlace(): void {
  start = leaving ? { path: currentPath(), time: leaving() } : undefined;
}
