import { pictureLimits, type PictureLimit } from "./pictureLimit.ts";
import { isProfileKey, profileKey, profilesKeptAtMost } from "./profileKey.ts";
import type { KeptChoice, TrackTraits } from "./trackTraits.ts";

export const sortIds = ["titleAsc", "titleDesc", "newest", "oldest"] as const;
export type SortId = (typeof sortIds)[number];
export type SkipStep = 5 | 10 | 30;
export const filterIds = ["not-watched", "in-progress"] as const;
export type FilterId = (typeof filterIds)[number];

// This browser's own: the same for every profile that uses it.
export interface Preferences {
  singleKeys: boolean;
  skipStep: SkipStep;
  // Absent: no limit, the best for this device.
  pictureLimit?: PictureLimit;
}

export const defaultPreferences: Readonly<Preferences> = {
  singleKeys: true,
  skipStep: 10,
};

// Each profile's own: how Films and Shows are listed, kept in this browser for the profile that chose them.
export interface BrowseChoices {
  filmsSort: SortId;
  showsSort: SortId;
  // The quick filters in use, kept for Films and for Shows apart.
  filmsFilters: readonly FilterId[];
  showsFilters: readonly FilterId[];
  // When Finish by is set: the time chosen, as an instant, so a time that has passed resets.
  filmsFinishBy: number | null;
  showsFinishBy: number | null;
}

export const defaultBrowseChoices: Readonly<BrowseChoices> = {
  filmsSort: "titleAsc",
  showsSort: "titleAsc",
  filmsFilters: [],
  showsFilters: [],
  filmsFinishBy: null,
  showsFinishBy: null,
};

