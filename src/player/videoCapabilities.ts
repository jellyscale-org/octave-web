import type { VideoCapability } from "../contract/models.ts";
import type { Decodes } from "./deviceStatement.ts";

// The pictures this browser's own <video> shows, as jellyscale's device statement says them. The server shows a film
// whenever any entry of its codec covers the film's profile, level, size, frame rate and range, so each entry here is
// one corner the browser was asked about and answered. A harder corner it refused costs the easier ones nothing.

interface Level {
  // ffprobe's level number.
  readonly level: number;
  // The codec string that names the level.
  readonly codecs: string;
}

interface VideoProbe {
  readonly codec: string;
  readonly profile: string;
  // Highest first.
  readonly levels: readonly Level[];
  // Whether HDR is worth asking about: only pictures of 10 bits carry it.
  readonly tenBit: boolean;
  // What follows the codec string in the HDR question, where the short one names standard color: BT.2020 primaries (9),
  // the transfer, the BT.2020 matrix (9) and studio range, after 4:2:0.
  readonly colorAt?: (transfer: number) => string;
}

function levelsOf(numbers: readonly number[], codecsAt: (level: number) => string): readonly Level[] {
  return numbers.map((level) => ({ level, codecs: codecsAt(level) }));
}

const hex = (level: number) => level.toString(16).toUpperCase().padStart(2, "0");
const two = (level: number) => String(level).padStart(2, "0");
const mp4 = (codecs: string) => `video/mp4; codecs="${codecs}"`;

// H.264 5.2 and 5.1 carry 4K at 60 and 30 frames a second, 4.2 and 4.1 carry 1080p at 60 and 30.
const h264Levels = [52, 51, 42, 41];
// HEVC (Main tier) 5.1 and 5.0 carry 4K at 60 and 30, 4.1 carries 1080p at 60.
const hevcLevels = [153, 150, 123];
const vp9Levels = [51, 50, 41];
// AV1's level number is its sequence level index: 13 is 5.1, 12 is 5.0 and 9 is 4.1.
const av1Levels = [13, 12, 9];

const videoProbes: readonly VideoProbe[] = [
  { codec: "h264", profile: "constrained-baseline", levels: levelsOf(h264Levels, (level) => `avc1.42E0${hex(level)}`), tenBit: false },
  { codec: "h264", profile: "main", levels: levelsOf(h264Levels, (level) => `avc1.4D00${hex(level)}`), tenBit: false },
  { codec: "h264", profile: "high", levels: levelsOf(h264Levels, (level) => `avc1.6400${hex(level)}`), tenBit: false },
  { codec: "hevc", profile: "main", levels: levelsOf(hevcLevels, (level) => `hvc1.1.6.L${level}.B0`), tenBit: false },
  { codec: "hevc", profile: "main-10", levels: levelsOf(hevcLevels, (level) => `hvc1.2.4.L${level}.B0`), tenBit: true },
  { codec: "vp9", profile: "profile-0", levels: levelsOf(vp9Levels, (level) => `vp09.00.${level}.08`), tenBit: false },
  { codec: "vp9", profile: "profile-2", levels: levelsOf(vp9Levels, (level) => `vp09.02.${level}.10`), tenBit: true, colorAt: (transfer) => `.01.09.${transfer}.09.00` },
  // AV1's Main profile carries 8 and 10 bits under one name, so only the 10-bit picture is asked about.
  { codec: "av1", profile: "main", levels: levelsOf(av1Levels, (level) => `av01.0.${two(level)}M.10`), tenBit: true, colorAt: (transfer) => `.0.110.09.${transfer}.09.0` },
];

// Every type a stream carries a picture of the codec in, each at its highest level.
export function pictureStreamTypes(codec: string): readonly string[] {
  return videoProbes.filter((probe) => probe.codec === codec).flatMap((probe) => probe.levels.slice(0, 1).map((top) => mp4(top.codecs)));
}

// Largest first, as are the frame rates, which are the common ones of film and broadcast.
const sizes = [
  { width: 3840, height: 2160, bitrate: 40_000_000 },
  { width: 1920, height: 1080, bitrate: 20_000_000 },
  { width: 1280, height: 720, bitrate: 8_000_000 },
];
const frameRates = [60, 50, 30, 25, 24];

