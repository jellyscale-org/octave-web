import type { Playback } from "../contract/answers.ts";
import type { SubtitleWishes, Track, Version } from "../contract/models.ts";
import type { Languages, SubtitleMode } from "../data/languagePreferences.ts";
import { canChoose } from "../data/subtitleRule.ts";
import { words } from "../words.ts";
import { knownLanguage, primaryLanguage } from "./labels.ts";

// The profile's languages as soft hints on Play. A hint is never a pick: the server says what plays, and an explicit
// pick, or the viewer's own Off, always wins.

export interface Hints {
  readonly audio?: string;
  readonly subtitles?: string;
}

// The hints, and when subtitles in their language are wanted: the server decides whether the sound needs them.
export interface LanguageWishes extends Hints {
  readonly mode?: SubtitleMode;
}

export interface HintFacts {
  readonly languages: Languages | undefined;
  readonly audioPick: string | undefined;
  readonly subtitlePick: string | undefined;
  // The viewer turned subtitles off or chose a subtitle the stream carries, or one they picked was refused.
  readonly subtitlesChosen: boolean;
}

export interface VersionTracks {
  readonly versionId: string;
  readonly tracks: readonly Track[];
}

// Each version's tracks of one kind.
export function tracksByVersion(versions: readonly Version[], kind: Track["kind"]): VersionTracks[] {
  return versions.map((version) => ({ versionId: version.id, tracks: (version.tracks ?? []).filter((track) => track.kind === kind) }));
}

// The tracks, of one kind, of each version that might play: the one asked for, or else each the server may choose.
export function tracksOfVersions(versions: readonly VersionTracks[] | undefined, versionId: string | undefined): readonly (readonly Track[])[] {
  const asked = versions?.find((version) => version.versionId === versionId);
  if (asked !== undefined) return [asked.tracks];
  return (versions ?? []).map((version) => version.tracks);
}

export function sameLanguage(first: string | null | undefined, second: string): boolean {
  const primary = primaryLanguage(first);
  return primary !== undefined && primary === primaryLanguage(second);
}

// The sound of the film itself: no commentary and no description.
function plainSounds(tracks: readonly Track[]): Track[] {
  return tracks.filter((track) => !track.commentary && !track.audioDescription);
}

// The film's own sounds inside the file, the only ones the server starts with unasked.
function ownSounds(tracks: readonly Track[]): Track[] {
  return plainSounds(tracks).filter((track) => !track.beside);
}

// The tracks of one version that are the saved language: an exact language before a shared base language, never a
// commentary or description.
function soundsIn(tracks: readonly Track[], language: string): Track[] {
  const sounds = plainSounds(tracks);
  const exact = sounds.filter((track) => track.language?.toLowerCase() === language.toLowerCase());
  return exact.length > 0 ? exact : sounds.filter((track) => sameLanguage(track.language, language));
}

// The track a version plays by default: of those inside the file, the one marked, else the first, whatever kind of
// sound it is.
export function defaultSound(tracks: readonly Track[]): Track | undefined {
  const inside = tracks.filter((track) => !track.beside);
  return inside.find((track) => track.default) ?? inside[0];
}

// The sound the server plays when asked for none: the one marked original, the default before the others, unless the
// film has the saved language.
// shortcut: the server keeps the default where it can't send the original, which only Play's answer can say.
export function originalSound(saved: string | null | undefined, tracks: readonly Track[]): string | undefined {
  const sounds = ownSounds(tracks);
  if (saved && sounds.some((track) => sameLanguage(track.language, saved))) return undefined;
  return defaultSound(sounds.filter((track) => track.original === true))?.id;
}

function audioHint(facts: HintFacts): string | undefined {
  if (facts.audioPick !== undefined) return undefined;
  return facts.languages?.audio ?? undefined;
}

// The sound a version is expected to start with when none is picked: the saved language's, else the original.
export function expectedSound(saved: string | undefined, tracks: readonly Track[]): Track | undefined {
  const inSaved = saved ? soundsIn(ownSounds(tracks), saved)[0] : undefined;
  const original = originalSound(saved, tracks);
  return inSaved ?? tracks.find((track) => track.id === original);
}

