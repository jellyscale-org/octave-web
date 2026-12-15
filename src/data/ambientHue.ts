// A title's color, as a bin of 15° of hue or neutral: the rule every client runs on a 24 by 36 decode of its poster.
// The answers for spec/cases/ambient-hue.json hold here.
export type HueBin = number | "neutral";

export const decodeWidth = 24;
export const decodeHeight = 36;

const binWidth = 15;
const binCount = 24;
const neutralAtMost = 69;

function toLinear(channel: number): number {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

// Björn Ottosson's OKLab, from sRGB, as lightness, chroma and hue in degrees.
function oklch(red: number, green: number, blue: number): [number, number, number] {
  const [linearRed, linearGreen, linearBlue] = [red, green, blue].map(toLinear) as [number, number, number];
  const long = Math.cbrt(0.4122214708 * linearRed + 0.5363325363 * linearGreen + 0.0514459929 * linearBlue);
  const medium = Math.cbrt(0.2119034982 * linearRed + 0.6806995451 * linearGreen + 0.1073969566 * linearBlue);
  const short = Math.cbrt(0.0883024619 * linearRed + 0.2817188376 * linearGreen + 0.6299787005 * linearBlue);
  const lightness = 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short;
  const axisA = 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short;
  const axisB = 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short;
  const degrees = (Math.atan2(axisB, axisA) * 180) / Math.PI;
  return [lightness, Math.hypot(axisA, axisB), (degrees + 360) % 360];
}

// Pixels as a canvas gives them: red, green, blue and alpha, row by row. Grays, black, white and lettering say
// nothing about the title, so only colorful pixels count, each by its chroma up to 0.2.
export function ambientBin(pixels: ArrayLike<number>): HueBin {
  const totals = new Array<number>(binCount).fill(0);
  let counted = 0;
  for (let offset = 0; offset + 2 < pixels.length; offset += 4) {
    const [lightness, chroma, hue] = oklch(pixels[offset] ?? 0, pixels[offset + 1] ?? 0, pixels[offset + 2] ?? 0);
    if (chroma < 0.04 || lightness < 0.12 || lightness > 0.95) continue;
    const bin = Math.floor(hue / binWidth) % binCount;
    totals[bin] = (totals[bin] ?? 0) + Math.min(chroma, 0.2);
    counted += 1;
  }
  if (counted <= neutralAtMost) return "neutral";
  // indexOf finds the first of equal totals, so a tie goes to the lower bin.
  return totals.indexOf(Math.max(...totals));
}

// The same title always gets the same hue, so a row of type cards never looks broken.
export function titleHue(name: string): number {
  let hash = 0;
  for (const character of name) hash = (hash * 31 + (character.codePointAt(0) ?? 0)) % 360;
  return hash;
}

// A title with no picture at all takes its bin from its name.
export function nameBin(name: string): number {
  return Math.floor(titleHue(name) / binWidth);
}
