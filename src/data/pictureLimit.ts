// The viewer's Picture limit, and what a Play asks for under it.
import type { PlayableHere, Rendition, Version } from "../contract/models.ts";

// Each size is the box a picture fits inside, whatever the film's shape.
const boxes = {
  1080: [1920, 1080],
  720: [1280, 720],
  540: [960, 540],
  360: [640, 360],
  240: [426, 240],
} as const;

export const pictureLimits = [1080, 720, 540, 360, 240] as const;
export type PictureLimit = (typeof pictureLimits)[number];

// The most the server's own re-encode of this size sends: 6 bits per pixel a second, stereo sound at 192 kbit/s,
// and a quarter's headroom. A lower cap would refuse the size it is for.
export function ceilingOf(limit: PictureLimit): number {
  const [width, height] = boxes[limit];
  return (width * height * 6 + 192_000) * 1.25;
}

export function offeredLimits(minimum: number | undefined): PictureLimit[] {
  return pictureLimits.filter((limit) => ceilingOf(limit) >= (minimum ?? 0));
}

// A saved choice under the server's minimum becomes the smallest one offered.
export function effectiveLimit(saved: PictureLimit | null, minimum: number | undefined): PictureLimit | null {
  if (saved === null) return null;
  const offered = offeredLimits(minimum);
  return offered.includes(saved) ? saved : (offered.at(-1) ?? null);
}

interface Size {
  readonly width: number;
  readonly height: number;
}

function fits(size: Size, limit: PictureLimit): boolean {
  const [width, height] = boxes[limit];
  return size.width <= width && size.height <= height;
}

// The smallest of the setting's sizes that holds this picture; none above the largest.
export function sizeHolding(picture: Size): PictureLimit | undefined {
  return pictureLimits.findLast((limit) => fits(picture, limit));
}

// A picture of unknown size counts as within: nothing says it needs converting.
export function isAbove(picture: Size | null, limit: PictureLimit): boolean {
  return picture !== null && !fits(picture, limit);
}

// The re-encode of exactly this size: it fits this box and not the next smaller one.
function renditionFor(renditions: readonly Rendition[], limit: PictureLimit, showsHdr: boolean): string | undefined {
  const smaller = pictureLimits[pictureLimits.indexOf(limit) + 1];
  const ofSize = renditions.filter(({ delivery, picture }) =>
    (delivery === "file" || delivery === "hls")
    && picture.sent === "re-encoded"
    && fits(picture, limit)
    && (smaller === undefined || !fits(picture, smaller)));
  const hdr = showsHdr ? ofSize.find(({ picture }) => picture.shown === "hdr10" || picture.shown === "hlg") : undefined;
  return (hdr ?? ofSize.find(({ picture }) => picture.shown === "sdr"))?.id;
}

export interface PlayFacts {
  readonly limit: PictureLimit | null;
  // The lowest cap the server takes, where it says one.
  readonly minimum?: number;
  // The title's ready versions, best first.
  readonly versions: readonly Version[];
  // What the server says of each version on this device. A version left out is unknown.
  readonly playability: ReadonlyMap<string, PlayableHere>;
  readonly showsHdr: boolean;
  // The version the viewer picked by hand: never replaced.
  readonly picked?: string;
  // The version this Play would name anyway.
  readonly asked?: string;
}

export type PlayPlan =
  | { readonly kind: "send"; readonly maxBitrate?: number; readonly versionId?: string; readonly renditionId?: string }
  | { readonly kind: "cannot-meet" };

// HDR where the display shows it, then the larger picture, then the server's order.
function bestFirst(showsHdr: boolean) {
  const hdr = (version: Version) => Number(showsHdr && version.picture !== null && version.picture.hdr !== "sdr");
  const pixels = (version: Version) => (version.picture === null ? 0 : version.picture.width * version.picture.height);
  return (first: Version, second: Version) => hdr(second) - hdr(first) || pixels(second) - pixels(first);
}

// Whether the server sends this version as it is, converting nothing.
function needsNoConverting({ id }: Version, playability: PlayFacts["playability"]): boolean {
  return playability.get(id)?.renditions?.some((rendition) => rendition.picture.sent === "as-it-is") === true;
}

// 720p or more. A picture of unknown size counts as the limit's.
function isHd(picture: Size | null, limit: PictureLimit): boolean {
  return picture === null ? limit >= 720 : picture.width >= 1280 || picture.height >= 720;
}

// The versions within the limit: HD ones needing no converting, then the other HD ones, then the smaller ones.
function preferred(versions: readonly Version[], limit: PictureLimit, { showsHdr, playability }: PlayFacts): Version[] {
  const rank = (version: Version) =>
    2 * Number(isHd(version.picture, limit)) + Number(needsNoConverting(version, playability));
  return versions.filter((version) => !isAbove(version.picture, limit))
    .sort(bestFirst(showsHdr))
    .sort((first, second) => rank(second) - rank(first));
}

