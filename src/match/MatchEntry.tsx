import type { ReactNode } from "react";
import { cleanedFact } from "../data/titleFacts.ts";
import { words } from "../words.ts";
import { extent, otherTitle, peopleLines, runsAsLong, type EntryFacts, type Kind } from "./matchFacts.ts";

interface MatchEntryProps {
  kind: Kind;
  facts: EntryFacts;
  // How long the title's own file runs, where the server knows.
  fileRuntimeMs: number | null;
  poster: ReactNode;
}

// A film or show as the window tells it from others: its poster, then its title and year, original title, length and
// people, a line each. It sits in a button too, so it holds spans alone.
export function MatchEntry({ kind, facts, fileRuntimeMs, poster }: MatchEntryProps) {
  const title = cleanedFact(facts.title);
  const original = otherTitle(facts);
  const length = extent(kind, facts);
  const sameLength = kind === "film" && runsAsLong(facts, fileRuntimeMs);
  return (
    <span className="match-entry">
      {poster}
      <span className="match-entry__facts">
        {title === undefined ? <span>{words["match.titleNotKnown"]()}</span> : (
          <span className="match-entry__title">
            <bdi>{title}</bdi>{" "}
            {facts.year ? <span className="match-entry__year">{facts.year}</span> : null}
          </span>
        )}{" "}
        {original && <span><bdi>{original}</bdi>{" "}</span>}
        {length && <span><span className="match-entry__length">{length}</span>{sameLength && words["match.sameAsFile"]()}{" "}</span>}
        {peopleLines(facts).map((line) => <span key={line}>{line}{" "}</span>)}
      </span>
    </span>
  );
}
