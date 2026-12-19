import type { Track, Version } from "../contract/models.ts";
import { namedTracks } from "../data/titleDetails.ts";
import { words } from "../words.ts";
import type { PlayerTrack, Tracks } from "./engine.ts";
import { interfaceLanguage, interfaceLanguageFirst } from "./labels.ts";
import type { SessionSubtitles, SubtitleOutcome } from "./playbackSession.ts";
import { keepSubtitles } from "./picks.ts";

// The Subtitles column of a playback from a server that takes a subtitle pick: every subtitle the title offers, named
// as the title page names them. Turning one on or changing it plays from where the film is in a new Play, as an audio
// pick does; turning subtitles off keeps the playback and sends no pick.
export interface SubtitleChoice {
  readonly rows: readonly PlayerTrack[];
  // The subtitle the playing Play carries, sent outside the file or stream at its own link.
  readonly pickedId?: string;
  // The subtitle a new Play is on its way with.
  readonly pendingId?: string;
  // The subtitle that joined a pick of sound on its way; its row is checked before the Play lands.
  readonly joinedId?: string;
  // Plays the choice in a new Play where it needs one: true when it does, so the player's own tracks are left alone.
  // turnOff is called when that Play doesn't play: the film plays on with subtitles off.
  choose(id: string | undefined, turnOff: () => void): boolean;
}

// What the player's subtitle id stands for: one of the stream's own, or the pick it shows from the server's link.
function asRow(id: string | undefined, own: readonly PlayerTrack[], pickedId: string | undefined): string | undefined {
  if (id === undefined || own.some((track) => track.id === id)) return id;
  return pickedId;
}

// The title's subtitles in place of the one the player shows from a link, which is always the Play's pick. Any the
// stream carries itself stay, as they switch without a new Play. A pick whose link didn't load says so under its own
// row, with Off marked, rather than in the menu's foot.
export function withTitleSubtitles(tracks: Tracks, choice: SubtitleChoice | undefined): Tracks {
  if (!choice) return tracks;
  const own = tracks.subtitles.filter((track) => !track.outside);
  const failed = tracks.notLoaded;
  const pickFailed = failed?.kind === "subtitles" && tracks.subtitles.some((track) => track.outside && track.label === failed.choice);
  const rows = choice.rows.map((row) => (pickFailed && row.id === choice.pickedId ? { ...row, note: words["tracks.subtitlesNotLoaded"]() } : row));
  return {
    ...tracks,
    subtitles: interfaceLanguageFirst([...rows, ...own], (track) => track.language),
    subtitleId: asRow(tracks.subtitleId, own, choice.pickedId),
    pendingSubtitleId: choice.pendingId ?? asRow(tracks.pendingSubtitleId, own, choice.pickedId),
    joinedSubtitleId: choice.joinedId,
    notLoaded: pickFailed ? undefined : failed,
  };
}

// The server sends a subtitle only as text it can turn into WebVTT: never a track of pictures, nor yet one from a file
// kept beside the film. Such a track is listed, but can't be chosen.
function rowOf(track: Track, label: string): PlayerTrack {
  const row = { id: track.id, label, language: track.language ?? undefined };
  if (!track.text) return { ...row, note: words["tracks.cannotShowSubtitles"](), disabled: true };
  if (track.beside) return { ...row, note: words["tracks.subtitlesNotAvailableYet"](), disabled: true };
  return row;
}

// Where the server takes a subtitle pick, the version's subtitles. A choice of one goes in a new Play and, once that
// plays, stays with the player entry. Off, or one the stream carries, switches at once and leaves no pick for a later
// Play; that stays with the entry too.
export function subtitleChoice(
  version: Version | undefined,
  subtitles: SessionSubtitles,
  play: (id: string) => Promise<SubtitleOutcome>,
  clearPick: () => void,
  interfaceCode = interfaceLanguage(),
): SubtitleChoice | undefined {
  const rows = namedTracks(version, "subtitle", interfaceCode).map((named) => rowOf(named.track, named.name));
  if (!subtitles.picks || rows.length === 0) return undefined;
  const { pickedId, pendingId, joinedId } = subtitles;
  const choose = (id: string | undefined, turnOff: () => void) => {
    // Already on its way: no second Play.
    if (id !== undefined && id === pendingId) return true;
    if (id === undefined || !rows.some((row) => row.id === id)) {
      clearPick();
      keepSubtitles(id === undefined ? { subtitlesOff: true } : {});
      return false;
    }
    void play(id).then((outcome) => {
      if (outcome === "playing") keepSubtitles({ subtitleTrackId: id });
      if (outcome !== "off") return;
      keepSubtitles({ subtitlesOff: true });
      turnOff();
    });
    return true;
  };
  return { rows, pickedId, pendingId, joinedId, choose };
}
