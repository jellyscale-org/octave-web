import type { AudioCapability, How, Track, TrackDelivery } from "../contract/models.ts";
import { channelWords, trackName, trackNames } from "../data/titleDetails.ts";
import { words } from "../words.ts";

// The Audio column of a playback from the server: every audio track of the version playing, the one known to play
// marked, and under each track that won't go out as it is, a note saying what the server does with it.

// The sound a playback sends, for the Audio column.
export interface SessionAudio {
  readonly versionId: string;
  readonly tracks: readonly TrackDelivery[];
  readonly how: How;
  // The sound formats this browser plays from a file, and their most channels, as its statement says.
  readonly plays: readonly AudioCapability[];
  // Whether the viewer may pick a track: the server takes one.
  readonly picks: boolean;
  // The track last picked, when the server refused it.
  readonly refusedId?: string;
}

export interface AudioRow {
  readonly id: string;
  readonly label: string;
  readonly note?: string;
  // Listed but never chosen, as a subtitle this device can't show.
  readonly disabled?: boolean;
}

export interface AudioChoice {
  readonly rows: readonly AudioRow[];
  // The track known to play; none until the Play answer says which.
  readonly playingId?: string;
  // The track last picked, when the server refused it.
  readonly refusedId?: string;
  choose(id: string): void;
}

// The format each codec names; dts and ac3 are named by their profile, and any pcm_* is PCM.
const formats: Readonly<Record<string, () => string>> = {
  eac3: words["tracks.formatEac3"],
  truehd: words["tracks.formatTruehd"],
  aac: words["tracks.formatAac"],
  flac: words["tracks.formatFlac"],
  opus: words["tracks.formatOpus"],
  alac: words["tracks.formatAlac"],
  mp3: words["tracks.formatMp3"],
  vorbis: words["tracks.formatVorbis"],
};

// The profile ffprobe reports names DTS more precisely than the codec, which calls DTS:X and DTS-HD MA plain DTS.
function dtsFormat(profile: string | undefined): string {
  if (profile?.includes("DTS:X")) return words["tracks.formatDtsX"]();
  if (profile === "DTS-HD MA") return words["tracks.formatDtsHdMa"]();
  if (profile === "DTS-HD HRA") return words["tracks.formatDtsHdHra"]();
  return words["tracks.formatDts"]();
}

// Dolby Digital EX only where the profile names it, never from 6.1 channels.
function ac3Format(profile: string | undefined): string {
  const named = profile?.split(/[^A-Za-z]+/).includes("EX") === true;
  return named ? words["tracks.formatAc3Ex"]() : words["tracks.formatAc3"]();
}

// The format a codec and its profile name; none for a codec the design doesn't name, so no codec id shows raw.
function formatName(codec: string | undefined, profile?: string): string | undefined {
  if (codec === undefined) return undefined;
  if (codec === "dts") return dtsFormat(profile);
  if (codec === "ac3") return ac3Format(profile);
  if (codec.startsWith("pcm_")) return words["tracks.formatPcm"]();
  if (!Object.hasOwn(formats, codec)) return undefined;
  return formats[codec]?.();
}

function trackFormat(track: Track): string | undefined {
  return formatName(track.codec, track.profile);
}

const atmosCodecs = new Set(["truehd", "eac3"]);

// Only Dolby TrueHD and Dolby Digital Plus carry Atmos. The server's atmos field decides, false included; where it
// says nothing, a profile that names Atmos does. Nothing is read from a track's title.
export function hasAtmos(track: Track): boolean {
  if (!atmosCodecs.has(track.codec)) return false;
  if (typeof track.atmos === "boolean") return track.atmos;
  return track.profile?.includes("Atmos") === true;
}

// "Dolby TrueHD Atmos"; none for a format the design doesn't name.
function formatOf(track: Track): string | undefined {
  const format = trackFormat(track);
  if (!format || !hasAtmos(track)) return format;
  return words["tracks.formatAtmos"]({ format });
}

// The track that plays: the one the stream carries or, as a browser plays only a file's main sound, the one in the
// file. With none or several, which one plays is not known, so none is.
export function playingTrack(tracks: readonly TrackDelivery[]): string | undefined {
  const sent = tracks.filter((track) => track.delivery === "in-stream" || track.delivery === "in-file");
  return sent.length === 1 ? sent[0]?.trackId : undefined;
}

// The channel layouts the note may name: mono, stereo, 5.1, 6.1 and 7.1.
const namedLayouts = new Set([1, 2, 6, 7, 8]);

// Only the channels drop: the note names those, never the format, which the device does play. None for a layout the
// note has no word for.
function channelsNote(filmChannels: number | null | undefined, channels: number | undefined): string | undefined {
  if (filmChannels === null || filmChannels === undefined || channels === undefined || filmChannels <= channels) return undefined;
  if (!namedLayouts.has(filmChannels) || !namedLayouts.has(channels)) return undefined;
  return words["tracks.convertedChannelsOnly"]({ filmChannels: channelWords(filmChannels), channels: channelWords(channels) });
}

