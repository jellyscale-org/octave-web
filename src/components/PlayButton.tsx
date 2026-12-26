import { Fragment, type CSSProperties } from "react";
import type { Place } from "../data/display.ts";
import { markPlayPressed } from "../player/playMarks.ts";
import { goSideways } from "../player/sideways.ts";
import { Icon } from "./Icons.tsx";
import { words } from "../words.ts";
import type { PlayDetail } from "./playDetail.ts";

interface PlayButtonProps {
  // What it does, as shown: "Resume", "Play", "Resume episode 4".
  action: string;
  // The title, heard but not shown: before the action on a title's page ("Glasshouse, Resume"), after it on Home's lead
  // ("Resume Saltmarsh Radio").
  title: string;
  titleFirst: boolean;
  // The second line: the place's time left and when it ends, or with no place when it would end. Absent when unknown.
  detail?: PlayDetail;
  // The viewer's place, drawn as the ring round the disc. Without one there is no ring.
  place?: Place;
  focusKey: string;
  onClick: () => void;
}

// Each part kept whole where it fits, so the line breaks only between them. The dot before a part is always in the
// text, and playButton.css cuts it off where the part begins a row.
function shownWords(detail: PlayDetail) {
  if (!detail.parts) return detail.shown;
  const dot = words["format.factPair"]({ first: "", rest: "" }).trimStart();
  return (
    <span className="play-button__parts">
      {detail.parts.map((part, index) => (
        <Fragment key={part}>
          {index > 0 && " "}
          <span className="play-button__part">
            {index > 0 && <span className="play-button__dot">{dot}</span>}
            {part}
          </span>
        </Fragment>
      ))}
    </span>
  );
}

function playedShare(place: Place): string {
  if (place.durationMinutes <= 0) return "0%";
  const played = place.played ?? (place.durationMinutes - place.leftMinutes) / place.durationMinutes;
  return `${Math.min(100, Math.max(0, played * 100))}%`;
}

// A title's Resume or Play: a capsule led by a rose disc, ringed by the place. Its name is both its lines.
export function PlayButton({ action, title, titleFirst, detail, place, focusKey, onClick }: PlayButtonProps) {
  const ring = place ? ({ "--played": playedShare(place) } as CSSProperties) : undefined;
  const play = () => {
    markPlayPressed();
    goSideways();
    onClick();
  };
  return (
    <button className="play-button" type="button" data-focus-key={focusKey} onClick={play}>
      <span className={place ? "play-button__ring play-button__ring--place" : "play-button__ring"} style={ring} aria-hidden="true">
        <span className="play-button__disc">
          <Icon name="play" />
        </span>
      </span>
      <span className="play-button__words">
        {/* A comma ends the first line for a screen reader. Hidden text taken out of the flow gains a space before it,
            so the comma after the visible action is kept in the flow at no size instead. */}
        {titleFirst ? (
          <span className="play-button__action">
            <span className="visually-hidden">{title}, </span>
            {action}
            {detail && <span className="play-button__pause">,</span>}
          </span>
        ) : (
          <span className="play-button__action">
            {action}
            <span className="visually-hidden"> {title}{detail && ","}</span>
          </span>
        )}
        {detail && detail.heard === detail.shown && <span className="play-button__detail">{shownWords(detail)}</span>}
        {detail && detail.heard !== detail.shown && (
          <span className="play-button__detail">
            <span aria-hidden="true">{shownWords(detail)}</span>
            <span className="visually-hidden">{detail.heard}</span>
          </span>
        )}
      </span>
    </button>
  );
}
