import { useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router";
import { keepTabPlace, tabPlace, type TabPlace } from "../data/tabPlaces.ts";
import { currentPerson } from "../data/people.ts";
import { filtersOn, titleFilters } from "../data/titleFilters.ts";
import { returnedTo } from "./goBack.ts";
import { tabOf, type Tab } from "./openedFrom.ts";

interface SavedView {
  focusKey: string | undefined;
  // Where the focused card sits in its list, so a list that has to load again can reach it.
  card: number | undefined;
  scrollY: number;
  rowOffsets: Record<string, number>;
  // A filter narrowed the list this view was of.
  narrowed?: true;
}

const topOfPage: SavedView = { focusKey: undefined, card: undefined, scrollY: 0, rowOffsets: {} };

// What the router keeps in history.state, plus the view. The first entry has no key.
interface EntryState {
  key?: string;
  view?: SavedView;
}

// A view must be saved before the page is left: by then history.state is the next entry's.
// Not on each focus move: browsers limit how often history may be written, and a held key would pass it.
const saveEvents = ["click", "keyup", "scrollend", "pagehide"];

// The browser would scroll the page it is leaving before React swaps it, so Octave restores instead.
window.history.scrollRestoration = "manual";

function entryState(): EntryState | null {
  return window.history.state;
}

function scrollingRows() {
  return Array.from(document.querySelectorAll<HTMLElement>("[data-scroll-key]"));
}

function indexOf(focused: Element | null): number | undefined {
  if (!(focused instanceof HTMLElement)) return undefined;
  const index = Number(focused.dataset.index);
  return Number.isInteger(index) && index >= 0 ? index : undefined;
}

// The list on screen is narrowed by a filter.
function narrowedHere(): boolean {
  const tab = tabHere();
  return (tab === "films" || tab === "shows") && filtersOn(titleFilters(tab)) > 0;
}

// Filters end with the page and the place in a narrowed list does not, so a place is good only while the list is as
// narrowed as when it was left.
function stillGood<View extends { narrowed?: true }>(view: View | undefined): View | undefined {
  return view !== undefined && Boolean(view.narrowed) === narrowedHere() ? view : undefined;
}

function captureView(): SavedView {
  const focused = document.activeElement;
  // A menu goes with the page: its rows stand for the control it opened from.
  const openerKey = focused instanceof HTMLElement ? focused.dataset.openerKey : undefined;
  return {
    focusKey: focused instanceof HTMLElement ? focused.dataset.focusKey ?? openerKey : undefined,
    card: indexOf(openerKey === undefined ? focused : controlFor(openerKey)),
    scrollY: window.scrollY,
    rowOffsets: Object.fromEntries(scrollingRows().map((row) => [row.dataset.scrollKey ?? "", row.scrollLeft])),
    ...(narrowedHere() ? { narrowed: true } : {}),
  };
}

// The place a tab was left in, as the page holds it.
function viewOf(place: TabPlace): SavedView {
  return { focusKey: place.focusKey ?? undefined, card: place.card ?? undefined, scrollY: place.scrollY, rowOffsets: { ...place.rows } };
}

// The place as this browser keeps it.
function placeOf(view: SavedView): TabPlace {
  return {
    focusKey: view.focusKey ?? null,
    card: view.card ?? null,
    scrollY: view.scrollY,
    rows: view.rowOffsets,
    ...(view.narrowed ? { narrowed: true } : {}),
  };
}

function tabHere(): Tab | undefined {
  return tabOf(window.location.href);
}

// Whose places these are: the person whose library is showing, by id.
function profileHere(): string | null {
  return currentPerson()?.id ?? null;
}

// The tab whose place is still being put back. Its own saves wait until then, so a page drawn before its titles are in
// cannot write its short scroll and empty focus over the place it is trying to restore.
let restoring: Tab | undefined;

// history.state survives a reload. It holds the view's position and nothing else of Octave's.
function saveView(pageKey: string) {
  const state = entryState();
  // After Back or Forward, the old page is on screen for a moment under the new entry.
  if ((state?.key ?? "default") !== pageKey) return;
  const view = captureView();
  window.history.replaceState({ ...state, view }, "");
  const tab = tabHere();
  if (tab && tab !== restoring) keepTabPlace(profileHere(), tab, placeOf(view));
}

// The place this profile left this tab in.
function placeHere(): TabPlace | undefined {
  const tab = tabHere();
  return tab === undefined ? undefined : stillGood(tabPlace(profileHere(), tab));
}

// The card a restored view had focus on, so a list can mount it before focus goes back.
export function savedFocusKey(): string | undefined {
  return stillGood(entryState()?.view)?.focusKey ?? placeHere()?.focusKey ?? undefined;
}

// Where that card sits in its list, so a list whose titles are not in yet can load as far as it.
export function savedCardIndex(): number | undefined {
  return stillGood(entryState()?.view)?.card ?? placeHere()?.card ?? undefined;
}

export function controlFor(focusKey: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(focusKey)}"]`);
}

// Puts the rows and the page where the view left them, takes focus to the control it had, and says whether that control
// is drawn yet.
function restoreView(view: SavedView): boolean {
  for (const row of scrollingRows()) {
    row.scrollTo({ left: view.rowOffsets[row.dataset.scrollKey ?? ""] ?? 0, behavior: "instant" });
  }
  window.scrollTo({ top: view.scrollY, behavior: "instant" });
  const control = view.focusKey === undefined ? null : controlFor(view.focusKey);
  control?.focus({ preventScroll: true });
  return view.focusKey === undefined || control !== null;
}

