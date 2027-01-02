import type { WouldPlayRequest } from "../contract/models.ts";
import type { LanguageWishes } from "./languageHints.ts";

// What a Play is asked to choose: the profile's languages, and the signs.
export interface Wishes extends LanguageWishes {
  readonly signs?: boolean;
}

// What the viewer picked for this play; a kind they left alone is not named, so the server's own rules decide it.
export interface Picked {
  readonly versionId?: string;
  readonly audioTrackId?: string;
  readonly subtitleTrackId?: string;
  // No subtitles at all. It counts only where no subtitle is named.
  readonly off: boolean;
}

// The part of Play that decides the version, the sound and the subtitles, as the title page asks it ahead too.
export function playWish({ versionId, audioTrackId, subtitleTrackId, off }: Picked, wishes: Wishes): WouldPlayRequest {
  // Off wins over what the server would keep or pick, so it goes alone: no track, language or signs beside it.
  const isOff = off && subtitleTrackId === undefined;
  return {
    ...(versionId === undefined ? {} : { versionId }),
    ...(audioTrackId === undefined ? {} : { audioTrackId }),
    ...(subtitleTrackId === undefined ? {} : { subtitleTrackId }),
    ...(wishes.audio === undefined ? {} : { preferredAudioLanguage: wishes.audio }),
    ...(isOff || wishes.subtitles === undefined ? {} : { preferredSubtitleLanguage: wishes.subtitles, subtitleMode: wishes.mode }),
    ...(isOff || !wishes.signs ? {} : { showSigns: true }),
    ...(isOff ? { subtitlesOff: true } : {}),
  };
}
