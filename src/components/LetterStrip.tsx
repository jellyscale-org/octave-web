import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { letters } from "../data/browse.ts";
import { words } from "../words.ts";
import { letterLabel } from "./LetterIndex.tsx";

interface StripProps {
  available: readonly string[];
  current: string | undefined;
  // Moves the grid while the finger is down, in title order only; undefined in another order.
  // Nothing puts the grid back where it was.
  onPreview: ((letter: string | undefined) => void) | undefined;
  onChoose: (letter: string, focusCard: boolean) => void;
}

interface Gesture {
  startScroll: number;
  letter: string | undefined;
}

// Room a drawn letter needs, as a share of its type size, before the strip draws only every second or third one.
const readableSpot = 1;
const widestStride = 3;

function spotAt(strip: HTMLElement, clientY: number): number {
  const box = strip.getBoundingClientRect();
  const spot = Math.floor(((clientY - box.top) / box.height) * letters.length);
  return Math.max(0, Math.min(letters.length - 1, spot));
}

// A spot with no titles chooses the next letter that has some, or the last one when none follow.
function letterFor(spot: number, available: readonly string[]): string | undefined {
  const following = letters.slice(spot).find((letter) => available.includes(letter));
  return following ?? available.at(-1);
}

function isOffSideways(strip: HTMLElement, clientX: number): boolean {
  const box = strip.getBoundingClientRect();
  return clientX < box.left || clientX > box.right;
}

