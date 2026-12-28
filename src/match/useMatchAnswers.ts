import { useEffect, useState } from "react";
import type { MatchSuggestion, TitleMatch, TitleMatchSuggestions } from "../contract/models.ts";
import type { CatalogResult } from "../data/catalog.ts";
import { findsNothing } from "../data/search.ts";
import { readMatch, readSuggestions } from "./titleMatch.ts";

export interface TitleMatchAsked {
  // The last answer, which stays while the match is read again.
  answer: CatalogResult<TitleMatch> | undefined;
  // Tells one answer from the next, even where both say the same.
  answerId: number;
  loading: boolean;
  readAgain: () => void;
  // A newer match, come with another answer.
  adopt: (match: TitleMatch) => void;
}

export function useTitleMatch(titleId: string): TitleMatchAsked {
  const [round, setRound] = useState(0);
  const [answered, setAnswered] = useState<{ round: number; answer: CatalogResult<TitleMatch> }>();

  useEffect(() => {
    const asking = new AbortController();
    void readMatch(titleId, asking.signal).then((answer) => {
      if (!asking.signal.aborted) setAnswered({ round, answer });
    });
    return () => asking.abort();
  }, [titleId, round]);

  return {
    answer: answered?.answer,
    answerId: answered?.round ?? 0,
    loading: answered?.round !== round,
    readAgain: () => setRound((count) => count + 1),
    adopt: (match) => setAnswered({ round, answer: { kind: "ok", value: match } }),
  };
}

export interface AnsweredSuggestions {
  key: string;
  query: string;
  answer: CatalogResult<TitleMatchSuggestions>;
}

export interface SuggestionsAsked {
  // The last answer, which stays while the next is asked for.
  answered: AnsweredSuggestions | undefined;
  // What is being asked for, or false.
  loading: string | false;
  // What the server suggests for the file itself, whatever is searched for since.
  suggested: readonly MatchSuggestion[];
  askAgain: () => void;
  // Asks once more for what is shown, as its pictures' addresses have run out: once for each answer, and unseen.
  renew: () => void;
}

// A search with no letter or digit finds nothing, so it isn't sent.
const nothingFound: CatalogResult<TitleMatchSuggestions> = {
  kind: "ok",
  value: { titleId: "", kind: "", providerName: "", query: "", year: null, suggestions: [] },
};

function ask(titleId: string, query: string, signal: AbortSignal): Promise<CatalogResult<TitleMatchSuggestions>> {
  if (query !== "" && findsNothing(query)) return Promise.resolve(nothingFound);
  return readSuggestions(titleId, query, signal);
}

export function useSuggestions(titleId: string, query: string): SuggestionsAsked {
  const [round, setRound] = useState(0);
  const [answered, setAnswered] = useState<AnsweredSuggestions>();
  const [suggested, setSuggested] = useState<readonly MatchSuggestion[]>([]);
  const [renewed, setRenewed] = useState<string>();
  const key = `${round} ${query}`;
  const renewing = renewed === key;

  // A later search ends the one before it, so an earlier answer never takes its place.
  useEffect(() => {
    const asking = new AbortController();
    void ask(titleId, query, asking.signal).then((answer) => {
      if (asking.signal.aborted) return;
      // A renewal that fails leaves what is shown.
      setAnswered((before) => (renewing && before?.key === key && answer.kind !== "ok" ? before : { key, query, answer }));
      if (query === "" && answer.kind === "ok") setSuggested(answer.value.suggestions);
    });
    return () => asking.abort();
  }, [titleId, query, key, renewing]);

  return {
    answered,
    loading: answered?.key === key ? false : key,
    suggested,
    askAgain: () => setRound((count) => count + 1),
    renew: () => setRenewed(answered?.key),
  };
}
