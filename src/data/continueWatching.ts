import { decodeContinueWatching } from "../contract/answers.ts";
import type { ContinueWatchingEntry, Episode } from "../contract/models.ts";
import { callServer } from "../signIn/client.ts";
import { decoded } from "./catalog.ts";
import type { DisplayTitle, Place } from "./display.ts";
import { keptAnswers } from "./keptAnswers.ts";
import { displayed, problemOf, type ListProblem } from "./serverLists.ts";
import { episodeNumbers, episodeTitle, spansNumbers } from "./titleDetails.ts";
import { untrusted } from "./untrusted.ts";
import { words } from "../words.ts";

// Continue watching from the server: films, each show at its next or part-way episode, and part-way specials,
// newest first. Play with no start carries on from the server's place.

export type ContinueShelf =
  | { status: "loading" }
  | { status: "ready"; titles: readonly DisplayTitle[] }
  | ListProblem;

// An episode with one plain number in a numbered season reads "Season 2, episode 4"; any other by its own name.
function episodeWords(episode: Episode): { short: string; long: string } {
  const named = episodeTitle(episode);
  const numbers = episodeNumbers(episode);
  if (episode.seasonSpecials || numbers === undefined || spansNumbers(episode)) return { short: named, long: named };
  const values = { season: episode.seasonNumber, episode: numbers };
  const short = words["format.episodeShort"](values);
  const name = untrusted(episode.name);
  if (!name) return { short, long: words["format.seasonEpisode"](values) };
  return { short, long: words["format.episodeLong"]({ ...values, title: name }) };
}

// The progress is drawn only when the server knows the length, on the same clock as the place.
function placeOf(entry: ContinueWatchingEntry): Place | undefined {
  if (entry.lengthMs === null || entry.lengthMs <= 0 || entry.positionMs <= 0) return undefined;
  const leftMs = Math.max(0, entry.lengthMs - entry.positionMs);
  return { durationMinutes: Math.max(1, Math.round(entry.lengthMs / 60_000)), leftMinutes: Math.ceil(leftMs / 60_000) };
}

function entryTitle(entry: ContinueWatchingEntry): DisplayTitle | undefined {
  const started = entry.positionMs > 0;
  const place = placeOf(entry);
  if (entry.film) return { ...displayed(entry.film, "film"), place, resume: { playId: entry.film.id, started } };
  if (!entry.show || !entry.episode) return undefined;
  const episode = episodeWords(entry.episode);
  return { ...displayed(entry.show, "show"), place, resume: { playId: entry.episode.id, started, episode } };
}

// The largest page the contract allows, so one answer nearly always holds the whole list.
const pageSize = 200;
// shortcut: stops after five pages, 1,000 titles; raise it if anyone ever carries on with more.
const mostPages = 5;

// One entry per film, per special, and per show for its regular episodes: watching between two pages can move a
// title, or a show to another episode, so one that comes again keeps its newer place.
function entryKey(entry: ContinueWatchingEntry): string | undefined {
  if (entry.film) return `film ${entry.film.id}`;
  if (!entry.show || !entry.episode) return undefined;
  if (entry.episode.seasonSpecials) return `special ${entry.episode.id}`;
  return `show ${entry.show.id}`;
}

// Every page from the start, each shown as it comes, so nothing waits for later pages. A later page that fails
// leaves what is shown.
export async function loadContinueWatching(show: (shelf: ContinueShelf) => void, current: () => boolean): Promise<void> {
  const titles: DisplayTitle[] = [];
  const seen = new Set<string>();
  const asked = new Set<string>();
  let from: string | undefined;
  for (let pages = 0; pages < mostPages; pages += 1) {
    const query: Record<string, string> = { limit: String(pageSize), ...(from === undefined ? {} : { from }) };
    const page = decoded(await callServer("listContinueWatching", { query }), decodeContinueWatching);
    if (!current()) return;
    if (page.kind !== "ok" && pages === 0) return show(problemOf(page));
    if (page.kind !== "ok") return;
    for (const entry of page.value.entries) {
      const key = entryKey(entry);
      const title = entryTitle(entry);
      if (key === undefined || !title || seen.has(key)) continue;
      seen.add(key);
      titles.push(title);
    }
    show({ status: "ready", titles: [...titles] });
    const next = page.value.next;
    // A cursor already asked for would go round the same pages for ever.
    if (next === null || asked.has(next)) return;
    asked.add(next);
    from = next;
  }
}

type ReadyShelf = Extract<ContinueShelf, { status: "ready" }>;

// One person's at a time: a new person clears every kept answer.
const keptShelves = keptAnswers<ReadyShelf>(1);

// A title played moves on the list, or off it.
export function forgetKeptContinue(): void {
  keptShelves.clear();
}

