import type { Playback } from "../contract/answers.ts";
import type { Track } from "../contract/models.ts";
import type { CatalogResult } from "../data/catalog.ts";
import { canChoose } from "../data/subtitleRule.ts";
import { primaryLanguage } from "./labels.ts";
import { defaultSound, expectedSound, heardSound, type Hints, type VersionTracks } from "./languageHints.ts";
import { trackRefused } from "./playbackAnswer.ts";

// How long a film waits on the second Play that names its signs. A server answers the Play just before it in a round
// trip, so only one in trouble takes this long, and the film then starts without them.
export const forcedLimitMs = 1500;

// The signs and foreign words track a play shows by itself, in the language of the sound playing. Only the server's own
// mark counts: a title's words also name songs and full tracks, and either showing by itself is worse than nothing. Nor
// does a file beside the film show by itself.
export function forcedSubtitle(sound: Track | undefined, tracks: readonly Track[]): string | undefined {
  const spoken = sound?.language?.toLowerCase();
  const language = primaryLanguage(spoken);
  if (language === undefined) return undefined;
  // Text before pictures, then the sound's own code before another of its language, then one without help for hearing;
  // the first declared on a tie.
  const rank = (track: Track) => 4 * Number(!track.text) + 2 * Number(track.language?.toLowerCase() !== spoken) + Number(track.hearingImpaired);
  return tracks
    .filter((track) => track.kind === "subtitle" && track.forced && !track.beside && canChoose(track) && track.derivedFrom === undefined && !track.commentary)
    .filter((track) => primaryLanguage(track.language) === language)
    .sort((first, second) => rank(first) - rank(second))[0]?.id;
}

function tracksOf(versions: readonly VersionTracks[] | undefined, versionId: string | undefined): readonly Track[] {
  return versions?.find((version) => version.versionId === versionId)?.tracks ?? [];
}

interface TitleTracks {
  readonly audioOf?: readonly VersionTracks[];
  readonly subtitlesOf?: readonly VersionTracks[];
}

// The signs of the sound a Play's answer plays, in the version it plays.
function forcedFor(playback: Playback, { audioOf, subtitlesOf }: TitleTracks): string | undefined {
  return forcedSubtitle(heardSound(playback, audioOf), tracksOf(subtitlesOf, playback.versionId));
}

// The signs a Play can name before it is answered. Naming a track holds the server to the versions that have it, so only
// where one version was asked for or only one is ready.
export function forcedAhead(
  { audioOf, subtitlesOf }: TitleTracks,
  versionId: string | undefined,
  audioPick: string | undefined,
  savedAudio: string | undefined,
): string | undefined {
  const only = subtitlesOf?.length === 1 ? subtitlesOf[0]?.versionId : undefined;
  const version = versionId ?? only;
  const sounds = tracksOf(audioOf, version);
  const sound = audioPick === undefined
    ? expectedSound(savedAudio, sounds) ?? defaultSound(sounds)
    : sounds.find((track) => track.id === audioPick);
  return forcedSubtitle(sound, tracksOf(subtitlesOf, version));
}

interface SubtitleRow {
  readonly id: string;
  readonly language?: string;
  readonly forced?: boolean;
  readonly textCopy?: boolean;
  readonly disabled?: boolean;
}

// The subtitle C turns on: the one last played, else the full track in the sound's language, else the first full one.
// Signs that showed by themselves are not one the viewer had on, so they come back only where there is no full track to
// turn on instead. A text copy is never turned on for them.
export function subtitleForC(rows: readonly SubtitleRow[], lastPlayed: string | undefined, handPicked: ReadonlySet<string>, sound: string | undefined): string | undefined {
  const playable = rows.filter((row) => !row.disabled);
  const last = playable.find((row) => row.id === lastPlayed);
  if (last && (!last.forced || handPicked.has(last.id))) return last.id;
  const full = playable.filter((row) => !row.forced && !row.textCopy);
  const language = primaryLanguage(sound);
  return (full.find((row) => language !== undefined && primaryLanguage(row.language) === language) ?? full[0] ?? last)?.id;
}

// The answer, or nothing once the wait is over.
function answeredWithin<Answer>(answer: Promise<Answer>, ms: number): Promise<Answer | undefined> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(undefined), ms);
    void answer.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

// A Play's answer and what it was hinted, with the signs the server refused, or didn't send, where it did.
export interface Answered {
  readonly playback: Playback;
  readonly hints: Hints;
  readonly refused?: string;
  readonly missed?: string;
}

export interface SecondPlay {
  // Play again for the answered version, sound and place, naming the signs.
  readonly ask: (answered: Playback, signs: string) => Promise<CatalogResult<Playback>>;
  readonly playable: (answer: CatalogResult<Playback>) => boolean;
  readonly current: () => boolean;
  readonly end: (id: string) => void;
}

// The answer with the signs of the sound it plays. Where it has no subtitle, Play is asked once more while nothing of
// it is opened; the film plays from the first answer whenever the second doesn't come back, promptly, with the signs.
export async function withSigns(first: Answered, title: TitleTracks, ahead: string | undefined, plays: SecondPlay): Promise<Answered> {
  const signs = forcedFor(first.playback, title);
  // Signs named before the answer may belong to a sound it turned out not to play.
  const guessedWrong = ahead !== undefined && first.playback.selectedSubtitleTrackId === ahead && ahead !== signs;
  const answered = guessedWrong ? { ...first, playback: { ...first.playback, selectedSubtitleTrackId: undefined } } : first;
  if (signs === undefined || answered.playback.selectedSubtitleTrackId !== undefined) return answered;
  const asking = plays.ask(answered.playback, signs);
  const answer = await answeredWithin(asking, forcedLimitMs).catch(() => undefined);
  if (answer?.kind === "ok" && answer.value.selectedSubtitleTrackId === signs && plays.current() && plays.playable(answer)) {
    plays.end(first.playback.id);
    return { playback: answer.value, hints: first.hints };
  }
  void asking.then((late) => late.kind === "ok" && plays.end(late.value.id), () => undefined);
  if (answer !== undefined && trackRefused(answer)) return { ...answered, refused: signs };
  return { ...answered, missed: signs };
}
