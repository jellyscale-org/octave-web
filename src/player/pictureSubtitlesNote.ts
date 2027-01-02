import type { Track } from "../contract/models.ts";
import { canChoose } from "../data/subtitleRule.ts";
import { words } from "../words.ts";
import { knownLanguage, primaryLanguage } from "./labels.ts";

// The note under Subtitles for the tracks of pictures this browser can't show, counted by language.

export interface PictureSubtitlesNote {
  readonly sentence: string;
  // The languages the sentence starts with, and what is said in its place where they take more than two lines.
  readonly names?: string;
  readonly counted?: string;
  readonly copies?: string;
}

const mostNamed = 3;

// Each language's tracks that can't show, leaving out a language with one that can. A text copy doesn't count as that.
function unshownByLanguage(tracks: readonly Track[]): Track[][] {
  const subtitles = tracks.filter((track) => track.kind === "subtitle" && track.derivedFrom === undefined);
  const shown = new Set(subtitles.filter(canChoose).map((track) => primaryLanguage(track.language)));
  const unshown = new Map<string | undefined, Track[]>();
  for (const track of subtitles) {
    const language = primaryLanguage(track.language);
    if (!track.image || canChoose(track) || (language !== undefined && shown.has(language))) continue;
    unshown.set(language, [...(unshown.get(language) ?? []), track]);
  }
  return [...unshown.values()];
}

function copiesWords(languages: readonly Track[][], tracks: readonly Track[]): string | undefined {
  const copied = languages.filter((group) => group.some((track) => tracks.some((other) => other.derivedFrom === track.id)));
  if (copied.length === 0) return undefined;
  if (copied.length < languages.length) return words["info.someTextCopiesListed"]();
  return words[languages.length === 1 ? "info.textCopyListed" : "info.textCopiesListed"]();
}

function sentenceWords(languages: readonly Track[][]): Pick<PictureSubtitlesNote, "sentence" | "names" | "counted"> {
  const named = languages.flatMap((group) => knownLanguage(primaryLanguage(group[0]?.language)) ?? []);
  if (named.length < languages.length) return { sentence: words["info.pictureSubtitlesUnnamed"]() };
  const counted = words["info.pictureSubtitlesCounted"]({ count: String(languages.length) });
  if (named.length > mostNamed) return { sentence: counted };
  const [first = "", second = "", third = ""] = named;
  const names = words["info.pictureSubtitlesNamed"]({ count: named.length, first, second, third });
  const sentence = words["info.pictureSubtitlesSentence"]({ names });
  return named.length > 1 ? { sentence, names, counted } : { sentence };
}

export function pictureSubtitlesNote(tracks: readonly Track[]): PictureSubtitlesNote | undefined {
  const languages = unshownByLanguage(tracks);
  if (languages.length === 0) return undefined;
  const copies = copiesWords(languages, tracks);
  return { ...sentenceWords(languages), ...(copies ? { copies } : {}) };
}
