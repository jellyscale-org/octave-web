import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import type { DisplayTitle } from "../data/display.ts";
import type { TitleFacts } from "../data/titleFacts.ts";
import { isolate } from "../data/untrusted.ts";
import { LineDescription } from "./LineDescription.tsx";
import { Stage } from "./Stage.tsx";
import { GenreChips } from "./TitleFacts.tsx";
import { useTabBar } from "./TabBar.tsx";
import type { DescriptionTeaser } from "./useDescriptionTeaser.ts";
import { useNameFit } from "./useNameFit.ts";
import { useSideways } from "./useSideways.ts";
import { useTitleInPicture } from "./useTitleInPicture.ts";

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
  // What the server's enrichment says of the title: its genres and description show here, the rest below.
  enriched?: Pick<TitleFacts, "genres" | "description">;
  // Under 600 px, whether the whole description is also said below the stage, as it is unless the page says otherwise;
  // `line` is the stage's copy, for the page to judge that by.
  teaser?: DescriptionTeaser;
  // Play, or the words that take its place, and More.
  actions: ReactNode;
  // A page waiting for its details notes where its words stand; the page drawn after it keeps them there.
  hold?: "note" | "keep";
}

interface DetailsProps {
  label?: string;
  phoneFacts: string;
  enriched?: TitleCardProps["enriched"];
  teaser?: DescriptionTeaser;
  narrow: boolean;
  // The description keeps to one line, with More.
  oneLine: boolean;
}

// The words that only tell of the title: nothing here takes focus, so they can change places as the window does.
function Details({ label, phoneFacts, enriched, teaser, narrow, oneLine }: DetailsProps) {
  const description = enriched?.description;
  // Said below too, the stage's copy is for the eye only.
  const saidBelow = narrow && (teaser?.cut ?? true);
  return (
    <>
      {label && <p className="title-card__label">{label}</p>}
      {narrow && phoneFacts && <p className="title-card__facts">{phoneFacts}</p>}
      {!narrow && <GenreChips genres={enriched?.genres ?? []} />}
      {description && oneLine && <LineDescription text={isolate(description)} />}
      {description && !oneLine && <p className="title-card__description" aria-hidden={saidBelow || undefined} ref={teaser?.line}>{isolate(description)}</p>}
    </>
  );
}

// A film's or show's page on its stage. In a window at least 600 px wide: the facts, the title, its genres and
// description, then Play and More. Under 600 px: the title, one plain line, and a teaser of the description,
// which is read in full below the stage. On a phone held sideways Play comes straight after the title, and the genres
// and description after Play. They are one tree: the title, Play and More never move in it, so they keep the
// viewer's focus and an open menu as the window changes. Where the title is left to a picture whose own art shows it, the
// heading is for a screen reader and the description keeps to one line.
export function TitleCard({ name, headingRef, title, label, facts, phoneFacts, enriched, teaser, actions, hold }: TitleCardProps) {
  const narrow = useTabBar();
  const sideways = useSideways();
  const { inPicture, judged, art } = useTitleInPicture(title);
  const intro = useHeldWords(title.id, judged ? hold : undefined);
  useNameFit(intro, narrow, name);
  const details = <Details label={label} phoneFacts={phoneFacts} enriched={enriched} teaser={teaser} narrow={narrow} oneLine={inPicture} />;
  return (
    <Stage title={title} inPicture={inPicture} art={art}>
      <div className="title-card__intro" ref={intro}>
        {!narrow && facts && (
          <div className="title-card__meta">
            <p className="title-card__facts">{facts}</p>
          </div>
        )}
        <h1 className={inPicture ? "visually-hidden" : "title-card__name"} tabIndex={-1} ref={headingRef}>{name}</h1>
        {!sideways && details}
      </div>
      <div className="title-card__actions">{actions}</div>
      {sideways && <div className="title-card__details">{details}</div>}
    </Stage>
  );
}
