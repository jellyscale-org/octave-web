import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { letters } from "../data/browse.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";
import { isPlainSingleKey } from "./singleKey.ts";

interface LetterIndexProps {
  available: readonly string[];
  // The current letter, shown only while the list is in title order.
  current: string | undefined;
  onChoose: (letter: string, focusCard: boolean) => void;
}

export const letterLabel = (letter: string) => words["a11y.jumpToLetter"]({ letter });

const mostColumns = 3;

// Where one column of whole letters doesn't fit the index's height, it folds into two columns, then three; past
// that it scrolls inside itself.
function rowsThatFit(index: HTMLElement, headRoom: RefObject<{ height: number; width: number } | null>): number {
  const letter = index.querySelector<HTMLElement>("button");
  const stuckRoom = parseFloat(getComputedStyle(index).maxBlockSize);
  if (!letter || letter.offsetHeight <= 0 || !Number.isFinite(stuckRoom) || stuckRoom <= 0) return letters.length;
  // Before the index sticks, its natural place below the page's head is where its letters first show: fit those
  // too. The head's height is measured once per width at the top and kept, so neither restoring a deep scroll nor
  // the grid drawing its rows ever refits the columns and moves the page.
  const stuckTop = parseFloat(getComputedStyle(index).insetBlockStart) || 0;
  if (window.scrollY === 0 && (headRoom.current === null || headRoom.current.width !== window.innerWidth)) {
    headRoom.current = { height: index.getBoundingClientRect().top - stuckTop, width: window.innerWidth };
  }
  // With touch-sized letters the fitted index can run past the window's foot at its natural place; with pointer
  // letters it fits the stuck room, as before.
  const naturalRoom = window.innerHeight - stuckTop - (headRoom.current?.height ?? 0);
  const room = window.matchMedia("(hover: none)").matches ? Math.min(stuckRoom, naturalRoom) : stuckRoom;
  const rowsFit = Math.max(1, Math.floor(room / letter.offsetHeight));
  const columns = Math.min(mostColumns, Math.ceil(letters.length / rowsFit));
  return Math.ceil(letters.length / columns);
}

function useRows(index: RefObject<HTMLElement | null>): number {
  const [rows, setRows] = useState<number>(letters.length);
  const headRoom = useRef<{ height: number; width: number } | null>(null);
  useLayoutEffect(() => {
    const element = index.current;
    if (!element) return;
    const measure = () => setRows(rowsThatFit(element, headRoom));
    // Measured before the first paint, as the index's width sets how many posters fit beside it.
    measure();
    // The window, zoom, text size and the header's height all change the room; each resizes the window, the page or
    // the index.
    const observer = new ResizeObserver(measure);
    observer.observe(document.documentElement);
    observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [index]);
  return rows;
}

// The letter with titles in the same column as `position`, nearest its row; undefined when the column has none.
function nearestInColumn(position: number, rows: number, available: readonly string[]): string | undefined {
  const top = position - (position % rows);
  const column = letters.slice(top, top + rows);
  const row = position - top;
  const byDistance = column
    .map((letter, index) => ({ letter, distance: Math.abs(index - row) }))
    .filter((entry) => available.includes(entry.letter))
    .sort((first, second) => first.distance - second.distance);
  return byDistance[0]?.letter;
}

export function LetterIndex({ available, current, onChoose }: LetterIndexProps) {
  const viewer = useViewer();
  const list = useRef<HTMLElement>(null);
  const rows = useRows(list);

  // Where the letters don't all fit, the index scrolls itself to the current one, never the page.
  useEffect(() => {
    const index = list.current;
    const letter = index?.querySelector<HTMLElement>("[aria-current]");
    if (!index || !letter) return;
    const top = letter.offsetTop;
    const bottom = top + letter.offsetHeight;
    if (top < index.scrollTop) index.scrollTop = top;
    if (bottom > index.scrollTop + index.clientHeight) index.scrollTop = bottom - index.clientHeight;
  }, [current, rows]);

  function step(pressed: string, focusCard: boolean) {
    const letter = pressed.toUpperCase();
    if (available.includes(letter)) onChoose(letter, focusCard);
  }

  // Up and Down go through every letter in reading order, column after column.
  function upOrDown(direction: number) {
    const index = current === undefined ? -1 : available.indexOf(current);
    const start = index < 0 && direction < 0 ? 0 : index;
    const next = available[(start + direction + available.length) % available.length];
    if (next) step(next, false);
  }

  // Left and Right go to the same row of the neighboring column, and stop at the outer columns.
  function leftOrRight(direction: number) {
    const origin = letters.indexOf(current ?? available[0] ?? letters[0]);
    const target = origin + direction * rows;
    if (target < 0 || target >= letters.length) return;
    const next = nearestInColumn(target, rows, available);
    if (next) step(next, false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (viewer.singleKeys && isPlainSingleKey(event.nativeEvent, event.key) && /^[a-z0-9#]$/i.test(event.key)) {
      event.preventDefault();
      step(event.key, false);
      return;
    }
    const moves: Record<string, () => void> = {
      ArrowDown: () => upOrDown(1),
      ArrowUp: () => upOrDown(-1),
      ArrowRight: () => leftOrRight(1),
      ArrowLeft: () => leftOrRight(-1),
      Home: () => step(available[0] ?? "", false),
      End: () => step(available.at(-1) ?? "", false),
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      move();
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && current !== undefined) {
      event.preventDefault();
      step(current, true);
    }
  }

  return (
    <nav
      className="letter-index"
      id="browse-letters"
      ref={list}
      data-control="jump"
      aria-label={words["nav.letters"]()}
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <ol className="letter-index__list" style={{ gridTemplateRows: `repeat(${rows}, auto)` }}>
        {letters.map((letter) => (
          <li key={letter} aria-hidden={!available.includes(letter)}>
            <button
              className="letter-index__letter"
              type="button"
              tabIndex={-1}
              aria-label={letterLabel(letter)}
              aria-current={letter === current ? "true" : undefined}
              disabled={!available.includes(letter)}
              onClick={() => step(letter, true)}
            >
              {letter}
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
