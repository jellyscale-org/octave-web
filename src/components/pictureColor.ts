import { ambientBin, decodeHeight, decodeWidth, type HueBin } from "../data/ambientHue.ts";
import { pictureAnswerTime } from "../data/failedPictures.ts";
import { keepColor, keptColor } from "../data/keptColors.ts";
import { heldWidth, noteSizedFailed, sizedAddress, widthFor } from "../data/pictureSize.ts";
import { fetchPosterBlob } from "../signIn/client.ts";

// One small canvas for every decode; 24 by 36 pixels is about 3.4 KB.
let canvas: HTMLCanvasElement | null = null;

// Screens waiting for a picture's color, by its link.
const waiting = new Map<string, Set<(bin: HueBin) => void>>();

function smallDecode(image: CanvasImageSource): HueBin | undefined {
  canvas ??= Object.assign(document.createElement("canvas"), { width: decodeWidth, height: decodeHeight });
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return undefined;
  context.clearRect(0, 0, decodeWidth, decodeHeight);
  context.drawImage(image, 0, 0, decodeWidth, decodeHeight);
  try {
    return ambientBin(context.getImageData(0, 0, decodeWidth, decodeHeight).data);
  } catch {
    // A picture from another origin can't be read; its title stays neutral until one can.
    return undefined;
  }
}

// Once a poster has loaded anywhere, its color is worked out and kept, so a title's page usually knows it on opening.
export function notePosterColor(link: string, image: CanvasImageSource): void {
  const server = window.location.origin;
  if (keptColor(server, link) !== undefined) return;
  const bin = smallDecode(image);
  if (bin === undefined) return;
  keepColor(server, link, bin);
  waiting.get(link)?.forEach((arrive) => arrive(bin));
}

// Calls back once with the picture's color, when it is worked out.
export function awaitColor(link: string, arrive: (bin: HueBin) => void): () => void {
  const kept = keptColor(window.location.origin, link);
  if (kept !== undefined) {
    arrive(kept);
    return () => undefined;
  }
  const listeners = waiting.get(link) ?? new Set();
  listeners.add(arrive);
  waiting.set(link, listeners);
  return () => {
    listeners.delete(arrive);
    if (listeners.size === 0) waiting.delete(link);
  };
}

// The smallest copy is enough for a color, or the one already loaded, and the original where that fails.
async function colorBlob(link: string, signal: AbortSignal): Promise<Blob | undefined> {
  const address = sizedAddress(link, heldWidth(link) ?? widthFor(0));
  const blob = await fetchPosterBlob(address, signal);
  if (blob || !noteSizedFailed(link, address)) return blob;
  return fetchPosterBlob(link, signal);
}

// Loads a picture the screen doesn't draw itself, for its color, and says whether it came; the browser's cache usually
// has it already. It is asked for once, so a color the title took from its name instead doesn't change again.
export async function loadColor(link: string): Promise<boolean> {
  const wait = new AbortController();
  const timer = window.setTimeout(() => wait.abort(), pictureAnswerTime);
  try {
    // The bytes are decoded from the fetched blob itself, never through an image element the policy would
    // refuse or the account would ride along on.
    const blob = await colorBlob(link, wait.signal);
    if (!blob) return false;
    const image = await createImageBitmap(blob);
    notePosterColor(link, image);
    image.close();
    return true;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}