export function planPlay(facts: PlayFacts): PlayPlan {
  const { limit: saved, minimum, versions, playability, showsHdr, picked, asked } = facts;
  const limit = effectiveLimit(saved, minimum);
  const named = picked ?? asked;
  if (limit === null) return { kind: "send", versionId: named };
  const maxBitrate = ceilingOf(limit);
  const playable = versions.filter((version) => playability.get(version.id)?.playable !== false);
  const candidates = picked === undefined ? playable : versions.filter((version) => version.id === picked);
  if (candidates.length === 0) return { kind: "send", maxBitrate, versionId: named };
  const [best] = preferred(candidates, limit, facts);
  // With one version there is nothing to choose, so the Play names no more than it would.
  const sendBest = (): PlayPlan => ({ kind: "send", maxBitrate, versionId: versions.length > 1 ? best?.id : named });
  if (best && (limit < 720 || isHd(best.picture, limit))) return sendBest();
  // A version below HD waits for any HD picture the server can convert to.
  const sizes = best ? pictureLimits.filter((size) => size <= limit && size >= 720) : [limit];
  const askedFirst = [...candidates].sort((first, second) => Number(second.id === asked) - Number(first.id === asked));
  for (const size of sizes) {
    for (const version of askedFirst) {
      const renditionId = renditionFor(playability.get(version.id)?.renditions ?? [], size, showsHdr);
      if (renditionId !== undefined) return { kind: "send", maxBitrate, versionId: version.id, renditionId };
    }
  }
  return best ? sendBest() : { kind: "cannot-meet" };
}

export interface PictureAsk {
  readonly versionId?: string;
  readonly renditionId?: string;
}

function playableVersions({ versions, playability, picked }: PlayFacts): Version[] {
  if (picked !== undefined) return versions.filter((version) => version.id === picked);
  return versions.filter((version) => playability.get(version.id)?.playable !== false);
}

// Every picture of this size: the versions that are that size, those needing no converting first, then an SDR re-encode
// of each other version. A picture of unknown size counts as the limit's.
function picturesOf(candidates: readonly Version[], size: PictureLimit, limit: PictureLimit, facts: PlayFacts): PictureAsk[] {
  // A picture below HD that only the 720p box holds, as a PAL one does, is asked among the smaller ones.
  const sizeOf = (picture: Size) => (sizeHolding(picture) === 720 && !isHd(picture, limit) ? 540 : sizeHolding(picture));
  const ofSize = ({ picture }: Version) => (picture === null ? size === limit : !isAbove(picture, limit) && sizeOf(picture) === size);
  const natives = candidates.filter(ofSize)
    .sort(bestFirst(facts.showsHdr))
    .sort((first, second) => Number(needsNoConverting(second, facts.playability)) - Number(needsNoConverting(first, facts.playability)));
  const reencodes = candidates
    .filter((version) => !(ofSize(version) && version.picture?.hdr === "sdr"))
    .flatMap((version) => {
      const renditionId = renditionFor(facts.playability.get(version.id)?.renditions ?? [], size, false);
      return renditionId === undefined ? [] : [{ versionId: version.id, renditionId }];
    });
  return [...natives.map((version) => ({ versionId: version.id })), ...reencodes];
}

// What to ask for under the limit, in order, where the server can't make the picture before it: the plan's own, then
// each size from the limit down. Each picture once.
export function askOrder(facts: PlayFacts): PictureAsk[] {
  const limit = effectiveLimit(facts.limit, facts.minimum);
  const plan = planPlay(facts);
  const first = plan.kind === "send" ? [{ versionId: plan.versionId, renditionId: plan.renditionId }] : [];
  if (limit === null) return first;
  const candidates = playableVersions(facts);
  const sizes = pictureLimits.slice(pictureLimits.indexOf(limit));
  const unconvertedHd = preferred(candidates, limit, facts)
    .filter((version) => isHd(version.picture, limit) && needsNoConverting(version, facts.playability))
    .map((version) => ({ versionId: version.id }));
  const all: PictureAsk[] = [...first, ...unconvertedHd, ...sizes.flatMap((size) => picturesOf(candidates, size, limit, facts))];
  // A film with one version may be asked without naming it.
  const only = facts.versions.length === 1 ? facts.versions[0]?.id : undefined;
  const key = ({ versionId, renditionId }: PictureAsk) => `${versionId ?? only ?? ""}/${renditionId ?? ""}`;
  return all.filter((ask, index) => all.findIndex((other) => key(other) === key(ask)) === index);
}

// What to say once no picture within the limit can be made. A film that plays unconverted without the limit is held
// back by the limit alone.
export function refusalAfterAll(facts: PlayFacts, reasons: readonly string[]): "data-cap-not-met" | "machines-busy" | "machines-too-slow" {
  const unconverted = playableVersions(facts).some((version) =>
    facts.playability.get(version.id)?.renditions?.some((rendition) => rendition.picture.sent === "as-it-is"));
  if (unconverted) return "data-cap-not-met";
  return reasons.includes("machines-busy") ? "machines-busy" : "machines-too-slow";
}
