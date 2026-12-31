import { useId } from "react";
import type { MatchSuggestion, TitleMatch } from "../contract/models.ts";
import { posterAddress } from "../signIn/client.ts";
import { words } from "../words.ts";
import { MatchEntry } from "./MatchEntry.tsx";
import { knownFacts, nameInSentence, otherFileId, type Kind } from "./matchFacts.ts";
import { AttemptButton, AttemptMessage } from "./MatchMessage.tsx";
import { MatchPoster } from "./MatchPoster.tsx";
import type { MatchChange } from "./useMatchChange.ts";

function fileIdWords(kind: Kind, match: TitleMatch, providerId: string): string | undefined {
  const named = otherFileId(match, providerId);
  if (!named) return undefined;
  const name = nameInSentence(named.title, named.year);
  return name === undefined ? words["match.fileIdIsForAnother"]({ kind }) : words["match.fileIdIsFor"]({ kind, name });
}

interface ShownNowProps {
  kind: Kind;
  match: TitleMatch;
  suggested: readonly MatchSuggestion[];
  provider: string;
  // Takes back a choice made by hand; none for someone who may no longer change it.
  change?: MatchChange;
  // Suggestions are off for want of a key, so matching automatically would find nothing.
  noKey?: boolean;
}

// What the title is matched to now, laid out as a suggestion is, and the way back from a choice made by hand.
export function ShownNow({ kind, match, suggested, provider, change, noKey }: ShownNowProps) {
  const heading = useId();
  const current = match.currentMatch;
  const attempt = change?.attempt?.choice === null ? change.attempt : undefined;
  return (
    <section className={current ? "match__now" : "match__now match__now--none"} aria-labelledby={heading}>
      <h3 className="match__label" id={heading}>{words["match.shownNow"]()}</h3>
      {current ? (
        <MatchEntry
          kind={kind}
          facts={knownFacts(current, suggested)}
          fileRuntimeMs={match.runtimeMs}
          poster={<MatchPoster address={current.poster === undefined ? undefined : posterAddress(current.poster)} />}
        />
      ) : <p>{words["match.none"]({ kind })}</p>}
      {current && match.chosenByHand && (
        <div className="match__by-hand">
          <p className="match__quiet">{[words["match.youChose"](), fileIdWords(kind, match, current.providerId)].filter(Boolean).join(" ")}</p>
          {change && noKey && <p className="match__quiet">{words["match.leavesOnlyName"]({ kind, provider })}</p>}
          {change && (
            <AttemptButton
              className="button--secondary match__automatically"
              attempt={attempt}
              first={words["match.automatically"]()}
              again={words["match.automatically"]()}
              onChange={() => change.change(match.matchVersion, null)}
              onCheck={change.check}
            />
          )}
          <AttemptMessage attempt={attempt} kind={kind} provider={provider} />
        </div>
      )}
    </section>
  );
}
