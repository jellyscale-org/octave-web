import type { AudioCapability, CannotPlay, DeviceStatement, VideoCapability } from "../contract/models.ts";
import { hasMediaSource } from "./engine.ts";

// What this browser's own <video> plays, as jellyscale's device statement says it: only what the browser
// itself says it decodes. Names are ffprobe's, as the contract asks.

interface VideoProbe {
  readonly codec: string;
  readonly profile: string;
  // ffprobe's level number for the level named in the codec string.
  readonly level: number;
  readonly type: string;
  // Whether HDR is worth asking about: only pictures of 10 bits carry it.
  readonly tenBit: boolean;
}

interface AudioProbe {
  readonly codec: string;
  readonly type: string;
  // The type in a stream's fragmented MP4 segments; null for a sound left out of the question whether streams play.
  readonly streamType: string | null;
}

// Each at the highest level asked about: H.264 5.2, HEVC 5.1 (Main tier), VP9 5.1 and AV1 5.1.
const videoProbes: readonly VideoProbe[] = [
  { codec: "h264", profile: "constrained-baseline", level: 52, type: 'video/mp4; codecs="avc1.42E034"', tenBit: false },
  { codec: "h264", profile: "main", level: 52, type: 'video/mp4; codecs="avc1.4D0034"', tenBit: false },
  { codec: "h264", profile: "high", level: 52, type: 'video/mp4; codecs="avc1.640034"', tenBit: false },
  { codec: "hevc", profile: "main", level: 153, type: 'video/mp4; codecs="hvc1.1.6.L153.B0"', tenBit: false },
  { codec: "hevc", profile: "main-10", level: 153, type: 'video/mp4; codecs="hvc1.2.4.L153.B0"', tenBit: true },
  { codec: "vp9", profile: "profile-0", level: 51, type: 'video/mp4; codecs="vp09.00.51.08"', tenBit: false },
  { codec: "vp9", profile: "profile-2", level: 51, type: 'video/mp4; codecs="vp09.02.51.10"', tenBit: true },
  // AV1's Main profile carries 8 and 10 bits under one name, so only the 10-bit picture is asked about.
  { codec: "av1", profile: "main", level: 13, type: 'video/mp4; codecs="av01.0.13M.10"', tenBit: true },
];

const audioProbes: readonly AudioProbe[] = [
  { codec: "aac", type: 'audio/mp4; codecs="mp4a.40.2"', streamType: 'audio/mp4; codecs="mp4a.40.2"' },
  // Chrome's Media Source Extensions decode no MP3 in MP4, which would keep hls from every Chrome.
  { codec: "mp3", type: "audio/mpeg", streamType: null },
  { codec: "opus", type: 'audio/mp4; codecs="opus"', streamType: 'audio/mp4; codecs="opus"' },
  { codec: "flac", type: 'audio/mp4; codecs="flac"', streamType: 'audio/mp4; codecs="flac"' },
  { codec: "vorbis", type: 'audio/webm; codecs="vorbis"', streamType: null },
  { codec: "ac3", type: 'audio/mp4; codecs="ac-3"', streamType: 'audio/mp4; codecs="ac-3"' },
  { codec: "eac3", type: 'audio/mp4; codecs="ec-3"', streamType: 'audio/mp4; codecs="ec-3"' },
];

// The type a stream carries a sound in, for the codec's ffprobe name; none for a sound no stream carries or an unknown one.
export function soundStreamType(codec: string): string | undefined {
  return audioProbes.find((probe) => probe.codec === codec)?.streamType ?? undefined;
}

// Every type a stream carries a picture of the codec in.
export function pictureStreamTypes(codec: string): readonly string[] {
  return videoProbes.filter((probe) => probe.codec === codec).map((probe) => probe.type);
}

// The contract's name for each container, and the type the browser is asked about. The server lets mkv
// cover webm and mp4 cover mov, so a browser that plays only WebM or only QuickTime still says so.
const containerProbes = [
  { container: "mp4", type: "video/mp4" },
  { container: "mov", type: "video/quicktime" },
  { container: "mkv", type: "video/x-matroska" },
  { container: "webm", type: "video/webm" },
];

// Largest first: the first the browser plays smoothly is the one stated.
const sizes = [
  { width: 3840, height: 2160, bitrate: 40_000_000 },
  { width: 1920, height: 1080, bitrate: 20_000_000 },
  { width: 1280, height: 720, bitrate: 8_000_000 },
];
const frameRates = [60, 30];
const channelCounts = [8, 6, 2];

type Decodes = (configuration: MediaDecodingConfiguration) => Promise<boolean>;

