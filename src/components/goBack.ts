import type { MouseEvent } from "react";
import { useNavigate } from "react-router";
import { opensElsewhere } from "../player/sideways.ts";
import { words } from "../words.ts";
import { isSameTitlePage, tabOf, type Tab } from "./openedFrom.ts";

// How many of Octave's entries lie behind this one, in this tab. A shared link or a new tab says nothing; an address
// typed into the page may carry the entry before's count, which still says Octave lies behind it. The router's own
// count can't stand in: an entry it didn't write leaves every count after it unknown.
function depth(): number | undefined {
  const state: { depth?: number } | null = window.history.state;
  return state?.depth;
}

// Octave wrote this entry itself. An address typed into the page may carry the entry before's state, address included.
function written(): boolean {
  const state: { at?: string } | null = window.history.state;
  return state?.at === window.location.href;
}

// The address of the entry before, when it is Octave's.
function openedFrom(): string | undefined {
  const state: { from?: string } | null = window.history.state;
  if (!depth()) return undefined;
  return state?.from;
}

// The entry before is Octave's page of this title.
function titleBehind(title: string): boolean {
  const from = openedFrom();
  return from !== undefined && isSameTitlePage(from, title);
}

// The tab the page's own Back returns to, when the entry before is one.
export function tabBehind(): Tab | undefined {
  const from = openedFrom();
  return from === undefined ? undefined : tabOf(from);
}

// What a Back control is named: where it goes, when that is known. Arrived at directly, it opens the parent screen in
// this entry's place; a tab behind is where it goes; any other page behind is named only as Back.
export function backWord(parent: Tab): string {
  const tab = depth() ? tabBehind() : parent;
  return tab ? words["action.backToTitle"]({ title: words[`nav.${tab}`]() }) : words["action.back"]();
}

function addressOf(url: string | URL | null | undefined): string {
  return new URL(url ?? window.location.href, window.location.href).href;
}

function fieldsOf(state: unknown): object {
  return typeof state === "object" && state !== null ? state : {};
}

// Every entry Octave writes carries its depth, its own address and the address it was opened from; a replaced entry
// keeps its place.
const push = window.history.pushState.bind(window.history);
const replace = window.history.replaceState.bind(window.history);
window.history.pushState = (state: unknown, unused: string, url?: string | URL | null) => {
  push({ ...fieldsOf(state), depth: (depth() ?? 0) + 1, at: addressOf(url), from: window.location.href }, unused, url);
};
window.history.replaceState = (state: unknown, unused: string, url?: string | URL | null) => {
  const kept: { from?: string } | null = window.history.state;
  replace({ ...fieldsOf(state), depth: depth() ?? 0, at: addressOf(url), from: kept?.from }, unused, url);
};

// Back or Forward last arrived at an entry Octave wrote, as against one opened, typed or reloaded. Decided as it
// arrives, so a later write to the same entry changes nothing.
const loadedByTraversal = performance.getEntriesByType("navigation").some((entry) => (entry as PerformanceNavigationTiming).type === "back_forward");
let returned = loadedByTraversal && written();
// The page's own Back has asked the browser to go back, and the browser hasn't yet.
let goingBack = false;
window.addEventListener("popstate", () => {
  returned = written();
  goingBack = false;
});
// A page the browser kept and shows again may have left in the middle of going back.
window.addEventListener("pageshow", () => {
  goingBack = false;
});

// The router's last arrival by Back or Forward was at an entry Octave wrote.
export function returnedTo(): boolean {
  return returned;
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

// Back to a title, from the player: back to the title page the player was opened from, or else the title page in the
// player's place, so Back from it returns to where the player was opened.
export function useBackToTitle(title: string): (press?: MouseEvent) => void {
  const navigate = useNavigate();
  const goBack = useGoBack(title);
  return (press) => {
    if (titleBehind(title)) return goBack(press);
    if (press && opensElsewhere(press)) return;
    press?.preventDefault();
    void navigate(title, { replace: true });
  };
}
