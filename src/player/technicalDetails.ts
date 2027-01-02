import type { How } from "../contract/answers.ts";
import type { Track } from "../contract/models.ts";
import { dotted } from "../data/display.ts";
import { channelLayout, formatName, formatOf } from "../data/soundNames.ts";
import { isolate, shortName } from "../data/untrusted.ts";
import { words } from "../words.ts";
import type { PlayerSource } from "./engine.ts";
import { asItIs, capitalized, filmRange, rangeName, soundReplaced } from "./howItPlays.ts";

// Technical details, inside How it plays: the original's exact facts beside what arrives here. A fact the server's
// answer doesn't give is left out, as in How it plays.

export interface DetailLine {
  readonly text: string;
  // Only where the original's facts are known and these are others; what was done to them doesn't count.
  readonly differs: boolean;
  // Said after the text, in regular weight whatever the text's.
  readonly note?: string;
}

export interface DetailRow {
  readonly part: string;
  readonly original: readonly string[];
  readonly delivered: readonly DetailLine[];
}

const videoFormats: Readonly<Record<string, () => string>> = {
  hevc: words["info.formatHevc"],
  h264: words["info.formatH264"],
  av1: words["info.formatAv1"],
  vp9: words["info.formatVp9"],
  vp8: words["info.formatVp8"],
  mpeg2video: words["info.formatMpeg2"],
  mpeg4: words["info.formatMpeg4"],
  vc1: words["info.formatVc1"],
};

const subtitleFormats: Readonly<Record<string, () => string>> = {
  subrip: words["info.formatSubRip"],
  ass: words["info.formatAss"],
  ssa: words["info.formatSsa"],
  webvtt: words["info.formatWebVtt"],
  mov_text: words["info.formatTimedText"],
  hdmv_pgs_subtitle: words["info.formatPgs"],
  dvd_subtitle: words["info.formatVobSub"],
  dvb_subtitle: words["info.formatDvb"],
};

function named(formats: Readonly<Record<string, () => string>>, codec: string | undefined): string | undefined {
  return codec !== undefined && Object.hasOwn(formats, codec) ? formats[codec]?.() : undefined;
}

// "HEVC · 3840 × 2160", of the facts known; none where none is.
function joined(...facts: (string | undefined)[]): string | undefined {
  return dotted(facts) || undefined;
}

function known<Value>(values: readonly (Value | undefined)[]): Value[] {
  return values.filter((value) => value !== undefined);
}

function delivered(facts: string | undefined, original: string | undefined, state?: string): DetailLine | undefined {
  const text = facts ? joined(facts, state) : state && capitalized(state);
  if (!text) return undefined;
  return { text, differs: facts !== undefined && original !== undefined && facts !== original };
}

function stateOf(sent: string): string {
  if (asItIs(sent)) return words["info.stateAsItIs"]();
  if (sent === "re-encoded") return words["info.stateReEncoded"]();
  return words["info.stateConverted"]();
}

function deliveryRow(how: How, kind: PlayerSource["kind"]): DetailRow {
  const line = kind === "file"
    ? { text: words["info.directFile"](), differs: false }
    : { text: words["info.hlsStream"](), differs: true };
  const repackaged = asItIs(how.as) ? undefined : { text: words["info.containerRepackaged"](), differs: false };
  return { part: words["info.delivery"](), original: [words["info.originalFile"]()], delivered: known([line, repackaged]) };
}

function videoFacts(codec: string | undefined, width: number | undefined, height: number | undefined): string | undefined {
  const sized = width !== undefined && height !== undefined && width > 0 && height > 0;
  const pixels = sized ? words["info.pixels"]({ width: String(width), height: String(height) }) : undefined;
  return joined(named(videoFormats, codec), pixels);
}

// "7.6" reads "Profile 7" and "5.0" reads "Profile 5"; none for anything but two numbers, and none for a film that
// isn't Dolby Vision.
function profileName(sent: string | undefined): string | undefined {
  if (sent === undefined || !/^\d+\.\d+$/.test(sent)) return undefined;
  const profile = sent === "7.6" ? "7" : sent.replace(/\.0$/, "");
  return words["info.dolbyVisionProfile"]({ profile });
}

