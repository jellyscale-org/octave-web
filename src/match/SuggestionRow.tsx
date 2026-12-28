import { useId } from "react";
import type { FileId, MatchSuggestion } from "../contract/models.ts";
import { cleanedFact } from "../data/titleFacts.ts";
import { words } from "../words.ts";
import { MatchEntry } from "./MatchEntry.tsx";
import { nameInSentence, type Kind } from "./matchFacts.ts";
import { AttemptButton, AttemptMessage, MatchNote } from "./MatchMessage.tsx";
import { SuggestionPoster } from "./MatchPoster.tsx";
import type { Attempt } from "./useMatchChange.ts";

// The ID in the file's name says it is another film or show; the choice wins over it.
function OtherFileId({ kind, named }: { kind: Kind; named: FileId }) {
  const name = nameInSentence(named.title, named.year);
  if (name === undefined) return <MatchNote>{words["match.fileIdOtherUnnamed"]({ kind })}</MatchNote>;
  const [before, after] = words["match.fileIdOther"]({ kind, name }).split(name);
  return <MatchNote>{before}<strong>{name}</strong>{after}</MatchNote>;
}

interface SuggestionRowProps {
  kind: Kind;
  suggestion: MatchSuggestion;
  fileRuntimeMs: number | null;
  provider: string;
  open: boolean;
  // Where the ID in the file's name is for another film or show than this.
  otherFileId: FileId | undefined;
  // The change to this one, while it is under way or after it went wrong.
  attempt: Attempt | undefined;
  onToggle: () => void;
  onUse: () => void;
  onCheck: () => void;
  onExpired: () => void;
}

// A film or show to choose: a press opens it in place, with what it is about and the button that uses it.
export function SuggestionRow({ kind, suggestion, fileRuntimeMs, provider, open, otherFileId, attempt, onToggle, onUse, onCheck, onExpired }: SuggestionRowProps) {
  const more = useId();
  const description = cleanedFact(suggestion.description);
  return (
    <li className="suggestion" data-open={open ? "" : undefined}>
      <button
        className="suggestion__row"
        type="button"
        aria-expanded={open}
        aria-controls={open ? more : undefined}
        data-suggestion={suggestion.id}
        onClick={onToggle}
      >
        <MatchEntry
          kind={kind}
          facts={suggestion}
          fileRuntimeMs={fileRuntimeMs}
          poster={<SuggestionPoster path={suggestion.poster} onExpired={onExpired} />}
        />
      </button>
      {open && (
        <div className="suggestion__more" id={more}>
          {description && <p className="suggestion__description" dir="auto">{description}</p>}
          {otherFileId && <OtherFileId kind={kind} named={otherFileId} />}
          <AttemptMessage attempt={attempt} kind={kind} provider={provider} />
          <AttemptButton
            className="button--primary"
            attempt={attempt}
            first={words["match.use"]({ kind })}
            again={words["action.tryAgain"]()}
            onChange={onUse}
            onCheck={onCheck}
          />
        </div>
      )}
    </li>
  );
}
