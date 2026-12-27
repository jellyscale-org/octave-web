import { brighter, over, type Rgb } from "./contrast.ts";

// Pixels each way in a tile of the map.
export const tileSize = 8;

// The brightest red, green and blue in each 8 by 8 tile of a picture, as read: at least as bright as any pixel in it.
export interface BrightMap {
  columns: number;
  rows: number;
  // The picture's own pixels per pixel read; never over 1.
  scale: number;
  // Red, green and blue for each tile, row by row.
  maxima: Uint8Array;
}

// How a picture fades onto the ground at its box's foot: `share` of it shows at `shareAt` of the way up, all of it from
// `wholeAt`. All are fractions.
export interface FootFade {
  share: number;
  shareAt: number;
  wholeAt: number;
}

// Where a picture lies in its box, as `object-fit: cover` and `object-position` place it.
export interface Placement {
  width: number;
  height: number;
  naturalWidth: number;
  naturalHeight: number;
  // `object-position`, as fractions of the spare width and height.
  across: number;
  down: number;
  foot: FootFade;
}

// A box in CSS pixels from the picture's box's top left.
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

// How finely the stage draws the picture: its own pixels per device pixel as it covers its box.
export function drawnDensity(place: Placement, pixelRatio: number): number {
  return Math.max(place.width / place.naturalWidth, place.height / place.naturalHeight) * pixelRatio;
}

// The density the picture is read at: as fine as it would be drawn covering this whole screen in device pixels, or as
// it is drawn (`drawn`) where that is finer, as a short stage at a large zoom on a wide screen can be; never finer than
// its own pixels.
export function readingScale(naturalWidth: number, naturalHeight: number, screenWidth: number, screenHeight: number, drawn: number): number {
  return Math.min(1, Math.max(screenWidth / naturalWidth, screenHeight / naturalHeight, drawn));
}

export function emptyMap(width: number, height: number, scale: number): BrightMap {
  const columns = Math.ceil(width / tileSize);
  const rows = Math.ceil(height / tileSize);
  return { columns, rows, scale, maxima: new Uint8Array(columns * rows * 3) };
}

// Folds one strip of read pixels (RGBA, `width` wide, starting at row `firstRow`) into the map.
export function foldStrip(map: BrightMap, pixels: Uint8ClampedArray, width: number, firstRow: number): void {
  const rowCount = Math.floor(pixels.length / 4 / width);
  for (let row = 0; row < rowCount; row += 1) {
    const mapRow = Math.floor((firstRow + row) / tileSize);
    if (mapRow >= map.rows) return;
    for (let column = 0; column < width; column += 1) {
      const from = (row * width + column) * 4;
      const to = (mapRow * map.columns + Math.floor(column / tileSize)) * 3;
      for (let channel = 0; channel < 3; channel += 1) {
        const seen = pixels[from + channel] ?? 0;
        if (seen > (map.maxima[to + channel] ?? 0)) map.maxima[to + channel] = seen;
      }
    }
  }
}

// How much of the picture shows at `y` from its box's top, through its fade at the foot.
function pictureShare(y: number, height: number, { share, shareAt, wholeAt }: FootFade): number {
  const up = (height - y) / height;
  if (up <= 0) return 0;
  if (up < shareAt) return (up / shareAt) * share;
  if (up < wholeAt) return share + ((up - shareAt) / (wholeAt - shareAt)) * (1 - share);
  return 1;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function tileColor(map: BrightMap, row: number, column: number): Rgb {
  const at = (row * map.columns + column) * 3;
  return [map.maxima[at] ?? 255, map.maxima[at + 1] ?? 255, map.maxima[at + 2] ?? 255];
}

// The brightest color the stage can show in `box`: the tiles under it and the ring of tiles round it (a smoothing
// filter scaling up blends in its neighbors), each faded onto `ground` as the foot fade does at the tile's top.
export function brightestUnder(map: BrightMap, place: Placement, box: Box, ground: Rgb): Rgb {
  if (box.top >= place.height || box.bottom <= 0) return ground;
  const drawn = Math.max(place.width / place.naturalWidth, place.height / place.naturalHeight);
  const left = (place.width - place.naturalWidth * drawn) * place.across;
  const top = (place.height - place.naturalHeight * drawn) * place.down;
  // Read pixels per CSS pixel.
  const reading = map.scale / drawn;
  const tileOf = (offset: number, start: number) => Math.floor(((offset - start) * reading) / tileSize);
  const firstColumn = clamp(tileOf(box.left, left) - 1, 0, map.columns - 1);
  const lastColumn = clamp(tileOf(box.right, left) + 1, 0, map.columns - 1);
  const firstRow = clamp(tileOf(Math.max(box.top, 0), top) - 1, 0, map.rows - 1);
  const lastRow = clamp(tileOf(Math.min(box.bottom, place.height), top) + 1, 0, map.rows - 1);
  let brightest = ground;
  for (let row = firstRow; row <= lastRow; row += 1) {
    const share = pictureShare(top + (row * tileSize) / reading, place.height, place.foot);
    if (share === 0) continue;
    let rowBrightest: Rgb = [0, 0, 0];
    for (let column = firstColumn; column <= lastColumn; column += 1) rowBrightest = brighter(rowBrightest, tileColor(map, row, column));
    brightest = brighter(brightest, over(rowBrightest, ground, share));
  }
  return brightest;
}