// Chrome can report a picture that plays with almost no dropped frames as not smooth (video-dev/hls.js issue
// 7917), and a needless conversion costs a server short of capacity. So only a picture larger than 1920×1080 has
// to be smooth as well as supported; at 1080p and below, decoding at all decides, as it did before. A browser
// that leaves `smooth` out counts as smooth.
export function browserDecodes(configuration: MediaDecodingConfiguration): Promise<boolean> {
  return navigator.mediaCapabilities.decodingInfo(configuration).then((info) => {
    const larger = configuration.video !== undefined && (configuration.video.width > 1920 || configuration.video.height > 1080);
    return info.supported && (!larger || (info.smooth ?? true));
  }, () => false);
}

async function firstThat<T>(candidates: readonly T[], test: (candidate: T) => Promise<boolean>): Promise<T | undefined> {
  for (const candidate of candidates) {
    if (await test(candidate)) return candidate;
  }
  return undefined;
}

async function largestPicture(probe: VideoProbe, decodes: Decodes) {
  for (const size of sizes) {
    const framerate = await firstThat(frameRates, (rate) => decodes({ type: "file", video: { contentType: probe.type, ...size, framerate: rate } }));
    if (framerate !== undefined) return { ...size, framerate };
  }
  return undefined;
}

// HDR only where the display shows it and the browser decodes it so.
async function ranges(probe: VideoProbe, decodes: Decodes, displayShowsHdr: boolean): Promise<string[]> {
  if (!probe.tenBit || !displayShowsHdr) return ["sdr"];
  const hdr = { contentType: probe.type, width: 1920, height: 1080, bitrate: 20_000_000, framerate: 30, colorGamut: "rec2020" as const };
  const pq = await decodes({ type: "file", video: { ...hdr, transferFunction: "pq", hdrMetadataType: "smpteSt2086" } });
  const hlg = await decodes({ type: "file", video: { ...hdr, transferFunction: "hlg" } });
  return ["sdr", ...(pq ? ["hdr10"] : []), ...(hlg ? ["hlg"] : [])];
}

async function videoCapability(probe: VideoProbe, decodes: Decodes, displayShowsHdr: boolean): Promise<VideoCapability | undefined> {
  const largest = await largestPicture(probe, decodes);
  if (!largest) return undefined;
  return {
    codec: probe.codec,
    profiles: [probe.profile],
    maxLevel: probe.level,
    maxWidth: largest.width,
    maxHeight: largest.height,
    maxFrameRate: largest.framerate,
    // A browser shows no interlaced picture as such.
    interlaced: false,
    ranges: await ranges(probe, decodes, displayShowsHdr),
    dolbyVisionProfiles: [],
  };
}

async function audioCapability(probe: AudioProbe, decodes: Decodes): Promise<AudioCapability | undefined> {
  const channels = await firstThat(channelCounts, (count) => decodes({ type: "file", audio: { contentType: probe.type, channels: String(count) } }));
  return channels === undefined ? undefined : { codec: probe.codec, maxChannels: channels };
}

function present<T>(value: T | undefined): value is T {
  return value !== undefined;
}

export interface BrowserReport {
  // canPlayType of the element that will play.
  canPlayType: (type: string) => string;
  decodes: Decodes;
  displayShowsHdr: boolean;
  // Whether the browser has Media Source Extensions, which hls.js plays a converted stream through.
  mediaSource: boolean;
}

async function capabilities(decodes: Decodes, displayShowsHdr: boolean, sounds: readonly AudioProbe[]) {
  const video = await Promise.all(videoProbes.map((probe) => videoCapability(probe, decodes, displayShowsHdr)));
  const audio = await Promise.all(sounds.map((probe) => audioCapability(probe, decodes)));
  return { video: video.filter(present), audio: audio.filter(present) };
}

// The sounds a stream's segments can carry, each asked about as it is there.
const streamSounds: readonly AudioProbe[] = audioProbes.flatMap((probe) => (probe.streamType === null ? [] : [{ ...probe, type: probe.streamType }]));

type Lists = Awaited<ReturnType<typeof capabilities>>;

// What a converted stream plays through Media Source Extensions, asked as fragmented MP4 carries each picture and sound.
// Vorbis, which it doesn't carry, and MP3, which Chrome's Media Source Extensions don't decode in it, are left out of
// the question. A stream needs a picture and a sound, so a browser that decodes neither over them takes no stream.
// shortcut: a browser whose streams decode all its files do sends no lists of their own, so a stream keeping a film's
// MP3 fails once and names its version; send the stream's lists whenever the server takes them once MP3 is asked about.
async function streamLists(report: BrowserReport): Promise<Lists | undefined> {
  if (!report.mediaSource) return undefined;
  const overMediaSource: Decodes = (configuration) => report.decodes({ ...configuration, type: "media-source" });
  const stream = await capabilities(overMediaSource, report.displayShowsHdr, streamSounds);
  if (stream.video.length === 0 || stream.audio.length === 0) return undefined;
  return stream;
}

