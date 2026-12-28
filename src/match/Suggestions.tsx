import type { Ref } from "react";
import type { MatchSuggestion, TitleMatch } from "../contract/models.ts";
import { isolate } from "../data/untrusted.ts";
import { usePatience } from "../components/usePatience.ts";
import { words } from "../words.ts";
import { otherFileId, type Kind } from "./matchFacts.ts";
import { MatchMessage } from "./MatchMessage.tsx";
import { FailedState, PlainState, RowPlaceholders } from "./MatchStates.tsx";
import { SuggestionRow } from "./SuggestionRow.tsx";
import type { SuggestionsAsked } from "./useMatchAnswers.ts";
import type { MatchChange } from "./useMatchChange.ts";

// One the provider has no longer: what became of it stands where its row was.
export interface GoneRow {
  id: string;
  name: string;
  at: number;
}

interface SuggestionsProps {
  kind: Kind;
  match: TitleMatch;
  provider: string;
  // What is searched for, or nothing while the server's own suggestions show.
  query: string;
  asked: SuggestionsAsked;
  rows: readonly MatchSuggestion[];
  gone: GoneRow | undefined;
  goneRef: Ref<HTMLParagraphElement>;
  openId: string | undefined;
  change: MatchChange;
  onToggle: (id: string) => void;
}

function listHeading(query: string, provider: string): string {
  return query === "" ? words["match.suggestionsFrom"]({ provider }) : words["match.resultsFrom"]({ provider });
}

// What a screen reader hears as an answer comes: the rows themselves change without a word.
export function answerSaid(kind: Kind, asked: SuggestionsAsked, provider: string, count: number): string {
  if (asked.loading !== false || asked.answered?.answer.kind !== "ok") return "";
  const { query } = asked.answered;
  if (query === "") return count > 0 ? words["match.suggestionsFrom"]({ provider }) : words["match.noSuggestions"]({ kind });
  return count > 0 ? words["search.resultsFor"]({ query: isolate(query) }) : words["match.nothingMatches"]({ query: isolate(query) });
}

// The films or shows to choose from. What the last search found stays until the next answers, or takes a moment.
export function Suggestions({ kind, match, provider, query, asked, rows, gone, goneRef, openId, change, onToggle }: SuggestionsProps) {
  const patient = usePatience(asked.loading);
  const { answered } = asked;
  // Try again was pressed on this very search: what it says stays until the answer.
  const retrying = asked.loading !== false && answered?.query === query && answered.answer.kind !== "ok";
  if (patient && !retrying) {
    return (
      <section>
        <h3 className="match__label">{listHeading(query, provider)}</h3>
        <RowPlaceholders />
      </section>
    );
  }
  if (!answered) return null;
  if (answered.answer.kind !== "ok") {
    return (
      <FailedState
        heading={answered.query === "" ? words["match.suggestionsNotLoaded"]() : words["match.resultsNotLoaded"]()}
        line={words["match.mayBeBusy"]({ provider })}
        saying={answered.key}
        asking={retrying}
        onRetry={asked.askAgain}
      />
    );
  }
  const none = rows.length === 0 && !gone;
  if (none && answered.query === "") return <PlainState heading={words["match.noSuggestions"]({ kind })} line={words["match.noSuggestionsBody"]()} />;
  if (none) return <PlainState heading={words["match.nothingMatches"]({ query: answered.query })} line={words["match.nothingMatchesBody"]()} />;
  const items = rows.map((suggestion) => (
    <SuggestionRow
      key={suggestion.id}
      kind={kind}
      suggestion={suggestion}
      fileRuntimeMs={match.runtimeMs}
      provider={provider}
      open={openId === suggestion.id}
      otherFileId={otherFileId(match, suggestion.id)}
      attempt={change.attempt?.choice === suggestion.id ? change.attempt : undefined}
      onToggle={() => onToggle(suggestion.id)}
      onUse={() => change.change(match.matchVersion, suggestion.id)}
      onCheck={change.check}
      onExpired={asked.renew}
    />
  ));
  const goneItem = gone && (
    <li className="suggestion__gone" key={gone.id}>
      <MatchMessage lead={words["match.gone"]({ provider, name: gone.name })} rest={words["match.goneBody"]()} messageRef={goneRef} />
    </li>
  );
  return (
    <section>
      <h3 className="match__label">{listHeading(answered.query, provider)}</h3>
      <ul className="match__rows">
        {items.slice(0, gone?.at)}
        {goneItem}
        {gone && items.slice(gone.at)}
      </ul>
    </section>
  );
}
