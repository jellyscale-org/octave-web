import { useEffect, useState } from "react";
import type { Action, EpisodeDetails } from "../contract/models.ts";
import { getTitle, type CatalogResult, type TitleDetails } from "./catalog.ts";
import { forgetKeptContinue } from "./continueWatching.ts";
import { answersEra, keptAnswers, leavesKept } from "./keptAnswers.ts";
import { sampleDetails } from "./sampleDetails.ts";
import { listsFromServer } from "./serverLists.ts";

// One title's details for its page: from the signed-in server, or from the sample in a sample build.

export type TitleState =
  | { status: "loading" }
  | { status: "ok"; details: TitleDetails }
  | { status: "refused"; reason: string; action: Action }
  | { status: "failed" };

function stateOf(result: CatalogResult<TitleDetails>): TitleState {
  if (result.kind === "ok") return { status: "ok", details: result.value };
  if (result.kind === "refused") return { status: "refused", reason: result.reason, action: result.action };
  return { status: "failed" };
}

function sampleState(id: string, historyOf: string | null): TitleState {
  const details = sampleDetails(id, historyOf);
  if (!details) return { status: "refused", reason: "title-not-found", action: "reload" };
  return { status: "ok", details };
}

// Enough for a show's seasons of episodes and the titles opened around them.
const keptTitles = keptAnswers<TitleDetails>(200);

// Titles being asked for. One asked for ahead and opened before its answer comes shares that answer, unless something
// was cleared since it was asked.
const asking = new Map<string, { era: number; answer: Promise<TitleState> }>();

export function loadTitle(id: string, historyOf: string | null): Promise<TitleState> {
  if (!listsFromServer) return Promise.resolve(sampleState(id, historyOf));
  const era = answersEra();
  const pending = asking.get(id);
  if (pending?.era === era) return pending.answer;
  const answer = getTitle(id)
    .then((result) => {
      const state = stateOf(result);
      if (state.status === "ok" && !playing.has(id)) keptTitles.keep(id, state.details, era);
      return state;
    })
    .finally(() => {
      if (asking.get(id)?.answer === answer) asking.delete(id);
    });
  asking.set(id, { era, answer });
  return answer;
}

export function keptTitle(id: string): TitleDetails | undefined {
  return listsFromServer ? keptTitles.kept(id) : undefined;
}

// Kept, or being asked for since the last clear: asking for it now would add nothing.
export function titleKnownOrAsked(id: string): boolean {
  return keptTitle(id) !== undefined || asking.get(id)?.era === answersEra();
}

// A title playing, and its show, change as it plays: neither is kept from the start of its playback to its end.
const playing = new Set<string>();

// Playing changes the title's place, its show's and the person's Continue watching: none of them shows from memory
// again until asked for again. Gives what to forget again when the playback ends.
export function playbackStarts(titleId: string): readonly string[] {
  const details = keptTitles.kept(titleId);
  const ids = details?.kind === "episode" ? [titleId, details.showId] : [titleId];
  for (const id of ids) playing.add(id);
  forgetPlayed(ids);
  return ids;
}

export function playbackEnds(ids: readonly string[]): void {
  for (const id of ids) playing.delete(id);
  forgetPlayed(ids);
}

function forgetPlayed(ids: readonly string[]): void {
  for (const id of ids) {
    keptTitles.forget(id);
    asking.delete(id);
  }
  forgetKeptContinue();
}

// `attempt` changes to ask again. Details already shown here show at once while they are asked for again; Try again
// waits for the answer.
export function useTitle(id: string, historyOf: string | null, attempt: number): TitleState {
  const [state, setState] = useState<{ key: string; value: TitleState }>({ key: "", value: { status: "loading" } });
  const key = `${id} ${historyOf ?? ""} ${attempt}`;
  useEffect(() => {
    let current = true;
    const showingKept = attempt === 0 && keptTitle(id) !== undefined;
    void loadTitle(id, historyOf).then((value) => {
      if (!current) return;
      const problem = value.status === "failed" || value.status === "refused" ? value : undefined;
      if (showingKept && problem && leavesKept(problem)) return;
      if (value.status === "refused") keptTitles.forget(id);
      setState({ key, value });
    });
    return () => {
      current = false;
    };
  }, [id, historyOf, key, attempt]);
  if (state.key === key) return state.value;
  const kept = attempt === 0 ? keptTitle(id) : undefined;
  return kept ? { status: "ok", details: kept } : { status: "loading" };
}

// At most this many episodes are asked for at once.
const episodesAtOnce = 4;

export interface EpisodesKnown {
  known: ReadonlyMap<string, EpisodeDetails>;
  // Every episode whose answer has come, whether it gave details or not.
  answered: ReadonlySet<string>;
  // Episodes whose answer was a problem that asking again may solve.
  failed: ReadonlySet<string>;
  // Failed episodes asked for again, whose new answer hasn't come.
  again: ReadonlySet<string>;
}

// Whether asking again may bring an answer the last one didn't.
function worthAskingAgain(state: TitleState): boolean {
  if (state.status === "failed") return true;
  return state.status === "refused" && (state.action === "retry" || state.action === "reload");
}

function without(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const rest = new Set(set);
  rest.delete(id);
  return rest;
}

// Episodes already shown here show at once, while each is asked for again.
function keptEpisodes(ids: readonly string[]): EpisodesKnown {
  const known = new Map<string, EpisodeDetails>();
  for (const id of ids) {
    const details = keptTitle(id);
    if (details?.kind === "episode") known.set(id, details);
  }
  return { known, answered: new Set(known.keys()), failed: new Set(), again: new Set() };
}

// A season's list gives no running times or tracks, so each episode wanted is asked for once, and shows when known.
// `askAgain` asks once more for the episodes whose answer failed; what is known meanwhile stays.
export function useEpisodeDetails(ids: readonly string[], historyOf: string | null): EpisodesKnown & { askAgain: () => void } {
  const [episodes, setEpisodes] = useState<EpisodesKnown>(() => keptEpisodes(ids));
  const [asked] = useState(() => new Set<string>());
  const [round, setRound] = useState(0);
  const wanted = ids.join("\n");

  useEffect(() => {
    let current = true;
    const queue = [...new Set(wanted.split("\n"))].filter((id) => id !== "" && !asked.has(id));
    queue.forEach((id) => asked.add(id));
    // An answer already asked for is kept even after the season changes; only what wasn't asked yet is dropped.
    async function work() {
      for (let id = current ? queue.shift() : undefined; id !== undefined; id = current ? queue.shift() : undefined) {
        const state = await loadTitle(id, historyOf);
        const details = state.status === "ok" && state.details.kind === "episode" ? state.details : undefined;
        setEpisodes((before) => ({
          known: details ? new Map(before.known).set(id, details) : before.known,
          answered: new Set(before.answered).add(id),
          failed: worthAskingAgain(state) ? new Set(before.failed).add(id) : without(before.failed, id),
          again: without(before.again, id),
        }));
      }
    }
    for (let worker = 0; worker < episodesAtOnce; worker += 1) void work();
    return () => {
      current = false;
      queue.forEach((id) => asked.delete(id));
    };
  }, [wanted, historyOf, asked, round]);

  function askAgain() {
    episodes.failed.forEach((id) => asked.delete(id));
    setEpisodes((before) => ({ ...before, again: new Set([...before.again, ...before.failed]) }));
    setRound((count) => count + 1);
  }

  return { ...episodes, askAgain };
}
