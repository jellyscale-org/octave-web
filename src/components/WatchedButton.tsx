import { useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { useViewer } from "../data/viewer.tsx";
import { changeWatching, refusedWords } from "../data/watchActions.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";

const failureMilliseconds = 10_000;

// Resume turning into Play would narrow and lower it, moving this button from under the pointer and More into its place:
// Play keeps its size while the page stays. Answers how to let it go, where nothing came of the press.
function holdPlaySize(button: Element) {
  const play = playBeside(button);
  if (!play) return () => undefined;
  const { minInlineSize, minBlockSize } = play.style;
  const { width, height } = play.getBoundingClientRect();
  // Written back just as measured, Firefox can hold a size a sixtieth of a pixel short, and the check moves with it.
  play.style.minInlineSize = `min(${width + 0.001}px, 100%)`;
  play.style.minBlockSize = `${height + 0.001}px`;
  return () => Object.assign(play.style, { minInlineSize, minBlockSize });
}

function playBeside(button: Element) {
  return button.closest(".title-card__actions")?.querySelector<HTMLElement>(".play-button");
}

// Whether the check shares Play's row. CSS under the browser floor cannot tell whether a row wrapped.
function sharesPlaysRow(button: Element) {
  const play = playBeside(button);
  return !!play && button.getBoundingClientRect().top < play.getBoundingClientRect().bottom;
}

// A film's check button: a toggle that acts at once. Its name says which way it stands, so no pressed state is announced.
export function WatchedButton({ titleId, watched }: { titleId: string; watched: boolean }) {
  const viewer = useViewer();
  const [failed, setFailed] = useState(false);
  const [besidePlay, setBesidePlay] = useState(false);
  const check = useRef<HTMLButtonElement>(null);
  const name = words[watched ? "title.watched" : "action.markWatched"]();
  const action = watched ? "unmark" : "mark";

  // The line goes at the next press anywhere, or by itself: a tapped button need not take focus, so no blur may come.
  useLayoutEffect(() => {
    if (!failed) return;
    const place = () => setBesidePlay(!!check.current && sharesPlaysRow(check.current));
    place();
    window.addEventListener("resize", place);
    const dismiss = () => setFailed(false);
    const timer = window.setTimeout(dismiss, failureMilliseconds);
    document.addEventListener("pointerdown", dismiss, true);
    return () => {
      window.removeEventListener("resize", place);
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", dismiss, true);
    };
  }, [failed]);

  async function toggle(event: MouseEvent<HTMLButtonElement>) {
    // A double click is one press, however fast the server answers.
    if (event.detail > 1) return;
    setFailed(false);
    const letPlayGo = holdPlaySize(event.currentTarget);
    const outcome = await changeWatching(action, titleId);
    if (outcome !== "done") letPlayGo();
    if (outcome === "failed") setFailed(true);
    if (outcome === "done") viewer.notify(words[watched ? "toast.markedNotWatched" : "toast.markedWatched"]());
  }

  // Enter held down is one press too.
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && event.repeat) event.preventDefault();
  }

  return (
    <span className="watched-button" data-beside={besidePlay || undefined}>
      <button
        ref={check}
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
