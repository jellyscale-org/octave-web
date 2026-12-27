import { useLayoutEffect, useRef, type RefObject } from "react";
import { brightestUnder, drawnDensity, readingScale, type BrightMap, type Box, type Placement } from "./brightMap.ts";
import { brighter, leastStrength } from "./contrast.ts";
import { marksIn, toneBounds, type Mark } from "./marks.ts";
import { strength } from "./strength.ts";

export type StageForm = "wide" | "poster" | "plain";

// The scrim keeps this when it can't do better: it holds over a white picture.
const safe = 0.94;
// Never lighter, so every title keeps the stage's look.
const stageLeast = 0.4;
// The longest the picture may take to be read before the scrim stays safe.
const readLimit = 2000;

function placement(image: HTMLImageElement): Placement {
  const rect = image.getBoundingClientRect();
  const style = getComputedStyle(image);
  const [across = 0.5, down = 0.5] = [...style.objectPosition.matchAll(/(-?[\d.]+)%/g)].map((match) => Number(match[1]) / 100);
  const part = (name: string) => Number.parseFloat(style.getPropertyValue(name)) / 100;
  // The steps the stylesheet paints the fade with, so the two can't part.
  const foot = { share: part("--foot-share"), shareAt: part("--foot-share-at"), wholeAt: part("--foot-whole-at") };
  return { width: rect.width, height: rect.height, naturalWidth: image.naturalWidth, naturalHeight: image.naturalHeight, across, down, foot };
}

function shifted(box: Mark["box"], left: number, top: number): Box {
  return { left: box.left - left, top: box.top - top, right: box.right - left, bottom: box.bottom - top };
}

// The density to read the picture at, for this screen and as the stage draws it now.
function readingFor(image: HTMLImageElement): number {
  const ratio = window.devicePixelRatio;
  const drawn = drawnDensity(placement(image), ratio);
  return readingScale(image.naturalWidth, image.naturalHeight, window.screen.width * ratio, window.screen.height * ratio, drawn);
}

function withLimit(reading: Promise<BrightMap | undefined>): Promise<BrightMap | undefined> {
  const limit = new Promise<undefined>((resolve) => window.setTimeout(() => resolve(undefined), readLimit));
  return Promise.race([reading, limit]);
}

async function readMap(image: HTMLImageElement): Promise<BrightMap | undefined> {
  try {
    await image.decode();
    // Loaded only once the picture has decoded, never with a first load.
    const { default: readPicture } = await import("./readPicture.ts");
    return await withLimit(readPicture(image, readingFor(image)));
  } catch {
    return undefined;
  }
}

// The box the scrim's corner holds: every word. Over a picture that shows the title, the words begin under the title's
// held place, or with the title where that picture failed and it is printed.
function wordsBox(outer: HTMLElement, inner: HTMLElement): Pick<DOMRect, "left" | "right" | "top"> {
  const box = inner.getBoundingClientRect();
  if (outer.dataset.lettering === undefined) return box;
  const first = inner.querySelector(outer.dataset.lettering === "failed" ? ".title-card__printed" : ".title-card__intro");
  if (!first) return box;
  const top = first.getBoundingClientRect();
  return { left: Math.min(box.left, top.left), right: Math.max(box.right, top.right), top: top.top };
}

// The stage: sizes the scrim's soft corner to the words and, over a wide picture, sets its strength to the least the
// pixels under the words allow. It starts over for another picture, and when a picture that shows the title fails.
export function useStage(form: StageForm, picture: RefObject<HTMLImageElement | null>, given: string | undefined, failed: boolean) {
  const stage = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const [outer, inner, shade] = [stage.current, body.current, scrim.current];
    if (!outer || !inner || !shade) return;
    const tones = toneBounds();
    const moreContrast = window.matchMedia("(prefers-contrast: more)");
    const scrimStrength = strength(safe, (value, eased) => {
      shade.toggleAttribute("data-ease", eased);
      shade.style.opacity = String(value);
    });
    // Safe until this picture is read, whatever the one before it allowed.
    shade.style.removeProperty("opacity");
    shade.removeAttribute("data-ease");
    let map: BrightMap | undefined;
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
      if (!map || !image || moreContrast.matches) return;
      if (readingFor(image) > map.scale + 0.001) {
        // Drawn finer than it was read, on a denser screen or a stage that grew: read it again, safe until it is.
        map = undefined;
        scrimStrength.set(safe, false);
        void read(image);
        return;
      }
      const current = map;
      const place = placement(image);
      const art = image.getBoundingClientRect();
      const needs = marksIn(inner).map((mark) => ({
        ...mark,
        under: brightestUnder(current, place, shifted(mark.box, art.left, art.top), tones.backdrop),
        // A see-through fill takes the title's control tone, which may arrive later: taken at its brightest, so the
        // scrim holds whenever it does.
        fill: mark.fill && { ...mark.fill, color: brighter(mark.fill.color, tones.control) },
      }));
      scrimStrength.set(leastStrength(needs, tones.scrim, stageLeast, safe), afterResize);
    };

    async function read(image: HTMLImageElement) {
      const found = await readMap(image);
      if (!live || !found) return;
      map = found;
      evaluate(false);
    }

    const observer = new ResizeObserver(() => {
      sizeCorner();
      evaluate(true);
    });
    observer.observe(outer);
    observer.observe(inner);
    // An open description can take the title's held place, which leaves the words as tall together as they were.
    const intro = outer.dataset.lettering === undefined ? null : inner.querySelector(".title-card__intro");
    if (intro) observer.observe(intro);
    if (form === "wide" && picture.current) void read(picture.current);

    return () => {
      live = false;
      observer.disconnect();
      scrimStrength.stop();
    };
  }, [form, picture, given, failed]);

  return { stage, body, scrim };
}
