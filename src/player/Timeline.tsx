import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { words } from "../words.ts";
import { keepInside } from "./keepInside.ts";
import { clock, spokenPlace } from "./time.ts";

function share(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.min(1, Math.max(0, part / whole));
}

const percent = (fraction: number) => `${fraction * 100}%`;

// Where along the track the pointer is, from the track's leading edge, so the timeline mirrors right to left.
function pointedShare(event: PointerEvent<HTMLElement>, track: HTMLElement): number {
  const box = track.getBoundingClientRect();
  if (box.width <= 0) return 0;
  const fromLeft = (event.clientX - box.left) / box.width;
  const fraction = getComputedStyle(track).direction === "rtl" ? 1 - fromLeft : fromLeft;
  return Math.min(1, Math.max(0, fraction));
}

// The time left. Until the film's length is known nothing shows, and the space of an hour-long film's is held, so the
// timeline beside it stays as wide when the length comes.
function TimeLeft({ time, duration }: { time: number; duration: number }) {
  const anHour = 3600;
  if (duration <= 0) return <span className="timeline__remaining timeline__remaining--unknown">{words["player.remaining"]({ time: clock(anHour) })}</span>;
  return <span className="timeline__remaining">{words["player.remaining"]({ time: clock(Math.max(0, duration - time)) })}</span>;
}

// A slider read as time over a 4 px line across the width: a track, the buffered part, the rose fill to the place
// and a round knob in the primary text. Under it, the time played at the left and, at the right, what the caller
// puts there (when it ends, or that it is buffering) and the time left. Pointing at it shows the time there; a
// click jumps and dragging scrubs. Left and Right skip through the player's keys.
export function Timeline({ time, duration, buffered, ends, onSeek }: {
  time: number;
  duration: number;
  buffered: number;
  ends?: ReactNode;
  onSeek: (time: number) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [pointed, setPointed] = useState<number | undefined>(undefined);
  const pointedBox = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => keepInside(pointedBox.current), [pointed]);
  const style = { "--place": percent(share(time, duration)), "--buffered": percent(share(buffered, duration)) } as CSSProperties;

  const point = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "touch" || duration <= 0 || !track.current) return;
    setPointed(pointedShare(event, track.current));
  };

  return (
    <div className="timeline">
      <div className="timeline__bar" style={style} onPointerMove={point} onPointerLeave={() => setPointed(undefined)}>
        <div className="timeline__track" ref={track} aria-hidden="true">
          {/* Until the film's length is known no place on it is either, so the track stands alone. */}
          {duration > 0 && (
            <>
              <span className="timeline__buffered" />
              <span className="timeline__fill" />
              <span className="timeline__knob" />
            </>
          )}
          {pointed !== undefined && (
            <span className="timeline__point" ref={pointedBox} style={{ "--point": percent(pointed) } as CSSProperties}>
              {clock(pointed * duration)}
            </span>
          )}
        </div>
        <input
          className="timeline__slider"
          type="range"
          min={0}
          max={duration || 0}
          step="any"
          value={time}
          aria-label={words["player.timeline"]()}
          aria-valuetext={spokenPlace(time, duration)}
          onChange={(event) => onSeek(Number(event.target.value))}
        />
      </div>
      <div className="timeline__times">
        <span className="timeline__time">{clock(time)}</span>
        <span className="timeline__right">
          {ends}
          <TimeLeft time={time} duration={duration} />
        </span>
      </div>
    </div>
  );
}
