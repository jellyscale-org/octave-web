import { useEffect, useState } from "react";
import { decodeContinueWatching } from "../contract/answers.ts";
import type { ContinueWatchingEntry, Episode } from "../contract/models.ts";
import { callServer } from "../signIn/client.ts";
import { decoded } from "./catalog.ts";
import type { DisplayTitle, Place, ResumeEpisode } from "./display.ts";
import { answersEra, keptAnswers, leavesKept } from "./keptAnswers.ts";
import { displayed, problemOf, type ListProblem } from "./serverLists.ts";
import { episodeNumbers, episodeTitle, resumeAction, spansNumbers } from "./titleDetails.ts";
import { words } from "../words.ts";

// Continue watching from the server: films, each show at its next or part-way episode, and part-way specials,
// newest first. Play with no start carries on from the server's place.

export type ContinueShelf =
  | { status: "loading" }
  | { status: "ready"; titles: readonly DisplayTitle[] }
  | ListProblem;

// "S2 E4" for a card's name, and "Season 2, episode 4" for Play's second line, for an episode with one plain number in
// a numbered season; any other by its own name, with no second line of its own.
function resumeEpisode(episode: Episode, started: boolean): ResumeEpisode {
  const numbers = episodeNumbers(episode);
  const specials = { number: episode.seasonNumber, specials: true };
  const action = resumeAction(episode, started, episode.seasonSpecials ? specials : undefined);
  const special = episode.seasonSpecials;
  if (special || numbers === undefined || spansNumbers(episode)) return { short: episodeTitle(episode), action, special };
  const values = { season: episode.seasonNumber, episode: numbers };
  return { short: words["format.episodeShort"](values), where: words["format.seasonEpisode"](values), action, special };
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
  const minutes = entry.lengthMs === null || entry.lengthMs <= 0 ? undefined : Math.max(1, Math.round(entry.lengthMs / 60_000));
  if (entry.film) return { ...displayed(entry.film, "film"), place, resume: { playId: entry.film.id, started, minutes } };
  if (!entry.show || !entry.episode) return undefined;
  const episode = resumeEpisode(entry.episode, started);
  return { ...displayed(entry.show, "show"), place, resume: { playId: entry.episode.id, started, minutes, episode } };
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

// The person's list already shown here shows at once while it is asked for again, and stays if asking again fails;
// Try again waits for the answer.
function keptShelf(person: string, attempt: number): ReadyShelf | undefined {
  return attempt === 0 ? keptShelves.kept(person) : undefined;
}

// A title played moves on the list, or off it.
export function forgetKeptContinue(): void {
  keptShelves.clear();
}

// Nothing is asked while no one's history may show. `attempt` changes to ask again. A list asked for again in
// place of one shown changes only once every page is in, so the row never shrinks and grows back.
export function useContinueWatching(historyOf: string | null, attempt: number): ContinueShelf {
  const [answer, setAnswer] = useState<{ person: string; attempt: number; shelf: ContinueShelf }>();

  useEffect(() => {
    if (historyOf === null) return;
    let current = true;
    const era = answersEra();
    const showingKept = keptShelf(historyOf, attempt) !== undefined;
    let latest: ContinueShelf | undefined;
    const show = (shelf: ContinueShelf) => {
      latest = shelf;
      if (!showingKept) setAnswer({ person: historyOf, attempt, shelf });
    };
    void loadContinueWatching(show, () => current).then(() => {
      if (!current || latest === undefined || latest.status === "loading") return;
      // A problem is already shown, or leaves the kept list shown.
      if (latest.status !== "ready" && (!showingKept || leavesKept(latest))) return;
      if (latest.status === "ready") keptShelves.keep(historyOf, latest, era);
      else keptShelves.forget(historyOf);
      if (showingKept) setAnswer({ person: historyOf, attempt, shelf: latest });
    });
    return () => {
      current = false;
    };
  }, [historyOf, attempt]);

  if (historyOf === null) return { status: "ready", titles: [] };
  if (answer?.person === historyOf && answer.attempt === attempt) return answer.shelf;
  return keptShelf(historyOf, attempt) ?? { status: "loading" };
}

// A title's own entry: a film's, or a show's for its regular episodes; a part-way special is an entry of its own.
// shortcut: a title past the first page of 200 shows Play until its page comes; page the title's own entry if anyone
// ever carries on with that many.
export function entryFor(shelf: ContinueShelf, id: string): DisplayTitle | undefined {
  if (shelf.status !== "ready") return undefined;
  return shelf.titles.find((title) => title.id === id && !title.resume?.episode?.special);
}

