import type { StorageArea } from "./keptColors.ts";

// The place each tab was left in, kept so a tab opened again is where the viewer left it, after a reload too: the key of
// the control that had focus, the page's scroll and each scrolling row's. Nothing else is kept — no name, no address, no
// link — and only the three tabs; the places go when the sign-in ends.

const storageKey = "octave.web.tab-places";
// A key names a card or a control on the page; anything longer was not made here.
const longestKey = 200;
const scrolledAtMost = 10_000_000;
const rowsAtMost = 64;
const tabs: readonly string[] = ["home", "films", "shows"];

export interface TabPlace {
  // The control that had focus, by its own key, or null when nothing that has one did.
  focusKey: string | null;
  // Where that control sits in its list, so a list with no titles in yet can load as far as it.
  card: number | null;
  scrollY: number;
  // Each scrolling row's place, by the row's key.
  rows: Record<string, number>;
}

export interface TabPlaceStore {
  place(tab: string): TabPlace | undefined;
  keep(tab: string, place: TabPlace): void;
  clear(): void;
}

// A place as the page can leave it; anything else is dropped rather than kept.
function scrolledTo(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > scrolledAtMost) return undefined;
  return Math.round(value);
}

// A control's key, as the page makes it: the page's own text, never a control character, never empty.
function hasControlCharacter(text: string): boolean {
  return Array.from(text).some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code < 32 || code === 127;
  });
}

function keyOr(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string" || value.length === 0 || value.length > longestKey) return undefined;
  return hasControlCharacter(value) ? undefined : value;
}

function rowsOr(value: unknown): Record<string, number> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const rows: Record<string, number> = {};
  for (const [name, offset] of Object.entries(value)) {
    if (Object.keys(rows).length >= rowsAtMost) break;
    const key = keyOr(name);
    const place = scrolledTo(offset);
    if (key === undefined || key === null || place === undefined) continue;
    rows[key] = place;
  }
  return rows;
}

// A card's place in its list, when it is one.
function cardOr(value: unknown): number | null | undefined {
  if (value === null || value === undefined) return null;
  const index = scrolledTo(value);
  return index === undefined ? undefined : index;
}

// One tab's place, if it is one this app made.
export function placeOr(value: unknown): TabPlace | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const kept = value as Record<string, unknown>;
  const focusKey = keyOr(kept["focusKey"] ?? null);
  const card = cardOr(kept["card"]);
  const scrollY = scrolledTo(kept["scrollY"]);
  const rows = rowsOr(kept["rows"]);
  if (focusKey === undefined || card === undefined || scrollY === undefined || rows === undefined) return undefined;
  return { focusKey, card, scrollY, rows };
}

// The stored places, each the one for a tab this app has. Anything else is dropped.
function parse(text: string | null): Map<string, TabPlace> {
  const places = new Map<string, TabPlace>();
  if (text === null) return places;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return places;
    for (const tab of tabs) {
      const place = placeOr((parsed as Record<string, unknown>)[tab]);
      if (place !== undefined) places.set(tab, place);
    }
  } catch {
    return places;
  }
  return places;
}

function read(storage: StorageArea | null): string | null {
  try {
    return storage?.getItem(storageKey) ?? null;
  } catch {
    return null;
  }
}

function attempt(write: () => void): void {
  try {
    write();
  } catch {
    // Storage that can't be written keeps the places for this page only.
  }
}

export function tabPlaceStore(storage: StorageArea | null): TabPlaceStore {
  const held = parse(read(storage));
  const save = () => attempt(() => storage?.setItem(storageKey, JSON.stringify(Object.fromEntries(held))));
  return {
    place(tab) {
      return held.get(tab);
    },
    keep(tab, place) {
      if (!tabs.includes(tab)) return;
      held.set(tab, place);
      save();
    },
    clear() {
      held.clear();
      attempt(() => storage?.removeItem(storageKey));
    },
  };
}

function originStorage(): StorageArea | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

const store = tabPlaceStore(originStorage());

// The place this tab was left in, when there is one.
export function tabPlace(tab: string): TabPlace | undefined {
  return store.place(tab);
}

// The viewer left this tab: its place is kept here and in this browser's storage, so a reload keeps it too.
export function keepTabPlace(tab: string, place: TabPlace): void {
  store.keep(tab, place);
}

// Signing out ends what this browser knows of the person's browsing.
export function clearTabPlaces(): void {
  store.clear();
}

// Another tab cleared them: forget this tab's too, in case it wrote its old ones before it heard.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    if (event.newValue !== null && event.key !== null) return;
    store.clear();
  });
}
