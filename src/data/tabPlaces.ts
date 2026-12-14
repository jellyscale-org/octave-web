import type { StorageArea } from "./keptColors.ts";

// The place each tab was left in, for the person whose library is showing: kept so a tab opened again is where they left
// it, after a reload too — the key of the control that had focus, the page's scroll and each scrolling row's. Nothing else
// is kept: no name, no address, no link, and only the three tabs. Each profile's places stand apart, by its id alone, so a
// profile switched through Who's watching? never finds another's card or place; they all go when the sign-in ends.

const storageKey = "octave.web.tab-places";
// A profile's own id, as the server gives it: never a name or free text.
const profilePattern = /^[A-Za-z0-9_-]{1,64}$/;
// Watching with others is nobody's, and no id can be this, so it can never be a profile's own places.
const shared = "*";
// Places kept apart for this many profiles at most, the least recently left going first.
const profileAtMost = 8;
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

// The places of each profile, by its id, and the shared ones under `shared`.
export interface TabPlaceStore {
  place(profile: string | null, tab: string): TabPlace | undefined;
  keep(profile: string | null, tab: string, place: TabPlace): void;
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

// A profile's places: one for each tab this app has, and nothing else.
function placesOr(value: unknown): Map<string, TabPlace> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const places = new Map<string, TabPlace>();
  for (const tab of tabs) {
    const place = placeOr((value as Record<string, unknown>)[tab]);
    if (place !== undefined) places.set(tab, place);
  }
  return places;
}

function profileKey(profile: string | null): string {
  return profile !== null && profilePattern.test(profile) ? profile : shared;
}

// What is stored, each profile's places kept apart, least recently left first in the order they are read back.
function parse(text: string | null): Map<string, Map<string, TabPlace>> {
  const kept = new Map<string, Map<string, TabPlace>>();
  if (text === null) return kept;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return kept;
    for (const [profile, value] of Object.entries(parsed)) {
      if (profile !== shared && !profilePattern.test(profile)) continue;
      const places = placesOr(value);
      if (places !== undefined && places.size > 0) kept.set(profile, places);
    }
    return kept;
  } catch {
    return kept;
  }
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
  // Most recently left first, so a profile left again moves to the front and the last ones go.
  const held = parse(read(storage));
  const written = () => Object.fromEntries([...held].map(([profile, places]) => [profile, Object.fromEntries(places)]));
  const save = () => attempt(() => storage?.setItem(storageKey, JSON.stringify(written())));
  return {
    place(profile, tab) {
      return held.get(profileKey(profile))?.get(tab);
    },
    keep(profile, tab, place) {
      if (!tabs.includes(tab)) return;
      const key = profileKey(profile);
      const places = held.get(key) ?? new Map<string, TabPlace>();
      held.delete(key);
      places.set(tab, place);
      held.set(key, places);
      for (const oldest of held.keys()) {
        if (held.size <= profileAtMost) break;
        held.delete(oldest);
      }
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

// The place this profile left this tab in, when there is one. A profile is the person whose library is showing, by id
// alone, or nobody while watching with others.
export function tabPlace(profile: string | null, tab: string): TabPlace | undefined {
  return store.place(profile, tab);
}

// The viewer left this tab: its place is kept here and in this browser's storage, for that profile, so a reload keeps it.
export function keepTabPlace(profile: string | null, tab: string, place: TabPlace): void {
  store.keep(profile, tab, place);
}

// Signing out ends what this browser knows of anyone's browsing.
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