// Sent as it is, the picture arrives in its own range, whichever one the screen shows it in. A Dolby Vision film's is
// the one that plays, by its profile where that is Dolby Vision.
function rangeDelivered({ sent, hdr, shown, sourceProfile, deliveredProfile }: How["picture"]): string | undefined {
  if (sourceProfile === undefined) return rangeName(asItIs(sent) ? hdr : shown);
  return (shown === "dolby-vision" ? profileName(deliveredProfile) : undefined) ?? rangeName(shown);
}

// A Profile 7 film in HDR10 with nothing re-encoded: the file is as it is, and the picture is only its base layer.
function onlyBaseLayer({ sent, shown, sourceProfile, deliveredProfile }: How["picture"]): boolean {
  return asItIs(sent) && shown === "hdr10" && sourceProfile === "7.6" && deliveredProfile === "hdr10";
}

function rangeLine(picture: How["picture"], original: string | undefined): DetailLine | undefined {
  if (onlyBaseLayer(picture)) return { text: words["picture.hdr10"](), differs: true, note: words["info.baseLayerOnly"]() };
  return delivered(rangeDelivered(picture), original, stateOf(picture.sent));
}

function videoRow({ picture }: How, range: string | undefined): DetailRow {
  const kept = asItIs(picture.sent);
  const here = videoFacts(picture.codec, picture.width, picture.height);
  const film = kept ? here : videoFacts(picture.filmCodec, picture.filmWidth, picture.filmHeight);
  const originalRange = profileName(picture.sourceProfile) ?? range;
  return {
    part: words["info.video"](),
    original: known([film, originalRange]),
    delivered: known([delivered(here, film), rangeLine(picture, originalRange)]),
  };
}

interface Sound {
  readonly format: string | undefined;
  readonly codec: string | undefined;
  readonly channels: number | null | undefined;
}

// "truehd · 8 channels (7.1)": the codec as the file names it.
function soundFacts({ codec, channels }: Sound): string | undefined {
  const count = channels && channels > 0 ? words["info.channelCount"]({ count: channels }) : undefined;
  const layout = channels ? channelLayout(channels) : undefined;
  const laidOut = count && layout ? words["info.channelLayout"]({ channels: count, layout }) : count;
  const name = shortName(codec);
  return joined(name === null ? undefined : isolate(name), laidOut);
}

function audioRow(how: How, track: Track | undefined): DetailRow {
  const { sound } = how;
  const film: Sound = track
    ? { format: formatOf(track), codec: track.codec, channels: track.channels }
    : { format: formatName(sound.filmCodec), codec: sound.filmCodec, channels: sound.filmChannels };
  const facts = soundFacts(film);
  const state = stateOf(sound.sent);
  const part = words["heading.audio"]();
  const original = soundReplaced(how) ? [] : known([film.format, facts]);
  const here: Sound = asItIs(sound.sent) ? film : { format: formatName(sound.codec), codec: sound.codec, channels: sound.channels };
  return { part, original, delivered: known([delivered(here.format, film.format), delivered(soundFacts(here), facts, state)]) };
}

// This player shows every subtitle as WebVTT, from its own link or from the stream. A text copy read from pictures is
// named by those pictures, which are what the film has.
function subtitlesRow(showing: string | undefined, tracks: readonly Track[]): DetailRow {
  const part = words["heading.subtitles"]();
  if (showing === undefined) return { part, original: [], delivered: [{ text: words["tracks.off"](), differs: false }] };
  const shown = tracks.find((track) => track.id === showing);
  const source = tracks.find((track) => track.id === shown?.derivedFrom) ?? shown;
  const format = named(subtitleFormats, source?.codec);
  const place = source && words[source.beside ? "info.sidecar" : "info.inFile"]();
  const line = delivered(words["info.formatWebVtt"](), format);
  return { part, original: known([format, place]), delivered: known([line]) };
}

export interface TechnicalFacts {
  readonly how: How;
  readonly kind: PlayerSource["kind"];
  // The film's track that plays, where the answer names it.
  readonly sound: Track | undefined;
  // The subtitle showing, by its id, or none.
  readonly showing: string | undefined;
  // The tracks the title lists for the version playing.
  readonly tracks: readonly Track[];
}

export function technicalDetails({ how, kind, sound, showing, tracks }: TechnicalFacts): DetailRow[] {
  return [deliveryRow(how, kind), videoRow(how, filmRange(how)), audioRow(how, sound), subtitlesRow(showing, tracks)];
}