function subtitleHint({ languages, subtitlePick, subtitlesChosen }: HintFacts): Pick<LanguageWishes, "subtitles" | "mode"> {
  if (subtitlePick !== undefined || subtitlesChosen) return {};
  if (languages === undefined || languages.subtitles === "off" || languages.subtitleLanguage === null) return {};
  return { subtitles: languages.subtitleLanguage, mode: languages.subtitles };
}

export function hintsFor(facts: HintFacts): LanguageWishes {
  const audio = audioHint(facts);
  return { ...(audio === undefined ? {} : { audio }), ...subtitleHint(facts) };
}

// The languages to speak of as the film plays: not one for subtitles the server says the sound doesn't need, or that
// the viewer has turned off.
export function hintsToTell({ audio, subtitles }: Hints, wishes: SubtitleWishes | undefined, turnedOff: boolean): Hints {
  const untold = subtitles === undefined || turnedOff || wishes?.language === "not-needed";
  return { ...(audio === undefined ? {} : { audio }), ...(untold ? {} : { subtitles }) };
}

// The sound an answer plays: the one it names, else the version's default.
export function heardSound(playback: Playback, versions: readonly VersionTracks[] | undefined): Track | undefined {
  const tracks = versions?.find((version) => version.versionId === playback.versionId)?.tracks ?? [];
  const named = playback.selectedAudioTrackId;
  return named === undefined ? defaultSound(tracks) : tracks.find((track) => track.id === named);
}

// What became of the saved language a Play sent, where the version playing has it: the track playing it, else the one
// that should have. Judged by the named track's language, as an answer names a sound whether or not it is the wished one.
export function savedSoundHeard(playback: Playback, versions: readonly VersionTracks[] | undefined, language: string | undefined) {
  if (language === undefined) return undefined;
  const tracks = versions?.find((version) => version.versionId === playback.versionId)?.tracks ?? [];
  const wanted = soundsIn(tracks, language)[0];
  if (!wanted) return undefined;
  const heard = heardSound(playback, versions);
  if (!heard || !sameLanguage(heard.language, language)) return { id: wanted.id, met: false, byDefault: false };
  return { id: heard.id, met: true, byDefault: heard === defaultSound(tracks) };
}

export interface UnmetNotes {
  readonly audio?: string;
  readonly subtitles?: string;
}

// What a hint could not be met with, said of the film itself: it has no sound in that language, or no subtitle in it
// that this device can show. A text copy of a picture track is never one a hint lands on, so where one is all there is,
// the line says so.
export function unmetNotes(hinted: Hints, tracks: readonly Track[], kind: string): UnmetNotes {
  const sounds = plainSounds(tracks.filter((track) => track.kind === "audio"));
  const showable = tracks.filter((track) => track.kind === "subtitle" && canChoose(track));
  const subtitles = showable.filter((track) => track.derivedFrom === undefined);
  const soundLanguage = hinted.audio;
  const subtitleLanguage = hinted.subtitles;
  const noSound = soundLanguage !== undefined && !sounds.some((track) => sameLanguage(track.language, soundLanguage));
  const noSubtitles = subtitleLanguage !== undefined && !subtitles.some((track) => sameLanguage(track.language, subtitleLanguage));
  // The profile may keep a language this browser has no name for; there is nothing to say about one that can't be named.
  const soundName = knownLanguage(soundLanguage);
  const subtitleName = knownLanguage(subtitleLanguage);
  return {
    ...(noSound && soundName ? { audio: words["tracks.noAudioInLanguage"]({ language: soundName, kind }) } : {}),
    ...(noSubtitles && subtitleName ? { subtitles: subtitlesNote(subtitleLanguage, subtitleName, showable) } : {}),
  };
}

function subtitlesNote(language: string, name: string, showable: readonly Track[]): string {
  const copied = showable.some((track) => track.derivedFrom !== undefined && sameLanguage(track.language, language));
  return copied ? words["tracks.subtitlesTextCopy"]({ language: name }) : words["tracks.noSubtitlesInLanguage"]({ language: name });
}
