import { brightestUnder, drawnDensity, readingScale, type BrightMap, type Box, type FootFade, type Placement } from "./brightMap.ts";
import { brighter, leastStrength } from "./contrast.ts";
import { marksIn, toneBounds, type Mark } from "./marks.ts";
import readPicture from "./readPicture.ts";

// How strong the scrim must be over a picture, from the picture's own pixels. useStage.ts loads this only once a picture
// has decoded, never with a first load.

// The stacked form fades its picture under a layer of the ground, whose foot isn't always the picture's own. Where that
// layer is whole it holds every word by itself, so nothing is lost by taking the picture as fading out below it.
function stackedFoot(picture: DOMRect, fade: Element): FootFade {
  const [layer, style] = [fade.getBoundingClientRect(), getComputedStyle(fade)];
  const upTo = (length: number) => (picture.bottom - layer.bottom + length) / picture.height;
  return { share: 1 - Number(style.opacity), shareAt: upTo(Number.parseFloat(style.getPropertyValue("--fade-whole"))), wholeAt: upTo(layer.height) };
}

function placement(image: HTMLImageElement): Placement {
  const rect = image.getBoundingClientRect();
  const style = getComputedStyle(image);
  const [across = 0.5, down = 0.5] = [...style.objectPosition.matchAll(/(-?[\d.]+)%/g)].map((match) => Number(match[1]) / 100);
  const part = (name: string) => Number.parseFloat(style.getPropertyValue(name)) / 100;
  const fade = image.closest(".stacked__place")?.querySelector(".stacked__fade");
  // The steps the stylesheet paints the fade with, so the two can't part.
  const foot = fade ? stackedFoot(rect, fade) : { share: part("--foot-share"), shareAt: part("--foot-share-at"), wholeAt: part("--foot-whole-at") };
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

export function readMap(image: HTMLImageElement): Promise<BrightMap | undefined> {
  return readPicture(image, readingFor(image));
}

// Whether the picture is now drawn finer than it was read, on a denser screen or a stage that grew.
export function outgrown(map: BrightMap, image: HTMLImageElement): boolean {
  return readingFor(image) > map.scale + 0.001;
}

// The least strength at which every word, edge and ring in `inner` holds over the picture, from `least` to `most`.
export function strengthOver(map: BrightMap, image: HTMLImageElement, inner: HTMLElement, least: number, most: number): number {
  const tones = toneBounds();
  const place = placement(image);
  const art = image.getBoundingClientRect();
  // The stacked form fades its picture onto the title's ground, never onto its wash, which can be lighter.
  const behind = image.closest(".stacked__place") ? tones.scrim : tones.backdrop;
  const needs = marksIn(inner).map((mark) => ({
    ...mark,
    under: brightestUnder(map, place, shifted(mark.box, art.left, art.top), behind),
    // A see-through fill takes the title's control tone, which may arrive later: taken at its brightest, so the
    // scrim holds whenever it does.
    fill: mark.fill && { ...mark.fill, color: brighter(mark.fill.color, tones.control) },
  }));
  return leastStrength(needs, tones.scrim, least, most);
}
