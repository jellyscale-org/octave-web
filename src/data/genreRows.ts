// Which genre rows Home shows: the order of the day, what a row holds and when to stop. serverGenreRows.ts asks the
// server; nothing here does, and nothing here is stored.

import type { CatalogResult } from "./catalog.ts";
import type { DisplayTitle, HomeRow } from "./display.ts";
import { cleanName, isolate } from "./untrusted.ts";

const rowsAtMost = 4;
const genresAtMost = 8;
const titlesAtMost = 20;
const titlesAtLeast = 6;

// One profile's Home on one day.
export interface Choosing {
  profile: string;
  day: string;
  // What Continue watching held when the choosing began.
  leftOut: ReadonlySet<string>;
  // The genres as the library writes them, in the order they are tried.
  order: readonly string[];
  tried: number;
  rows: readonly HomeRow[];
}

// Films and shows answer apart. One without the other would make a row unlike the day's others, so both count as failed.
export function bothAnswered<Films, Shows>(films: CatalogResult<Films>, shows: CatalogResult<Shows>): [Films, Shows] | undefined {
  return films.kind === "ok" && shows.kind === "ok" ? [films.value, shows.value] : undefined;
}

export function localDay(now: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

// FNV-1a, then mixed again so that ids differing only at the end don't land side by side.
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) value = Math.imul(value ^ text.charCodeAt(index), 0x01000193);
  value = Math.imul(value ^ (value >>> 16), 0x85ebca6b);
  value = Math.imul(value ^ (value >>> 13), 0xc2b2ae35);
  return (value ^ (value >>> 16)) >>> 0;
}

// Each value has a place of its own, so one leaving never moves the others.
function ordered<Value>(profile: string, day: string, values: readonly Value[], keyOf: (value: Value) => string): Value[] {
  const placed = values.map((value) => ({ value, key: keyOf(value), place: hash(`${profile}\n${day}\n${keyOf(value)}`) }));
  return placed.sort((left, right) => left.place - right.place || left.key.localeCompare(right.key)).map((each) => each.value);
}

// What a viewer can tell names apart by: not by capitals, what is never drawn, or how an accented letter is stored.
function seenName(genre: string): string {
  return cleanName(genre.replace(/\p{Default_Ignorable_Code_Point}/gu, "")).normalize("NFC").toLowerCase();
}

// Films and shows list their genres apart, and may not write one alike.
function joined(filmGenres: readonly string[], showGenres: readonly string[]): string[] {
  const written = new Map<string, string>();
  for (const genre of [...filmGenres, ...showGenres]) {
    const key = seenName(genre);
    if (key !== "" && !written.has(key)) written.set(key, genre);
  }
  return [...written.values()];
}

export function dayChoosing(profile: string, day: string, leftOut: ReadonlySet<string>, filmGenres: readonly string[], showGenres: readonly string[]): Choosing {
  const order = ordered(profile, day, joined(filmGenres, showGenres), seenName);
  return { profile, day, leftOut, order, tried: 0, rows: [] };
}

export function nextGenre(choosing: Choosing): string | undefined {
  if (choosing.rows.length >= rowsAtMost || choosing.tried >= genresAtMost) return undefined;
  return choosing.order[choosing.tried];
}

// The next genre tried, with its unwatched titles, or with nothing when asking for them failed.
export function tryGenre(choosing: Choosing, titles: readonly DisplayTitle[] | undefined): Choosing {
  const genre = nextGenre(choosing);
  if (genre === undefined) return choosing;
  const tried = choosing.tried + 1;
  const used = new Set([...choosing.leftOut, ...choosing.rows.flatMap((row) => row.titles.map((title) => title.id))]);
  const free = (titles ?? []).filter((title) => !used.has(title.id));
  if (free.length < titlesAtLeast) return { ...choosing, tried };
  const row: HomeRow = {
    // Not the name itself: a row's id is kept with Home's place, where no name goes.
    id: `genre-${hash(seenName(genre)).toString(36)}`,
    heading: { genre: isolate(cleanName(genre)) },
    layout: "poster",
    titles: ordered(choosing.profile, choosing.day, free, (title) => title.id).slice(0, titlesAtMost),
  };
  return { ...choosing, tried, rows: [...choosing.rows, row] };
}