interface Corner {
  readonly level: Level;
  readonly size: (typeof sizes)[number];
  readonly framerate: number;
}

// Largest first in every part, so a corner is asked about only after every corner that reaches it.
function cornersOf(probe: VideoProbe): readonly Corner[] {
  return probe.levels.flatMap((level) => sizes.flatMap((size) => frameRates.map((framerate) => ({ level, size, framerate }))));
}

// Whether a browser that shows the first corner is taken to show the second, which asks nothing more of it.
function reaches(larger: Corner, smaller: Corner): boolean {
  return larger.level.level >= smaller.level.level && larger.size.width >= smaller.size.width && larger.size.height >= smaller.size.height && larger.framerate >= smaller.framerate;
}

// The corners the browser shows that no other it shows reaches: the fewest entries that state all it shows. A browser
// that refuses the hardest corner and the easiest too shows nothing between them, so it is asked no more.
async function topCorners(corners: readonly Corner[], shows: (corner: Corner) => Promise<boolean>): Promise<Corner[]> {
  const easiest = corners.at(-1);
  if (easiest === undefined) return [];
  const found: Corner[] = [];
  for (const corner of corners) {
    if (found.some((top) => reaches(top, corner))) continue;
    if (await shows(corner)) {
      found.push(corner);
      continue;
    }
    if (corner === corners[0] && !(await shows(easiest))) return [];
  }
  return found;
}

interface RangeAsk {
  readonly range: string;
  readonly more: Partial<VideoConfiguration>;
  // The transfer's number in a codec string, for the HDR ranges.
  readonly transfer?: number;
}

const sdr: RangeAsk = { range: "sdr", more: {} };
const hdr10: RangeAsk = { range: "hdr10", more: { colorGamut: "rec2020", transferFunction: "pq", hdrMetadataType: "smpteSt2086" }, transfer: 16 };
const hlg: RangeAsk = { range: "hlg", more: { colorGamut: "rec2020", transferFunction: "hlg" }, transfer: 18 };

// HDR only where the display shows it and the picture has the bits for it.
function rangesAsked(probe: VideoProbe, displayShowsHdr: boolean): readonly RangeAsk[] {
  return probe.tenBit && displayShowsHdr ? [sdr, hdr10, hlg] : [sdr];
}

function configurationFor(probe: VideoProbe, corner: Corner, ask: RangeAsk): MediaDecodingConfiguration {
  const { width, height, bitrate } = corner.size;
  const color = ask.transfer === undefined ? "" : (probe.colorAt?.(ask.transfer) ?? "");
  return { type: "file", video: { contentType: mp4(corner.level.codecs + color), width, height, bitrate, framerate: corner.framerate, ...ask.more } };
}

// Each range is asked about at the entry's own corner, so an entry names only the ranges shown at the size and frame
// rate it states.
async function videoCapabilities(probe: VideoProbe, decodes: Decodes, displayShowsHdr: boolean): Promise<VideoCapability[]> {
  const asks = rangesAsked(probe, displayShowsHdr);
  const corners = cornersOf(probe);
  const found = await Promise.all(asks.map(async (ask) => ({ range: ask.range, tops: await topCorners(corners, (corner) => decodes(configurationFor(probe, corner, ask))) })));
  const rangesAt = new Map<Corner, string[]>();
  found.forEach(({ range, tops }) => {
    tops.forEach((corner) => rangesAt.set(corner, [...(rangesAt.get(corner) ?? []), range]));
  });
  return [...rangesAt].map(([corner, ranges]) => ({
    codec: probe.codec,
    profiles: [probe.profile],
    maxLevel: corner.level.level,
    maxWidth: corner.size.width,
    maxHeight: corner.size.height,
    maxFrameRate: corner.framerate,
    // A browser shows no interlaced picture as such.
    interlaced: false,
    ranges,
    dolbyVisionProfiles: [],
  }));
}

export async function allVideoCapabilities(decodes: Decodes, displayShowsHdr: boolean): Promise<VideoCapability[]> {
  const lists = await Promise.all(videoProbes.map((probe) => videoCapabilities(probe, decodes, displayShowsHdr)));
  return lists.flat();
}
