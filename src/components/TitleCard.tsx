import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import type { DisplayTitle } from "../data/display.ts";
import type { TitleFacts } from "../data/titleFacts.ts";
import { isolate } from "../data/untrusted.ts";
import { ChoiceMenu } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";
import { LineDescription } from "./LineDescription.tsx";
import { PrintedTitle } from "./PrintedTitle.tsx";
import type { ChoiceRowProps } from "./TrackChoices.tsx";
import { Stage } from "./Stage.tsx";
import { GenreChips, RatingBadge } from "./TitleFacts.tsx";
import { useTabBar } from "./TabBar.tsx";
import { useNameFit } from "./useNameFit.ts";
import { useSideways } from "./useSideways.ts";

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
  // The one plain line under the title on a phone: genres and year, or a show's seasons.
  phoneFacts: string;
  // What the server's enrichment says of the title: its score, genres and description show here, the rest below.
  enriched?: Pick<TitleFacts, "rating" | "genres" | "description">;
  // Play, or the words that take its place.
  actions: ReactNode;
  // Audio, Subtitles and Version, on their own line beneath.
  choices?: ReactNode;
  // A page waiting for its details notes where its words stand; the page drawn after it keeps them there.
  hold?: "note" | "keep";
}

interface DetailsProps {
  label?: string;
  phoneFacts: string;
  enriched?: TitleCardProps["enriched"];
  narrow: boolean;
  // The description keeps to one line, with More.
  oneLine: boolean;
}

// The words that only tell of the title: nothing here takes focus, so they can change places as the window does.
function Details({ label, phoneFacts, enriched, narrow, oneLine }: DetailsProps) {
  const description = enriched?.description;
  return (
    <>
      {label && <p className="title-card__label">{label}</p>}
      {narrow && phoneFacts && <p className="title-card__facts">{phoneFacts}</p>}
      {!narrow && <GenreChips genres={enriched?.genres ?? []} />}
      {description && oneLine && <LineDescription text={isolate(description)} />}
      {description && !oneLine && <p className="title-card__description" aria-hidden={narrow || undefined}>{isolate(description)}</p>}
    </>
  );
}

// A film's or show's page on its stage. In a window at least 600 px wide: the facts and score, the title, its genres and
// description, then Play and the choices. Under 600 px: the title, one plain line, and a teaser of the description,
// which is read in full below the stage. On a phone held sideways Play comes straight after the title, and the genres
// and description after Play. They are one tree: the title, Play and the choices never move in it, so they keep the
// viewer's focus and an open menu as the window changes. Over a picture whose own art shows the title, the heading is
// for a screen reader, and the title is printed over the facts only while that picture isn't there.
export function TitleCard({ name, headingRef, title, label, facts, phoneFacts, enriched, actions, choices, hold }: TitleCardProps) {
  const narrow = useTabBar();
  const sideways = useSideways();
  const intro = useHeldWords(title.id, hold);
  useNameFit(intro, narrow, name);
  const rating = enriched?.rating;
  const wideMeta = !narrow && Boolean(facts || rating);
  const lettered = title.art?.lettered !== undefined;
  const oneLine = lettered && !narrow && !sideways;
  const details = <Details label={label} phoneFacts={phoneFacts} enriched={enriched} narrow={narrow} oneLine={oneLine} />;
  return (
    <Stage title={title}>
      <div className="title-card__first">
        <PrintedTitle title={title} />
        <div className="title-card__intro" ref={intro}>
          {wideMeta && (
            <div className="title-card__meta">
              {facts && <p className="title-card__facts">{facts}</p>}
              {rating && <RatingBadge rating={rating} />}
            </div>
          )}
          <h1 className={lettered ? "visually-hidden" : "title-card__name"} tabIndex={-1} ref={headingRef}>{name}</h1>
          {!sideways && details}
        </div>
        <div className="title-card__actions">{actions}</div>
      </div>
      {sideways && <div className="title-card__details">{details}</div>}
      {choices}
    </Stage>
  );
}
