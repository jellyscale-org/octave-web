import { personWords } from "../data/personWords.ts";
import { useViewer } from "../data/viewer.tsx";
import { askEachTime, closeStraightLine, historyOf, setShown, useWho } from "../data/who.ts";
import { words } from "../words.ts";
import { keepInPlace } from "./AccountMenu.tsx";

// Once, on the next Home after going straight begins; once closed or used it doesn't come back.
export function StraightLine({ onClose }: { onClose: () => void }) {
  const who = useWho();
  const viewer = useViewer();
  if (!who.straight || !who.straightLine || !who.chosen || historyOf(who) === null) return null;
  const line = personWords(who.chosen).straightLine;

  return (
    <div className="straight-line">
      <p className="straight-line__words">{line}</p>
      <div className="straight-line__actions">
        <button
          className="button button--quiet"
          type="button"
          onClick={() => {
            let kept = true;
            keepInPlace(() => {
              closeStraightLine();
              kept = setShown(false);
            });
            if (!kept) viewer.notify(words["toast.askingEachTime"]());
            document.querySelector<HTMLElement>(".header__account")?.focus({ preventScroll: true });
          }}
        >
          {words["who.withOthers"]()}
        </button>
        <button
          className="button button--quiet"
          type="button"
          onClick={() => {
            if (askEachTime()) viewer.notify(words["toast.askingEachTime"]());
          }}
        >
          {words["who.askEachTime"]()}
        </button>
        <button
          className="button button--quiet"
          type="button"
          onClick={() => {
            closeStraightLine();
            onClose();
          }}
        >
          {words["action.close"]()}
        </button>
      </div>
    </div>
  );
}
