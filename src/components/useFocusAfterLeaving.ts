import { useLayoutEffect, useRef } from "react";
import { cardKey, type DisplayTitle } from "../data/display.ts";
import { controlFor, nothingHolds } from "./focus.ts";

// A title marked or removed may leave Continue watching once the server lists it again. Focus then goes to the title
// that took its place, or to the one before when it was the last; the first of them is Home's lead, as is the recently
// added title that leads when none is left. Gives what to call as the server takes the change.
export function useFocusAfterLeaving(titles: readonly DisplayTitle[]): (title: DisplayTitle) => void {
  const changed = useRef<{ key: string; index: number }>(undefined);

  useLayoutEffect(() => {
    const from = changed.current;
    changed.current = undefined;
    if (!from || titles.some((title) => cardKey(title) === from.key)) return;
    // Focus the viewer has moved elsewhere meanwhile stays there.
    if (!nothingHolds(document.activeElement)) return;
    const index = Math.min(from.index, titles.length - 1);
    const next = index > 0 ? titles[index] : undefined;
    controlFor(next ? `continue-watching/${cardKey(next)}/picture` : "lead/resume")?.focus();
  }, [titles]);

  return (title) => {
    const key = cardKey(title);
    changed.current = { key, index: titles.findIndex((listed) => cardKey(listed) === key) };
  };
}
