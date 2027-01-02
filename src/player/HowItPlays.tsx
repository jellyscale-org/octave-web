import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { ChoiceMenu, type Choice } from "../components/ChoiceMenu.tsx";
import { Icon } from "../components/Icons.tsx";
import { usePictureLimit } from "../components/usePictureLimit.ts";
import type { How } from "../contract/answers.ts";
import type { Track } from "../contract/models.ts";
import type { PictureLimit } from "../data/pictureLimit.ts";
import { words } from "../words.ts";
import type { PlayerSource } from "./engine.ts";
import { howItPlays, type HowItPlaysView, type HowRow } from "./howItPlays.ts";
import type { PictureSubtitlesNote } from "./pictureSubtitlesNote.ts";
import { Popover, useSheet } from "./Popover.tsx";
import { TechnicalDetails } from "./TechnicalDetails.tsx";

// Where the names would take more than two lines, the languages are only counted. The names' own box has one rectangle
// for each line they are on.
function PicturesNote({ note }: { note: PictureSubtitlesNote }) {
  const names = useRef<HTMLSpanElement>(null);
  const [tooLong, setTooLong] = useState(false);
  useLayoutEffect(() => {
    if ((names.current?.getClientRects().length ?? 0) > 2) setTooLong(true);
  }, []);
  const named = tooLong ? undefined : note.names;
  return (
    <span className="player-how__why">
      {named && <span ref={names}>{named}</span>}
      {named ? note.sentence.slice(named.length) : (tooLong && note.counted) || note.sentence}
      {note.copies && ` ${note.copies}`}
    </span>
  );
}

// A value that differs from the film's is SemiBold, its reason beneath; one that matches is regular weight.
function Here({ row }: { row: HowRow }) {
  return (
    <>
      {row.here && <span className={row.differs ? "player-how__value player-how__value--differs" : "player-how__value"}>{row.here}</span>}
      {row.why && <span className="player-how__why">{row.why}</span>}
      {row.pictures && <PicturesNote key={row.pictures.sentence} note={row.pictures} />}
    </>
  );
}

