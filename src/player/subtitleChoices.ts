import type { Track, Version } from "../contract/models.ts";
import { subtitleDescription, subtitleNote } from "../data/subtitleRule.ts";
import { namedTracks } from "../data/titleDetails.ts";
import { words } from "../words.ts";
import type { PlayerTrack, Tracks } from "./engine.ts";
import { interfaceLanguage, interfaceLanguageFirst } from "./labels.ts";
import type { SessionSubtitles, SubtitleOutcome } from "./playbackSession.ts";
import { keepSubtitles } from "./picks.ts";

// The Subtitles column of a playback from the server: every subtitle the title offers, named
// as the title page names them. One with a link of its own takes the place of the one before while the film plays on;
// any other plays from where the film is in a new Play, as an audio pick does. Turning subtitles off keeps the playback
// and sends no pick.
export interface SubtitleChoice {
  readonly rows: readonly PlayerTrack[];
  // The subtitle picked, sent outside the file or stream at its own link.
  readonly pickedId?: string;
  // The picked one, where the viewer picked or kept it.
  readonly chosenId?: string;
  // The subtitle a new Play is on its way with.
  readonly pendingId?: string;
  // The subtitle that joined a pick of sound on its way; its row is checked before the Play lands.
  readonly joinedId?: string;
  // The subtitle a Play was last refused as one the server can't deliver.
  readonly undeliverable?: { readonly id: string };
  // Signs a Play was to bring and didn't; their row can still be chosen.
  readonly missed?: { readonly id: string };
  // Plays the choice where it is the title's: true when it is, so the player's own tracks are left alone.
  // turnOff is called when it doesn't play: the film plays on with subtitles off.
  // A choice for this play only neither keeps a subtitle for the film or show nor forgets the kept one.
  choose(id: string | undefined, turnOff: () => void, thisPlayOnly?: boolean): boolean;
}

// What the player's subtitle id stands for: one of the stream's own, or the pick it shows from the server's link.
function asRow(id: string | undefined, own: readonly PlayerTrack[], pickedId: string | undefined): string | undefined {
  if (id === undefined || own.some((track) => track.id === id)) return id;
  return pickedId;
}

// The title's subtitles in place of the one the player shows from a link, which is always the one picked. Any the
// stream carries itself stay, as the player switches them itself. A pick whose link didn't load says so under its own
// row, with Off marked, rather than in the menu's foot; one the server can't deliver can't be chosen again.
export function withTitleSubtitles(tracks: Tracks, choice: SubtitleChoice | undefined, unavailable: ReadonlySet<string> = new Set()): Tracks {
  if (!choice) return tracks;
  const own = tracks.subtitles.filter((track) => !track.outside);
  const failed = tracks.notLoaded;
  const pickFailed = failed?.kind === "subtitles" && tracks.subtitles.some((track) => track.outside && track.label === failed.choice);
  const rows = choice.rows.map((row) => {
    if (unavailable.has(row.id)) return { ...row, note: words["tracks.unavailable"](), disabled: true, failed: true };
    const notLoaded = row.id === choice.missed?.id || (pickFailed && row.id === choice.pickedId);
    if (notLoaded) return { ...row, note: words["tracks.subtitlesNotLoaded"](), failed: true };
    return row;
  });
  return {
    ...tracks,
    subtitles: interfaceLanguageFirst([...rows, ...own], (track) => track.language),
    subtitleId: asRow(tracks.subtitleId, own, choice.pickedId),
    readySubtitleId: asRow(tracks.readySubtitleId, own, choice.pickedId),
    pendingSubtitleId: choice.pendingId ?? asRow(tracks.pendingSubtitleId, own, choice.pickedId),
    joinedSubtitleId: choice.joinedId,
    notLoaded: pickFailed ? undefined : failed,
    late: tracks.late && { ...tracks.late, id: asRow(tracks.late.id, own, choice.pickedId) ?? tracks.late.id },
  };
}

// A track that can't be chosen is listed with its note.
function rowOf(track: Track, label: string): PlayerTrack {
  const row = { id: track.id, label, language: track.language ?? undefined, description: subtitleDescription(track), forced: track.forced, textCopy: track.derivedFrom !== undefined };
  const note = subtitleNote(track);
  return note === undefined ? row : { ...row, note, disabled: true };
}

// The version's subtitles. A choice of one, once it plays, stays with the player entry. Off, or
// one the stream carries, switches at once and leaves no pick for a later Play; that stays with the entry too.
export function subtitleChoice(
  version: Version | undefined,
  // keptId is the subtitle kept for the film or show, which has a row and its note even while another reads the same.
  subtitles: SessionSubtitles & { readonly keptId?: string },
  play: (id: string, thisPlayOnly?: boolean) => Promise<SubtitleOutcome>,
  clearPick: (thisPlayOnly?: boolean, carried?: boolean) => void,
  interfaceCode = interfaceLanguage(),
): SubtitleChoice | undefined {
  const { pickedId, chosenId, pendingId, joinedId, keptId, undeliverable, missed } = subtitles;
  // Of tracks that read alike the first of these has the row, in the order the menu checks them.
  const rows = namedTracks(version, "subtitle", interfaceCode, [joinedId, pickedId, pendingId, keptId, undeliverable?.id, missed?.id]).map((named) => rowOf(named.track, named.name));
  if (rows.length === 0) return undefined;
  const choose = (id: string | undefined, turnOff: () => void, thisPlayOnly?: boolean) => {
    // Already on its way: no second Play.
    if (id !== undefined && id === pendingId) return true;
    // One that reads like another may have no row of its own, so the version's tracks say which ids play.
    if (id === undefined || !version?.tracks?.some((track) => track.kind === "subtitle" && track.id === id)) {
      clearPick(thisPlayOnly, id !== undefined);
      keepSubtitles(id === undefined ? { subtitlesOff: true } : {});
      return false;
    }
    void play(id, thisPlayOnly).then((outcome) => {
      if (outcome === "playing") keepSubtitles({ subtitleTrackId: id });
      if (outcome !== "off") return;
      keepSubtitles({ subtitlesOff: true });
      turnOff();
    });
    return true;
  };
  return { rows, pickedId, chosenId, pendingId, joinedId, undeliverable, missed, choose };
}
