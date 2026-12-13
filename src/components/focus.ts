import { useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router";
import { tabOf, type Tab } from "./openedFrom.ts";

interface SavedView {
  focusKey: string | undefined;
  scrollY: number;
  rowOffsets: Record<string, number>;
}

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

function captureView(): SavedView {
  const focused = document.activeElement;
  return {
    focusKey: focused instanceof HTMLElement ? focused.dataset.focusKey : undefined,
    scrollY: window.scrollY,
    rowOffsets: Object.fromEntries(scrollingRows().map((row) => [row.dataset.scrollKey ?? "", row.scrollLeft])),
  };
}

// Switching tabs adds an entry of its own, which carries no view yet, so the place each tab was left in is kept here
// for the entry that opens it again.
const leftIn = new Map<Tab, SavedView>();

function tabHere(): Tab | undefined {
  return tabOf(window.location.href);
}

// history.state survives a reload. It holds the view's position and nothing else of Octave's.
function saveView(pageKey: string) {
  const state = entryState();
  // After Back or Forward, the old page is on screen for a moment under the new entry.
  if ((state?.key ?? "default") !== pageKey) return;
  const view = captureView();
  window.history.replaceState({ ...state, view }, "");
  const tab = tabHere();
  if (tab) leftIn.set(tab, view);
}

// The card a restored view had focus on, so a list can mount it before focus goes back.
export function savedFocusKey(): string | undefined {
  const tab = tabHere();
  return entryState()?.view?.focusKey ?? (tab === undefined ? undefined : leftIn.get(tab)?.focusKey);
}

// Puts the rows, the page and focus where the view left them, and says whether the control it had focus on is there.
function restoreView(view: SavedView): boolean {
  for (const row of scrollingRows()) {
    row.scrollTo({ left: view.rowOffsets[row.dataset.scrollKey ?? ""] ?? 0, behavior: "instant" });
  }
  window.scrollTo({ top: view.scrollY, behavior: "instant" });
  const control = view.focusKey ? document.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(view.focusKey)}"]`) : null;
  control?.focus({ preventScroll: true });
  return control !== null;
}

// A new page opens at its top on its heading; Back, Forward and reload put the viewer where they were.
// A first load has nothing saved, so focus stays nowhere and the first Tab reaches the skip links.
// `keepClaimedFocus`: the page was waiting, and focus the viewer has put somewhere meanwhile stays there.
export function useFocusOnNavigate(keepClaimedFocus = false) {
  const heading = useRef<HTMLHeadingElement>(null);
  const navigationType = useNavigationType();
  const { key, state } = useLocation();
  const sameView = Boolean((state as { sameView?: boolean } | null)?.sameView);

  useLayoutEffect(() => {
    const claimed = keepClaimedFocus && document.activeElement !== null && document.activeElement !== document.body;
    const tab = tabHere();
    const kept = tab === undefined ? undefined : leftIn.get(tab);
    if (navigationType === "PUSH" && !sameView && !claimed) {
      // Arriving at a tab the viewer left opens it where they left it; any other page opens at its top on its heading.
      if (kept === undefined) {
        window.scrollTo({ top: 0, behavior: "instant" });
        heading.current?.focus({ preventScroll: true });
      } else {
        queueMicrotask(() => {
          if (restoreView(kept)) return;
          heading.current?.focus({ preventScroll: true });
        });
      }
    }
    const saved = entryState()?.view;
    // After this commit: a long list reaches its full height in its own layout effect.
    if (navigationType === "POP" && saved) queueMicrotask(() => restoreView(saved));

    // Capture: a click is saved before its link adds an entry, and a row's scrollend does not bubble.
    const save = () => saveView(key);
    for (const name of saveEvents) window.addEventListener(name, save, true);
    return () => {
      for (const name of saveEvents) window.removeEventListener(name, save, true);
    };
  }, [key, navigationType, sameView, keepClaimedFocus]);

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