// A card can be drawn after the page's first commit, as a list comes in: the place is put back when it is, while the
// page's heading still holds focus. A card that never comes, because the list shrank or failed, leaves the heading with
// it, so the page still says where the viewer is.
const waitingForCard = 10_000;

function waitForCard(view: SavedView, heading: HTMLElement | null, done: () => void) {
  const drawn = () => view.focusKey !== undefined && controlFor(view.focusKey) !== null;
  // Focus the viewer moved elsewhere is theirs to keep; focus on the page itself, or on nothing, is the place's.
  const resting = () => document.activeElement === heading || nothingHolds(document.activeElement);
  let waiting = true;
  const stop = () => {
    waiting = false;
    observer.disconnect();
    done();
  };
  const observer = new MutationObserver(() => {
    if (!waiting) return;
    if (!resting()) return stop();
    if (drawn()) {
      stop();
      return void restoreView(view);
    }
    // Focus went with the page that failed or waited: the heading says where the viewer is until the card comes.
    if (heading !== null && document.activeElement !== heading) heading.focus({ preventScroll: true });
  });
  observer.observe(document.body, { childList: true, subtree: true });
  window.setTimeout(stop, waitingForCard);
}

// Focus that went with the page it was on, or was never anywhere: the page's own to take back.
export function nothingHolds(focused: Element | null): boolean {
  return focused === null || focused === document.body || !focused.isConnected;
}

// The whole of a saved view: its place, its card when the page has drawn it, and the heading until it does.
// `headingWhenNoControl`: Back returned to a page left with no control to come back to, so its heading takes focus and
// the keyboard carries on from this page, not from the top of the document.
function keepPlace(view: SavedView, heading: HTMLElement | null, headingWhenNoControl = false) {
  const finished = () => {
    restoring = undefined;
  };
  if (view.focusKey === undefined) {
    restoreView(view);
    if (headingWhenNoControl && nothingHolds(document.activeElement)) heading?.focus({ preventScroll: true });
    return finished();
  }
  if (restoreView(view)) return finished();
  if (nothingHolds(document.activeElement)) heading?.focus({ preventScroll: true });
  waitForCard(view, heading, finished);
}

// A new page opens at its top on its heading; Back, Forward and reload put the viewer where they were.
// A first load has nothing saved, so focus stays nowhere and the first Tab reaches the skip links.
// `keepClaimedFocus`: the page was waiting, and focus the viewer has put somewhere meanwhile stays there.
// `placesFocus`: the page opens with focus somewhere of its own, so arriving leaves focus and place alone.
export function useFocusOnNavigate(keepClaimedFocus = false, placesFocus = false) {
  const heading = useRef<HTMLHeadingElement>(null);
  const navigationType = useNavigationType();
  const { key, state } = useLocation();
  const sameView = Boolean((state as { sameView?: boolean } | null)?.sameView);
  // A Back with nothing of Octave's behind it opens the parent screen in this entry's place: arriving, as a link does.
  const inPlace = Boolean((state as { inPlace?: boolean } | null)?.inPlace);

  useLayoutEffect(() => {
    const claimed = keepClaimedFocus && document.activeElement !== null && document.activeElement !== document.body;
    const tab = tabHere();
    const place = placeHere();
    const kept = place === undefined ? undefined : viewOf(place);
    const arriving = navigationType === "PUSH" || (navigationType === "REPLACE" && inPlace);
    if (arriving && !sameView && !claimed && !placesFocus) {
      // Arriving at a tab the viewer left opens it where they left it; any other page opens at its top on its heading.
      if (kept === undefined) {
        window.scrollTo({ top: 0, behavior: "instant" });
        heading.current?.focus({ preventScroll: true });
      } else {
        // The place is put back before this tab's own saves may write over it.
        restoring = tab;
        queueMicrotask(() => keepPlace(kept, heading.current));
      }
    }
    const saved = entryState()?.view;
    // After this commit: a long list reaches its full height in its own layout effect.
    if (navigationType === "POP" && saved && !placesFocus) {
      restoring = tab;
      queueMicrotask(() => keepPlace(stillGood(saved) ?? topOfPage, heading.current, returnedTo()));
    }

    // Capture: a click is saved before its link adds an entry, and a row's scrollend does not bubble.
    const save = () => saveView(key);
    for (const name of saveEvents) window.addEventListener(name, save, true);
    return () => {
      for (const name of saveEvents) window.removeEventListener(name, save, true);
    };
  }, [key, navigationType, sameView, inPlace, keepClaimedFocus, placesFocus]);

  return heading;
}

export function moveFocusVertically(current: HTMLElement, direction: -1 | 1) {
  const row = current.closest<HTMLElement>("[data-title-row]");
  if (!row) return;
  const rows = Array.from(document.querySelectorAll<HTMLElement>("[data-title-row]"));
  const target = rows[rows.indexOf(row) + direction];
  if (!target) return;

  const candidates = Array.from(target.querySelectorAll<HTMLElement>("[data-title-focus]"));
  if (candidates.length === 0) return;
  const box = current.getBoundingClientRect();
  const center = box.left + box.width / 2;
  let nearest = candidates[0];
  let shortest = Number.POSITIVE_INFINITY;
  for (const candidate of candidates) {
    const candidateBox = candidate.getBoundingClientRect();
    const distance = Math.abs(candidateBox.left + candidateBox.width / 2 - center);
    if (distance < shortest) {
      nearest = candidate;
      shortest = distance;
    }
  }
  nearest?.focus();
  nearest?.scrollIntoView({ inline: "nearest", block: "nearest" });
}
