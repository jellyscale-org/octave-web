import { useLayoutEffect, useRef, useState, type ReactNode, type Ref } from "react";
import type { DisplayTitle, Person } from "../data/display.ts";
import { words } from "../words.ts";
import { ChoiceMenu } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";
import type { ChoiceRowProps } from "./TrackChoices.tsx";
import { Stage } from "./Stage.tsx";

const nameList = new Intl.ListFormat("en", { type: "unit", style: "short" });
const mostStars = 3;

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

// Two lines, then More at the end of the second; More opens the rest in place and becomes Less.
export function CardDescription({ text }: { text: string }) {
  const note = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);

  useLayoutEffect(() => {
    const element = note.current;
    if (!element || open) return;
    const check = () => setCut(element.scrollHeight > element.clientHeight + 1);
    check();
    const observer = new ResizeObserver(check);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open, text]);

  return (
    <div className="card-description" data-open={open || undefined}>
      <p className="card-description__text" id="card-description" ref={note}>{text}</p>
      {(cut || open) && (
        <button
          className="card-description__toggle"
          type="button"
          aria-expanded={open}
          aria-controls="card-description"
          onClick={() => setOpen(!open)}
        >
          {open ? words["action.lessText"]() : words["action.moreText"]()}
        </button>
      )}
    </div>
  );
}

// "With" and the first three of the cast.
function Cast({ people }: { people: readonly Person[] }) {
  const stars = people.filter((person) => person.credit === "star").slice(0, mostStars).map((person) => person.name);
  if (stars.length === 0) return null;
  return <p className="title-card__cast">{words["credits.with"]({ names: nameList.format(stars) })}</p>;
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
  description?: string;
  people?: readonly Person[];
  // Play, or the words that take its place.
  actions: ReactNode;
  // Audio, Subtitles and Version, on their own line beneath.
  choices?: ReactNode;
  // A page waiting for its details notes where its words stand; the page drawn after it keeps them there.
  hold?: "note" | "keep";
}

// A film's or show's page on its stage: the facts, the title, its description and cast, then Play and the choices.
export function TitleCard({ name, headingRef, title, label, facts, description, people, actions, choices, hold }: TitleCardProps) {
  const intro = useHeldWords(title.id, hold);
  return (
    <Stage title={title}>
      <div className="title-card__intro" ref={intro}>
        {facts && <p className="title-card__facts">{facts}</p>}
        <h1 className="title-card__name" tabIndex={-1} ref={headingRef}>{name}</h1>
        {label && <p className="title-card__label">{label}</p>}
        {description && <p className="title-card__description">{description}</p>}
        {people && <Cast people={people} />}
      </div>
      <div className="title-card__actions">{actions}</div>
      {choices}
    </Stage>
  );
}
