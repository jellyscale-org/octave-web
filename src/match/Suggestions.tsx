import type { MatchSuggestion, TitleMatch } from "../contract/models.ts";
import { isolate } from "../data/untrusted.ts";
import { usePatience } from "../components/usePatience.ts";
import { words } from "../words.ts";
import { otherFileId, type Kind } from "./matchFacts.ts";
import { FailedState, PlainState, RowPlaceholders } from "./MatchStates.tsx";
import { SuggestionRow } from "./SuggestionRow.tsx";
import type { SuggestionsAsked } from "./useMatchAnswers.ts";
import type { MatchChange } from "./useMatchChange.ts";

interface SuggestionsProps {
  kind: Kind;
  match: TitleMatch;
  provider: string;
  // What is searched for, or nothing while the server's own suggestions show.
  query: string;
  asked: SuggestionsAsked;
  rows: readonly MatchSuggestion[];
  openId: string | undefined;
  change: MatchChange;
  onToggle: (id: string) => void;
}

function listHeading(query: string, provider: string): string {
  return query === "" ? words["match.suggestionsFrom"]({ provider }) : words["match.resultsFrom"]({ provider });
}

// What a screen reader hears as an answer comes: the rows themselves change without a word.
export function answerSaid(asked: SuggestionsAsked, provider: string, count: number): string {
  if (asked.loading !== false || asked.answered?.answer.kind !== "ok") return "";
  const { query } = asked.answered;
  if (query === "") return count > 0 ? words["match.suggestionsFrom"]({ provider }) : words["match.noSuggestions"]();
  return count > 0 ? words["search.resultsFor"]({ query: isolate(query) }) : words["match.nothingMatches"]({ query: isolate(query) });
}

// The films or shows to choose from. What the last search found stays until the next answers, or takes a moment.
export function Suggestions({ kind, match, provider, query, asked, rows, openId, change, onToggle }: SuggestionsProps) {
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
  if (rows.length === 0 && answered.query === "") return <PlainState heading={words["match.noSuggestions"]()} line={words["match.noSuggestionsBody"]()} />;
  if (rows.length === 0) return <PlainState heading={words["match.nothingMatches"]({ query: answered.query })} line={words["match.nothingMatchesBody"]()} />;
  return (
    <section>
      <h3 className="match__label">{listHeading(answered.query, provider)}</h3>
      <ul className="match__rows">
        {rows.map((suggestion) => (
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
        ))}
      </ul>
    </section>
  );
}
