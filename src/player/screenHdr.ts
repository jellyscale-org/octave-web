import type { How } from "../contract/answers.ts";
import type { VideoCapability } from "../contract/models.ts";
import { asItIs } from "./howItPlays.ts";

// Whether the screen is why a film's HDR isn't shown: this browser would have been sent it had the screen shown HDR.

// Reasons for a converted picture that HDR on the screen takes away, or that leave the picture alone. Any other,
// one this release doesn't know included, might convert the picture with HDR on too.
const noBarToHdr: ReadonlySet<string> = new Set([
  "picture-not-played", "range-not-played", "standard-range", "fewer-lines",
  "sound-not-played", "sound-did-not-start", "stream-cannot-carry-sound", "fewer-channels",
  "container-not-played", "player-misreads-file",
]);

// The range a screen must show for the film's HDR. Dolby Vision, whose profiles the web never states, shows only as
// its HDR10 or HLG base, named by the digit after the profile's point; with another base or none, HDR changes nothing.
const baseRanges: Readonly<Record<string, string>> = { "1": "hdr10", "4": "hlg", "6": "hdr10" };
const ownRanges: Readonly<Record<string, string>> = { hdr10: "hdr10", "hdr10-plus": "hdr10", hlg: "hlg" };

function rangeNeeded({ hdr, sourceProfile }: How["picture"]): string | undefined {
  if (sourceProfile === undefined) return ownRanges[hdr];
  return baseRanges[sourceProfile.split(".")[1] ?? ""];
}

function onlyTheRange({ picture, why }: How): boolean {
  if (asItIs(picture.sent)) return !why.includes("range-not-played");
  return why.includes("range-not-played") && why.every((code) => noBarToHdr.has(code));
}

export function screenHeldHdr(how: How, stated: readonly VideoCapability[], ifHdr: readonly VideoCapability[], pageShowsHdr: boolean): boolean {
  const { picture } = how;
  const needed = rangeNeeded(picture);
  if (!pageShowsHdr || picture.shown !== "sdr" || needed === undefined || !onlyTheRange(how)) return false;
  // A statement naming any HDR was made while the screen showed it.
  if (stated.some((entry) => entry.ranges.some((range) => range !== "sdr"))) return false;
  const codec = picture.filmCodec ?? picture.codec;
  const width = picture.filmWidth ?? picture.width;
  const height = picture.filmHeight ?? picture.height;
  return ifHdr.some((entry) => entry.codec === codec && entry.ranges.includes(needed) && entry.maxWidth >= width && entry.maxHeight >= height);
}
