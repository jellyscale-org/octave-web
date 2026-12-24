import { useLayoutEffect, type RefObject } from "react";

const mostLines = 2;
const wordsLeast = "--stage-words-min";

function runsPast(heading: HTMLElement): boolean {
  return heading.getBoundingClientRect().height > mostLines * Number.parseFloat(getComputedStyle(heading).lineHeight) + 1;
}

function widestLine(heading: HTMLElement): number {
  const text = document.createRange();
  text.selectNodeContents(heading);
  // Every line starts at the same edge, so the box around them all is as wide as the widest.
  return text.getBoundingClientRect().width;
}

// On a phone held sideways the poster is as tall as the first screen allows, unless that gives a title of two lines a
// third, which would push Play down: then the words get the width two lines need, and the poster what is left. A title
// that takes three lines beside even the smallest poster gets that one, and so the most room.
export function usePosterFit(stage: RefObject<HTMLElement | null>, active: boolean, name: string) {
  useLayoutEffect(() => {
    const outer = stage.current;
    const heading = outer?.querySelector<HTMLElement>(".title-card__name");
    if (!active || !outer || !heading) return;
    const fit = () => {
      outer.style.removeProperty(wordsLeast);
      if (!runsPast(heading)) return;
      outer.style.setProperty(wordsLeast, "100vw");
      if (runsPast(heading)) return;
      outer.style.setProperty(wordsLeast, `${Math.ceil(widestLine(heading)) + 1}px`);
    };
    let current = true;
    fit();
    window.addEventListener("resize", fit);
    void document.fonts.ready.then(() => current && fit());
    return () => {
      current = false;
      window.removeEventListener("resize", fit);
      outer.style.removeProperty(wordsLeast);
    };
  }, [stage, active, name]);
}
