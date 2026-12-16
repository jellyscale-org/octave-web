import { useId, useLayoutEffect, useRef } from "react";
import type { Opening } from "./opening.ts";

// The brand's O (octave-o.svg) and its counter, in the O's own units: 736 tall.
const outline =
  "M332 1080Q254 1080 193.0 1049.0Q132 1018 97.0 955.0Q62 892 62 798Q62 744 77.0 682.5Q92 621 123.0 561.5Q154 502 202.0 452.5Q250 403 316.0 373.5Q382 344 468 344Q539 344 599.5 372.5Q660 401 696.5 462.5Q733 524 733 622Q733 672 718.5 733.0Q704 794 674.0 855.0Q644 916 596.5 967.0Q549 1018 483.5 1049.0Q418 1080 332 1080Z";
const counter =
  "M336 1070Q392 1070 436.0 1039.0Q480 1008 512.5 956.0Q545 904 566.5 840.5Q588 777 598.5 711.5Q609 646 609 588Q609 496 590.5 445.5Q572 395 539.0 374.5Q506 354 462 354Q406 354 362.0 384.5Q318 415 285.0 466.5Q252 518 230.0 581.5Q208 645 197.0 711.5Q186 778 186 837Q186 927 205.5 978.0Q225 1029 259.0 1049.5Q293 1070 336 1070Z";
const ring = `${outline}${counter}`;
const oUnits = 736;
const centerX = 397.5;
const centerY = 712;
// Past every corner of any window once the O has grown, and far past at its size before.
const reach = 100_000;
const cover = `M${centerX - reach} ${centerY - reach}H${centerX + reach}V${centerY + reach}H${centerX - reach}Z${counter}`;

// A light is a bright head with a tail fading out over about 150 degrees behind it, and the head itself fading out
// over about 7 degrees ahead, drawn as thin wedges from the O's center; the O's shape masks them. Angles run
// clockwise from the top.
const tailDegrees = 153;
const tailSteps = 34;
const headDegrees = 7;
const headSteps = 6;
const radius = 520;

function point(degrees: number): string {
  const radians = (degrees * Math.PI) / 180;
  return `${(centerX + radius * Math.sin(radians)).toFixed(1)} ${(centerY - radius * Math.cos(radians)).toFixed(1)}`;
}

// A hair of overlap with the wedge before, so no seam shows between neighbors.
function wedge(from: number, span: number, opacity: number): { path: string; opacity: number } {
  return { path: `M${centerX} ${centerY}L${point(from - 0.3)}L${point(from + span)}Z`, opacity };
}

function wedges(head: number): { path: string; opacity: number }[] {
  const tailEach = tailDegrees / tailSteps;
  const headEach = headDegrees / headSteps;
  const tail = Array.from({ length: tailSteps }, (_wedge, index) =>
    wedge(head - tailDegrees + index * tailEach, tailEach, (index + 1) / tailSteps),
  );
  const fade = Array.from({ length: headSteps }, (_wedge, index) =>
    wedge(head + index * headEach, headEach, 1 - (index + 1) / (headSteps + 1)),
  );
  return [...tail, ...fade];
}

// The two lights run half a turn apart: the magenta's head at the bottom, the rose's at the top.
const magenta = wedges(173);
const rose = wedges(353);

// The widest circle inside the counter, around the O's center, a little within it.
const counterRadius = 190;

// How far the O grows for its counter to clear every corner of the player.
function growth(mark: DOMRect, frame: DOMRect): number {
  const middleX = mark.left + mark.width / 2;
  const middleY = mark.top + mark.height / 2;
  const reachX = Math.max(middleX - frame.left, frame.right - middleX);
  const reachY = Math.max(middleY - frame.top, frame.bottom - middleY);
  return Math.hypot(reachX, reachY) / ((counterRadius * mark.height) / oUnits);
}

// The O, 80 px on the web; under 320 px tall it shrinks between the bands (player.css). On black while the film
// starts, over the picture mid-film. The opening's steps run from the player's data-opening (loader.css).
export function Loader({ step }: { step: "waiting" | Opening["name"] | "mid" }) {
  const shape = useId();
  const box = useRef<HTMLDivElement>(null);
  const drawing = useRef<SVGSVGElement>(null);
  const onBlack = step !== "mid";

  useLayoutEffect(() => {
    const mark = drawing.current;
    const frame = mark?.closest(".player");
    if (step !== "rose" || !mark || !frame) return;
    box.current?.style.setProperty("--loader-grow", growth(mark.getBoundingClientRect(), frame.getBoundingClientRect()).toFixed(2));
  }, [step]);

  return (
    <div ref={box} className="loader" data-ground={onBlack ? "black" : "film"} aria-hidden="true">
      {/* The black around the counter grows with the O beneath it, outside its glow, so the glow shows over it. */}
      {onBlack && (
        <svg className="loader__window" viewBox="62 344 671 736">
          <path className="loader__cover" d={cover} fillRule="evenodd" />
        </svg>
      )}
      <svg ref={drawing} className="loader__o" viewBox="62 344 671 736">
        <defs>
          <mask id={shape} maskUnits="userSpaceOnUse" x="0" y="280" width="800" height="864">
            <path className="loader__shape" d={ring} fillRule="evenodd" />
          </mask>
        </defs>
        <g className="loader__lights">
          <rect className="loader__track" x="0" y="280" width="800" height="864" mask={`url(#${shape})`} />
          {/* Mid-film only the lights cast the hairline shadow, so the faint track draws no dark rim. */}
          <g className="loader__glints">
            <g mask={`url(#${shape})`}>
              <g className="loader__turn">
                <circle cx={centerX} cy={centerY} r={radius} fill="none" />
                {magenta.map((wedge) => (
                  <path key={wedge.path} className="loader__magenta" d={wedge.path} fillOpacity={wedge.opacity} />
                ))}
                {rose.map((wedge) => (
                  <path key={wedge.path} className="loader__rose" d={wedge.path} fillOpacity={wedge.opacity} />
                ))}
              </g>
            </g>
          </g>
        </g>
        {onBlack && <path className="loader__solid" d={ring} fillRule="evenodd" />}
      </svg>
    </div>
  );
}
