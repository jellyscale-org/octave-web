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

const formats: Readonly<Record<string, () => string>> = {
  ac3: words["tracks.formatAc3"],
  eac3: words["tracks.formatEac3"],
  truehd: words["tracks.formatTruehd"],
  dts: words["tracks.formatDts"],
  aac: words["tracks.formatAac"],
};

// The profile ffprobe reports names the format more precisely than the codec, which calls DTS-HD MA plain DTS. Only
// the profiles the design names are mapped; any other profile takes the codec's name, and so does the Play answer,
// which gives no profile.
const profiles: Readonly<Record<string, () => string>> = {
  "Dolby Digital": words["tracks.formatAc3"],
  "Dolby Digital Plus": words["tracks.formatEac3"],
  "Dolby Digital Plus + Dolby Atmos": words["tracks.formatEac3"],
  "Dolby TrueHD": words["tracks.formatTruehd"],
  "Dolby TrueHD + Dolby Atmos": words["tracks.formatTruehd"],
  "DTS": words["tracks.formatDts"],
  "DTS-HD MA": words["tracks.formatDtsHdMa"],
  "DTS-HD MA + DTS:X": words["tracks.formatDtsHdMa"],
};

function formatName(codec: string | undefined): string | undefined {
  if (codec === undefined || !Object.hasOwn(formats, codec)) return undefined;
  return formats[codec]?.();
}

function trackFormat(track: Track): string | undefined {
  if (track.profile !== undefined && Object.hasOwn(profiles, track.profile)) return profiles[track.profile]?.();
  return formatName(track.codec);
}

// Atmos is claimed only where the server says the track has it: absent means unknown, never a missing Atmos.
function hasAtmos(track: Track): boolean {
  return track.atmos === true;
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

// The channel layouts the note may name: mono, stereo, 5.1 and 7.1.
const namedLayouts = new Set([1, 2, 6, 8]);

// Only the channels drop: the note names those, never the format, which the device does play. None for a layout the
// note has no word for.
function channelsNote(filmChannels: number | null | undefined, channels: number | undefined): string | undefined {
  if (filmChannels === null || filmChannels === undefined || channels === undefined || filmChannels <= channels) return undefined;
  if (!namedLayouts.has(filmChannels) || !namedLayouts.has(channels)) return undefined;
  return words["tracks.convertedChannelsOnly"]({ filmChannels: channelWords(filmChannels), channels: channelWords(channels) });
}

// The note names what the device can't support and what the viewer will hear, never the result's format.
export function convertedNote(how: How, atmos: boolean): string | undefined {
  if (how.sound.sent === "as-it-is") return undefined;
  const sameFormat = how.sound.codec !== undefined && how.sound.codec === how.sound.filmCodec;
  const fewerChannels = channelsNote(how.sound.filmChannels, how.sound.channels);
  if (!atmos && sameFormat && fewerChannels) return fewerChannels;
  const format = formatName(how.sound.filmCodec);
  if (!format) return words["tracks.convertedUnknownFormat"]();
  const channels = how.sound.channels;
  const filmChannels = how.sound.filmChannels;
  const sameChannels = channels !== undefined && filmChannels !== undefined && channels === filmChannels;
  const resultChannels = channels !== undefined && filmChannels !== undefined && channels !== filmChannels
    ? channelWords(channels)
    : undefined;
  if (atmos && sameChannels && how.sound.filmCodec === how.sound.codec) return words["tracks.convertedOnlyAtmos"]();
  const named = atmos ? `${format} or Atmos` : format;
  if (resultChannels) {
    return atmos
      ? words["tracks.convertedToChannelsWithAtmos"]({ format, channels: resultChannels })
      : words["tracks.convertedToChannels"]({ format, channels: resultChannels });
  }
  return words["tracks.deviceDoesNotSupport"]({ format: named });
}

export function convertedSound(how: How | undefined, atmos: boolean): string | undefined {
  return how ? convertedNote(how, atmos) : undefined;
}

// A browser plays only a file's main sound: any other track, or one in a format the browser doesn't play, the server
// converts once picked.
function noteFor(track: Track, audio: SessionAudio, playingId: string | undefined): string | undefined {
  if (track.id === audio.refusedId) return words["tracks.unavailable"]();
  if (track.id === playingId) return convertedNote(audio.how, hasAtmos(track));
  const format = trackFormat(track);
  const capability = audio.plays.find((sound) => sound.codec === track.codec);
  if (format && !capability) return words["tracks.deviceDoesNotSupport"]({ format });
  // A format this browser plays, but with fewer channels than the track has.
  const fewerChannels = capability && channelsNote(track.channels, capability.maxChannels);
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
