import { Fragment, type CSSProperties } from "react";
import type { Place } from "../data/display.ts";
import { dotted, timeLeft } from "../data/display.ts";
import { words } from "../words.ts";
import { markPlayPressed } from "../player/playMarks.ts";
import { goSideways } from "../player/sideways.ts";
import { spoken } from "../player/time.ts";
import { Icon } from "./Icons.tsx";
import { endsAt } from "./useClock.ts";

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

// The second line as shown ("1 h 12 min left, ends at 22:52") and as heard, its time left in words
// ("1 hour, 12 minutes left, ends at 22:52").
export interface PlayDetail {
  shown: string;
  heard: string;
  // The shown line's parts, where it has more than one: it breaks only between them, never after the dot.
  parts?: readonly string[];
}

// With a place, its time left and when it ends; without one, when it would end, where the length is known.
export function playDetail(now: number, place: Place | undefined, minutes: number | undefined): PlayDetail | undefined {
  if (place) {
    const time = endsAt(now, place.leftMinutes);
    const shown = words["format.endsAt"]({ length: timeLeft(place), time });
    // At or past the end nothing is left to say in words, so it is heard as shown.
    const inWords = spoken(place.leftMinutes * 60);
    if (!inWords) return { shown, heard: shown };
    return { shown, heard: words["format.endsAt"]({ length: words["a11y.timeLeft"]({ time: inWords }), time }) };
  }
  if (!minutes) return undefined;
  const ends = words["player.endsAt"]({ time: endsAt(now, minutes) });
  return { shown: ends, heard: ends };
}

// Resume's second line: where the episode sits, then the time left and when it ends ("Season 2, episode 4 · 38 min
// left, ends at 10:20 PM"). Without a known length only where it sits; a film without one has no second line.
export function resumeDetail(now: number, where: string | undefined, place: Place | undefined): PlayDetail | undefined {
  const timed = place ? playDetail(now, place, undefined) : undefined;
  if (!timed) return where ? { shown: where, heard: where } : undefined;
  if (!where) return timed;
  // The dot goes with the part after it: the pair's words with nothing before the dot.
  const after = words["format.factPair"]({ first: "", rest: timed.shown }).trimStart();
  return { shown: dotted([where, timed.shown]), heard: dotted([where, timed.heard]), parts: [where, after] };
}

// Each part kept whole where it fits, so the line breaks only between them.
function shownWords(detail: PlayDetail) {
  if (!detail.parts) return detail.shown;
  return detail.parts.map((part, index) => (
    <Fragment key={part}>
      {index > 0 && " "}
      <span className="play-button__part">{part}</span>
    </Fragment>
  ));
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
