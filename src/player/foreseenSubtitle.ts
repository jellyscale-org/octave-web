import type { Track } from "../contract/models.ts";
import type { Languages } from "../data/languagePreferences.ts";
import { canChoose } from "../data/subtitleRule.ts";
import { defaultSound, expectedSound, hintsFor, sameLanguage } from "./languageHints.ts";

// The title page's guess at the subtitle a Play will show by itself. Only Play's answer says it, and the page speaks
// before any Play.
// shortcut: this repeats the server's order; drop it once the server tells a title page what Play would choose.

function titleSays(track: Track, ...wanted: readonly string[]): boolean {
  return (track.title ?? "").toLowerCase().split(/[^\p{L}\p{N}]+/u).some((word) => wanted.includes(word));
}

// A title that also speaks of a full track, or says it has no signs, as "Full + Signs" or "Non-forced", isn't one of signs.
const signsTitle = (track: Track) =>
  titleSays(track, "signs", "songs", "forced") && !titleSays(track, "full", "complete", "dialogue", "with", "without", "non", "no", "sdh");
const isCommentary = (track: Track) => track.commentary || titleSays(track, "commentary");
const isSigns = (track: Track) => track.forced || signsTitle(track);

function lowest(tracks: readonly Track[], rank: (track: Track) => number): Track | undefined {
  return [...tracks].sort((first, second) => rank(first) - rank(second))[0];
}

// A full track, one for the hard of hearing, one whose title says signs, then one the file marks forced.
function kindRank(track: Track): number {
  if (track.forced) return 3;
  return isSigns(track) ? 2 : Number(track.hearingImpaired);
}

// The track a wish for a language lands on: the language as saved before one sharing its base, then by kind, then text
// before pictures, the first declared on a tie. A text file beside the film stands in where the film has no full track
// in the language, ahead of any signs inside.
function inLanguage(wanted: string, showable: readonly Track[]): Track | undefined {
  const base = (code: string) => code.split("-")[0];
  const matching = showable.filter((track) => base(track.language ?? "") === base(wanted));
  const inside = matching.filter((track) => !track.beside);
  const beside = matching.filter((track) => track.beside && !isSigns(track));
  const pool = beside.length > 0 && inside.every(isSigns) ? beside : inside;
  return lowest(pool, (track) => 8 * Number(track.language !== wanted) + 2 * kindRank(track) + Number(!track.text));
}

// The signs and foreign words in the language of the sound. Only the file's own mark counts, as a title's words also
// name songs and full tracks. Text comes before pictures, then the sound's own code, then one without help for hearing.
function signsFor(sound: Track | undefined, showable: readonly Track[]): Track | undefined {
  const spoken = sound?.language?.toLowerCase();
  if (sound === undefined || spoken === undefined || isCommentary(sound)) return undefined;
  const signs = showable.filter((track) => track.forced && !track.beside && sameLanguage(track.language, spoken));
  return lowest(signs, (track) => 4 * Number(!track.text) + 2 * Number(track.language?.toLowerCase() !== spoken) + Number(track.hearingImpaired));
}

// `tracks` are those of the version expected to play.
export function foreseenSubtitle(languages: Languages | undefined, audioPick: string | undefined, tracks: readonly Track[]): string | undefined {
  const sounds = tracks.filter((track) => track.kind === "audio");
  const asked = audioPick ?? expectedSound(languages?.audio ?? undefined, sounds)?.id;
  const sound = sounds.find((track) => track.id === asked) ?? defaultSound(sounds);
  const showable = tracks.filter((track) => track.kind === "subtitle" && canChoose(track) && track.derivedFrom === undefined && !isCommentary(track));
  const { subtitles: wanted, mode } = hintsFor({ languages, audioPick, subtitlePick: undefined, subtitlesChosen: false });
  const needed = wanted !== undefined && !(mode === "when-needed" && sameLanguage(sound?.language, wanted));
  return ((needed ? inLanguage(wanted, showable) : undefined) ?? signsFor(sound, showable))?.id;
}
