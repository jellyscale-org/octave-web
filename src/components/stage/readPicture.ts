import { emptyMap, foldStrip, type BrightMap } from "./brightMap.ts";

// Rows read at a time: at most 5,120 by 64 pixels, 1.3 MB, on a 5K screen.
const stripRows = 64;

// Hands the page back between strips: a resolved promise alone would run every strip in one task.
function nextTask(): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

// Reads a decoded picture once, whole, into its brightest-pixel map. The app may start no worker, so the page decodes
// it once at the reading size, then reads and folds it a strip at a time, handing the page back between strips.
// Undefined when its pixels can't be read: a picture from another origin, or one that fails to decode.
export default async function readPicture(image: HTMLImageElement, scale: number): Promise<BrightMap | undefined> {
  const { naturalWidth, naturalHeight } = image;
  if (naturalWidth === 0 || naturalHeight === 0) return undefined;
  const width = Math.max(1, Math.round(naturalWidth * scale));
  const height = Math.max(1, Math.round(naturalHeight * scale));
  const map = emptyMap(width, height, scale);
  const canvas = new OffscreenCanvas(width, stripRows);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return undefined;
  let picture: ImageBitmap | undefined;
  try {
    picture = await createImageBitmap(image, { resizeWidth: width, resizeHeight: height, resizeQuality: "high" });
    for (let firstRow = 0; firstRow < height; firstRow += stripRows) {
      await nextTask();
      const rows = Math.min(stripRows, height - firstRow);
      context.clearRect(0, 0, width, stripRows);
      context.drawImage(picture, 0, firstRow, width, rows, 0, 0, width, rows);
      foldStrip(map, context.getImageData(0, 0, width, rows).data, width, firstRow);
    }
  } catch {
    return undefined;
  } finally {
    picture?.close();
  }
  return map;
}
