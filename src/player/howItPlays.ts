import type { How } from "../contract/answers.ts";
import type { Chosen, Picture, Track } from "../contract/models.ts";
import { sizeHolding, type PictureLimit } from "../data/pictureLimit.ts";
import { channelWords, formatName, formatOf, hasAtmos } from "../data/soundNames.ts";
import { sizeName } from "../data/titleDetails.ts";
import { words } from "../words.ts";
import { knownLanguage } from "./labels.ts";
import { pictureSubtitlesNote, type PictureSubtitlesNote } from "./pictureSubtitlesNote.ts";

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
  // The subtitles of pictures this browser can't show, under Subtitles.
  readonly pictures?: PictureSubtitlesNote;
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
export const asItIs = (sent: string) => sent === "as-it-is";

const ranges: Readonly<Record<string, () => string>> = {
  sdr: words["info.standardRange"],
  hdr10: words["picture.hdr10"],
  "hdr10-plus": words["picture.hdr10Plus"],
  hlg: words["picture.hlg"],
  "dolby-vision": words["picture.dolbyVision"],
};

// None for a range the design doesn't name, so no code shows raw.
export function rangeName(range: string): string | undefined {
  return Object.hasOwn(ranges, range) ? ranges[range]?.() : undefined;
}

function hdrName(range: string): string | undefined {
  return range === "sdr" ? undefined : rangeName(range);
}

function size(width = 0, height = 0): string | undefined {
  return width <= 0 && height <= 0 ? undefined : sizeName(width, height);
}

// Which way the device couldn't play the picture; any one of them says it, so picture-not-played adds nothing.
const pictureWays = new Set(["size-not-played", "interlaced-not-played", "range-not-played", "frame-rate-not-played", "failed-on-device"]);

// The reasons whose words say the picture was converted.
const saysPictureConverted = new Set([
  "rendition-chosen", "picture-not-played", "size-not-played", "interlaced-not-played", "frame-rate-not-played", "failed-on-device",
  "picture-not-kept", "standard-range", "machines-too-slow", "machines-busy",
]);

// A part sent as it is wasn't converted, whatever the reason beside it says.
function saysWrongPart(code: string, how: How): boolean {
  return (saysPictureConverted.has(code) && asItIs(how.picture.sent)) || (code === "sound-not-played" && asItIs(how.sound.sent));
}

// Another track, sent as it is, plays in place of the one that didn't start, which the answer doesn't name.
export function soundReplaced(how: How): boolean {
  return asItIs(how.sound.sent) && how.why.includes("sound-did-not-start");
}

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

// Every other code the contract gives as a reason for the sound.
const otherSoundReasons = ["data-cap", "picture-limit", "sound-not-played", "sound-did-not-start", "stream-cannot-carry-sound"];

// With no such reason, fewer channels come from the converted picture, as with a copy made ahead: the device isn't blamed.
function pictureSoundReason({ picture, sound, why }: How, track: Track | undefined): Reason | undefined {
  if (asItIs(picture.sent) || asItIs(sound.sent) || why.some((code) => otherSoundReasons.includes(code))) return undefined;
  const filmChannels = sound.filmChannels ?? track?.channels ?? 0;
  const channels = sound.channels ?? 0;
  if (channels <= 0 || channels >= filmChannels) return undefined;
  return { place: "sound", text: words["info.pictureSound"]({ channels: channelWords(channels) }) };
}

// Busy machines are why HDR couldn't be converted, unless the device can't play the range or a slower limit is named.
function busyCostHdr({ why }: How): boolean {
  return why.includes("machines-busy") && why.includes("standard-range") && !why.includes("range-not-played") && !why.includes("machines-too-slow");
}