// "This device doesn't support Dolby TrueHD or Atmos, so the server converts it to 5.1.": Atmos joins the format
// when it is lost, and the channels show only when they change.
function formatNote(format: string, atmos: boolean, channels: string | undefined): string {
  if (channels && atmos) return words["tracks.convertedToChannelsWithAtmos"]({ format, channels });
  if (channels) return words["tracks.convertedToChannels"]({ format, channels });
  if (atmos) return words["tracks.deviceDoesNotSupportWithAtmos"]({ format });
  return words["tracks.deviceDoesNotSupport"]({ format });
}

// The note names what the device can't support and what the viewer will hear, never the result's format. The playing
// track's profile names the format as its label does: DTS:X, not DTS.
export function convertedNote(how: How, track: Track | undefined): string | undefined {
  if (how.sound.sent === "as-it-is") return undefined;
  const atmos = track !== undefined && hasAtmos(track);
  const sameFormat = how.sound.codec !== undefined && how.sound.codec === how.sound.filmCodec;
  const fewerChannels = channelsNote(how.sound.filmChannels, how.sound.channels);
  if (!atmos && sameFormat && fewerChannels) return fewerChannels;
  const format = formatName(how.sound.filmCodec, track?.profile);
  if (!format) return words["tracks.convertedUnknownFormat"]();
  const channels = how.sound.channels;
  const filmChannels = how.sound.filmChannels;
  const sameChannels = channels !== undefined && filmChannels !== undefined && channels === filmChannels;
  const resultChannels = channels !== undefined && filmChannels !== undefined && channels !== filmChannels
    ? channelWords(channels)
    : undefined;
  if (atmos && sameChannels && sameFormat) return words["tracks.convertedOnlyAtmos"]();
  return formatNote(format, atmos, resultChannels);
}

export function convertedSound(how: How | undefined, track: Track | undefined): string | undefined {
  return how ? convertedNote(how, track) : undefined;
}

// A browser plays only a file's main sound: any other track, or one in a format the browser doesn't play, the server
// converts once picked.
function noteFor(track: Track, audio: SessionAudio, playingId: string | undefined): string | undefined {
  if (track.id === audio.refusedId) return words["tracks.unavailable"]();
  if (track.id === playingId) return convertedNote(audio.how, track);
  const format = trackFormat(track);
  const atmos = hasAtmos(track);
  const capability = audio.plays.find((sound) => sound.codec === track.codec);
  if (format && !capability) return formatNote(format, atmos, undefined);
  // A format this browser plays, but with fewer channels than the track has; with Atmos, Atmos is lost too.
  const fewerChannels = capability && channelsNote(track.channels, capability.maxChannels);
  if (format && fewerChannels && atmos) return formatNote(format, atmos, channelWords(capability.maxChannels));
  if (fewerChannels) return fewerChannels;
  if (!track.default) return words["tracks.mainTrackOnly"]();
  return undefined;
}

// The purpose comes after the format: "English stereo, Dolby Digital, commentary".
function purposeOf(name: string, track: Track): string {
  if (track.forced) return words["tracks.forced"]({ language: name });
  if (track.hearingImpaired) return words["tracks.forDeaf"]({ language: name });
  if (track.audioDescription) return words["tracks.audioDescription"]({ language: name });
  if (track.commentary) return words["tracks.commentary"]({ language: name });
  return name;
}

// The names from the title page put the purpose before the format; the Audio column puts it after.
function withoutPurpose(track: Track): Track {
  return { ...track, forced: false, hearingImpaired: false, audioDescription: false, commentary: false };
}

// The title page's name for the track, its format, then its purpose. The file's own main track is the title's original
// sound: "English 5.1, AAC, original".
function labelOf(name: string, track: Track): string {
  const format = formatOf(track);
  const named = format ? words["tracks.withFormat"]({ name, format }) : name;
  const marked = purposeOf(named, track);
  return track.default ? words["tracks.original"]({ name: marked }) : marked;
}

export function audioChoice(tracks: readonly Track[], audio: SessionAudio, choose: (id: string) => void): AudioChoice {
  const sounds = tracks.filter((track) => track.kind === "audio");
  const names = trackNames(sounds.map(withoutPurpose));
  const playingId = playingTrack(audio.tracks);
  const rows = sounds.map((track, index) => ({
    id: track.id,
    label: labelOf(names[index] ?? trackName(track), track),
    note: noteFor(track, audio, playingId),
  }));
  // The track already playing is no new pick.
  const pick = (id: string) => {
    if (id !== playingId) choose(id);
  };
  return { rows, playingId, refusedId: audio.refusedId, choose: pick };
}
