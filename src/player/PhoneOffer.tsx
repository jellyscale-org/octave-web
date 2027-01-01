import { useEffect, useRef, useState, type Ref } from "react";
import { words } from "../words.ts";
import { NumberInRose } from "./Countdown.tsx";
import type { NextUp } from "./nextEpisode.ts";

// The next episode, offered on a phone: words and two buttons at the foot, in the bar's place, with no box. It steps
// aside while the bar shows and comes back after it with the seconds left. It is read out once, as it first shows.
export function PhoneOffer({ next, left, shown, box, onPlayNow, onWatchCredits }: {
  next: NextUp;
  left: number;
  shown: boolean;
  // Measured in the bar's place, so the subtitles and the scrim follow it.
  box: Ref<HTMLDivElement>;
  onPlayNow: () => void;
  onWatchCredits: () => void;
}) {
  const playNow = useRef<HTMLButtonElement>(null);
  const [opening, setOpening] = useState("");

  useEffect(() => {
    if (!shown) return;
    setOpening((said) => said || `${next.line}. ${words["player.nextIn"]({ seconds: left })}`);
    // Never take focus from an open dialog.
    if (document.activeElement?.closest("[role=dialog]")) return;
    playNow.current?.focus();
  }, [shown]);

  return (
    <>
      <p className="visually-hidden" role="status">
        {opening}
      </p>
      {shown && (
        <>
          <div className="player-foot-scrim player-foot-scrim--short phone-offer-scrim" />
          {/* A pen that moves as it presses a button doesn't bring the bar over it. */}
          <div ref={box} className="phone-offer" role="group" aria-label={words["action.nextEpisode"]()} onPointerMove={(event) => event.stopPropagation()}>
            <div className="phone-offer__words">
              <p className="phone-offer__episode">{next.line}</p>
              <p className="phone-offer__in">
                <NumberInRose count={left} />
              </p>
            </div>
            <div className="phone-offer__actions">
              <button className="button button--secondary" type="button" onClick={onWatchCredits}>
                {words["action.watchCredits"]()}
              </button>
              <button ref={playNow} className="button button--primary" type="button" onClick={onPlayNow}>
                {words["action.playNow"]()}
              </button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
