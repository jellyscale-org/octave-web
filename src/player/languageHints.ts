import type { Playback } from "../contract/answers.ts";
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

export interface HintFacts {
  readonly languages: Languages | undefined;
  readonly audioPick: string | undefined;
  readonly subtitlePick: string | undefined;
  // The viewer turned subtitles off or chose a subtitle the stream carries, or one they picked was refused.
  readonly subtitlesChosen: boolean;
  // The audio tracks of each version that might play: every ready one, as the server may play another than asked.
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

// The sound the server plays when asked for none: the one marked original, the default before the others, unless the
// film has the saved language.
// shortcut: the server keeps the default where it can't send the original, which only Play's answer can say.
export function originalSound(saved: string | null | undefined, tracks: readonly Track[]): string | undefined {
  const sounds = ownSounds(tracks);
  if (saved && sounds.some((track) => sameLanguage(track.language, saved))) return undefined;
  return defaultSound(sounds.filter((track) => track.original === true))?.id;
}

function playsByDefault({ tracks, matches }: { tracks: readonly Track[]; matches: readonly Track[] }): boolean {
  return matches.some((track) => track === defaultSound(tracks));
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

// The sounds a Play could start with: the one picked, else for each version that might play, the one it is expected to
// start with and its default, which the server keeps where it can't send the other. A further dub is neither.
function startingSounds(facts: HintFacts): readonly (Track | undefined)[] {
  if (facts.audioPick !== undefined) return [facts.audioTracks.flat().find((track) => track.id === facts.audioPick)];
  return facts.audioTracks.flatMap((tracks) => {
    const byDefault = defaultSound(tracks);
    return [byDefault, expectedSound(audioHint(facts), tracks) ?? byDefault];
  });
}

// No sound this Play could start with is another language. One that isn't known may be.
function onlyHeardIn(facts: HintFacts, language: string): boolean {
  const sounds = startingSounds(facts);
  return sounds.length > 0 && sounds.every((sound) => sameLanguage(sound?.language, language));
}

// Which sound plays is known only from Play's answer, so subtitles that may be needed are hinted before it and settled
// after it: asking then would start the film again.
function subtitleHint(facts: HintFacts): string | undefined {
  const { languages } = facts;
  if (facts.subtitlePick !== undefined || facts.subtitlesChosen) return undefined;
  if (languages === undefined || languages.subtitles === "off" || languages.subtitleLanguage === null) return undefined;
  if (languages.subtitles === "when-needed" && onlyHeardIn(facts, languages.subtitleLanguage)) return undefined;
  return languages.subtitleLanguage;
}

export function hintsFor(facts: HintFacts): Hints {
  const audio = audioHint(facts);
  const subtitles = subtitleHint(facts);
  return {
    ...(audio === undefined ? {} : { audio }),
    ...(subtitles === undefined ? {} : { subtitles }),
  };
}

// The sound an answer plays: the one it names, else the version's default.
export function heardSound(playback: Playback, versions: readonly VersionTracks[] | undefined): Track | undefined {
  const tracks = versions?.find((version) => version.versionId === playback.versionId)?.tracks ?? [];
  const named = playback.selectedAudioTrackId;
  return named === undefined ? defaultSound(tracks) : tracks.find((track) => track.id === named);
}

// For when needed, subtitles aren't wanted where the sound is already in their language. A sound whose language isn't
// known counts as another.
function understood(sound: Track | undefined, languages: Languages | undefined, hinted: string): boolean {
  return languages?.subtitles === "when-needed" && sameLanguage(sound?.language, hinted);
}

// The track a subtitle hint lands on, in the server's order: the language as saved before one sharing its base, then a
// full track before a hearing-impaired one and a forced or signs one last, the first declared on a tie. Text and
// pictures rank together, only among those this browser can show: never a text copy.
// shortcut: a file beside the film is never foreseen, as the server doesn't yet choose one by language; name it here
// once it does.
// shortcut: on a direct file the server considers only text, so where a picture track is named here the text track after
// it starts, or none; only Play's answer says how the file is sent, so tell them apart once that is known beforehand.
function hintedSubtitle(hinted: string, tracks: readonly Track[]): Track | undefined {
  const base = (code: string) => code.split("-")[0];
  const signs = (title: string) => title.toLowerCase().split(/[^\p{L}\p{N}]+/u).some((word) => word === "forced" || word === "signs");
  const rank = (track: Track) => (track.language === hinted ? 0 : 3) + (track.forced || signs(track.title ?? "") ? 2 : Number(track.hearingImpaired));
  return tracks
    .filter((track) => track.kind === "subtitle" && !track.beside && canChoose(track) && track.derivedFrom === undefined)
    .filter((track) => base(track.language ?? "") === base(hinted))
    .sort((first, second) => rank(first) - rank(second))[0];
}

// The subtitle a Play is expected to start from the hint it would send; `version` holds the tracks of the version
// expected to play.
export function foreseenSubtitle(facts: HintFacts, version: readonly Track[]): string | undefined {
  const hinted = hintsFor(facts).subtitles;
  if (hinted === undefined) return undefined;
  const sounds = version.filter((track) => track.kind === "audio");
  const asked = facts.audioPick ?? originalSound(facts.languages?.audio, sounds);
  const sound = sounds.find((track) => track.id === asked) ?? defaultSound(sounds);
  if (understood(sound, facts.languages, hinted)) return undefined;
  return hintedSubtitle(hinted, version)?.id;
}

// Play's answer with its subtitle left off where it isn't wanted: the viewer has turned subtitles off or chosen one the
// stream carries since it was asked, or wanted the hinted one only for another language and the sound is theirs. A
// sound whose language isn't known counts as another.
export function neededSubtitles(
  playback: Playback,
  hints: Hints,
  languages: Languages | undefined,
  versions: readonly VersionTracks[] | undefined,
  turnedOff: boolean,
): { readonly playback: Playback; readonly hints: Hints } {
  const hinted = hints.subtitles;
  const unwanted = hinted !== undefined && understood(heardSound(playback, versions), languages, hinted);
  if (!turnedOff && !unwanted) return { playback, hints };
  return { playback: { ...playback, selectedSubtitleTrackId: undefined }, hints: hints.audio === undefined ? {} : { audio: hints.audio } };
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
