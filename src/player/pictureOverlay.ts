import type { BitmapCanvas } from "../contract/models.ts";
import { filmTime, knowsFilmStart } from "./filmClock.ts";
import type { Picture, PictureTrack } from "./pictureTrack.ts";

// One picture subtitle drawn over the film. The canvas takes the picture's own shape, so the style that fits the film
// into the player fits the pictures onto it, whatever the window.

const mostSide = 4096;

function samePicture(one: Picture, other: Picture | undefined): boolean {
  return other !== undefined && one.png.buffer === other.png.buffer && one.png.byteOffset === other.png.byteOffset && one.x === other.x && one.y === other.y;
}

function samePictures(ones: readonly Picture[], others: readonly Picture[]): boolean {
  return ones.length === others.length && ones.every((one, index) => samePicture(one, others[index]));
}

// Fine enough for both the film and the canvas the pictures were made for.
function canvasSize(video: HTMLVideoElement, from: BitmapCanvas) {
  const wanted = Math.max(from.width / video.videoWidth, from.height / video.videoHeight);
  const scale = Math.min(wanted, mostSide / Math.max(video.videoWidth, video.videoHeight));
  return { width: Math.round(video.videoWidth * scale), height: Math.round(video.videoHeight * scale) };
}

// A picture the browser can't read is left out.
function decode(picture: Picture): Promise<ImageBitmap | undefined> {
  return createImageBitmap(new Blob([picture.png], { type: "image/png" })).catch(() => undefined);
}

export interface PictureDrawing {
  remove(): void;
}

export function drawPictures(video: HTMLVideoElement, track: PictureTrack): PictureDrawing {
  const canvas = document.createElement("canvas");
  canvas.className = "player__subtitle-pictures";
  canvas.setAttribute("aria-hidden", "true");
  video.after(canvas);
  let due: readonly Picture[] = [];
  let removed = false;

  const clear = () => {
    canvas.width = 0;
    canvas.height = 0;
  };
  clear();

  // The pictures before stay until these are read, so one cue replaces the next with no clear between.
  const paint = async (pictures: readonly Picture[]) => {
    const bitmaps = await Promise.all(pictures.map(decode));
    const from = track.canvas();
    // Another cue, or none, may be due by now.
    if (!removed && due === pictures && from) {
      const size = canvasSize(video, from);
      // Setting a side empties the canvas.
      canvas.width = size.width;
      canvas.height = size.height;
      const context = canvas.getContext("2d");
      const across = size.width / from.width;
      const down = size.height / from.height;
      pictures.forEach(({ x, y, width, height }, index) => {
        const bitmap = bitmaps[index];
        if (bitmap) context?.drawImage(bitmap, x * across, y * down, width * across, height * down);
      });
    }
    bitmaps.forEach((bitmap) => bitmap?.close());
  };

  // The track hears the time even while nothing may be drawn, so what is due after is ready.
  const dueNow = () => {
    if (!knowsFilmStart(video)) return [];
    const pictures = track.shows(filmTime(video) * 1000);
    if (video.seeking) return [];
    // The small window shows the film alone; the page behind it keeps no picture of its own.
    if (document.pictureInPictureElement) return [];
    return pictures;
  };

  const tick = () => {
    frame = requestAnimationFrame(tick);
    const pictures = dueNow();
    if (samePictures(pictures, due)) return;
    due = pictures;
    if (pictures.length === 0) return clear();
    void paint(pictures);
  };
  let frame = requestAnimationFrame(tick);

  return {
    remove: () => {
      removed = true;
      cancelAnimationFrame(frame);
      track.close();
      canvas.remove();
    },
  };
}