// Beside the button: the part, the film, then this device, as a table.
function Table({ rows }: { rows: readonly HowRow[] }) {
  return (
    <table className="player-how__table">
      <thead>
        <tr>
          <td />
          <th scope="col">{words["info.theFilm"]()}</th>
          <th scope="col">{words["info.onThisDevice"]()}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.part}>
            <th scope="row">{row.part}</th>
            <td>{row.film}</td>
            <td><Here row={row} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// In the sheet each row stacks, and reads in the order it shows: the part, the value here, the reason, then the film.
function Stacked({ rows }: { rows: readonly HowRow[] }) {
  return (
    <dl className="player-how__list">
      {rows.map((row) => (
        <div key={row.part} className="player-how__row">
          <dt>{row.part}</dt>
          <dd>
            <Here row={row} />
            {row.film && <span className="player-how__film">{words["info.filmValue"]({ value: row.film })}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function moveBetweenChoices(event: KeyboardEvent<HTMLDivElement>) {
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
  const index = items.indexOf(event.target as HTMLElement);
  const targets: Record<string, HTMLElement | undefined> = {
    ArrowDown: items[Math.min(items.length - 1, index + 1)],
    ArrowUp: items[Math.max(0, index - 1)],
    Home: items[0],
    End: items.at(-1),
  };
  const target = targets[event.key];
  if (!target) return;
  event.preventDefault();
  target.focus();
}

// Beside its button the menu opens the choices as a select. Its Escape and Tab are its own, so the panel stays.
function LimitSelect({ current, choices, onPick }: {
  current: string;
  choices: readonly Choice[];
  onPick: (choice: Choice) => void;
}) {
  const name = words["limit.name"]();
  return (
    <div onKeyDown={(event) => {
      const inChoices = event.target instanceof Element && event.target.closest(".menu") !== null;
      if (inChoices && (event.key === "Escape" || event.key === "Tab")) event.stopPropagation();
    }}>
      <ChoiceMenu
        name={name}
        className="player-choice"
        button={<><span>{name}</span><span className="player-how__current">{current}<Icon name="down" /></span></>}
        choices={choices}
        onPick={(id) => {
          const choice = choices.find((item) => item.id === id);
          if (choice) onPick(choice);
        }}
        foot={words["limit.kept"]()}
        tall
        tabStop
      />
    </div>
  );
}

// In the sheet the six choices are a list in the facts' place. Choosing comes back to the facts; the row that names this view does too.
function LimitChoices({ choices, onBack, onPick }: {
  choices: readonly Choice[];
  onBack: () => void;
  onPick: (choice: Choice) => void;
}) {
  const name = words["limit.name"]();
  return (
    <>
      <button className="player-choice player-how__back" type="button" data-tab-stop="" onClick={onBack}>
        <Icon name="caret-left" />
        {name}
      </button>
      <div className="player-how__choices" role="menu" aria-label={name} onKeyDown={moveBetweenChoices}>
        {choices.map((choice) => (
          <button
            key={choice.id}
            className="player-choice"
            type="button"
            role="menuitemradio"
            aria-checked={choice.selected}
            tabIndex={choice.selected ? 0 : -1}
            data-tab-stop={choice.selected ? "" : undefined}
            onClick={() => onPick(choice)}
          >
            {choice.label}
          </button>
        ))}
      </div>
      <p className="player-how__note">{words["limit.kept"]()}</p>
    </>
  );
}

type View = "facts" | "technical" | "limit";

// The film beside this device. Its facts are read only and take no focus; the panel itself holds the keyboard. Its rows
// open the Picture limit's choices and, where the server's answer gives the facts, Technical details, each in the facts'
// place; that view's own row, or Escape, comes back.
export function HowItPlays({ how, kind, sound, subtitles, showing, tracks, version, limit, heldByScreen, startingAgain, onLimit, onClose }: {
  how: How | undefined;
  kind: PlayerSource["kind"];
  sound: Track | undefined;
  // The subtitle showing, by its name and by its id.
  subtitles: string | undefined;
  showing: string | undefined;
  // The tracks of the version playing, as the title lists them.
  tracks: readonly Track[];
  version: string | undefined;
  // The Picture limit the playing film was asked with.
  limit?: PictureLimit;
  heldByScreen?: boolean;
  // The film is starting again under it: what plays here isn't known until the answer comes.
  startingAgain?: boolean;
  // Starts the film again under the choice just kept; given only where a server plays it.
  onLimit?: () => void;
  onClose: () => void;
}) {
  const sheet = useSheet();
  const pictureLimit = usePictureLimit();
  const [view, setView] = useState<View>("facts");
  const content = useRef<HTMLDivElement>(null);
  const shown: View = view === "technical" && !how ? "facts" : view;
  const drawn = useRef(shown);
  // The facts last drawn keep their space, hidden where they spoke of this device, while the film starts again.
  const lastFacts = useRef<HowItPlaysView>(undefined);

  // The row pressed goes with its view, so the keyboard moves to the other view's row. A view starts at its top,
  // however far the one before was scrolled.
  useLayoutEffect(() => {
    const before = drawn.current;
    if (before === shown) return;
    drawn.current = shown;
    const dialog = content.current?.closest("[role=dialog]");
    const targets: Record<View, string> = {
      facts: `[data-opens="${before}"]`,
      technical: ".player-how__back",
      limit: "[role=menuitemradio][aria-checked=true]",
    };
    dialog?.querySelector<HTMLElement>(targets[shown])?.focus();
    if (shown !== "facts") dialog?.scrollTo(0, 0);
  }, [shown]);

  const label = words["heading.howItPlays"]();
  const back = () => setView("facts");
  if (shown === "technical" && how) {
    return (
      <Popover name="info" label={label} onClose={onClose} onEscape={back}>
        <div ref={content}>
          <button className="player-choice player-how__back" type="button" aria-label={words["info.technicalDetailsBack"]()} data-tab-stop="" onClick={back}>
            <Icon name="caret-left" />
            {words["info.technicalDetails"]()}
          </button>
          <TechnicalDetails facts={{ how, kind, sound, showing, tracks }} />
        </div>
      </Popover>
    );
  }
  const pick = (choice: Choice) => {
    if (!choice.selected && pictureLimit.pick(choice.id)) onLimit?.();
    back();
  };
  if (shown === "limit") {
    return (
      <Popover name="info" label={label} onClose={onClose} onEscape={back}>
        <div ref={content}>
          <LimitChoices choices={pictureLimit.choices} onBack={back} onPick={pick} />
        </div>
      </Popover>
    );
  }
  if (!startingAgain || !lastFacts.current) lastFacts.current = howItPlays({ how, sound, subtitles, tracks, version, limit, heldByScreen });
  const facts = lastFacts.current;
  return (
    <Popover name="info" label={label} onClose={onClose}>
      <div className="player-how" ref={content} data-starting-again={startingAgain || undefined}>
        {facts.summary && <p className="player-how__summary">{facts.summary}</p>}
        {facts.notes.map((note) => <p key={note} className="player-how__note">{note}</p>)}
        {sheet ? <Stacked rows={facts.rows} /> : <Table rows={facts.rows} />}
      </div>
      {(how || onLimit) && (
        <div className="player-how__foot">
          {onLimit && !sheet && <LimitSelect current={pictureLimit.current} choices={pictureLimit.choices} onPick={pick} />}
          {onLimit && sheet && (
            <button className="player-choice" type="button" data-opens="limit" data-tab-stop="" onClick={() => setView("limit")}>
              <span>{words["limit.name"]()}</span>
              <span className="player-how__current">
                {pictureLimit.current}
                <Icon name="caret-right" />
              </span>
            </button>
          )}
          {how && (
            <button className="player-choice" type="button" data-opens="technical" data-tab-stop="" onClick={() => setView("technical")}>
              {words["info.technicalDetails"]()}
              <Icon name="caret-right" />
            </button>
          )}
        </div>
      )}
    </Popover>
  );
}
