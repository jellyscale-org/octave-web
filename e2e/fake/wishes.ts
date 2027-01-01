import { primaryLanguage } from "../../src/player/labels.ts";

// What jellyscale does with the subtitle wishes of a Play that names no subtitle, as its contract lays it out: a subtitle
// in the saved language, unless the sound is in it already and it is wanted only when needed, else the signs of the
// sound's language.
type Track = Record<string, unknown>;

export interface Wishes {
  preferredSubtitleLanguage?: unknown;
  subtitleMode?: unknown;
  showSigns?: unknown;
}

interface Wished {
  readonly shown?: Track;
  readonly subtitleWishes?: Readonly<Record<string, unknown>>;
}

function code(tag: unknown): string {
  return typeof tag === "string" ? tag.toLowerCase() : "";
}

function sameLanguage(first: unknown, second: unknown): boolean {
  const primary = primaryLanguage(code(first));
  return primary !== undefined && primary === primaryLanguage(code(second));
}

function lowest(tracks: readonly Track[], rank: (track: Track) => number): Track | undefined {
  return [...tracks].sort((first, second) => rank(first) - rank(second))[0];
}

// The language as asked before its base, a full track before one for the hard of hearing and a forced one last, then text
// before pictures, the first declared on a tie. A file beside the film is chosen only where no full track is inside.
function inLanguage(tracks: readonly Track[], wanted: string): Track | undefined {
  const matches = tracks.filter((track) => sameLanguage(track.language, wanted));
  const inside = matches.filter((track) => !track.beside);
  const beside = matches.filter((track) => track.beside && !track.forced);
  const pool = beside.length > 0 && inside.every((track) => track.forced) ? beside : inside;
  return lowest(pool, (track) =>
    8 * Number(code(track.language) !== code(wanted)) + 4 * Number(track.forced) + 2 * Number(track.hearingImpaired) + Number(!track.text));
}

// Text before pictures, then the sound's own code, then one without help for hearing.
function signsOf(tracks: readonly Track[], sound: Track | undefined): Track | undefined {
  if (!sound || sound.commentary) return undefined;
  const signs = tracks.filter((track) => track.forced && !track.beside && sameLanguage(track.language, sound.language));
  return lowest(signs, (track) => 4 * Number(!track.text) + 2 * Number(code(track.language) !== code(sound.language)) + Number(track.hearingImpaired));
}

// pictures: the device draws picture subtitles. signsReady: whether the signs can be sent with this Play, or only with a
// new one that names them.
export function wishedSubtitle(tracks: readonly Track[], sound: Track | undefined, wishes: Wishes, { pictures, signsReady }: { pictures: boolean; signsReady: boolean }): Wished {
  const { preferredSubtitleLanguage: wanted, subtitleMode, showSigns } = wishes;
  const offered = tracks.filter((track) => track.kind === "subtitle" && track.derivedFrom === undefined && (track.text === true || (pictures && !track.beside)));
  const said: Record<string, unknown> = {};
  if (typeof wanted === "string") {
    const needed = subtitleMode !== "when-needed" || !sameLanguage(sound?.language, wanted);
    const shown = needed ? inLanguage(offered, wanted) : undefined;
    if (shown) return { shown, subtitleWishes: { language: "shown" } };
    said.language = needed ? "no-track" : "not-needed";
  }
  if (showSigns !== true) return Object.keys(said).length === 0 ? {} : { subtitleWishes: said };
  const signs = signsOf(offered, sound);
  if (!signs) return { subtitleWishes: { ...said, signs: "no-track" } };
  if (!signsReady) return { subtitleWishes: { ...said, signs: "not-delivered", signsTrackId: signs.id } };
  return { shown: signs, subtitleWishes: { ...said, signs: "shown" } };
}
