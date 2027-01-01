import { useEffect, useRef, useState } from "react";
import { words } from "../words.ts";
import type { NextUp } from "./nextEpisode.ts";

// The number is the only numeral in its sentence, so the words around it are found by splitting it out.
export function NumberInRose({ count }: { count: number }) {
  const sentence = words["player.nextIn"]({ seconds: count });
  const number = String(count);
  const at = sentence.indexOf(number);
  if (at < 0) return <>{sentence}</>;
  return (
    <>
      {sentence.slice(0, at)}
      <span className="player-next__count">{number}</span>
      {sentence.slice(at + number.length)}
    </>
  );
}

// The next episode, offered before this one ends. Play now takes it; Watch the credits lets this one
// play on. It is read out once, never once a second.
export function Countdown({ next, left, onPlayNow, onWatchCredits }: {
  next: NextUp;
  left: number;
  onPlayNow: () => void;
  onWatchCredits: () => void;
}) {
  const playNow = useRef<HTMLButtonElement>(null);
  // Read out once, as it opens: the number below changes every second and is never announced.
  const [opening] = useState(() => `${words["player.nextUp"]({ episode: next.label })}. ${words["player.nextIn"]({ seconds: left })}`);

  useEffect(() => {
    // Never take focus from an open sheet: the countdown waits behind it.
    if (document.activeElement?.closest("[role=dialog]")) return;
    playNow.current?.focus();
  }, []);

  return (
    <div className="player-next" role="group" aria-label={words["action.nextEpisode"]()}>
      <p className="player-next__next">{words["player.nextUp"]({ episode: next.label })}</p>
      <p className="player-next__in">
        <NumberInRose count={left} />
      </p>
      <p className="visually-hidden" role="status">
        {opening}
      </p>
      <div className="player-next__actions">
        <button ref={playNow} className="button button--secondary" type="button" onClick={onPlayNow}>
          {words["action.playNow"]()}
        </button>
        <button className="button button--quiet" type="button" onClick={onWatchCredits}>
          {words["action.watchCredits"]()}
        </button>
      </div>
    </div>
  );
}
