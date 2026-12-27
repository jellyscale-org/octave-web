import { useLayoutEffect, useRef, useState } from "react";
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

// A description on one line, cut where the line ends, with More as part of it. More opens it where it is: it grows
// upward, so Play below stays, and Less at its end, the same button, closes it. One that fits has no button.
export function LineDescription({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  const line = useRef<HTMLParagraphElement>(null);
  const said = useRef<HTMLSpanElement>(null);
  // How the line stood as it was pressed, for it to grow or shrink from.
  const before = useRef<{ height: number; margin: string } | undefined>(undefined);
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
    if (from) {
      const timing = { duration: milliseconds(rootToken("--sys-motion-duration-crossfade"), 0), easing: rootToken("--sys-motion-easing-standard").trim() };
      box.animate({ height: [`${from.height}px`, `${box.offsetHeight}px`], overflow: ["hidden", "hidden"] }, timing);
      printed.animate({ marginBlockEnd: [from.margin, getComputedStyle(printed).marginBlockEnd] }, timing);
    }
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [open, text]);

  function toggle() {
    const printed = printedTitle();
    if (line.current && printed) before.current = { height: line.current.offsetHeight, margin: getComputedStyle(printed).marginBlockEnd };
    setOpen(!open);
  }

  return (
    <p className="title-card__description title-card__description--line" data-open={open || undefined} ref={line}>
      <span className="title-card__said" ref={said}>{text}</span>
      {cut && (
        <>
          {" "}
          <button
            className="title-card__more"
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
