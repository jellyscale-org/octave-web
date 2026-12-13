import type { MouseEvent } from "react";
import { useNavigate } from "react-router";
import { opensElsewhere } from "../player/sideways.ts";

// How many of Octave's entries lie behind this one, in this tab. An entry Octave didn't write (a shared link, a new tab,
// an address typed into the page) says nothing. The router's own count can't stand in: an entry it didn't write
// leaves every count after it unknown.
function depth(): number | undefined {
  const state: { depth?: number } | null = window.history.state;
  return state?.depth;
}

function fieldsOf(state: unknown): object {
  return typeof state === "object" && state !== null ? state : {};
}

// Every entry Octave writes carries its depth; a replaced entry keeps its place.
const push = window.history.pushState.bind(window.history);
const replace = window.history.replaceState.bind(window.history);
window.history.pushState = (state: unknown, unused: string, url?: string | URL | null) => {
  push({ ...fieldsOf(state), depth: (depth() ?? 0) + 1 }, unused, url);
};
window.history.replaceState = (state: unknown, unused: string, url?: string | URL | null) => {
  replace({ ...fieldsOf(state), depth: depth() ?? 0 }, unused, url);
};

// Back or Forward has moved through this tab's history since the page loaded, or loaded it.
let traversed = performance.getEntriesByType("navigation").some((entry) => (entry as PerformanceNavigationTiming).type === "back_forward");
// The page's own Back has asked the browser to go back, and the browser hasn't yet.
let goingBack = false;
window.addEventListener("popstate", () => {
  traversed = true;
  goingBack = false;
});
// A page the browser kept and shows again may have left in the middle of going back.
window.addEventListener("pageshow", () => {
  goingBack = false;
});

// An entry Octave wrote that Back or Forward has since returned to, as against one opened, typed or reloaded now.
export function returnedTo(): boolean {
  return traversed && depth() !== undefined;
}

// The page's own Back. With an entry of Octave's before this one it is the browser's back, so no entry is left behind
// to come back to. Arrived at directly, by a shared link or a new tab, it opens the parent screen in this entry's place.
export function useGoBack(parent: string): (press?: MouseEvent) => void {
  const navigate = useNavigate();
  return (press) => {
    // A Back link pressed to open in a new tab or window keeps the link's own address.
    if (press && opensElsewhere(press)) return;
    press?.preventDefault();
    if (!depth()) return void navigate(parent, { replace: true });
    // A second press before the browser has gone back would go back twice.
    if (goingBack) return;
    goingBack = true;
    void navigate(-1);
  };
}
