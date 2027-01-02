import { useEffect, useRef, useState } from "react";
import { decodeContinueWatching } from "../contract/answers.ts";
import type { ContinueWatchingEntry, Episode } from "../contract/models.ts";
import { answerWait, callServer } from "../signIn/client.ts";
import { decoded } from "./catalog.ts";
import { placeOf, type DisplayTitle, type ResumeEpisode } from "./display.ts";
import { answersEra, keptAnswers, leavesKept } from "./keptAnswers.ts";
import { displayed, problemOf, type ListProblem } from "./serverLists.ts";
import { useTitleChanges } from "./titleChanges.ts";
import { episodeNumbers, episodeTitle, markAction, resumeAction, spansNumbers, startOverAction } from "./episodeWords.ts";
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
  const mark = markAction(episode);
  const special = episode.seasonSpecials;
  const startOver = startOverAction(episode, special);
  if (special || numbers === undefined || spansNumbers(episode)) return { short: episodeTitle(episode), action, mark, startOver, special };
  const values = { season: episode.seasonNumber, episode: numbers };
  return { short: words["format.episodeShort"](values), where: words["format.seasonEpisode"](values), action, mark, startOver, special };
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

// Playbacks started here whose end hasn't landed: until it has, the server may still list the place from before.
const landing = new Set<Promise<void>>();

// Called as a playback starts; gives what to call once its end has landed.
export function playbackLanding(): () => void {
  let landed = () => {};
  const done = new Promise<void>((resolve) => {
    landed = resolve;
  });
  landing.add(done);
  void done.then(() => landing.delete(done));
  return landed;
}

// Waits no longer than the one client waits for an answer, so a playback never ended can't hold the list back.
async function playbacksLanded(): Promise<void> {
  if (landing.size === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, answerWait);
  });
  await Promise.race([Promise.all(landing), late]);
  clearTimeout(timer);
}

// Every page from the start, each shown as it comes, so nothing waits for later pages. A later page that fails
// leaves what is shown. Asked only once every playback here has ended, so a place just left is never shown stale.
export async function loadContinueWatching(show: (shelf: ContinueShelf) => void, current: () => boolean): Promise<void> {
  await playbacksLanded();
  if (!current()) return;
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

// Changes as a title plays, so a list asked for before it is never kept after it.
let plays = 0;

// A title played moves on the list, or off it.
export function forgetKeptContinue(): void {
  plays += 1;
  keptShelves.clear();
}

// Nothing is asked while no one's history may show. `attempt` changes to ask again. A list asked for again in
// place of one shown changes only once every page is in, so the row never shrinks and grows back.
export function useContinueWatching(historyOf: string | null, attempt: number): ContinueShelf {
  const [answer, setAnswer] = useState<{ person: string; attempt: number; shelf: ContinueShelf }>();
  // The answer as last set, for the next time the list is asked for.
  const shown = useRef(answer);
  const changes = useTitleChanges();

  useEffect(() => {
    if (historyOf === null) return;
    let current = true;
    const era = answersEra();
    const playsAsked = plays;
    const put = (shelf: ContinueShelf) => {
      shown.current = { person: historyOf, attempt, shelf };
      setAnswer(shown.current);
    };
    const isShown = () => shown.current?.person === historyOf && shown.current.attempt === attempt;
    const kept = keptShelf(historyOf, attempt);
    // Held here too, so it stays shown when what was kept is cleared.
    if (kept && !isShown()) put(kept);
    const inPlace = isShown() && shown.current?.shelf.status === "ready";
    let latest: ContinueShelf | undefined;
    const show = (shelf: ContinueShelf) => {
      latest = shelf;
      if (!inPlace) put(shelf);
    };
    void loadContinueWatching(show, () => current).then(() => {
      if (!current || latest === undefined || latest.status === "loading") return;
      // A problem is already shown, or leaves the list shown.
      if (latest.status !== "ready" && (!inPlace || leavesKept(latest))) return;
      if (latest.status === "ready" && playsAsked === plays) keptShelves.keep(historyOf, latest, era);
      else keptShelves.forget(historyOf);
      if (inPlace) put(latest);
    });
    return () => {
      current = false;
    };
  }, [historyOf, attempt, changes]);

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

// The entry that carries on with this episode, a special's too.
export function entryPlaying(shelf: ContinueShelf, episodeId: string): DisplayTitle | undefined {
  if (shelf.status !== "ready") return undefined;
  return shelf.titles.find((title) => title.resume?.playId === episodeId);
}

