import type { How, Track } from "../contract/models.ts";
import { words } from "../words.ts";
import { howItPlays, type HowRow } from "./howItPlays.ts";
import { Popover, useSheet } from "./Popover.tsx";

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

// The film beside this device. Its facts are read only and take no focus; the panel itself holds the keyboard.
export function HowItPlays({ how, sound, subtitles, pictureSubtitles, version, onClose }: {
  how: How | undefined;
  sound: Track | undefined;
  subtitles: string | undefined;
  pictureSubtitles: readonly string[];
  version: string | undefined;
  onClose: () => void;
}) {
  const sheet = useSheet();
  const view = howItPlays({ how, sound, subtitles, pictureSubtitles, version });
  return (
    <Popover name="info" label={words["heading.howItPlays"]()} onClose={onClose}>
      <div className="player-how">
        {view.summary && <p className="player-how__summary">{view.summary}</p>}
        {view.notes.map((note) => <p key={note} className="player-how__note">{note}</p>)}
        {sheet ? <Stacked rows={view.rows} /> : <Table rows={view.rows} />}
      </div>
    </Popover>
  );
}
