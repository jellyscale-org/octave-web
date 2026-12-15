import { useEffect, useRef } from "react";
import { words } from "../words.ts";
import type { NextUp } from "./nextEpisode.ts";

// Three pages have played on with nothing pressed, so the next one waits for an answer. Leaving it
// with Back, Escape or Back to the show keeps the place the server already has.
export function StillWatching({ next, onPlay, onBack }: { next: NextUp; onPlay: () => void; onBack: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const box = dialog.current;
    if (box && !box.open) box.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="player-still" aria-labelledby="player-still-heading" onCancel={onBack} onClose={onBack}>
      <div className="player-still__box">
        <h2 className="player-still__heading" id="player-still-heading">{words["player.stillWatchingTitle"]()}</h2>
        <p className="player-still__body">{words["player.stillWatchingBody"]()}</p>
        <div className="player-still__actions">
          <button className="button button--primary" type="button" onClick={onPlay} autoFocus>
            {next.action}
          </button>
          <button className="button button--secondary" type="button" onClick={onBack}>
            {words["action.backToShow"]()}
          </button>
        </div>
      </div>
    </dialog>
  );
}
