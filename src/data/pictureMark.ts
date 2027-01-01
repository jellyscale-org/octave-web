import type { PictureFormat } from "../contract/models.ts";
import { words } from "../words.ts";

const rangeWords: Record<string, () => string | null> = {
  sdr: () => null,
  hdr10: words["picture.hdr"],
  "hdr10-plus": words["picture.hdr"],
  hlg: words["picture.hdr"],
  "dolby-vision": words["picture.dolbyVision"],
};
const sizes = new Set(["4k", "1080p", "720p", "sd"]);

// The mark for the best pair the server says plays here. A word this release does not know gets none: no mark beats a wrong one.
export function pictureMark(formats: readonly PictureFormat[]): string | null {
  const best = formats[0];
  if (!best || !sizes.has(best.size) || !Object.hasOwn(rangeWords, best.hdr)) return null;
  const size = best.size === "4k" ? words["picture.size4k"]() : null;
  const range = rangeWords[best.hdr]?.() ?? null;
  if (size && range) return words["picture.withHdr"]({ size, hdr: range });
  return size ?? range;
}
