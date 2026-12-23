import { useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../components/Icons.tsx";
import type { How, Track } from "../contract/models.ts";
import { words } from "../words.ts";
import type { PlayerSource } from "./engine.ts";
import { howItPlays, type HowRow } from "./howItPlays.ts";
import { Popover, useSheet } from "./Popover.tsx";
import { TechnicalDetails } from "./TechnicalDetails.tsx";

// A value that differs from the film's is SemiBold, its reason beneath; one that matches is regular weight.
function Here({ row }: { row: HowRow }) {
  return (
    <>
      {row.here && <span className={row.differs ? "player-how__value player-how__value--differs" : "player-how__value"}>{row.here}</span>}
      {row.why && <span className="player-how__why">{row.why}</span>}
      {row.facts?.map((fact) => <span key={fact} className="player-how__why">{fact}</span>)}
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

// The film beside this device. Its facts are read only and take no focus; the panel itself holds the keyboard. Its one
// row, where the server's answer gives the facts, opens Technical details in the facts' place; that view's own row, or
// Escape, comes back to it.
export function HowItPlays({ how, kind, sound, subtitles, showing, tracks, pictureSubtitles, version, onClose }: {
  how: How | undefined;
  kind: PlayerSource["kind"];
  sound: Track | undefined;
  // The subtitle showing, by its name and by its id.
  subtitles: string | undefined;
  showing: string | undefined;
  // The tracks of the version playing, as the title lists them.
  tracks: readonly Track[];
  pictureSubtitles: readonly string[];
  version: string | undefined;
  onClose: () => void;
}) {
  const sheet = useSheet();
  const [technical, setTechnical] = useState(false);
  const row = useRef<HTMLButtonElement>(null);
  const drawn = useRef(technical);

  // The row pressed goes with its view, so the keyboard moves to the other view's row. Technical details starts at its
  // top, however far the facts were scrolled.
  useLayoutEffect(() => {
    if (drawn.current === technical) return;
    drawn.current = technical;
    row.current?.focus();
    if (technical) row.current?.closest("[role=dialog]")?.scrollTo(0, 0);
  }, [technical]);

  const label = words["heading.howItPlays"]();
  if (how && technical) {
    const back = () => setTechnical(false);
    return (
      <Popover name="info" label={label} onClose={onClose} onEscape={back}>
        <button ref={row} className="player-choice player-how__back" type="button" aria-label={words["info.technicalDetailsBack"]()} data-tab-stop="" onClick={back}>
          <Icon name="caret-left" />
          {words["info.technicalDetails"]()}
        </button>
        <TechnicalDetails facts={{ how, kind, sound, showing, tracks }} />
      </Popover>
    );
  }
  const view = howItPlays({ how, sound, subtitles, pictureSubtitles, version });
  return (
    <Popover name="info" label={label} onClose={onClose}>
      <div className="player-how">
        {view.summary && <p className="player-how__summary">{view.summary}</p>}
        {view.notes.map((note) => <p key={note} className="player-how__note">{note}</p>)}
        {sheet ? <Stacked rows={view.rows} /> : <Table rows={view.rows} />}
      </div>
      {how && (
        <div className="player-how__foot">
          <button ref={row} className="player-choice" type="button" data-tab-stop="" onClick={() => setTechnical(true)}>
            {words["info.technicalDetails"]()}
            <Icon name="caret-right" />
          </button>
        </div>
      )}
    </Popover>
  );
}
