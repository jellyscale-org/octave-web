import type { MouseEvent } from "react";
import { useNavigate } from "react-router";
import { opensElsewhere } from "../player/sideways.ts";
import { tabName } from "../data/personWords.ts";
import { currentPerson } from "../data/people.ts";
import { words } from "../words.ts";
import { isSameTitlePage, routeOf, tabOf, type Tab } from "./openedFrom.ts";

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

// The name each title's page went by, by its route, so a Back that leads back to one says the title's name. Only the
// pages this viewer has been on are here, and only the last few: the oldest goes first.
const titleNames = new Map<string, string>();
const rememberedTitles = 40;

// A title's page says the name it shows, so a later Back to it is named for the title it goes to.
export function rememberTitle(name: string): void {
  const route = routeOf(window.location.href);
  if (!route.startsWith("/title/")) return;
  titleNames.delete(route);
  titleNames.set(route, name);
  if (titleNames.size <= rememberedTitles) return;
  const oldest = titleNames.keys().next();
  if (!oldest.done) titleNames.delete(oldest.value);
}

// The title the entry before this one shows, when it is a title's page the viewer has been on.
function titlePageBehind(): string | undefined {
  const from = openedFrom();
  return from === undefined ? undefined : titleNames.get(routeOf(from));
}

// Where a tab's own link goes.
export function tabAddress(tab: Tab): string {
  return tab === "home" ? "/" : `/${tab}`;
}

// What a tab is called: its name, or for the person's tab, the person's.
export function tabWord(tab: Tab): string {
  if (tab === "account") return tabName(currentPerson());
  return words[`nav.${tab}`]();
}

// What a Back control is named: where it goes, when that is known. Arrived at directly, it opens the parent screen in
// this entry's place; a title's page behind says the title's name; a tab behind says the tab's; and a page behind that
// is neither is named only as Back.
export function backWord(parent: Tab): string {
  if (!depth()) return words["action.backToTitle"]({ title: tabWord(parent) });
  const tab = tabBehind();
  if (tab !== undefined) return words["action.backToTitle"]({ title: tabWord(tab) });
  const title = titlePageBehind();
  if (title !== undefined) return words["action.backToTitle"]({ title });
  return words["action.back"]();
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

// The entries behind this one belong to an earlier choice of who's watching, which Back never returns to: this entry
// counts as the first, so the page's own Back opens its parent screen in its place, and says so.
export function startEntriesHere(): void {
  replace({ ...fieldsOf(window.history.state), depth: 0 }, "");
}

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
    if (!depth()) return void navigate(parent, { replace: true, state: { inPlace: true } });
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