// Whether a stream plays every picture and sound a file does that a stream can carry, each exactly.
function streamsAll(stream: Lists, file: Lists): boolean {
  const fileSounds = file.audio.filter((sound) => streamSounds.some((probe) => probe.codec === sound.codec));
  return covers(stream.video, file.video) && covers(stream.audio, fileSounds);
}

// Whether every one of the wanted capabilities is among those found, each exactly.
function covers(found: readonly object[], wanted: readonly object[]): boolean {
  const foundKeys = new Set(found.map((entry) => JSON.stringify(entry)));
  return wanted.every((entry) => foundKeys.has(JSON.stringify(entry)));
}

// The statement without cannotPlay, which changes as files fail. A browser whose Media Source Extensions decode less
// than its files, as Safari's may, states its stream lists in hls; forServer leaves them out for a server that doesn't
// take them.
export async function readStatement(report: BrowserReport): Promise<DeviceStatement> {
  // canPlayType's "" means the browser can't play the type; "maybe" and "probably" both mean it may.
  const containers = containerProbes.filter((probe) => report.canPlayType(probe.type) !== "").map((probe) => probe.container);
  const file = await capabilities(report.decodes, report.displayShowsHdr, audioProbes);
  // <video> plays only a file's default audio and shows no subtitle from inside a file.
  const whole = { file: { containers, choosesAudio: false, subtitles: [] }, ...file };
  const stream = await streamLists(report);
  if (stream === undefined) return { delivery: ["file"], ...whole };
  if (streamsAll(stream, file)) return { delivery: ["file", "hls"], ...whole };
  return { delivery: ["file", "hls"], ...whole, hls: stream };
}

// The statement as a server reads it: one that doesn't name device.hls among Play's optional fields reads video and
// audio for both deliveries, so a browser whose streams play less states whole files alone, as the contract asks. One
// that doesn't name device.cannotPlay.picture reads no picture on a cannotPlay entry.
export function forServer(statement: DeviceStatement, takesStreamLists: boolean, takesPicture = false): DeviceStatement {
  const named = takesPicture ? statement : withoutPictures(statement);
  if (named.hls === undefined || takesStreamLists) return named;
  const { audio, video, file, cannotPlay } = named;
  return { delivery: ["file"], file, audio, video, ...(cannotPlay === undefined ? {} : { cannotPlay }) };
}

function withoutPictures(statement: DeviceStatement): DeviceStatement {
  if (statement.cannotPlay === undefined) return statement;
  return { ...statement, cannotPlay: statement.cannotPlay.map(({ versionId, trackId }) => ({ versionId, trackId })) };
}

// What the browser decodes doesn't change while the app runs, so each configuration is asked about once.
const decodeAnswers = new Map<string, Promise<boolean>>();

function rememberedDecodes(decodes: Decodes): Decodes {
  return (configuration) => {
    const key = JSON.stringify(configuration);
    let answer = decodeAnswers.get(key);
    if (answer === undefined) {
      answer = decodes(configuration);
      decodeAnswers.set(key, answer);
    }
    return answer;
  };
}

// The statement keeps the display's answer it was built for: the answer changes as the window moves between
// screens or HDR is switched, so each keeps its own, and a change drops both before the next Play.
const statements = new Map<boolean, Promise<DeviceStatement>>();
let display: MediaQueryList | undefined;

function displayShowsHdr(): boolean {
  if (display === undefined) {
    display = window.matchMedia("(dynamic-range: high)");
    display.addEventListener("change", () => statements.clear());
  }
  return display.matches;
}

export async function deviceStatement(cannotPlay: readonly CannotPlay[]): Promise<DeviceStatement> {
  const showsHdr = displayShowsHdr();
  let statement = statements.get(showsHdr);
  if (statement === undefined) {
    const element = document.createElement("video");
    // Without Media Capabilities the browser says nothing of sizes, so no picture is stated.
    const decodes: Decodes = "mediaCapabilities" in navigator ? rememberedDecodes(browserDecodes) : () => Promise.resolve(false);
    statement = readStatement({
      canPlayType: (type) => element.canPlayType(type),
      decodes,
      displayShowsHdr: showsHdr,
      mediaSource: hasMediaSource(),
    });
    statements.set(showsHdr, statement);
  }
  return { ...(await statement), cannotPlay };
}
