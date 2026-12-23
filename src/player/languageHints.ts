import type { Track, Version } from "../contract/models.ts";
import type { Languages } from "../data/languagePreferences.ts";
import { canChoose } from "../data/subtitleRule.ts";
import { words } from "../words.ts";
import { knownLanguage, primaryLanguage } from "./labels.ts";

// The profile's languages as soft hints on Play. A hint is never a pick: the server says what plays, and an explicit
// pick, or the viewer's own Off, always wins.

export interface Hints {
  readonly audio?: string;
  readonly subtitles?: string;
}

// Which hints identity says Play takes.
export interface HintFields {
  readonly audio: boolean;
  readonly subtitles: boolean;
}

export interface HintFacts {
  readonly languages: Languages | undefined;
  readonly fields: HintFields;
  readonly audioPick: string | undefined;
  readonly subtitlePick: string | undefined;
  // The viewer turned subtitles off, or chose a subtitle the stream carries.
  readonly subtitlesChosen: boolean;
  // The device lets the server choose its sound: the device statement says so, and this one does not on the web.
  readonly audioHintTakesEffect: boolean;
  // The audio tracks of each version that might play: one where a version is asked for, else every ready one.
  readonly audioTracks: readonly (readonly Track[])[];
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

function sameLanguage(first: string | null | undefined, second: string): boolean {
  const primary = primaryLanguage(first);
  return primary !== undefined && primary === primaryLanguage(second);
}

// The sound of the film itself: no commentary and no description.
function plainSounds(tracks: readonly Track[]): Track[] {
  return tracks.filter((track) => !track.commentary && !track.audioDescription);
}

// The language one version is expected to play in: the viewer's pick, else the hinted language where the hint takes
// effect and the version has it, else the track the file plays by default.
function expectedIn(tracks: readonly Track[], audioPick: string | undefined, audioHint: string | undefined): string | null | undefined {
  if (audioPick !== undefined) return tracks.find((track) => track.id === audioPick)?.language;
  const sounds = plainSounds(tracks);
  const hinted = audioHint === undefined ? undefined : sounds.find((track) => sameLanguage(track.language, audioHint));
  return (hinted ?? sounds.find((track) => track.default) ?? sounds[0])?.language;
}

// The language the film is expected to play in, where every version that might play with the pick agrees on one. None
// where that isn't known, which counts as a different language.
function expectedAudio(facts: HintFacts, audioHint: string | undefined): string | null | undefined {
  const candidates = facts.audioPick === undefined ? facts.audioTracks : facts.audioTracks.filter((tracks) => tracks.some((track) => track.id === facts.audioPick));
  const languages = candidates.map((tracks) => primaryLanguage(expectedIn(tracks, facts.audioPick, audioHint)));
  const [first] = languages;
  return languages.every((language) => language === first) ? first : undefined;
}

// The tracks of one version that are the saved language: an exact language before a shared base language, never a
// commentary or description.
function soundsIn(tracks: readonly Track[], language: string): Track[] {
  const sounds = plainSounds(tracks);
  const exact = sounds.filter((track) => track.language?.toLowerCase() === language.toLowerCase());
  return exact.length > 0 ? exact : sounds.filter((track) => sameLanguage(track.language, language));
}

// The track a version plays by default: the one marked, else the first, whatever kind of sound it is.
function defaultSound(tracks: readonly Track[]): Track | undefined {
  return tracks.find((track) => track.default) ?? tracks[0];
}

// The track a saved audio language asks for on a browser, which can't choose a sound inside a file, so the server must
// send it as an exact pick: the first declared on a tie. The version the server is expected to play, the first, decides:
// none where it already plays that language by default (the film goes out as it is), else its track for it. A first
// version without the language leaves it to the first version that plays it by default, else the first that has it.
// shortcut: Play doesn't say which version it would choose before it chooses, so the first listed stands for it; with
// the server choosing another, the pick can hold the film to a version that converts, or miss the language.
export function savedSound(language: string | null | undefined, versions: readonly (readonly Track[])[]): string | undefined {
  if (!language) return undefined;
  const holding = versions.map((tracks) => ({ tracks, matches: soundsIn(tracks, language) })).filter(({ matches }) => matches.length > 0);
  const expected = holding.find(({ tracks }) => tracks === versions[0]);
  if (expected) return playsByDefault(expected) ? undefined : expected.matches[0]?.id;
  const direct = holding.find(playsByDefault);
  if (direct) return defaultSound(direct.tracks)?.id;
  return holding[0]?.matches[0]?.id;
}

function playsByDefault({ tracks, matches }: { tracks: readonly Track[]; matches: readonly Track[] }): boolean {
  return matches.some((track) => track === defaultSound(tracks));
}

function audioHint(facts: HintFacts): string | undefined {
  if (!facts.fields.audio || facts.audioPick !== undefined) return undefined;
  return facts.languages?.audio ?? undefined;
}

function subtitleHint(facts: HintFacts, audio: string | undefined): string | undefined {
  const { languages } = facts;
  if (!facts.fields.subtitles || facts.subtitlePick !== undefined || facts.subtitlesChosen) return undefined;
  if (languages === undefined || languages.subtitles === "off" || languages.subtitleLanguage === null) return undefined;
  if (languages.subtitles === "always") return languages.subtitleLanguage;
  const heard = expectedAudio(facts, facts.audioHintTakesEffect ? audio : undefined);
  return sameLanguage(heard, languages.subtitleLanguage) ? undefined : languages.subtitleLanguage;
}

export function hintsFor(facts: HintFacts): Hints {
  const audio = audioHint(facts);
  const subtitles = subtitleHint(facts, audio);
  return {
    ...(audio === undefined ? {} : { audio }),
    ...(subtitles === undefined ? {} : { subtitles }),
  };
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
  const subtitles = showable.filter((track) => track.derived !== true);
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
  const copied = showable.some((track) => track.derived === true && sameLanguage(track.language, language));
  return copied ? words["tracks.subtitlesTextCopy"]({ language: name }) : words["tracks.noSubtitlesInLanguage"]({ language: name });
}
