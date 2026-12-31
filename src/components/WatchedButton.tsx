import { useEffect, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useViewer } from "../data/viewer.tsx";
import { changeWatching, refusedWords } from "../data/watchActions.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";

const failureMilliseconds = 10_000;

// A film's check button: a toggle that acts at once. Its name says which way it stands, so no pressed state is announced.
export function WatchedButton({ titleId, watched }: { titleId: string; watched: boolean }) {
  const viewer = useViewer();
  const [failed, setFailed] = useState(false);
  const name = words[watched ? "title.watched" : "action.markWatched"]();
  const action = watched ? "unmark" : "mark";

  // The line goes at the next press anywhere, or by itself: a tapped button need not take focus, so no blur may come.
  useEffect(() => {
    if (!failed) return;
    const dismiss = () => setFailed(false);
    const timer = window.setTimeout(dismiss, failureMilliseconds);
    document.addEventListener("pointerdown", dismiss, true);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", dismiss, true);
    };
  }, [failed]);

  async function toggle(event: MouseEvent) {
    // A double click is one press, however fast the server answers.
    if (event.detail > 1) return;
    setFailed(false);
    const outcome = await changeWatching(action, titleId);
    if (outcome === "failed") setFailed(true);
    if (outcome === "done") viewer.notify(words[watched ? "toast.markedNotWatched" : "toast.markedWatched"]());
  }

  // Enter held down is one press too.
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && event.repeat) event.preventDefault();
  }

  return (
    <span className="watched-button">
      <button
        className="icon-button"
        type="button"
        aria-label={name}
        title={failed ? undefined : name}
        onClick={(event) => void toggle(event)}
        onKeyDown={onKeyDown}
        onBlur={() => setFailed(false)}
      >
        <Icon name={watched ? "check-fill" : "check"} />
      </button>
      {failed && (
        <span className="menu__alert watched-button__failure" role="alert">
          <Icon name="alert" />
          {refusedWords(action)}
        </span>
      )}
    </span>
  );
}
