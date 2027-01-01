// The largest picture a viewer lets this device play, by its lines. Jellyscale picks what to send within it.

// Each size is the box a picture fits inside, whatever the film's shape.
const boxes = {
  1080: { width: 1920, height: 1080 },
  720: { width: 1280, height: 720 },
  540: { width: 960, height: 540 },
  360: { width: 640, height: 360 },
  240: { width: 426, height: 240 },
} as const;

export const pictureLimits = [1080, 720, 540, 360, 240] as const;
export type PictureLimit = (typeof pictureLimits)[number];

export function maxPictureOf(limit: PictureLimit): { width: number; height: number } {
  return boxes[limit];
}

interface Size {
  readonly width: number;
  readonly height: number;
}

// A picture of unknown size counts as within: nothing says it needs converting.
export function isAbove(picture: Size | null, limit: PictureLimit): boolean {
  return picture !== null && (picture.width > boxes[limit].width || picture.height > boxes[limit].height);
}

// The smallest of the setting's sizes that holds this picture; none above the largest.
export function sizeHolding(picture: Size): PictureLimit | undefined {
  return pictureLimits.findLast((limit) => !isAbove(picture, limit));
}
