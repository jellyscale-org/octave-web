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

// At most this many episodes are asked for at once.
const episodesAtOnce = 4;

export type EpisodeProblem = Extract<TitleState, { status: "refused" | "failed" }>;

export interface EpisodesKnown {
  known: ReadonlyMap<string, EpisodeDetails>;
  // Every episode whose answer has come, whether it gave details or not.
  answered: ReadonlySet<string>;
  // Episodes whose last answer was a problem, with that problem.
  problems: ReadonlyMap<string, EpisodeProblem>;
  // Episodes with a problem asked for again, whose new answer hasn't come.
  again: ReadonlySet<string>;
}

function without<Value>(items: ReadonlyMap<string, Value>, id: string): ReadonlyMap<string, Value> {
  const rest = new Map(items);
  rest.delete(id);
  return rest;
}

function withoutId(items: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const rest = new Set(items);
  rest.delete(id);
  return rest;
}

// An answer folded into what is known. A problem leaves details already shown in place, unless the server has
// decided, not only stumbled: then they go.
function answer(before: EpisodesKnown, id: string, state: TitleState): EpisodesKnown {
  const answered = new Set(before.answered).add(id);
  const again = withoutId(before.again, id);
  if (state.status === "ok" && state.details.kind === "episode") {
    return { known: new Map(before.known).set(id, state.details), answered, problems: without(before.problems, id), again };
  }
  if (state.status !== "refused" && state.status !== "failed") return { ...before, answered, again };
  const known = leavesKept(state) ? before.known : without(before.known, id);
  return { known, answered, problems: new Map(before.problems).set(id, state), again };
}

// Episodes already shown here show at once, while each is asked for again.
function keptEpisodes(ids: readonly string[]): EpisodesKnown {
  const known = new Map<string, EpisodeDetails>();
  for (const id of ids) {
    const details = keptTitle(id);
    if (details?.kind === "episode") known.set(id, details);
  }
  return { known, answered: new Set(known.keys()), problems: new Map(), again: new Set() };
}

// Whether asking again may bring a different answer: never for a refusal whose action asks the viewer for something
// else (the server's operator, the address, an update, signing in, another title).
const decidedActions: readonly string[] = ["ask-operator", "check-address", "update-app", "sign-in", "choose-another"];

function worthAskingAgain(problem: EpisodeProblem): boolean {
  return problem.status === "failed" || !decidedActions.includes(problem.action);
}

// Episodes waiting their turn, from every page that wants them, and how many are being asked for: at most four at once
// in the whole app, asking again included. A page that goes takes its waiting episodes with it; those already asked
// for still count until their answers come.
interface EpisodeAsk {
  id: string;
  owner: object;
  ask: () => Promise<void>;
}

const waitingEpisodes: EpisodeAsk[] = [];
let episodesAsking = 0;

function askWaitingEpisodes(): void {
  while (episodesAsking < episodesAtOnce) {
    const next = waitingEpisodes.shift();
    if (!next) return;
    episodesAsking += 1;
    void next.ask().finally(() => {
      episodesAsking -= 1;
      askWaitingEpisodes();
    });
  }
}

function dropWaitingEpisodes(owner: object): string[] {
  const dropped = waitingEpisodes.filter((waiting) => waiting.owner === owner);
  const kept = waitingEpisodes.filter((waiting) => waiting.owner !== owner);
  waitingEpisodes.splice(0, waitingEpisodes.length, ...kept);
  return dropped.map((waiting) => waiting.id);
}

// A season's list gives no running times or tracks, so each episode wanted is asked for once, and shows when known.
// `askAgain` asks once more for the episodes whose problem asking again may solve; what is known meanwhile stays.
export function useEpisodeDetails(ids: readonly string[], historyOf: string | null): EpisodesKnown & { askAgain: () => void } {
  const [episodes, setEpisodes] = useState<EpisodesKnown>(() => keptEpisodes(ids));
  // Each episode asked for, and how many changes to titles there had been: after another, it is asked for again.
  const [asked] = useState(() => new Map<string, number>());
  const changes = useTitleChanges();
  const [owner] = useState(() => ({}));
  const [round, setRound] = useState(0);
  const wanted = ids.join("\n");

  useEffect(() => {
    const fresh = [...new Set(wanted.split("\n"))].filter((id) => id !== "" && asked.get(id) !== changes);
    fresh.forEach((id) => asked.set(id, changes));
    const ask = (id: string) => loadTitle(id, historyOf).then((state) => {
      // One asked for before the last change says what no longer holds.
      if (asked.get(id) === changes) setEpisodes((before) => answer(before, id, state));
    });
    waitingEpisodes.push(...fresh.map((id) => ({ id, owner, ask: () => ask(id) })));
    askWaitingEpisodes();
    // An answer already asked for is kept even after the season changes; only what wasn't asked yet is dropped.
    return () => dropWaitingEpisodes(owner).forEach((id) => asked.delete(id));
  }, [wanted, historyOf, asked, owner, round, changes]);

  function askAgain() {
    const retried = [...episodes.problems].filter(([, problem]) => worthAskingAgain(problem)).map(([id]) => id);
    retried.forEach((id) => asked.delete(id));
    setEpisodes((before) => ({ ...before, again: new Set([...before.again, ...retried]) }));
    setRound((count) => count + 1);
  }

  return { ...episodes, askAgain };
}
