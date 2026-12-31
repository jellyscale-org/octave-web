export type Side = "back" | "forward";

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

// Where the picture lies in its element, which fits it whole and centered; the whole element until its size is known.
export function pictureBox(element: Size, video: Size): Box {
  if (!video.width || !video.height) return { left: 0, top: 0, ...element };
  const scale = Math.min(element.width / video.width, element.height / video.height);
  const width = video.width * scale;
  const height = video.height * scale;
  return { left: (element.width - width) / 2, top: (element.height - height) / 2, width, height };
}

// The third of the picture a point is in that skips; none for its middle third or the black around it.
export function tapSide(picture: Box, x: number, y: number): Side | undefined {
  const across = (x - picture.left) / picture.width;
  const down = (y - picture.top) / picture.height;
  if (across < 0 || across > 1 || down < 0 || down > 1) return undefined;
  if (across <= 1 / 3) return "back";
  if (across >= 2 / 3) return "forward";
  return undefined;
}