const storageKey = "octave.web.preferences";
const choicesKey = "octave.web.browse-choices";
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStored(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function attemptWrite(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

// This is the only module that may touch storage. It accepts no free-form keys or values.
export function loadPreferences(): Preferences {
  const stored = parseStored(storageKey);
  if (!isRecord(stored)) return { ...defaultPreferences };
  const pictureLimit = pictureLimits.find((limit) => limit === stored["pictureLimit"]);
  return {
    ...(pictureLimit && { pictureLimit }),
    singleKeys: booleanOr(stored["singleKeys"], defaultPreferences.singleKeys),
    skipStep: skipSteps.includes(stored["skipStep"]) ? stored["skipStep"] as SkipStep : defaultPreferences.skipStep,
  };
}

// Refuses, without writing, any value outside the fixed set, so a cast cannot store free text.
export function savePreferences(preferences: Readonly<Preferences>): boolean {
  const { singleKeys, skipStep, pictureLimit } = preferences;
  if (typeof singleKeys !== "boolean" || !skipSteps.includes(skipStep)) return false;
  if (pictureLimit !== undefined && !pictureLimits.includes(pictureLimit)) return false;
  return attemptWrite(storageKey, { singleKeys, skipStep, ...(pictureLimit && { pictureLimit }) });
}

function choicesOr(value: unknown): BrowseChoices {
  const stored = isRecord(value) ? value : {};
  return {
    filmsSort: sortOr(stored["filmsSort"], defaultBrowseChoices.filmsSort),
    showsSort: sortOr(stored["showsSort"], defaultBrowseChoices.showsSort),
    filmsFilters: filtersOr(stored["filmsFilters"]),
    showsFilters: filtersOr(stored["showsFilters"]),
    filmsFinishBy: finishOr(stored["filmsFinishBy"]),
    showsFinishBy: finishOr(stored["showsFinishBy"]),
  };
}

// A stored profile and its choices: a pair of a profile's key and a record, and nothing else.
function isKeptPair(entry: unknown): entry is [string, Record<string, unknown>] {
  return Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "string" && isProfileKey(entry[0]) && isRecord(entry[1]);
}

// Every profile's choices as stored, least recently used first, as pairs because an object would put keys that read
// as numbers first; anything that is not a profile's own choices is dropped.
function storedChoices(): Map<string, BrowseChoices> {
  const stored = parseStored(choicesKey);
  if (!Array.isArray(stored)) return new Map();
  const own = stored.filter(isKeptPair).slice(-profilesKeptAtMost);
  return new Map(own.map(([profile, choices]) => [profile, choicesOr(choices)]));
}

// The profile's own choices, or the defaults for one that never set them. No profile showing reads the shared ones.
export function loadBrowseChoices(profile: string | null): BrowseChoices {
  return storedChoices().get(profileKey(profile)) ?? { ...defaultBrowseChoices };
}

function isValidChoices(choices: Readonly<BrowseChoices>): boolean {
  return sortIds.includes(choices.filmsSort)
    && sortIds.includes(choices.showsSort)
    && [choices.filmsFilters, choices.showsFilters].every((filters) => filters.every((id) => filterIds.includes(id)))
    && [choices.filmsFinishBy, choices.showsFinishBy].every((finish) => finish === null || finishOr(finish) === finish);
}

// Refuses, without writing, any value outside the fixed set. The other profiles' choices are read again here, so a
// write from another tab is kept; the profile written goes last, and only the most recent few are kept.
export function saveBrowseChoices(profile: string | null, choices: Readonly<BrowseChoices>): boolean {
  if (!isValidChoices(choices)) return false;
  const kept = storedChoices();
  const key = profileKey(profile);
  kept.delete(key);
  kept.set(key, choicesOr(choices));
  for (const oldest of [...kept.keys()]) {
    if (kept.size <= profilesKeptAtMost) break;
    kept.delete(oldest);
  }
  return attemptWrite(choicesKey, [...kept]);
}

// Signing out ends what this browser knows of anyone's browsing; the browser's own preferences stay.
export function clearBrowseChoices(): void {
  try {
    localStorage.removeItem(choicesKey);
  } catch {
    // Storage that can't be reached holds nothing to clear.
  }
}

// What the tracks a profile keeps for a title are: an id names a track in one file only, so the next episode needs its
// language and kind. Kept here only until the server says them itself.
const keptTracksKey = "octave.web.kept-tracks.1";
export const keptTitlesAtMost = 200;
// The most kept of a commentary's first line, which is the file's own free text.
export const keptLineAtMost = 200;

export type TrackKind = "audio" | "subtitle";
type Remembered = Partial<Record<TrackKind, Required<KeptChoice>>>;

// An id as the server gives one, and a language tag: never free text. A commentary's first line alone is, so it is cut.
const idPattern = /^[^\s\p{Cc}]{1,256}$/u;
const languagePattern = /^[A-Za-z0-9-]{1,35}$/;
const purposes = ["default", "commentary", "audioDescription", "forced", "hearingImpaired"] as const;

function isId(value: unknown): value is string {
  return typeof value === "string" && idPattern.test(value);
}

// The traits and nothing else of what was stored or handed in; none where any of them is not what it should be.
function traitsOr(value: unknown): TrackTraits | undefined {
  if (!isRecord(value) || !purposes.every((purpose) => typeof value[purpose] === "boolean")) return undefined;
  const language = value["language"];
  if (language !== null && !(typeof language === "string" && languagePattern.test(language))) return undefined;
  const line = value["line"];
  if (line !== undefined && !(typeof line === "string" && line.length <= keptLineAtMost)) return undefined;
  return { language, ...Object.fromEntries(purposes.map((purpose) => [purpose, value[purpose]])), ...(line !== undefined && { line }) } as TrackTraits;
}

function pickOr(value: unknown): Required<KeptChoice> | undefined {
  if (!isRecord(value) || !isId(value["trackId"])) return undefined;
  const like = traitsOr(value["like"]);
  return like && { trackId: value["trackId"], like };
}

function rememberedOr(value: Record<string, unknown>): Remembered {
  const audio = pickOr(value["audio"]);
  const subtitle = pickOr(value["subtitle"]);
  return { ...(audio && { audio }), ...(subtitle && { subtitle }) };
}

function isKeptTitle(entry: unknown): entry is [string, string, Record<string, unknown>] {
  return Array.isArray(entry) && entry.length === 3 && typeof entry[0] === "string" && isProfileKey(entry[0]) && isId(entry[1]) && isRecord(entry[2]);
}

// Least recently kept first.
function storedTracks(): [string, string, Remembered][] {
  const stored = parseStored(keptTracksKey);
  if (!Array.isArray(stored)) return [];
  return stored.filter(isKeptTitle).slice(-keptTitlesAtMost).map(([profile, title, tracks]) => [profile, title, rememberedOr(tracks)]);
}

// What the profile's kept track of a title is, only while the track remembered is the one the server still keeps.
export function loadKeptTraits(profile: string | null, titleId: string, kind: TrackKind, trackId: string): TrackTraits | undefined {
  const own = storedTracks().find(([key, title]) => key === profileKey(profile) && title === titleId);
  const pick = own?.[2][kind];
  return pick?.trackId === trackId ? pick.like : undefined;
}

// Null forgets that kind. Refuses, without writing, anything that is not an id and a track's traits.
export function saveKeptTraits(profile: string | null, titleId: string, kind: TrackKind, pick: Required<KeptChoice> | null): boolean {
  const next = pick === null ? undefined : pickOr(pick);
  if (!isId(titleId) || (pick !== null && !next)) return false;
  const key = profileKey(profile);
  const all = storedTracks();
  const before = all.find(([owner, title]) => owner === key && title === titleId)?.[2];
  const others = all.filter(([owner, title]) => owner !== key || title !== titleId);
  const tracks: { -readonly [Kind in keyof Remembered]: Remembered[Kind] } = { ...before };
  delete tracks[kind];
  if (next) tracks[kind] = next;
  if (Object.keys(tracks).length === 0) return attemptWrite(keptTracksKey, others);
  return attemptWrite(keptTracksKey, [...others, [key, titleId, tracks]].slice(-keptTitlesAtMost));
}

let keeping = new AbortController();

// Aborted once this browser signs out or switches profile: what was begun before must then be neither sent nor
// remembered.
export function keptTracksSignal(): AbortSignal {
  return keeping.signal;
}

// Signing out or switching profile ends what this browser knows of the tracks anyone keeps.
export function clearKeptTracks(): void {
  keeping.abort();
  keeping = new AbortController();
  try {
    localStorage.removeItem(keptTracksKey);
  } catch {
    // Storage that can't be reached holds nothing to clear.
  }
}

// Whether a storage event came from this origin's own storage; storage that can't be reached has none.
function isOwnStorage(area: Storage | null): boolean {
  try {
    return area === localStorage;
  } catch {
    return false;
  }
}

function subscribeKey(key: string, onChange: () => void): () => void {
  function update(event: StorageEvent) {
    if (event.key !== key && event.key !== null) return;
    if (!isOwnStorage(event.storageArea)) return;
    onChange();
  }
  window.addEventListener("storage", update);
  return () => window.removeEventListener("storage", update);
}

export function subscribePreferences(onChange: (preferences: Preferences) => void): () => void {
  return subscribeKey(storageKey, () => onChange(loadPreferences()));
}

export function subscribeBrowseChoices(onChange: () => void): () => void {
  return subscribeKey(choicesKey, onChange);
}
