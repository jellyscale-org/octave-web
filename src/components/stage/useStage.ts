import { useLayoutEffect, useRef, type RefObject } from "react";
import type { BrightMap } from "./brightMap.ts";
import { strength } from "./strength.ts";

export type StageForm = "wide" | "poster" | "plain";

// The scrim keeps this when it can't do better: it holds over a white picture.
const safe = 0.94;
// Never lighter, so every title keeps the stage's look.
const stageLeast = 0.4;
// The longest the picture may take to be read before the scrim stays safe.
const readLimit = 2000;

function withLimit(reading: Promise<BrightMap | undefined>): Promise<BrightMap | undefined> {
  const limit = new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), readLimit));
  return Promise.race([reading, limit]);
}

// A picture's map with what works from it, loaded only once the picture has decoded, never with a first load.
async function readStage(image: HTMLImageElement) {
  try {
    await image.decode();
    const { outgrown, readMap, strengthOver } = await import("./pictureStrength.ts");
    const map = await withLimit(readMap(image));
    return map && { map, outgrown, strengthOver };
  } catch {
    return undefined;
  }
}

// Every line of text and every control as drawn, not the whole width its element may take.
function drawnBoxes(inner: HTMLElement): DOMRect[] {
  const texts = document.createTreeWalker(inner, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const boxes = [...inner.querySelectorAll("a, button")].map((control) => control.getBoundingClientRect());
  while (texts.nextNode()) {
    range.selectNodeContents(texts.currentNode);
    boxes.push(...range.getClientRects());
  }
  return boxes.filter((box) => box.width > 2);
}

// The box the scrim's corner holds: every word. Over a picture that shows the title, the words begin under the title's
// held place, or with the title where that picture failed and it is printed. A poster standing in takes only the
// trailing side, so there it matters where the words really end.
function wordsBox(outer: HTMLElement, inner: HTMLElement): Pick<DOMRect, "left" | "right" | "top"> {
  const drawn = outer.dataset.standIn === "shown" ? drawnBoxes(inner) : [];
  if (drawn.length > 0) {
    return { left: Math.min(...drawn.map((box) => box.left)), right: Math.max(...drawn.map((box) => box.right)), top: Math.min(...drawn.map((box) => box.top)) };
  }
  const box = inner.getBoundingClientRect();
  if (outer.dataset.lettering === undefined) return box;
  const first = inner.querySelector(outer.dataset.lettering === "failed" ? ".title-card__printed" : ".title-card__intro");
  if (!first) return box;
  const top = first.getBoundingClientRect();
  return { left: Math.min(box.left, top.left), right: Math.max(box.right, top.right), top: top.top };
}

// The stage: sizes the scrim's soft corner to the words and, over a wide picture, sets its strength to the least the
// pixels under the words allow, but never under `least`. It starts over for another picture, and when `standing`
// changes: how the picture stands, failed or come.
export function useStage(form: StageForm, picture: RefObject<HTMLImageElement | null>, given: string | undefined, standing: string, least = stageLeast) {
  const stage = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const [outer, inner, shade] = [stage.current, body.current, scrim.current];
    if (!outer || !inner || !shade) return;
    const moreContrast = window.matchMedia("(prefers-contrast: more)");
    const scrimStrength = strength(safe, (value, eased) => {
      shade.toggleAttribute("data-ease", eased);
      shade.style.opacity = String(value);
    });
    // Safe until this picture is read, whatever the one before it allowed.
    shade.style.removeProperty("opacity");
    shade.removeAttribute("data-ease");
    let reading: Awaited<ReturnType<typeof readStage>>;
    let live = true;

    const sizeCorner = () => {
      const box = outer.getBoundingClientRect();
      const words = wordsBox(outer, inner);
      const across = getComputedStyle(outer).direction === "rtl" ? box.right - words.left : words.right - box.left;
      shade.style.setProperty("--words-across", `${across}px`);
      shade.style.setProperty("--words-tall", `${box.bottom - words.top}px`);
    };

    const evaluate = (afterResize: boolean) => {
      const image = picture.current;
      if (!reading || !image || moreContrast.matches) return;
      const { map, outgrown, strengthOver } = reading;
      if (outgrown(map, image)) {
        // Read it again, safe until it is.
        reading = undefined;
        scrimStrength.set(safe, false);
        void read(image);
        return;
      }
      scrimStrength.set(strengthOver(map, image, inner, least, safe), afterResize);
    };

    async function read(image: HTMLImageElement) {
      const found = await readStage(image);
      if (!live || !found) return;
      reading = found;
      evaluate(false);
    }

    const observer = new ResizeObserver(() => {
      sizeCorner();
      evaluate(true);
    });
    observer.observe(outer);
    observer.observe(inner);
    // A description opening into the title's held place leaves the words as tall together as they were.
    const intro = inner.querySelector(".title-card__intro");
    if (intro) observer.observe(intro);
    if (form === "wide" && picture.current) void read(picture.current);

    return () => {
      live = false;
      observer.disconnect();
      scrimStrength.stop();
    };
  }, [form, picture, given, standing, least]);

  return { stage, body, scrim };
}
