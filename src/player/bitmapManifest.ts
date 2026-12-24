import { array, bool, field, object, wholeNumber } from "../contract/answers.ts";
import type { BitmapCanvas, BitmapCue, BitmapCueManifest, BitmapObject } from "../contract/models.ts";

// The list of a picture subtitle's cues, and when each shows. It comes from a server, so every size is bounded here,
// before anything is decoded or drawn.

const largestSide = 4096;
const largestPictureBytes = 4 * 1024 * 1024;
const mostCues = 50_000;
const mostPicturesAtOnce = 64;
const mostWindows = 10_000;

// How far into a window a cue not yet listed is taken to run from the window before it.
const unlistedReachMs = 10_000;
// How long before a window ends the next one's pictures are asked for.
const aheadMs = 30_000;

function bounded(value: unknown, name: string, least: number, most: number): number {
  const number = wholeNumber(value, name);
  if (number < least || number > most) throw new Error(`${name} is out of range`);
  return number;
}

const time = (value: unknown, name: string) => bounded(value, name, 0, Number.MAX_SAFE_INTEGER);

function list<Item>(value: unknown, name: string, most: number, read: (item: unknown) => Item): Item[] {
  const items = array(value, name);
  if (items.length > most) throw new Error(`${name} is too long`);
  return items.map(read);
}

function canvasOf(value: unknown): BitmapCanvas {
  const entry = object(value, "canvas");
  return {
    width: bounded(field(entry, "width"), "canvas.width", 1, largestSide),
    height: bounded(field(entry, "height"), "canvas.height", 1, largestSide),
  };
}

function pictureOf(value: unknown): BitmapObject {
  const entry = object(value, "a picture");
  return {
    x: bounded(field(entry, "x"), "x", 0, largestSide),
    y: bounded(field(entry, "y"), "y", 0, largestSide),
    width: bounded(field(entry, "width"), "width", 1, largestSide),
    height: bounded(field(entry, "height"), "height", 1, largestSide),
    off: time(field(entry, "off"), "off"),
    len: bounded(field(entry, "len"), "len", 1, largestPictureBytes),
  };
}

function cueOf(value: unknown): BitmapCue {
  const entry = object(value, "a cue");
  return {
    startMs: time(field(entry, "startMs"), "startMs"),
    endMs: time(field(entry, "endMs"), "endMs"),
    window: bounded(field(entry, "window"), "window", 0, mostWindows),
    forced: bool(field(entry, "forced"), "forced"),
    objects: list(field(entry, "objects"), "objects", mostPicturesAtOnce, pictureOf),
  };
}

export function readManifest(body: unknown): BitmapCueManifest {
  const entry = object(body, "the list of cues");
  return {
    canvas: canvasOf(field(entry, "canvas")),
    windowMs: bounded(field(entry, "windowMs"), "windowMs", 1, Number.MAX_SAFE_INTEGER),
    windowCount: bounded(field(entry, "windowCount"), "windowCount", 0, mostWindows),
    complete: bool(field(entry, "complete"), "complete"),
    readyWindows: list(field(entry, "readyWindows"), "readyWindows", mostWindows, (item) => time(item, "a window")),
    forced: bool(field(entry, "forced"), "forced"),
    cues: list(field(entry, "cues"), "cues", mostCues, cueOf),
  };
}

// The cues drawn at a time, in the order listed: a later one goes over an earlier one.
export function cuesAt(manifest: BitmapCueManifest, cueMs: number): BitmapCue[] {
  return manifest.cues.filter((cue) => cue.startMs <= cueMs && cueMs < cue.endMs && cue.objects.length > 0);
}

// Whether a cue that started in the window before may still show.
function reachesFromBefore(manifest: BitmapCueManifest, window: number, cueMs: number): boolean {
  const before = window - 1;
  if (before < 0) return false;
  if (!manifest.readyWindows.includes(before)) return cueMs - window * manifest.windowMs < unlistedReachMs;
  return manifest.cues.some((cue) => cue.window === before && cue.endMs > cueMs);
}

// The windows whose pictures are wanted at a time, the one playing first.
export function wantedWindows(manifest: BitmapCueManifest, cueMs: number): number[] {
  const window = Math.floor(cueMs / manifest.windowMs);
  if (window >= manifest.windowCount) return [];
  const wanted = [window];
  if (reachesFromBefore(manifest, window, cueMs)) wanted.push(window - 1);
  const nearsEnd = cueMs >= (window + 1) * manifest.windowMs - aheadMs;
  if (nearsEnd && window + 1 < manifest.windowCount) wanted.push(window + 1);
  return wanted;
}
