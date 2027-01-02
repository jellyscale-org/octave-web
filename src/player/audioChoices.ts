import type { How } from "../contract/answers.ts";
import type { AudioCapability, Track, TrackDelivery, VideoCapability } from "../contract/models.ts";
import { channelWords, hasAtmos, soundNames } from "../data/soundNames.ts";
import { sayingOriginal } from "../data/titleDetails.ts";
import { words } from "../words.ts";

// The Audio column of a playback from the server: every audio track of the version playing, the one known to play
// marked, and under each track that loses channels or Atmos, a note saying so.

// The sound a playback sends, for the Audio column.
export interface SessionAudio {
  readonly versionId: string;
  readonly tracks: readonly TrackDelivery[];
  readonly how: How;
  // The sound formats this browser plays from a file, and their most channels, as its statement says.
  readonly plays: readonly AudioCapability[];
  // The pictures that statement named, which hold what the browser said of the screen at this Play.
  readonly pictures?: readonly VideoCapability[];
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
  // The line beneath a commentary's name.
  readonly detail?: string;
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

// Each sound's rows, and the name that says it is the same sound in another version's list.
function namedSounds(tracks: readonly Track[]): { track: Track; name: string; label: string; detail?: string }[] {
  const sounds = tracks.filter((track) => track.kind === "audio");
  return soundNames(sounds).map(({ track, label, detail }) => (
    { track, name: `${label}\n${detail}`, label: sayingOriginal(label, track, sounds), detail }
  ));
}

export function audioChoice(tracks: readonly Track[], audio: SessionAudio, choose: (id: string) => void): AudioChoice {
  const playingId = playingTrack(audio.tracks);
  const rows = namedSounds(tracks).map(({ track, label, detail }) => ({ id: track.id, label, detail, note: noteFor(track, audio, playingId) }));
  // The track already playing is no new pick, unless another is on its way: then it takes that one back.
  const pick = (id: string) => {
    if (id !== playingId || audio.pendingId !== undefined) choose(id);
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
