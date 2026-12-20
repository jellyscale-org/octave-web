export const sortIds = ["titleAsc", "titleDesc", "newest", "oldest"] as const;
export type SortId = (typeof sortIds)[number];
export type SkipStep = 5 | 10 | 30;
export const filterIds = ["not-watched", "in-progress"] as const;
export type FilterId = (typeof filterIds)[number];

export interface Preferences {
  singleKeys: boolean;
  skipStep: SkipStep;
  filmsSort: SortId;
  showsSort: SortId;
  // The quick filters in use, kept for Films and for Shows apart.
  filmsFilters: readonly FilterId[];
  showsFilters: readonly FilterId[];
  // When Finish by is set: the time chosen, as an instant, so a time that has passed resets.
  filmsFinishBy: number | null;
  showsFinishBy: number | null;
}

export const defaultPreferences: Readonly<Preferences> = {
  singleKeys: true,
  skipStep: 10,
  filmsSort: "titleAsc",
  showsSort: "titleAsc",
  filmsFilters: [],
  showsFilters: [],
  filmsFinishBy: null,
  showsFinishBy: null,
};

const storageKey = "octave.web.preferences";
const skipSteps: readonly unknown[] = [5, 10, 30];

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function sortOr(value: unknown, fallback: SortId): SortId {
  return sortIds.find((sort) => sort === value) ?? fallback;
}

// Known ids only, once each, in the fixed order; anything else is dropped.
function filtersOr(value: unknown): FilterId[] {
  if (!Array.isArray(value)) return [];
  return filterIds.filter((id) => value.includes(id));
}

const minute = 60_000;
// Finish by offers times at most three and a quarter hours ahead.
const finishReach = 4 * 60 * minute;

// A whole or half hour still ahead and within Finish by's reach, or nothing.
function finishOr(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null;
  const now = Date.now();
  if (value <= now || value > now + finishReach) return null;
  const time = new Date(value);
  if (time.getSeconds() !== 0 || time.getMilliseconds() !== 0 || time.getMinutes() % 30 !== 0) return null;
  return value;
}

// This is the only module that may touch storage. It accepts no free-form keys or values.
export function loadPreferences(): Preferences {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return { ...defaultPreferences };
    const stored = parsed as Record<string, unknown>;
    return {
      singleKeys: booleanOr(stored["singleKeys"], defaultPreferences.singleKeys),
      skipStep: skipSteps.includes(stored["skipStep"]) ? stored["skipStep"] as SkipStep : defaultPreferences.skipStep,
      filmsSort: sortOr(stored["filmsSort"], defaultPreferences.filmsSort),
      showsSort: sortOr(stored["showsSort"], defaultPreferences.showsSort),
      filmsFilters: filtersOr(stored["filmsFilters"]),
      showsFilters: filtersOr(stored["showsFilters"]),
      filmsFinishBy: finishOr(stored["filmsFinishBy"]),
      showsFinishBy: finishOr(stored["showsFinishBy"]),
    };
  } catch {
    return { ...defaultPreferences };
  }
}

function isValid(preferences: Readonly<Preferences>): boolean {
  return typeof preferences.singleKeys === "boolean"
    && skipSteps.includes(preferences.skipStep)
    && sortIds.includes(preferences.filmsSort)
    && sortIds.includes(preferences.showsSort)
    && [preferences.filmsFilters, preferences.showsFilters].every((filters) => filters.every((id) => filterIds.includes(id)))
    && [preferences.filmsFinishBy, preferences.showsFinishBy].every((finish) => finish === null || finishOr(finish) === finish);
}

// Refuses, without writing, any value outside the fixed set, so a cast cannot store free text.
export function savePreferences(preferences: Readonly<Preferences>): boolean {
  if (!isValid(preferences)) return false;
  const fixed: Preferences = {
    singleKeys: preferences.singleKeys,
    skipStep: preferences.skipStep,
    filmsSort: preferences.filmsSort,
    showsSort: preferences.showsSort,
    filmsFilters: filtersOr(preferences.filmsFilters),
    showsFilters: filtersOr(preferences.showsFilters),
    filmsFinishBy: preferences.filmsFinishBy,
    showsFinishBy: preferences.showsFinishBy,
  };
  try {
    localStorage.setItem(storageKey, JSON.stringify(fixed));
    return true;
  } catch {
    return false;
  }
}

export function subscribePreferences(onChange: (preferences: Preferences) => void): () => void {
  function update(event: StorageEvent) {
    if (event.key !== storageKey && event.key !== null) return;
    if (event.storageArea !== localStorage) return;
    onChange(loadPreferences());
  }
  window.addEventListener("storage", update);
  return () => window.removeEventListener("storage", update);
}
