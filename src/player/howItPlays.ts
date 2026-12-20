import type { Chosen, How, Picture, Track } from "../contract/models.ts";
import { channelWords, sizeName } from "../data/titleDetails.ts";
import { words } from "../words.ts";
import { formatName, formatOf, hasAtmos } from "./audioChoices.ts";
import { languageName } from "./labels.ts";

// How it plays: the film beside this device, from the Play answer's how. A fact the answer doesn't give is left out,
// never said as unknown, and nothing is judged from a fact that is missing.

export interface HowRow {
  readonly part: string;
  readonly film?: string;
  readonly here?: string;
  // Only where both values are known and they differ.
  readonly differs: boolean;
  // The reasons for this row, in the server's order, as one paragraph.
  readonly why?: string;
  // Facts about the row's part, each on a line of its own beneath it.
  readonly facts?: readonly string[];
}

export interface HowItPlaysView {
  readonly summary?: string;
  // Reasons about the file rather than a row, then which version plays: under the summary.
  readonly notes: readonly string[];
  readonly rows: readonly HowRow[];
}

type Place = "picture" | "range" | "sound" | "file";

interface Reason {
  readonly place: Place;
  readonly text: string;
}

// Any value but as-it-is is shown as converted, as the contract asks of a value it doesn't know.
const asItIs = (sent: string) => sent === "as-it-is";

const ranges: Readonly<Record<string, () => string>> = {
  sdr: words["info.standardRange"],
  hdr10: words["picture.hdr10"],
  "hdr10-plus": words["picture.hdr10Plus"],
  hlg: words["picture.hlg"],
  "dolby-vision": words["picture.dolbyVision"],
};

// None for a range the design doesn't name, so no code shows raw.
function rangeName(range: string): string | undefined {
  return Object.hasOwn(ranges, range) ? ranges[range]?.() : undefined;
}

function hdrName(range: string): string | undefined {
  return range === "sdr" ? undefined : rangeName(range);
}

function size(width: number | undefined): string | undefined {
  return width === undefined || width <= 0 ? undefined : sizeName(width);
}

// Which way the device couldn't play the picture; any one of them says it, so picture-not-played adds nothing.
const pictureWays = new Set(["size-not-played", "interlaced-not-played", "range-not-played", "frame-rate-not-played", "failed-on-device"]);

function pictureNotPlayed(): Reason {
  return { place: "picture", text: words["info.pictureNotPlayed"]() };
}

// The sound reason names the film's format; where the format stays and only the channels drop, the values say so
// and there is no sentence, and where only Atmos is lost, the sentence says that.
function soundReason(how: How, track: Track | undefined): Reason | undefined {
  const filmCodec = how.sound.filmCodec ?? track?.codec;
  const sameFormat = how.sound.codec !== undefined && how.sound.codec === filmCodec;
  if (sameFormat) {
    const onlyAtmos = track !== undefined && hasAtmos(track) && how.sound.channels === (how.sound.filmChannels ?? track.channels);
    return onlyAtmos ? { place: "sound", text: words["info.onlyAtmosLost"]() } : undefined;
  }
  const format = formatName(filmCodec, track?.profile);
  if (!format) return { place: "sound", text: words["tracks.convertedUnknownFormat"]() };
  return { place: "sound", text: words["info.soundNotPlayed"]({ format }) };
}

function reasonFor(code: string, how: How, track: Track | undefined): Reason | undefined {
  switch (code) {
    case "data-cap":
      return { place: "picture", text: words["info.dataCap"]() };
    case "picture-not-played":
      return how.why.some((other) => pictureWays.has(other)) ? undefined : pictureNotPlayed();
    case "size-not-played": {
      const delivered = size(how.picture.width);
      return delivered ? { place: "picture", text: words["info.sizeNotPlayed"]({ size: delivered }) } : pictureNotPlayed();
    }
    case "interlaced-not-played":
      return { place: "picture", text: words["info.interlacedNotPlayed"]() };
    case "range-not-played": {
      const range = hdrName(how.picture.hdr);
      return range ? { place: "range", text: words["info.rangeNotPlayed"]({ range }) } : pictureNotPlayed();
    }
    case "frame-rate-not-played":
      return { place: "picture", text: words["info.frameRateNotPlayed"]() };
    case "failed-on-device":
      return { place: "picture", text: words["info.failedOnDevice"]() };
    case "picture-not-kept":
      return { place: "picture", text: words["info.pictureNotKept"]() };
    case "range-not-converted":
      return { place: "range", text: words["info.rangeNotConverted"]() };
    case "standard-range":
      return { place: "range", text: words["info.standardRangeMade"]() };
    case "sound-not-played":
      return soundReason(how, track);
    // The values show these: 1080p against 4K, stereo against 7.1.
    case "fewer-lines":
    case "fewer-channels":
      return undefined;
    case "container-not-played":
      return { place: "file", text: words["info.containerNotPlayed"]() };
    case "player-misreads-file":
      return { place: "file", text: words["info.playerMisreadsFile"]() };
    default:
      return { place: "file", text: words["info.convertedByServer"]() };
  }
}

