import type { BitmapCanvas, BitmapCueManifest, BitmapObject } from "../contract/models.ts";
import { cuesAt, wantedWindows } from "./bitmapManifest.ts";
import type { MediaScope } from "./linkGuard.ts";
import { fetchManifest, fetchPack, PicturesFailed } from "./pictureFetch.ts";

// One picture subtitle as it plays. It is told the time, frame by frame, and holds the pictures near it: it asks for
// what is wanted, drops what a jump no longer needs, and says when the track has failed.

const waitForPicturesMs = 10_000;
const packsKept = 3;
// The list of cues among what is being loaded, which is otherwise windows.
const list = -1;

export interface Picture {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly png: Uint8Array<ArrayBuffer>;
}

// Whether the bytes open as a PNG of the listed size: a header claiming another would be decoded at that size.
function isPictureOfItsSize(png: Uint8Array, object: BitmapObject): boolean {
  if (png.length < 24) return false;
  const header = new DataView(png.buffer, png.byteOffset, 24);
  if (header.getUint32(0) !== 0x89504e47 || header.getUint32(12) !== 0x49484452) return false;
  return header.getUint32(16) === object.width && header.getUint32(20) === object.height;
}

export interface PictureTrack {
  // The pictures showing at a time on the cue clock that have arrived, the first underneath.
  shows(cueMs: number): Picture[];
  // What x, y, width and height are measured on, once known.
  canvas(): BitmapCanvas | undefined;
  close(): void;
}

export function openPictureTrack(scope: MediaScope, link: string, failed: (why: PicturesFailed["why"]) => void, waitMs = waitForPicturesMs): PictureTrack {
  let manifest: BitmapCueManifest | undefined;
  const packs = new Map<number, Uint8Array<ArrayBuffer>>();
  const loading = new Map<number, AbortController>();
  // Windows given up on, for as long as they are wanted.
  const missed = new Set<number>();
  let missedInARow = 0;
  let hadPictures = false;
  let firstWait: AbortSignal | undefined;
  let over = false;

  function close() {
    over = true;
    loading.forEach((cancel) => cancel.abort());
    loading.clear();
    packs.clear();
  }

  function fail(why: PicturesFailed["why"]) {
    close();
    failed(why);
  }

  // The list and the first pictures share one wait; each window after them has its own.
  function wait(): AbortSignal {
    if (hadPictures) return AbortSignal.timeout(waitMs);
    firstWait ??= AbortSignal.timeout(waitMs);
    return firstWait;
  }

  async function load(window: number, cancel: AbortSignal): Promise<void> {
    const signal = AbortSignal.any([cancel, wait()]);
    if (window === list) {
      manifest = await fetchManifest(scope, link, signal);
      return;
    }
    const pack = await fetchPack(scope, link, window, signal);
    // A partial list gains a window's cues once its pictures have been served.
    if (!manifest?.readyWindows.includes(window)) {
      const next = await fetchManifest(scope, link, signal);
      if (next.readyWindows.length >= (manifest?.readyWindows.length ?? 0)) manifest = next;
    }
    if (cancel.aborted) return;
    packs.set(window, pack);
    hadPictures = true;
    missedInARow = 0;
  }

  // One window lost is not a failure where the next may still work.
  function lose(window: number) {
    missed.add(window);
    missedInARow += 1;
    if (!hadPictures || missedInARow > 1) fail("failed");
  }

  function start(window: number) {
    const cancel = new AbortController();
    loading.set(window, cancel);
    load(window, cancel.signal).then(
      () => {
        if (!cancel.signal.aborted) loading.delete(window);
      },
      (error: unknown) => {
        if (cancel.signal.aborted) return;
        loading.delete(window);
        if (error instanceof PicturesFailed && error.why === "unavailable") return fail("unavailable");
        if (window === list) return fail("failed");
        lose(window);
      },
    );
  }

  function keep(cueMs: number, known: BitmapCueManifest) {
    const wanted = wantedWindows(known, cueMs);
    const playing = wanted[0];
    const next = (playing ?? 0) + 1;
    const lostPlaying = playing !== undefined && missed.has(playing);
    // A lost window with none after it has nothing left to try, once the window before has nothing left to show.
    if (lostPlaying && next >= known.windowCount && wanted.length === 1) return fail("failed");
    if (lostPlaying && next < known.windowCount && !wanted.includes(next)) wanted.push(next);
    loading.forEach((cancel, window) => {
      if (wanted.includes(window)) return;
      cancel.abort();
      loading.delete(window);
    });
    missed.forEach((window) => {
      if (!wanted.includes(window)) missed.delete(window);
    });
    for (const window of packs.keys()) {
      if (packs.size <= packsKept) break;
      if (!wanted.includes(window)) packs.delete(window);
    }
    wanted.filter((window) => !packs.has(window) && !loading.has(window) && !missed.has(window)).forEach(start);
  }

  function shows(cueMs: number): Picture[] {
    if (over) return [];
    if (!manifest) {
      if (!loading.has(list)) start(list);
      return [];
    }
    keep(cueMs, manifest);
    return cuesAt(manifest, cueMs).flatMap((cue) => {
      const pack = packs.get(cue.window);
      if (!pack) return [];
      return cue.objects
        .map((object) => ({ object, png: pack.subarray(object.off, object.off + object.len) }))
        .filter(({ object, png }) => png.length === object.len && isPictureOfItsSize(png, object))
        .map(({ object: { x, y, width, height }, png }) => ({ x, y, width, height, png }));
    });
  }

  return { shows, canvas: () => manifest?.canvas, close };
}
