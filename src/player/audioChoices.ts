import type { How, HowSound, Track, TrackDelivery } from "../contract/models.ts";
import { channelWords, trackName, trackNames } from "../data/titleDetails.ts";
import { words } from "../words.ts";

// The Audio column of a playback from the server: every audio track of the version playing, the one known to play
// marked, and under each track that won't go out as it is, a note saying what the server does with it.

// The sound a playback sends, for the Audio column.
export interface SessionAudio {
  readonly versionId: string;
  readonly tracks: readonly TrackDelivery[];
  readonly how: How;
  // The sound formats this browser plays from a file, as its statement says.
  readonly plays: readonly string[];
  // Whether the viewer may pick a track: the server takes one.
  readonly picks: boolean;
  // The track last picked, when the server refused it.
  readonly refusedId?: string;
}

export interface AudioRow {
  readonly id: string;
  readonly label: string;
  readonly note?: string;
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

// "Dolby TrueHD 7.1"; a format with no name here goes by its channels alone.
function soundName(format: string | undefined, channels: number | null | undefined): string | undefined {
  const layout = channels ? channelWords(channels) : undefined;
  if (format && layout) return words["tracks.formatWithChannels"]({ format, channels: layout });
  return format ?? layout;
}

// What the device gets: "stereo" or "mono" alone, else the format and its channels.
function sentSound(sound: HowSound): string | undefined {
  if (sound.codec === undefined) return undefined;
  if (sound.channels !== undefined && sound.channels > 0 && sound.channels <= 2) return channelWords(sound.channels);
  return soundName(formatName(sound.codec), sound.channels);
}

// How the playing track is converted, from the film's own track and the Play answer; none when its sound goes as it
// is. A value the contract may add later counts as converted. The film's sound is named only by a format the design
// names; any other takes the general wording.
export function convertedNote(track: Track | undefined, how: How): string | undefined {
  if (how.sound.sent === "as-it-is") return undefined;
  const fromFormat = track ? trackFormat(track) : undefined;
  const from = fromFormat ? soundName(fromFormat, track?.channels) : undefined;
  const to = sentSound(how.sound);
  // The server's converted sound carries no Atmos, so a film sound with Atmos loses it.
  if (from && to && track && hasAtmos(track)) return words["tracks.convertedFromToWithoutAtmos"]({ from, to });
  if (from && to) return words["tracks.convertedFromTo"]({ from, to });
  if (how.why.includes("fewer-channels")) return words["tracks.convertedFewerChannels"]();
  return words["tracks.convertedToPlay"]();
}

// A track that goes out as it is has no note in the list; once it plays, its row says what may go wrong. Stereo, mono
// and audio-description tracks keep quiet, and so does a format the design doesn't name.
function sentAsItIsNote(track: Track, how: How): string | undefined {
  if (how.sound.sent !== "as-it-is") return undefined;
  if (track.audioDescription) return undefined;
  if (track.channels === null || track.channels <= 2) return undefined;
  const format = trackFormat(track);
  if (!format) return undefined;
  return words["tracks.sentAsItIs"]({ format });
}

// A browser plays only a file's main sound: any other track, or one in a format the browser doesn't play, the server
// converts once picked.
function noteFor(track: Track, audio: SessionAudio, playingId: string | undefined): string | undefined {
  if (track.id === audio.refusedId) return words["tracks.unavailable"]();
  if (track.id === playingId) return convertedNote(track, audio.how) ?? sentAsItIsNote(track, audio.how);
  const format = trackFormat(track);
  if (format && !audio.plays.includes(track.codec)) return words["tracks.browserDoesNotPlay"]({ format });
  if (!track.default) return words["tracks.mainTrackOnly"]();
  return undefined;
}

// The title page's name for the track, then its format: "English 7.1, Dolby TrueHD Atmos". The file's own main track
// is the title's original sound, and its row says so: "English 5.1, AAC, original".
function labelOf(name: string, track: Track): string {
  const format = formatOf(track);
  const named = format ? words["tracks.withFormat"]({ name, format }) : name;
  return track.default ? words["tracks.original"]({ name: named }) : named;
}

export function audioChoice(tracks: readonly Track[], audio: SessionAudio, choose: (id: string) => void): AudioChoice {
  const sounds = tracks.filter((track) => track.kind === "audio");
  const names = trackNames(sounds);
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
