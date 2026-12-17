import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import type { DisplayTitle } from "../data/display.ts";
import type { TitleFacts } from "../data/titleFacts.ts";
import { isolate } from "../data/untrusted.ts";
import { ChoiceMenu } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";
import type { ChoiceRowProps } from "./TrackChoices.tsx";
import { Stage } from "./Stage.tsx";
import { GenreChips, RatingBadge } from "./TitleFacts.tsx";

// A quiet choice on the card: what it chooses in secondary text, the value in use, a chevron. With nothing else to
// choose it is only words.
export function CardChoice({ label, value, choices, onPick }: ChoiceRowProps) {
  const name = <span className="card-choice__label">{label}</span>;
  if (choices.length < 2) return <span className="card-choice card-choice--fixed">{name} {value}</span>;
  return (
    <ChoiceMenu
      name={label}
      className="card-choice"
      closesOnTab
      button={<>{name}{" "}<span>{value}</span><Icon name="down" /></>}
      choices={choices}
      onPick={onPick}
    />
  );
}

// Where a waiting page's words stood on its stage, by title, so the page that follows keeps them there.
const heldWords = new Map<string, number>();

function wordsOffset(words: HTMLElement): { stage: HTMLElement; offset: number } | undefined {
  const stage = words.closest<HTMLElement>(".title-card");
  if (!stage) return undefined;
  return { stage, offset: words.getBoundingClientRect().top - stage.getBoundingClientRect().top };
}

// "note" records where the words stand; "keep" grows the stage under them, once, so they don't rise when more arrives
// below them than the waiting page held room for.
function useHeldWords(id: string, hold: "note" | "keep" | undefined) {
  const intro = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const at = intro.current ? wordsOffset(intro.current) : undefined;
    if (!hold || !at) return;
    if (hold === "note") {
      heldWords.set(id, at.offset);
      return;
    }
    const was = heldWords.get(id);
    heldWords.delete(id);
    if (was !== undefined && was > at.offset) at.stage.style.setProperty("--stage-hold", `${was - at.offset}px`);
  });
  return intro;
}

interface TitleCardProps {
  name: string;
  headingRef: Ref<HTMLHeadingElement>;
  // Its pictures fill the stage.
  title: DisplayTitle;
  label?: string;
  facts: string;
  // What the server's enrichment says of the title: its score, genres and description show here, the rest below.
  enriched?: Pick<TitleFacts, "rating" | "genres" | "description">;
  // Play, or the words that take its place.
  actions: ReactNode;
  // Audio, Subtitles and Version, on their own line beneath.
  choices?: ReactNode;
  // A page waiting for its details notes where its words stand; the page drawn after it keeps them there.
  hold?: "note" | "keep";
}

// A film's or show's page on its stage: the facts and score, the title, its genres and description, then Play and the
// choices.
export function TitleCard({ name, headingRef, title, label, facts, enriched, actions, choices, hold }: TitleCardProps) {
  const intro = useHeldWords(title.id, hold);
  const rating = enriched?.rating;
  const description = enriched?.description;
  return (
    <Stage title={title}>
      <div className="title-card__intro" ref={intro}>
        {(facts || rating) && (
          <div className="title-card__meta">
            {facts && <p className="title-card__facts">{facts}</p>}
            {rating && <RatingBadge rating={rating} />}
          </div>
        )}
        <h1 className="title-card__name" tabIndex={-1} ref={headingRef}>{name}</h1>
        {label && <p className="title-card__label">{label}</p>}
        <GenreChips genres={enriched?.genres ?? []} />
        {description && <p className="title-card__description">{isolate(description)}</p>}
      </div>
      <div className="title-card__actions">{actions}</div>
      {choices}
    </Stage>
  );
}
