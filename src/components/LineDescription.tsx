import { useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { words } from "../words.ts";
import { milliseconds } from "./stage/strength.ts";

function rootToken(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name);
}

// How far the open description may rise into the place kept for a title its picture now shows, before the stage grows.
function liftFor(line: HTMLElement, printed: HTMLElement): number {
  const lettering = line.closest<HTMLElement>("[data-lettering]")?.dataset.lettering;
  if (lettering !== "shown" && lettering !== "held") return 0;
  return Math.min(line.scrollHeight - Number.parseFloat(getComputedStyle(line).lineHeight), printed.offsetHeight);
}

interface Standing {
  height: string;
  // The title's margin over the words, which lets them rise into its kept place.
  margin: string;
}

function standing(line: HTMLElement, printed: HTMLElement): Standing {
  return { height: `${line.offsetHeight}px`, margin: getComputedStyle(printed).marginBlockEnd };
}

// Grows or shrinks the description from its foot, so what stands below stays.
function move(line: HTMLElement, printed: HTMLElement, from: Standing, to: Standing): Animation[] {
  const timing = { duration: milliseconds(rootToken("--sys-motion-duration-crossfade"), 0), easing: rootToken("--sys-motion-easing-standard").trim() };
  return [
    line.animate({ height: [from.height, to.height], overflow: ["hidden", "hidden"] }, timing),
    printed.animate({ marginBlockEnd: [from.margin, to.margin] }, timing),
  ];
}

// A window of another size can take More away: focus on it goes to the title's heading, not to nothing. Where the whole
// page goes, the heading has gone too by the time the update is in, and focus is left to the page that follows.
function handFocusOn(more: HTMLButtonElement) {
  const heading = more.closest(".title-card")?.querySelector<HTMLElement>("h1");
  return () => {
    if (document.activeElement !== more) return;
    queueMicrotask(() => {
      if (heading?.isConnected) heading.focus({ preventScroll: true });
    });
  };
}

// A description on one line, cut where the line ends, with More as part of it. More opens it where it is: it grows
// upward, so Play below stays, and Less at its end, the same button, closes it the same way back, the whole text there
// until the one line takes its place. One that fits has no button.
export function LineDescription({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const line = useRef<HTMLParagraphElement>(null);
  const said = useRef<HTMLSpanElement>(null);
  // How the line stood as More was pressed, for it to grow from.
  const before = useRef<Standing | undefined>(undefined);
  const opening = useRef<Animation[]>([]);
  const closing = useRef<Animation[]>([]);
  const printedTitle = () => line.current?.closest(".title-card")?.querySelector<HTMLElement>(".title-card__printed");

  useLayoutEffect(() => {
    const box = line.current;
    const printed = printedTitle();
    if (!box || !printed) return undefined;
    const settle = () => {
      if (open) printed.style.setProperty("--lift", `${liftFor(box, printed)}px`);
      else setCut((said.current?.scrollWidth ?? 0) > box.clientWidth + 1);
    };
    if (!open) printed.style.removeProperty("--lift");
    settle();
    let live = true;
    void document.fonts.ready.then(() => live && settle());
    const observer = new ResizeObserver(settle);
    observer.observe(box);
    const from = before.current;
    before.current = undefined;
    if (from) opening.current = move(box, printed, from, standing(box, printed));
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [open, text]);

  function close(box: HTMLElement, printed: HTMLElement) {
    const from = standing(box, printed);
    for (const motion of opening.current) motion.cancel();
    const lift = Number.parseFloat(printed.style.getPropertyValue("--lift")) || 0;
    const margin = Number.parseFloat(getComputedStyle(printed).marginBlockEnd) + lift;
    // The button is as tall as the one line it ends.
    const motions = move(box, printed, from, { height: `${box.querySelector("button")?.offsetHeight ?? 0}px`, margin: `${margin}px` });
    closing.current = motions;
    const [shrinking] = motions;
    if (!shrinking) return;
    shrinking.onfinish = () => {
      closing.current = [];
      // At once, or the open text would show for a frame. Played backward, it has opened again.
      if (shrinking.playbackRate > 0) flushSync(() => setOpen(false));
    };
  }

  function toggle() {
    const box = line.current;
    const printed = printedTitle();
    if (!box || !printed) return;
    if (!open) {
      before.current = standing(box, printed);
      setOpen(true);
      return;
    }
    if (closing.current.length === 0) close(box, printed);
    else for (const motion of closing.current) motion.reverse();
  }

  return (
    <p className="title-card__description title-card__description--line" data-open={open || undefined} ref={line}>
      <span className="title-card__said" ref={said}>{text}</span>
      {cut && (
        <>
          {" "}
          <button
            className="title-card__more"
            ref={handFocusOn}
            type="button"
            aria-expanded={open}
            aria-label={words[open ? "a11y.lessDescription" : "a11y.moreDescription"]()}
            onClick={toggle}
          >
            {words[open ? "action.less" : "action.more"]()}
          </button>
        </>
      )}
    </p>
  );
}
