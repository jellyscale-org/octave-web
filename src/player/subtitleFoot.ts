export interface Size {
  readonly width: number;
  readonly height: number;
}

// How far above the window's foot the foot of the last subtitle line rests: the black below the picture, which
// fits the window whole, and 8% of the picture's height. Nothing until the picture's size is known.
export function subtitleFoot(window: Size, picture: Size): number {
  if (picture.width <= 0 || picture.height <= 0) return 0;
  const shown = Math.min(window.height, (window.width * picture.height) / picture.width);
  return (window.height - shown) / 2 + shown * 0.08;
}
