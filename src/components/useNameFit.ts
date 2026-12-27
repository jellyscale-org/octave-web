import { useLayoutEffect, type RefObject } from "react";

const mostLines = 3;

function runsPast(heading: HTMLElement): boolean {
  return heading.getBoundingClientRect().height > mostLines * Number.parseFloat(getComputedStyle(heading).lineHeight) + 1;
}

// On a phone the title is set at its largest, in at most three lines; where that would take more it is set smaller, and
// where it still would, the third line is cut. Measured again when the window or the font changes.
export function useNameFit(intro: RefObject<HTMLElement | null>, active: boolean, name: string) {
  useLayoutEffect(() => {
    const heading = intro.current?.closest(".title-card")?.querySelector<HTMLElement>(".title-card__name");
    if (!active || !heading) return;
    function fit() {
      if (!heading) return;
      heading.removeAttribute("data-small");
      heading.removeAttribute("data-cut");
      if (!runsPast(heading)) return;
      heading.setAttribute("data-small", "");
      if (runsPast(heading)) heading.setAttribute("data-cut", "");
    }
    let current = true;
    fit();
    window.addEventListener("resize", fit);
    void document.fonts.ready.then(() => current && fit());
    return () => {
      current = false;
      window.removeEventListener("resize", fit);
    };
  }, [intro, active, name]);
}