function reasonFor(code: string, how: How, track: Track | undefined): Reason | undefined {
  switch (code) {
    // The viewer's own limit: said by limitCauses, under each part it changed. The app sends no data cap.
    case "picture-limit":
    case "data-cap":
      return undefined;
    case "rendition-chosen":
      return { place: "picture", text: words["info.renditionChosen"]() };
    case "picture-not-played":
      return how.why.some((other) => pictureWays.has(other)) ? undefined : pictureNotPlayed();
    case "size-not-played": {
      const delivered = size(how.picture.width, how.picture.height);
      return delivered ? { place: "picture", text: words["info.sizeNotPlayed"]({ size: delivered }) } : pictureNotPlayed();
    }
    case "interlaced-not-played":
      return { place: "picture", text: words["info.interlacedNotPlayed"]() };
    case "range-not-played": {
      if (asItIs(how.picture.sent)) return { place: "range", text: words["info.rangeLeftOut"]() };
      const range = losesRangeUnnamed(how.picture) ? undefined : hdrName(how.picture.hdr);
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
    // Each of the next pairs comes together, and the more exact reason stands for both.
    case "standard-range":
      return how.why.includes("machines-too-slow") || busyCostHdr(how) ? undefined : { place: "range", text: words["info.standardRangeMade"]() };
    case "machines-busy":
      return busyCostHdr(how) ? { place: "range", text: words["info.machinesBusy"]() } : undefined;
    case "machines-too-slow":
      return { place: "range", text: words["info.machinesTooSlow"]() };
    case "sound-not-played":
      return how.why.includes("sound-did-not-start") ? undefined : soundReason(how, track);
    case "sound-did-not-start":
      return { place: "sound", text: words[soundReplaced(how) ? "info.soundReplaced" : "info.soundDidNotStart"]() };
    // The values show it: 1080p against 4K.
    case "fewer-lines":
      return undefined;
    case "fewer-channels":
      return pictureSoundReason(how, track);
    case "container-not-played":
      return { place: "file", text: words["info.containerNotPlayed"]() };
    case "player-misreads-file":
      return { place: "file", text: words["info.playerMisreadsFile"]() };
    // A reason this release doesn't know: one general sentence, never its code.
    default:
      return { place: "file", text: words["info.convertedToPlay"]() };
  }
}

// Each reason once, in the server's order, under the row it explains. The device's own change of range, sent as it
// is, is said under Range only where it shows an HDR film in standard range.
function reasons(how: How, track: Track | undefined, heldByScreen: boolean): Record<Place, string[]> {
  const placed: Record<Place, string[]> = { picture: [], range: [], sound: [], file: [] };
  for (const code of how.why) {
    if (saysWrongPart(code, how)) continue;
    const screen = heldByScreen && code === "range-not-played";
    const reason: Reason | undefined = screen ? { place: "range", text: words["info.screenNotHdrConverted"]() } : reasonFor(code, how, track);
    if (reason && !placed[reason.place].includes(reason.text)) placed[reason.place].push(reason.text);
  }
  const noHdr = asItIs(how.picture.sent) && how.picture.shown === "sdr" && hdrName(how.picture.hdr) !== undefined;
  if (noHdr && placed.range.length === 0) placed.range.push(words[heldByScreen ? "info.screenNotHdr" : "info.noHdr"]());
  return placed;
}

// The film's HDR layers above its base are lost while the answer names one range for both, which is the base's.
function losesRangeUnnamed(picture: How["picture"]): boolean {
  return picture.rangePreservation === "base-layer-preservation" && picture.shown === picture.hdr;
}

// A Dolby Vision Profile 7 film with nothing re-encoded and only its HDR10 picture: the Dolby Vision is left out.
export function leftOutDolbyVision({ sent, hdr, shown, sourceProfile, deliveredProfile }: How["picture"]): boolean {
  return asItIs(sent) && hdr === "hdr10" && shown === "hdr10" && deliveredProfile === "hdr10" && sourceProfile?.startsWith("7.") === true;
}

function leftOutSummary(how: How, limit: LimitCauses | undefined, hasSoundRow: boolean): string {
  if (!hasSoundRow) return words["info.leftOutDolbyVisionNoSound"]();
  if (asItIs(how.sound.sent)) return words["info.leftOutDolbyVision"]();
  return words[limit?.sound ? "info.leftOutDolbyVisionSoundForLimit" : "info.leftOutDolbyVisionSoundForDevice"]();
}

export function filmRange(how: How): string | undefined {
  return losesRangeUnnamed(how.picture) ? undefined : rangeName(how.picture.hdr);
}

// The reasons but the size limit's own, which also says a smaller version was sent as it is.
const besideLimit = ({ why }: How) => why.filter((code) => code !== "picture-limit");

// Whether a reason means something was converted. HDR layers left out and another track in the sound's place leave every
// part as it is; picture-not-played beside range-not-played only names the same thing less exactly.
function reasonsConvert(how: How): boolean {
  const why = besideLimit(how);
  const leftOut = why.includes("range-not-played");
  return why.some((code) => code !== "range-not-played" && code !== "sound-did-not-start" && !(leftOut && code === "picture-not-played"));
}

// What the viewer's Picture limit changed, by part. A part sent as it is, or repackaged, is not one of them.
interface LimitCauses {
  // The limit in the setting's words, "720p".
  readonly size: string;
  readonly picture: boolean;
  readonly range: boolean;
  readonly sound: boolean;
}

export const limitSize = (limit: PictureLimit) => words["limit.size"]({ lines: String(limit) });

function limitCauses(how: How, limit: PictureLimit | undefined): LimitCauses | undefined {
  if (limit === undefined || !how.why.includes("picture-limit")) return undefined;
  const picture = !asItIs(how.picture.sent);
  const range = picture && how.picture.shown === "sdr" && hdrName(how.picture.hdr) !== undefined && !how.why.includes("range-not-played");
  const forDevice = how.why.includes("sound-not-played") || how.why.includes("sound-did-not-start");
  const sound = !asItIs(how.sound.sent) && !forDevice && !how.why.includes("stream-cannot-carry-sound");
  return picture || sound ? { size: limitSize(limit), picture, range, sound } : undefined;
}

// The limit is the cause of each part it changed, in place of what the server says of the same change.
function withLimit(placed: Record<Place, string[]>, limit: LimitCauses): Record<Place, string[]> {
  const fits = words["info.fitWhy"]();
  return {
    picture: limit.picture ? [words["info.fitPictureWhy"]({ size: limit.size })] : placed.picture,
    range: limit.range ? [fits] : placed.range,
    sound: limit.sound ? [fits] : placed.sound,
    file: placed.file,
  };
}

function limitSummary(how: How, limit: LimitCauses): string | undefined {
  const size = limit.size;
  if (limit.picture && limit.sound) return words["info.fitPictureAndSound"]({ size });
  if (limit.picture) return asItIs(how.sound.sent) ? words["info.fitPicture"]({ size }) : words["info.fitPictureSoundForDevice"]({ size });
  return asItIs(how.picture.sent) ? words["info.fitSound"]() : undefined;
}

function summary(how: How): string {
  const picture = !asItIs(how.picture.sent);
  const sound = !asItIs(how.sound.sent);
  if (picture && sound) return words["info.convertsPictureAndSound"]();
  if (picture) return words["info.convertsPicture"]();
  if (sound) return words["info.convertsSound"]();
  if (how.as === "converted") return words["info.repackages"]();
  if (!asItIs(how.as) || reasonsConvert(how)) return words["info.convertedToPlay"]();
  return sentAsItIs(how);
}

// Every part sent as it is: "nothing lost" only where the server says so or the film has no HDR to lose.
function sentAsItIs(how: How): string {
  const { picture } = how;
  const why = besideLimit(how);
  if (why.includes("range-not-played") || losesRangeUnnamed(picture)) return words["info.withoutPartOfHdr"]();
  if (picture.shown !== picture.hdr) return words["info.deviceChangesRange"]();
  if (picture.rangePreservation === "range-conversion") return words["info.convertedToPlay"]();
  const nothingLost = why.length === 0 && (picture.rangePreservation === "full-preservation" || picture.hdr === "sdr");
  // The server counts an untouched Profile 7 file as fully preserved, which doesn't say this device uses its
  // enhancement layer; only a minimal one ("mel") has no picture in it to lose.
  const layerUnproven = picture.sourceProfile === "7.6" && picture.enhancementLayer !== "mel";
  return words[nothingLost && !layerUnproven ? "info.asItIs" : "info.asItIsRangeUnsure"]();
}

export function capitalized(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Language and channels, each only where it is known.
function soundName(track: Track, channels: number | null | undefined): string | undefined {
  const language = knownLanguage(track.language);
  if (channels === null || channels === undefined || channels <= 0) return language;
  if (!language) return capitalized(channelWords(channels));
  return words["tracks.withChannels"]({ language, channels: channelWords(channels) });
}

function withFormat(name: string | undefined, format: string | undefined): string | undefined {
  return name && format ? words["tracks.withFormat"]({ name, format }) : name ?? format;
}

// Language, channels and format, as the Audio column names the track.
function filmSound(track: Track): string | undefined {
  return withFormat(soundName(track, track.channels), formatOf(track));
}

// Sent as it is, the film's own label. Converted to another format, the language and the channels delivered, never
// the format it becomes; the same format with fewer channels, those channels and the film's format; only Atmos lost,
// the film's label without it. With no delivered channels, nothing.
function soundHere(how: How, track: Track): string | undefined {
  if (asItIs(how.sound.sent)) return filmSound(track);
  const channels = how.sound.channels;
  if (channels === undefined || channels <= 0) return undefined;
  const delivered = soundName(track, channels);
  const sameFormat = how.sound.codec !== undefined && how.sound.codec === (how.sound.filmCodec ?? track.codec);
  if (!sameFormat) return delivered;
  const format = formatName(track.codec, track.profile);
  const sameChannels = channels === (how.sound.filmChannels ?? track.channels);
  const sound = withFormat(delivered, format);
  return sound && sameChannels && hasAtmos(track) ? words["info.withoutAtmos"]({ sound }) : sound;
}

function row(part: string, film: string | undefined, here: string | undefined, why: readonly string[] = []): HowRow {
  return {
    part,
    film,
    here,
    differs: film !== undefined && here !== undefined && film !== here,
    ...(why.length > 0 ? { why: why.join(" ") } : {}),
  };
}

// A row with nothing known is left out.
const known = (entry: HowRow) => entry.film !== undefined || entry.here !== undefined || entry.why !== undefined || entry.pictures !== undefined;

// The film's Range beside this device's; a film whose Dolby Vision is left out is named by it, with that one reason.
function rangeRow(how: How, reasons: readonly string[]): HowRow {
  const part = words["info.range"]();
  const here = rangeName(how.picture.shown);
  if (!leftOutDolbyVision(how.picture)) return row(part, filmRange(how), here, reasons);
  return row(part, words["picture.dolbyVision"](), here, [words["info.dolbyVisionNotInFull"]()]);
}

export function howItPlays({ how, sound, subtitles, tracks = [], version, limit, heldByScreen = false }: {
  how: How | undefined;
  // The film's track that plays, where the answer names it.
  sound: Track | undefined;
  // The subtitles showing, or Off; none where the one showing has no name.
  subtitles: string | undefined;
  // The tracks of the version playing, as the title lists them.
  tracks?: readonly Track[];
  // Which version plays, when the server chose another.
  version?: string;
  // The Picture limit this playback was asked with.
  limit?: PictureLimit;
  // The screen, as it was at Play, is the only reason the film's HDR isn't shown.
  heldByScreen?: boolean;
}): HowItPlaysView {
  const pictures = pictureSubtitlesNote(tracks);
  const subtitleRow = { ...row(words["heading.subtitles"](), subtitles, subtitles), ...(pictures ? { pictures } : {}) };
  if (!how) return { notes: version ? [version] : [], rows: [subtitleRow].filter(known) };
  const causes = limitCauses(how, limit);
  const placed = causes ? withLimit(reasons(how, sound, heldByScreen), causes) : reasons(how, sound, heldByScreen);
  const delivered = size(how.picture.width, how.picture.height);
  // A picture the limit converted is named as the setting names sizes, 540p and below included.
  const holds = causes?.picture ? sizeHolding(how.picture) : undefined;
  const here = holds === undefined ? delivered : limitSize(holds);
  const film = asItIs(how.picture.sent) ? delivered : size(how.picture.filmWidth, how.picture.filmHeight);
  const soundRow = row(words["info.sound"](), sound && !soundReplaced(how) ? filmSound(sound) : undefined, sound && soundHere(how, sound), placed.sound);
  const rows = [row(words["info.picture"](), film, here, placed.picture), rangeRow(how, placed.range), soundRow, subtitleRow];
  const said = leftOutDolbyVision(how.picture)
    ? leftOutSummary(how, causes, known(soundRow))
    : (causes && limitSummary(how, causes)) ?? summary(how);
  return {
    summary: said,
    notes: [...placed.file.filter((reason) => reason !== said), ...(version ? [version] : [])],
    rows: rows.filter(known),
  };
}

// "Playing the 1080p version, because the 4K one isn't ready yet." where both sizes are known and differ; otherwise
// only that another version plays.
export function versionPlaying(chosen: Chosen | null | undefined, asked: Picture | null | undefined, playing: Picture | null | undefined): string | undefined {
  if (!chosen) return undefined;
  const askedSize = size(asked?.width, asked?.height);
  const playingSize = size(playing?.width, playing?.height);
  const named = chosen.because === "not-ready" && askedSize && playingSize && askedSize !== playingSize;
  if (named) return words["info.versionNotReady"]({ playing: playingSize, asked: askedSize });
  return words["info.anotherVersion"]();
}
