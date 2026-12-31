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

export function planPlay({ limit: saved, minimum, versions, playability, showsHdr, picked, asked }: PlayFacts): PlayPlan {
  const limit = effectiveLimit(saved, minimum);
  const named = picked ?? asked;
  if (limit === null) return { kind: "send", versionId: named };
  const maxBitrate = ceilingOf(limit);
  const playable = versions.filter((version) => playability.get(version.id)?.playable !== false);
  const candidates = picked === undefined ? playable : versions.filter((version) => version.id === picked);
  if (candidates.length === 0) return { kind: "send", maxBitrate, versionId: named };
  const within = candidates.filter((version) => !isAbove(version.picture, limit)).sort(bestFirst(showsHdr));
  if (within[0]) {
    // With one version there is nothing to choose, so the Play names no more than it would.
    const versionId = versions.length > 1 ? within[0].id : named;
    return { kind: "send", maxBitrate, versionId };
  }
  const askedFirst = [...candidates].sort((first, second) => Number(second.id === asked) - Number(first.id === asked));
  for (const version of askedFirst) {
    const renditionId = renditionFor(playability.get(version.id)?.renditions ?? [], limit, showsHdr);
    if (renditionId !== undefined) return { kind: "send", maxBitrate, versionId: version.id, renditionId };
  }
  return { kind: "cannot-meet" };
}

export interface PictureAsk {
  readonly versionId?: string;
  readonly renditionId?: string;
}

function playableVersions({ versions, playability, picked }: PlayFacts): Version[] {
  if (picked !== undefined) return versions.filter((version) => version.id === picked);
  return versions.filter((version) => playability.get(version.id)?.playable !== false);
}

// The first of these sizes in SDR: a version that is that size as it is, else a re-encode of one.
function sdrPicture(candidates: readonly Version[], size: PictureLimit, facts: PlayFacts, first: PictureAsk | undefined): PictureAsk | undefined {
  for (const version of candidates) {
    const { picture } = version;
    if (picture?.hdr === "sdr" && sizeHolding(picture) === size && version.id !== first?.versionId) return { versionId: version.id };
    const renditionId = renditionFor(facts.playability.get(version.id)?.renditions ?? [], size, false);
    if (renditionId !== undefined) return { versionId: version.id, renditionId };
  }
  return undefined;
}

// What to ask for under the limit, in order, where the server can't make the picture before it: the plan's own, the
// same size in SDR where that was HDR, then each smaller SDR size.
export function askOrder(facts: PlayFacts): PictureAsk[] {
  const limit = effectiveLimit(facts.limit, facts.minimum);
  const plan = planPlay(facts);
  const first = plan.kind === "send" ? { versionId: plan.versionId, renditionId: plan.renditionId } : undefined;
  if (limit === null) return first ? [first] : [];
  const candidates = playableVersions(facts);
  const version = candidates.find(({ id }) => id === first?.versionId) ?? candidates[0];
  let from: number = pictureLimits.indexOf(limit);
  if (first) {
    const rendition = facts.playability.get(version?.id ?? "")?.renditions?.find(({ id }) => id === first.renditionId);
    const hdr = rendition ? rendition.picture.shown !== "sdr" : facts.showsHdr && version?.picture?.hdr !== "sdr";
    const size = rendition || !version?.picture ? limit : (sizeHolding(version.picture) ?? limit);
    from = pictureLimits.indexOf(size) + (hdr ? 0 : 1);
  }
  const smaller = pictureLimits.slice(from).flatMap((size) => sdrPicture(candidates, size, facts, first) ?? []);
  return first ? [first, ...smaller] : smaller;
}

// What to say once no picture within the limit can be made. A film that plays unconverted without the limit is held
// back by the limit alone.
export function refusalAfterAll(facts: PlayFacts, reasons: readonly string[]): "data-cap-not-met" | "machines-busy" | "machines-too-slow" {
  const unconverted = playableVersions(facts).some((version) =>
    facts.playability.get(version.id)?.renditions?.some((rendition) => rendition.picture.sent === "as-it-is"));
  if (unconverted) return "data-cap-not-met";
  return reasons.includes("machines-busy") ? "machines-busy" : "machines-too-slow";
}