// Where 27 letters can't be drawn readably, every second letter is drawn with a dot between, then every third.
function useStride(strip: RefObject<HTMLElement | null>): number {
  const [stride, setStride] = useState(1);
  useLayoutEffect(() => {
    const element = strip.current;
    if (!element) return;
    const measure = () => {
      const spot = element.clientHeight / letters.length;
      const needed = parseFloat(getComputedStyle(element).fontSize) * readableSpot;
      if (spot <= 0 || !Number.isFinite(needed)) return;
      setStride(Math.min(widestStride, Math.max(1, Math.ceil(needed / spot))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [strip]);
  return stride;
}

// The first and last letters are always drawn, so the strip's ends say where it starts and stops.
function isDrawn(position: number, stride: number): boolean {
  return position % stride === 0 || position === letters.length - 1;
}

function glyph(position: number, stride: number, letter: string): string {
  if (isDrawn(position, stride)) return letter;
  const step = position % stride;
  if (step === 1) return "·";
  return "";
}

// The current letter is marked on the drawn spot at or above it, since its own spot may be a dot or blank.
function accentPosition(current: string | undefined, stride: number): number {
  const position = letters.findIndex((letter) => letter === current);
  if (position < 0 || isDrawn(position, stride)) return position;
  return position - (position % stride);
}

// A narrow window's letters down the right edge. Touch and pointer use it as one control, like a slider: the letter
// under the finger shows large, lifting chooses it, and sliding off sideways cancels. For the keyboard and screen
// readers it is the "Letters" region: a button for each letter with titles, one Tab stop with arrows inside.
export function LetterStrip({ available, current, onPreview, onChoose }: StripProps) {
  const [pressed, setPressed] = useState<string | undefined>(undefined);
  const [focused, setFocused] = useState<string | undefined>(undefined);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const gesture = useRef<Gesture | undefined>(undefined);
  // The click a browser sends after a strip gesture lifts; the gesture already chose.
  const lifted = useRef(false);
  const strip = useRef<HTMLElement>(null);
  const stride = useStride(strip);
  const roving = focused !== undefined && available.includes(focused) ? focused : (current ?? available[0]);

  // Where the grid starts at the top of the page, which the strip stays below, so it never moves under a dragging
  // finger; and the top bar's height, which it never goes under.
  useLayoutEffect(() => {
    const element = strip.current;
    const grid = element?.parentElement?.parentElement;
    if (!element || !grid) return;
    let measuredWidth: number | undefined;
    const measure = () => {
      // Measured once per width: what arrives above the grid after the list loads must not move the strip.
      if (measuredWidth === window.innerWidth) return;
      measuredWidth = window.innerWidth;
      const start = grid.getBoundingClientRect().top + window.scrollY;
      element.style.setProperty("--strip-start", `${start}px`);
      element.style.setProperty("--strip-header", `${document.querySelector(".header")?.getBoundingClientRect().height ?? 0}px`);
    };
    // Before the first paint too, so the strip is never first drawn at its fallback place.
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, []);

  function goBack(held: Gesture) {
    if (!onPreview) return;
    onPreview(undefined);
    window.scrollTo({ top: held.startScroll, behavior: "instant" });
  }

  function follow(event: PointerEvent<HTMLElement>) {
    const held = gesture.current;
    if (!held) return;
    if (isOffSideways(event.currentTarget, event.clientX)) {
      if (held.letter !== undefined) goBack(held);
      held.letter = undefined;
      setPressed(undefined);
      return;
    }
    const letter = letterFor(spotAt(event.currentTarget, event.clientY), available);
    setPressed(letter);
    if (letter === undefined || letter === held.letter) return;
    held.letter = letter;
    onPreview?.(letter);
  }

  function lift() {
    const letter = gesture.current?.letter;
    lifted.current = gesture.current !== undefined;
    // A lift off every letter brings no click, so the mark must not outlive this press.
    window.setTimeout(() => (lifted.current = false));
    gesture.current = undefined;
    setPressed(undefined);
    if (letter !== undefined) onChoose(letter, false);
  }

  function cancel() {
    const held = gesture.current;
    gesture.current = undefined;
    setPressed(undefined);
    if (held?.letter !== undefined) goBack(held);
  }

  function focusLetter(letter: string | undefined) {
    if (letter === undefined) return;
    strip.current?.querySelector<HTMLElement>(`[data-letter="${CSS.escape(letter)}"]`)?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    const at = roving === undefined ? -1 : available.indexOf(roving);
    const moves: Record<string, () => string | undefined> = {
      ArrowDown: () => available[(at + 1) % available.length],
      ArrowUp: () => available[(Math.max(at, 0) - 1 + available.length) % available.length],
      Home: () => available[0],
      End: () => available.at(-1),
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    focusLetter(move());
  }

  const accent = accentPosition(current, stride);
  const large = pressed ?? (keyboardFocus ? focused : undefined);

  return (
    <div className="browse__strip-room">
      <nav
        className="letter-strip"
        id="browse-letters"
        ref={strip}
        data-control="jump"
        aria-label={words["nav.letters"]()}
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          setFocused(event.target.dataset["letter"]);
          setKeyboardFocus(event.target.matches(":focus-visible"));
        }}
        onBlur={() => setKeyboardFocus(false)}
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          lifted.current = false;
          gesture.current = { startScroll: window.scrollY, letter: undefined };
          follow(event);
        }}
        onPointerMove={follow}
        onPointerUp={lift}
        onPointerCancel={cancel}
        // Comes after every lift too, which by then has chosen and left nothing to cancel.
        onLostPointerCapture={cancel}
      >
        <ol className="letter-strip__list">
          {letters.map((letter, position) => {
            const drawn = glyph(position, stride, letter);
            const marked = position === accent ? " letter-strip__letter--accent" : "";
            if (!available.includes(letter)) {
              return <li className={`letter-strip__letter letter-strip__letter--none${marked}`} key={letter} aria-hidden="true">{drawn}</li>;
            }
            return (
              <li className="letter-strip__spot" key={letter}>
                <button
                  className={`letter-strip__letter${marked}`}
                  type="button"
                  data-letter={letter}
                  // The strip holds the pointer, so the browser's own pressed state doesn't say which letter is under it.
                  data-pointed={letter === pressed}
                  tabIndex={letter === roving ? 0 : -1}
                  aria-label={letterLabel(letter)}
                  aria-current={letter === current ? "true" : undefined}
                  // A pointer chooses through the strip on lift; any other click is the keyboard's or a screen reader's press.
                  onClick={() => {
                    if (lifted.current) {
                      lifted.current = false;
                      return;
                    }
                    onChoose(letter, true);
                  }}
                >
                  {drawn}
                </button>
              </li>
            );
          })}
        </ol>
        {large && <span className="letter-strip__bubble" aria-hidden="true">{large}</span>}
      </nav>
    </div>
  );
}
