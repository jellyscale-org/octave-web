import { useSyncExternalStore } from "react";
import type { BrowseKind } from "./browse.ts";
import type { ListFilters } from "./catalog.ts";

// What Films and Shows are narrowed to, each on its own. The choices live in this page's memory only, so they last
// through a title's page and back, and end with the page, the profile or the sign-in.

export interface TitleFilters {
  // The genre as the library writes it.
  readonly genre?: string;
  readonly notWatched: boolean;
}

export const noFilters: TitleFilters = { notWatched: false };

const chosen = new Map<BrowseKind, TitleFilters>();
const listeners = new Set<() => void>();

export function titleFilters(kind: BrowseKind): TitleFilters {
  return chosen.get(kind) ?? noFilters;
}

export function setTitleFilters(kind: BrowseKind, filters: TitleFilters): void {
  chosen.set(kind, filters);
  listeners.forEach((listener) => listener());
}

export function clearTitleFilters(): void {
  chosen.clear();
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useTitleFilters(kind: BrowseKind): TitleFilters {
  return useSyncExternalStore(subscribe, () => titleFilters(kind));
}

export function filtersOn(filters: TitleFilters): number {
  return (filters.notWatched ? 1 : 0) + (filters.genre === undefined ? 0 : 1);
}

export function filterQuery(filters: TitleFilters): ListFilters {
  return {
    ...(filters.genre === undefined ? {} : { genre: filters.genre }),
    ...(filters.notWatched ? { watched: false } : {}),
  };
}

// A chosen genre can always be seen and turned off, even once the library no longer lists it.
export function offeredGenres(listed: readonly string[], genre: string | undefined): readonly string[] {
  return genre === undefined || listed.includes(genre) ? listed : [genre, ...listed];
}