// Each reason once, in the server's order, under the row it explains. The device's own change of range, sent as it
// is, is said under Range only where it shows an HDR film in standard range.
function reasons(how: How, track: Track | undefined): Record<Place, string[]> {
  const placed: Record<Place, string[]> = { picture: [], range: [], sound: [], file: [] };
  for (const code of how.why) {
    const reason = reasonFor(code, how, track);
    if (reason && !placed[reason.place].includes(reason.text)) placed[reason.place].push(reason.text);
  }
  const noHdr = asItIs(how.picture.sent) && how.picture.shown === "sdr" && hdrName(how.picture.hdr) !== undefined;
  if (noHdr && placed.range.length === 0) placed.range.push(words["info.noHdr"]());
  return placed;
}

function summary(how: How): string {
  const picture = !asItIs(how.picture.sent);
  const sound = !asItIs(how.sound.sent);
  if (picture && sound) return words["info.convertsPictureAndSound"]();
  if (picture) return words["info.convertsPicture"]();
  if (sound) return words["info.convertsSound"]();
  if (!asItIs(how.container.sent)) return words["info.repackages"]();
  if (!asItIs(how.as)) return words["info.convertedByServer"]();
  if (how.picture.shown !== how.picture.hdr) return words["info.deviceChangesRange"]();
  return words["info.asItIs"]();
}

function soundName(track: Track, channels: number | null | undefined): string {
  const language = languageName(track.language);
  if (channels === null || channels === undefined || channels <= 0) return language;
  return words["tracks.withChannels"]({ language, channels: channelWords(channels) });
}

function withFormat(name: string, format: string | undefined): string {
  return format ? words["tracks.withFormat"]({ name, format }) : name;
}

// Language, channels and format, as the Audio column names the track.
function filmSound(track: Track): string {
  return withFormat(soundName(track, track.channels), formatOf(track));
}

// Sent as it is, the film's own label. Converted to another format, the language and the channels delivered, never
// the format it becomes; the same format with fewer channels, those channels and the film's format; only Atmos lost,
// the film's label without it. With no delivered channels, nothing.
function soundHere(how: How, track: Track): string | undefined {
  if (asItIs(how.sound.sent)) return filmSound(track);
  const channels = how.sound.channels;
  if (channels === undefined) return undefined;
  const delivered = soundName(track, channels);
  const sameFormat = how.sound.codec !== undefined && how.sound.codec === (how.sound.filmCodec ?? track.codec);
  if (!sameFormat) return delivered;
  const format = formatName(track.codec, track.profile);
  const sameChannels = channels === (how.sound.filmChannels ?? track.channels);
  if (sameChannels && hasAtmos(track)) return words["info.withoutAtmos"]({ sound: withFormat(delivered, format) });
  return withFormat(delivered, format);
}

function row(part: string, film: string | undefined, here: string | undefined, why: readonly string[] = [], facts: readonly string[] = []): HowRow {
  return {
    part,
    film,
    here,
    differs: film !== undefined && here !== undefined && film !== here,
    ...(why.length > 0 ? { why: why.join(" ") } : {}),
    ...(facts.length > 0 ? { facts } : {}),
  };
}

// A row with nothing known is left out.
const known = (entry: HowRow) => entry.film !== undefined || entry.here !== undefined || entry.why !== undefined || entry.facts !== undefined;

export function howItPlays({ how, sound, subtitles, pictureSubtitles = [], version }: {
  how: How | undefined;
  // The film's track that plays, where the answer names it.
  sound: Track | undefined;
  // The subtitles showing, or Off; none where the one showing has no name.
  subtitles: string | undefined;
  // Why each subtitle of pictures this browser can't show isn't shown: under Subtitles, whether or not any shows.
  pictureSubtitles?: readonly string[];
  // Which version plays, when the server chose another.
  version?: string;
}): HowItPlaysView {
  const subtitleRow = row(words["heading.subtitles"](), subtitles, subtitles, [], pictureSubtitles);
  if (!how) return { notes: version ? [version] : [], rows: [subtitleRow].filter(known) };
  const placed = reasons(how, sound);
  const here = size(how.picture.width);
  const film = asItIs(how.picture.sent) ? here : size(how.picture.filmWidth);
  const rows = [
    row(words["info.picture"](), film, here, placed.picture),
    row(words["info.range"](), rangeName(how.picture.hdr), rangeName(how.picture.shown), placed.range),
    row(words["info.sound"](), sound && filmSound(sound), sound && soundHere(how, sound), placed.sound),
    subtitleRow,
  ];
  return {
    summary: summary(how),
    notes: [...placed.file, ...(version ? [version] : [])],
    rows: rows.filter(known),
  };
}

// "Playing the 1080p version, because the 4K one isn't ready yet." where both sizes are known and differ; otherwise
// only that another version plays.
export function versionPlaying(chosen: Chosen | null | undefined, asked: Picture | null | undefined, playing: Picture | null | undefined): string | undefined {
  if (!chosen) return undefined;
  const askedSize = size(asked?.width);
  const playingSize = size(playing?.width);
  const named = chosen.because === "not-ready" && askedSize && playingSize && askedSize !== playingSize;
  if (named) return words["info.versionNotReady"]({ playing: playingSize, asked: askedSize });
  return words["info.anotherVersion"]();
}
