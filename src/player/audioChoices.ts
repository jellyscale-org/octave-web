import type { How } from "../contract/answers.ts";
import type { AudioCapability, Track, TrackDelivery } from "../contract/models.ts";
import { channelWords, sayingOriginal, trackName, trackNames } from "../data/titleDetails.ts";
import { words } from "../words.ts";
import { withPurposes } from "./labels.ts";

// The Audio column of a playback from the server: every audio track of the version playing, the one known to play
// marked, and under each track that loses channels or Atmos, a note saying so.

// The sound a playback sends, for the Audio column.
export interface SessionAudio {
  readonly versionId: string;
  readonly tracks: readonly TrackDelivery[];
  readonly how: How;
  // The sound formats this browser plays from a file, and their most channels, as its statement says.
  readonly plays: readonly AudioCapability[];
  // The track last picked, when the server refused it.
  readonly refusedId?: string;
  // How many picks have been refused, so the same track refused again changes something.
  readonly refusals?: number;
  // The film is starting again and the new Play has not answered, so which track plays isn't known yet.
  readonly asking?: boolean;
  // The track picked that a new Play is on its way with; the one playing goes on until it answers.
  readonly pendingId?: string;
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
  readonly refusals?: number;
  // The track picked that has waited long enough for its Play to say so.
  readonly waitingId?: string;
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
export function formatName(codec: string | undefined, profile?: string): string | undefined {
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
export function formatOf(track: Track): string | undefined {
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

// The channels a sound plays in when they drop; none when none are lost.
function channelsLost(filmChannels: number | null | undefined, channels: number | undefined): number | undefined {
  if (filmChannels === null || filmChannels === undefined || channels === undefined || filmChannels <= channels) return undefined;
  return channels;
}

// The note tells only what the viewer loses: the channels, and Atmos. From 5.1 up, channels alone would let the viewer
// think Atmos survives, so the note says it is gone; stereo and mono never had it. Nothing else is worth saying.
function lossNote(channels: number | undefined, atmosLost: boolean): string | undefined {
  if (channels === undefined) return atmosLost ? words["tracks.playsWithoutAtmos"]() : undefined;
  const named = channelWords(channels);
  if (atmosLost && channels >= 6) return words["tracks.playsInChannelsWithoutAtmos"]({ channels: named });
  return words["tracks.playsInChannels"]({ channels: named });
}

// A converted sound loses Atmos, and the channels where the server sends fewer; the format it is converted to is never
// named.
export function convertedNote(how: How, track: Track | undefined): string | undefined {
  if (how.sound.sent === "as-it-is") return undefined;
  const atmosLost = track !== undefined && hasAtmos(track);
  return lossNote(channelsLost(how.sound.filmChannels, how.sound.channels), atmosLost);
}

// What the browser says it plays decides before a pick: a format it doesn't play loses Atmos, and one it plays with
// fewer channels than the track has loses those, and Atmos with them. A track the server converts for any other reason
// loses nothing the note can name.
function noteFor(track: Track, audio: SessionAudio, playingId: string | undefined): string | undefined {
  if (track.id === playingId) return convertedNote(audio.how, track);
  if (track.id === audio.refusedId) return words["tracks.soundNotPlayed"]();
  const capability = audio.plays.find((sound) => sound.codec === track.codec);
  if (!capability) return lossNote(undefined, hasAtmos(track));
  const lost = channelsLost(track.channels, capability.maxChannels);
  return lost === undefined ? undefined : lossNote(lost, hasAtmos(track));
}

// The names from the title page put the purpose before the format; the Audio column puts it after.
function withoutPurpose(track: Track): Track {
  return { ...track, forced: false, hearingImpaired: false, audioDescription: false, commentary: false };
}

// The title page's name for the track, its format, then every purpose in the design's order.
function labelOf(name: string, track: Track): string {
  const format = formatOf(track);
  const named = format ? words["tracks.withFormat"]({ name, format }) : name;
  return withPurposes(named, {
    audioDescription: track.audioDescription,
    forHardOfHearing: track.hearingImpaired,
    commentary: track.commentary,
  });
}

// Each sound's label, and the name that says it is the same sound in another version's list.
function namedSounds(tracks: readonly Track[]): { track: Track; name: string; label: string }[] {
  const sounds = tracks.filter((track) => track.kind === "audio");
  const names = trackNames(sounds.map(withoutPurpose));
  return sounds.map((track, index) => {
    const name = labelOf(names[index] ?? trackName(track), track);
    return { track, name, label: sayingOriginal(name, track, sounds) };
  });
}

export function audioChoice(tracks: readonly Track[], audio: SessionAudio, choose: (id: string) => void): AudioChoice {
  const playingId = playingTrack(audio.tracks);
  const rows = namedSounds(tracks).map(({ track, label }) => ({ id: track.id, label, note: noteFor(track, audio, playingId) }));
  // The track already playing is no new pick.
  const pick = (id: string) => {
    if (id !== playingId) choose(id);
  };
  return { rows, playingId, refusedId: audio.refusedId, choose: pick };
}

// A chosen sound that couldn't play, and the one playing instead where that is known, named as their rows are.
export interface RefusedSound {
  readonly id: string;
  readonly picked: string;
  readonly previous?: string;
  // The one playing instead isn't known yet.
  readonly asking: boolean;
}

// The film may play on in another version, which doesn't list the sound that failed: it is named from the one that does.
// Nothing failed where that sound, or one of the same name, is what plays.
export function refusedSoundOf(versions: readonly (readonly Track[])[], playing: readonly Track[], audio: SessionAudio): RefusedSound | undefined {
  const soundIn = (tracks: readonly Track[], id: string | undefined) => namedSounds(tracks).find(({ track }) => track.id === id);
  const { refusedId } = audio;
  const picked = [playing, ...versions].map((tracks) => soundIn(tracks, refusedId)).find((sound) => sound !== undefined);
  const previous = soundIn(playing, playingTrack(audio.tracks));
  if (refusedId === undefined || picked === undefined || picked.name === previous?.name) return undefined;
  return { id: refusedId, picked: picked.label, previous: previous?.label, asking: audio.asking === true };
}
