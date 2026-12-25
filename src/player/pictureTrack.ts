import type { BitmapCanvas, BitmapCueManifest, BitmapObject } from "../contract/models.ts";
import { cuesAt, wantedWindows } from "./bitmapManifest.ts";
import type { MediaScope } from "./linkGuard.ts";
import { fetchManifest, fetchPack, PicturesFailed, type Patience } from "./pictureFetch.ts";

// One picture subtitle as it plays. It is told the time, frame by frame, and holds the pictures near it: it asks for
// what is wanted, drops what a jump no longer needs, and says when its pictures are late and when the track has failed.

export interface PictureLimits {
  // How long no answer, or a failure that may pass, is borne.
  readonly quietMs: number;
  // How long a server still reading is borne with no window newly listed.
  readonly readingMs: number;
  readonly loadingAfterMs: number;
  readonly slowAfterMs: number;
}

const usualLimits: PictureLimits = { quietMs: 10_000, readingMs: 60_000, loadingAfterMs: 2_000, slowAfterMs: 10_000 };
// The length of a window before the list says it.
const usualWindowMs = 300_000;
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

// How long the pictures for the time showing have been on their way.
export type Lateness = "loading" | "slow";

export interface PictureListener {
  failed(why: "unavailable" | "failed"): void;
  late(how: Lateness | undefined): void;
}

export function openPictureTrack(scope: MediaScope, link: string, listener: PictureListener, limits = usualLimits): PictureTrack {
  let manifest: BitmapCueManifest | undefined;
  const packs = new Map<number, Uint8Array<ArrayBuffer>>();
  const loading = new Map<number, AbortController>();
  // Windows given up on, for as long as they are wanted.
  const missed = new Set<number>();
  let missedInARow = 0;
  let hadPictures = false;
  // When the wait last got something: a window newly listed, or a window's pictures.
  let newsAt = 0;
  let lookedAt = 0;
  let looking: Promise<void> | undefined;
  let lateSince: number | undefined;
  let told: Lateness | undefined;
  const closed = new AbortController();
  let over = false;

  function close() {
    over = true;
    closed.abort();
    loading.forEach((cancel) => cancel.abort());
    loading.clear();
    packs.clear();
  }

  function fail(why: "unavailable" | "failed") {
    close();
    listener.failed(why);
  }

  function learn(next: BitmapCueManifest) {
    const listed = manifest?.readyWindows.length ?? -1;
    if (next.readyWindows.length < listed) return;
    if (next.readyWindows.length > listed) newsAt = Date.now();
    // What was refused before there was a list is asked for again now there is one.
    if (!manifest) missed.clear();
    manifest = next;
  }

  // A window newly listed shows only in the list, so it is read again, no more often than the server says.
  function lookForNews(pauseMs: number): Promise<void> {
    if (looking) return looking;
    if (!manifest || manifest.complete || Date.now() - lookedAt < pauseMs) return Promise.resolve();
    lookedAt = Date.now();
    const once: Patience = { signal: closed.signal, quietMs: limits.quietMs, stillReading: () => 0 };
    looking = fetchManifest(scope, link, once)
      .then(learn, () => undefined)
      .finally(() => (looking = undefined));
    return looking;
  }

  async function stillReading(pauseMs: number): Promise<number> {
    const look = lookForNews(pauseMs);
    // Waited for only when about to give up, so a server that stops answering still ends the wait in time.
    if (Date.now() + pauseMs >= newsAt + limits.readingMs) await look;
    return newsAt + limits.readingMs;
  }

  async function load(window: number, cancel: AbortSignal): Promise<void> {
    const patience: Patience = { signal: cancel, quietMs: limits.quietMs, stillReading };
    if (window === list) return learn(await fetchManifest(scope, link, patience));
    const pack = await fetchPack(scope, link, window, patience);
    // A partial list gains a window's cues once its pictures have been served.
    if (!manifest?.readyWindows.includes(window)) learn(await fetchManifest(scope, link, patience));
    if (cancel.aborted) return;
    packs.set(window, pack);
    newsAt = Date.now();
    hadPictures = true;
    missedInARow = 0;
  }

  // One window lost is not a failure where the next may still work.
  function lose(window: number) {
    missed.add(window);
    // Before there is a list, it is the list that says whether the track works, and which windows there are.
    if (!manifest || window >= manifest.windowCount) return;
    missedInARow += 1;
    if (!hadPictures || missedInARow > 1) fail("failed");
  }

  function start(window: number) {
    const cancel = new AbortController();
    if (loading.size === 0) newsAt = Date.now();
    loading.set(window, cancel);
    load(window, cancel.signal).then(
      () => {
        if (!cancel.signal.aborted) loading.delete(window);
      },
      (error: unknown) => {
        if (cancel.signal.aborted) return;
        loading.delete(window);
        const why = error instanceof PicturesFailed ? error.why : "failed";
        if (why === "unavailable") return fail("unavailable");
        if (why === "stalled" || window === list) return fail("failed");
        lose(window);
      },
    );
  }

  // Asks for what is wanted and isn't held or on its way, and drops the rest of what is on its way.
  function askFor(wanted: number[]) {
    loading.forEach((cancel, window) => {
      if (wanted.includes(window)) return;
      cancel.abort();
      loading.delete(window);
    });
    wanted.filter((window) => !packs.has(window) && !loading.has(window) && !missed.has(window)).forEach(start);
  }

  function keep(cueMs: number, known: BitmapCueManifest) {
    const wanted = wantedWindows(known, cueMs);
    const playing = wanted[0];
    const next = (playing ?? 0) + 1;
    const lostPlaying = playing !== undefined && missed.has(playing);
    // A lost window with none after it has nothing left to try, once the window before has nothing left to show.
    if (lostPlaying && next >= known.windowCount && wanted.length === 1) return fail("failed");
    if (lostPlaying && next < known.windowCount && !wanted.includes(next)) wanted.push(next);
    missed.forEach((window) => {
      if (!wanted.includes(window)) missed.delete(window);
    });
    for (const window of packs.keys()) {
      if (packs.size <= packsKept) break;
      if (!wanted.includes(window)) packs.delete(window);
    }
    askFor(wanted);
  }

  // Whether pictures the time calls for have yet to come. A part read, with no line now, awaits nothing.
  function awaited(cueMs: number): boolean {
    if (!manifest) return true;
    const window = Math.floor(cueMs / manifest.windowMs);
    if (window >= manifest.windowCount || missed.has(window)) return false;
    if (!manifest.readyWindows.includes(window)) return true;
    return cuesAt(manifest, cueMs).some((cue) => !packs.has(cue.window) && !missed.has(cue.window));
  }

  function latenessAfter(ms: number): Lateness | undefined {
    if (ms >= limits.slowAfterMs) return "slow";
    if (ms >= limits.loadingAfterMs) return "loading";
    return undefined;
  }

  function tellLateness(cueMs: number) {
    lateSince = awaited(cueMs) ? (lateSince ?? Date.now()) : undefined;
    const how = lateSince === undefined ? undefined : latenessAfter(Date.now() - lateSince);
    if (how === told) return;
    told = how;
    listener.late(how);
  }

  function shows(cueMs: number): Picture[] {
    if (over) return [];
    // Asking for the viewer's window before there is a list makes the server read it next.
    if (!manifest) askFor([list, Math.max(0, Math.floor(cueMs / usualWindowMs))]);
    if (manifest) keep(cueMs, manifest);
    if (over) return [];
    tellLateness(cueMs);
    if (!manifest) return [];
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
