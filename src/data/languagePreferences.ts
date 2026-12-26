import type { LanguagePreferences, LanguagePreferencesRequest } from "../contract/models.ts";

// A profile's languages as Settings shows them: the audio language or null for the film's default, when subtitles
// show, and their language. A subtitle language is kept even while subtitles are off, as the server keeps it.
export type SubtitleMode = "off" | "when-needed" | "always";

export interface Languages {
  readonly audio: string | null;
  readonly subtitles: SubtitleMode;
  readonly subtitleLanguage: string | null;
}

export const subtitleModes: readonly SubtitleMode[] = ["off", "when-needed", "always"];

// What the server kept, read as it is shown. A mode this release doesn't know reads as the default, and subtitles that
// show with no language show the one they start on, so what a save sends is what is shown.
export function languagesOf(kept: LanguagePreferencesRequest, startLanguage: string): Languages {
  const asKept = keptLanguages(kept);
  if (asKept.subtitles === "off") return asKept;
  return { ...asKept, subtitleLanguage: asKept.subtitleLanguage ?? startLanguage };
}

// What the server kept, with no language made up for subtitles that show with none: Play hints only what was kept.
export function keptLanguages(kept: LanguagePreferencesRequest): Languages {
  return {
    audio: kept.audioMode === "preferred" ? kept.preferredAudioLanguage ?? null : null,
    subtitles: subtitleModes.find((mode) => mode === kept.subtitleMode) ?? "off",
    subtitleLanguage: kept.preferredSubtitleLanguage ?? null,
  };
}

// The whole set, as the server takes it: a language goes with the preferred audio and with no other.
export function keptOf(languages: Languages): LanguagePreferences {
  return {
    audioMode: languages.audio === null ? "original" : "preferred",
    preferredAudioLanguage: languages.audio,
    subtitleMode: languages.subtitles,
    preferredSubtitleLanguage: languages.subtitleLanguage,
  };
}

export function withAudio(languages: Languages, audio: string | null): Languages {
  return { ...languages, audio };
}

// Turning subtitles on starts them on the interface language, unless a language was already kept.
export function withSubtitles(languages: Languages, subtitles: SubtitleMode, startLanguage: string): Languages {
  if (subtitles === "off") return { ...languages, subtitles };
  return { ...languages, subtitles, subtitleLanguage: languages.subtitleLanguage ?? startLanguage };
}

export function withSubtitleLanguage(languages: Languages, subtitleLanguage: string): Languages {
  return { ...languages, subtitleLanguage };
}

export function sameLanguages(first: Languages, second: Languages): boolean {
  return first.audio === second.audio && first.subtitles === second.subtitles && first.subtitleLanguage === second.subtitleLanguage;
}
