import { useCallback, useState, useSyncExternalStore, type RefCallback } from "react";
import { breakpoints } from "../breakpoints.generated.ts";
import type { DisplayTitle } from "../data/display.ts";

// A window whose stage can leave the title to its picture: not a phone's, upright or sideways, and no taller than wide.
const roomyQuery = [
  `(min-width: calc(${breakpoints["ref.breakpoint.width.tab-bar-max"]} + 1px))`,
  `(min-height: calc(${breakpoints["ref.breakpoint.height.player-short-max"]} + 1px))`,
  "(min-aspect-ratio: 1/1)",
].join(" and ");

function subscribe(change: () => void): () => void {
  const query = window.matchMedia(roomyQuery);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

// Whether the title is left to a picture whose own art shows it: only where the picture is seen from side to side, or
// its lettering is cut. Judged from the picture's place, `art`, which the window alone sizes, so no words on the stage
// change the answer. `judged` is false for a page's first draw, never painted, before its place has been measured.
export function useTitleInPicture(title: DisplayTitle): { inPicture: boolean; judged: boolean; art: RefCallback<HTMLDivElement> } {
  const roomy = useSyncExternalStore(subscribe, () => window.matchMedia(roomyQuery).matches);
  const { width, height } = title.art?.lettered ?? {};
  const [whole, setWhole] = useState<boolean>();

  const art = useCallback<RefCallback<HTMLDivElement>>((place) => {
    if (!place || width === undefined || height === undefined) return undefined;
    const judge = () => {
      const box = place.getBoundingClientRect();
      setWhole(box.width * height >= box.height * width);
    };
    judge();
    const observer = new ResizeObserver(judge);
    observer.observe(place);
    return () => observer.disconnect();
  }, [width, height]);

  const lettered = width !== undefined;
  return { inPicture: lettered && roomy && whole === true, judged: !lettered || whole !== undefined, art };
}
