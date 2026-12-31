import { useEffect, useState, type CSSProperties } from "react";
import { clock } from "./time.ts";
import type { SkipShown } from "./useDoubleTap.ts";
import "./skipArrow.css";

// Drawn in the TV's units, a ring of radius 72 from 20° to 308° clockwise from the top; a phone scales it to 40.
const ring = "M24.63-67.66A72 72 0 1 1-56.74-44.33";
// The head: its outer and inner corners at 303°, its tip at 345°.
const head = "M-74.64-48.47L-46.13-29.95L-18.38-68.58Z";

function sizeClass(seconds: number): string {
  if (seconds < 60) return "skip-arrow__number";
  if (seconds < 600) return "skip-arrow__number skip-arrow__number--minutes";
  return "skip-arrow__number skip-arrow__number--long";
}

// One arrow in the middle of the third that was tapped, counting how far the film has moved, and a line along the
// picture's foot to where it is. A slow film turns the arrow rose until it is back, and it ends its turn.
export function SkipArrow({ shown, fading, slow, place }: {
  shown: SkipShown;
  fading: boolean;
  slow: boolean;
  // How far into the title the film is, from 0 to 1; none while the bar shows its own timeline.
  place: number | undefined;
}) {
  const [turningRose, setTurningRose] = useState(false);
  useEffect(() => {
    if (slow) setTurningRose(true);
  }, [slow]);

  const { picture, side } = shown;
  const middle = picture.left + picture.width * (side === "back" ? 1 / 6 : 5 / 6);
  const box: CSSProperties = { left: middle, top: picture.top + picture.height / 2 };

  return (
    <div className="skip" data-fading={fading || undefined} aria-hidden="true">
      <div className="skip-arrow" data-side={side} data-loading={turningRose || undefined} style={box}>
        <svg viewBox="-100 -100 200 200">
          <g
            key={shown.presses}
            className="skip-arrow__turn"
            onAnimationIteration={() => {
              if (!slow) setTurningRose(false);
            }}
          >
            <path className="skip-arrow__edge" d={`${ring}${head}`} />
            <path className="skip-arrow__ring" d={ring} />
            <path className="skip-arrow__head" d={head} />
          </g>
        </svg>
        <span className={sizeClass(shown.seconds)}>{shown.seconds < 60 ? shown.seconds : clock(shown.seconds)}</span>
      </div>
      {place !== undefined && (
        <div
          className="skip-line"
          style={{ left: picture.left, top: picture.top + picture.height - 4, width: picture.width * Math.min(1, Math.max(0, place)) }}
        />
      )}
    </div>
  );
}
