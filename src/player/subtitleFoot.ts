import { breakpoints } from "../breakpoints.generated.ts";

export interface Size {
  readonly width: number;
  readonly height: number;
}

// The picture's height as shown, where it fits the window whole; 0 until its size is known.
function shownHeight(window: Size, picture: Size): number {
  if (picture.width <= 0 || picture.height <= 0) return 0;
  return Math.min(window.height, (window.width * picture.height) / picture.width);
}

// A subtitle's font size: 5% of the picture's height, and in a small window 4.4% but never under 16 px. None until the
// picture's size is known.
export function subtitleSize(window: Size, picture: Size): number | undefined {
  const shown = shownHeight(window, picture);
  if (!shown) return undefined;
  const narrow = window.width <= parseFloat(breakpoints["ref.breakpoint.width.menu-sheet-max"]);
  const short = window.height <= parseFloat(breakpoints["ref.breakpoint.height.player-short-max"]);
  if (narrow || short) return Math.max(16, shown * 0.044);
  return shown * 0.05;
}

// How far above the window's foot the foot of the last subtitle line rests: the black below the picture, which
// fits the window whole, and 8% of the picture's height. Nothing until the picture's size is known.
export function subtitleFoot(window: Size, picture: Size): number {
  const shown = shownHeight(window, picture);
  if (!shown) return 0;
  return (window.height - shown) / 2 + shown * 0.08;
}
