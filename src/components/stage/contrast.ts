// The contrast of words, edges and focus rings over a picture, checked as WCAG checks text over a picture: against the
// brightest pixel under each, never an average.

// A color in sRGB, each channel 0 to 255.
export type Rgb = readonly [number, number, number];

// What one word, edge or ring needs from the scrim under it.
export interface Need {
  // The brightest color under it, the picture already faded onto the ground as the stage draws it.
  under: Rgb;
  // Its own color.
  color: Rgb;
  // 4.5 for words, 3 for edges and focus rings.
  ratio: number;
  // A control's own see-through fill between it and the scrim, if it has one.
  fill?: { color: Rgb; share: number };
}

// 5% to spare, for re-encoding and a sharpening filter's overshoot.
const spare = 1.05;

function linear(value: number): number {
  const unit = value / 255;
  if (unit <= 0.04045) return unit / 12.92;
  return ((unit + 0.055) / 1.055) ** 2.4;
}

export function luminance([red, green, blue]: Rgb): number {
  return 0.2126 * linear(red) + 0.7152 * linear(green) + 0.0722 * linear(blue);
}

// `top` laid over `under` at `share`, as the browser blends: in sRGB.
export function over(top: Rgb, under: Rgb, share: number): Rgb {
  const blend = (upper: number, lower: number) => share * upper + (1 - share) * lower;
  return [blend(top[0], under[0]), blend(top[1], under[1]), blend(top[2], under[2])];
}

// Each channel at its brighter: at least as bright as either color, whatever the weights.
export function brighter(first: Rgb, second: Rgb): Rgb {
  return [Math.max(first[0], second[0]), Math.max(first[1], second[1]), Math.max(first[2], second[2])];
}

// Light words on a dark scrim: what lies behind must stay darker than the word by the ratio, with the spare.
function holds(need: Need, ground: Rgb, strength: number): boolean {
  const scrimmed = over(ground, need.under, strength);
  const behind = need.fill ? over(need.fill.color, scrimmed, need.fill.share) : scrimmed;
  return luminance(need.color) + 0.05 >= need.ratio * spare * (luminance(behind) + 0.05);
}

// The least strength of the ground, to 0.01, at which every need holds; never under `least`, and `most` when even
// that would not do.
export function leastStrength(needs: readonly Need[], ground: Rgb, least: number, most: number): number {
  const first = Math.round(least * 100);
  const last = Math.round(most * 100);
  for (let percent = first; percent < last; percent += 1) {
    const strength = percent / 100;
    if (needs.every((need) => holds(need, ground, strength))) return strength;
  }
  return most;
}
