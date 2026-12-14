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

function formatName(codec: string | undefined): string | undefined {
  if (codec === undefined || !Object.hasOwn(formats, codec)) return undefined;
  return formats[codec]?.();
}

// shortcut: getTitle has no Atmos field, so Atmos is read from the track's own title; read the field once the contract
// has one.
function hasAtmos(track: Track): boolean {
  return /\batmos\b/i.test(track.title ?? "");
}

// "Dolby TrueHD Atmos"; none for a format the design doesn't name.
function formatOf(track: Track): string | undefined {
  const format = formatName(track.codec);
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
function soundName(codec: string | undefined, channels: number | undefined): string | undefined {
  const format = formatName(codec);
  const layout = channels ? channelWords(channels) : undefined;
  if (format && layout) return words["tracks.formatWithChannels"]({ format, channels: layout });
  return format ?? layout;
}

// What the device gets: "stereo" or "mono" alone, else the format and its channels.
function sentSound(sound: HowSound): string | undefined {
  if (sound.codec === undefined) return undefined;
  if (sound.channels !== undefined && sound.channels > 0 && sound.channels <= 2) return channelWords(sound.channels);
  return soundName(sound.codec, sound.channels);
}

// How the playing track is converted, from the film's own track and the Play answer; none when its sound goes as it
// is. A value the contract may add later counts as converted. The film's sound is named only by a format the design
// names; any other takes the general wording.
export function convertedNote(track: Track | undefined, how: How): string | undefined {
  if (how.sound.sent === "as-it-is") return undefined;
  const from = track && formatName(track.codec) ? soundName(track.codec, track.channels ?? undefined) : undefined;
  const to = sentSound(how.sound);
  // The server's converted sound carries no Atmos, so a film sound with Atmos loses it.
  if (from && to && track && hasAtmos(track)) return words["tracks.convertedFromToWithoutAtmos"]({ from, to });
  if (from && to) return words["tracks.convertedFromTo"]({ from, to });
  if (how.why.includes("fewer-channels")) return words["tracks.convertedFewerChannels"]();
  return words["tracks.convertedToPlay"]();
}

// A browser plays only a file's main sound: any other track, or one in a format the browser doesn't play, the server
// converts once picked.
function noteFor(track: Track, audio: SessionAudio, playingId: string | undefined): string | undefined {
  if (track.id === audio.refusedId) return words["tracks.unavailable"]();
  if (track.id === playingId) return convertedNote(track, audio.how);
  const format = formatName(track.codec);
  if (format && !audio.plays.includes(track.codec)) return words["tracks.browserDoesNotPlay"]({ format });
  if (!track.default) return words["tracks.mainTrackOnly"]();
  return undefined;
}

// The title page's name for the track, then its format: "English 7.1, Dolby TrueHD Atmos".
function labelOf(name: string, track: Track): string {
  const format = formatOf(track);
  return format ? words["tracks.withFormat"]({ name, format }) : name;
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
