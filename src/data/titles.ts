import { useEffect, useState } from "react";
import type { EpisodeDetails } from "../contract/answers.ts";
import type { Action } from "../contract/models.ts";
import { getTitle, type CatalogResult, type TitleDetails } from "./catalog.ts";
import { forgetKeptContinue } from "./continueWatching.ts";
import { answersEra, keptAnswers, leavesKept } from "./keptAnswers.ts";
import { sampleDetails } from "./sampleDetails.ts";
import { listsFromServer } from "./serverLists.ts";
import { useTitleChanges } from "./titleChanges.ts";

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

// Enough for the titles opened around one another.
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
      // The server has decided, not only stumbled: what was kept of it no longer shows.
      if (state.status === "refused" && !leavesKept(state)) keptTitles.forget(id);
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
  const changes = useTitleChanges();
  useEffect(() => {
    let current = true;
    const kept = attempt === 0 ? keptTitle(id) : undefined;
    // Held here too, so it stays shown when what was kept is cleared.
    if (kept) setState((before) => (before.key === key ? before : { key, value: { status: "ok", details: kept } }));
    void loadTitle(id, historyOf).then((value) => {
      if (!current) return;
      const problem = value.status === "failed" || value.status === "refused" ? value : undefined;
      const stays = problem !== undefined && leavesKept(problem);
      if (value.status === "refused" && !(kept && stays)) keptTitles.forget(id);
      setState((before) => (stays && before.key === key && before.value.status === "ok" ? before : { key, value }));
    });
    return () => {
      current = false;
    };
  }, [id, historyOf, key, attempt, changes]);
  if (state.key === key) return state.value;
  const kept = attempt === 0 ? keptTitle(id) : undefined;
  return kept ? { status: "ok", details: kept } : { status: "loading" };
}

type EpisodeProblem = Extract<TitleState, { status: "refused" | "failed" }>;

interface EpisodeAnswer {
  id: string;
  details?: EpisodeDetails | undefined;
  problem?: EpisodeProblem | undefined;
  // Try again was pressed and its answer hasn't come.
  retrying?: boolean;
}

function keptEpisode(id: string): EpisodeDetails | undefined {
  const details = keptTitle(id);
  return details?.kind === "episode" ? details : undefined;
}

// A problem leaves details already shown in place, unless the server has decided, not only stumbled: then they go.
function episodeAnswer(before: EpisodeAnswer | undefined, id: string, state: TitleState): EpisodeAnswer {
  if (state.status === "ok") return { id, details: state.details.kind === "episode" ? state.details : undefined };
  if (state.status === "loading") return { id };
  const shown = before?.id === id ? before.details : undefined;
  return { id, details: leavesKept(state) ? shown : undefined, problem: state };
}

// One episode's own details, for its versions and tracks: the season's list gives the rest of what an episode shows.
// Details already shown here show at once while they are asked for again. `answered` says whether any answer has come.
export function useEpisodeDetails(id: string | undefined, historyOf: string | null) {
  const [last, setLast] = useState<EpisodeAnswer>();
  const [attempt, setAttempt] = useState(0);
  const changes = useTitleChanges();

  useEffect(() => {
    if (id === undefined) return;
    let current = true;
    const kept = keptEpisode(id);
    // Held here too, so it stays shown when what was kept is cleared.
    if (kept) setLast((before) => (before?.id === id ? before : { id, details: kept }));
    void loadTitle(id, historyOf).then((state) => {
      if (current) setLast((before) => episodeAnswer(before, id, state));
    });
    return () => {
      current = false;
    };
  }, [id, historyOf, attempt, changes]);

  function askAgain() {
    setLast((before) => before && { ...before, retrying: true });
    setAttempt((count) => count + 1);
  }

  const kept = id === undefined ? undefined : keptEpisode(id);
  const answer = last?.id === id ? last : kept && { id: kept.id, details: kept };
  return {
    details: answer?.details,
    answered: answer !== undefined,
    problem: answer?.problem,
    retrying: answer?.retrying === true,
    askAgain,
  };
}
