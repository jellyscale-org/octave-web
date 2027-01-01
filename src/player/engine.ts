import type { How } from "../contract/answers.ts";
import type { Chosen } from "../contract/models.ts";
import { startFile } from "./fileEngine.ts";
import { expectFilmAt } from "./filmClock.ts";
import { mediaScope } from "./linkGuard.ts";

export interface SubtitleLink {
  readonly link: string;
  readonly language: string;
  // The track's name at the title, where the server's answer carries none of its own.
  readonly label?: string;
  // Seconds to add to the WebVTT cue times to place them on the player's clock.
  readonly offset?: number;
  // The subtitle the viewer picked: it shows from the start, where one merely offered waits to be chosen.
  readonly selected?: boolean;
  // Its WebVTT, loaded already while the film before it played on: no text where it didn't load.
  readonly fetched?: { readonly text: string | undefined };
  // How long the pick was waited for before this Play took over, where its WebVTT had yet to come.
  readonly waitedMs?: number;
}

// A subtitle track as the title names it, so a link the Play answer carries can be shown under its own name.
export interface SubtitleName {
  readonly trackId: string;
  readonly language: string;
  readonly label: string;
}

// Where the player starts, in seconds from the film's start, and whether it waits there paused.
export interface PlayerStart {
  readonly at: number;
  readonly paused: boolean;
}

// The picked subtitle of pictures, drawn over the film; no link where the answer's can't be used.
export interface PictureSubtitle {
  readonly link: string | undefined;
  readonly language: string;
  readonly label?: string;
}

// The sound to play of a stream that carries its sounds apart: by the ids the stream has for it, and told which of them
// plays, or that none does.
export interface SeparateSound {
  readonly renditions: readonly string[];
  playing(rendition: string | undefined): void;
}

// What to play. Every link is secret: never logged, stored, shown or put in an address.
export interface PlayerSource {
  readonly link: string;
  readonly kind: "file" | "stream";
  // What the server says it sends as it is and what it converts, for How it plays.
  readonly how?: How;
  // The version the server plays in place of the one asked for, and why, for How it plays.
  readonly chosen?: Chosen;
  // A stream's position 0, in seconds into the film.
  readonly streamStart?: number;
  readonly subtitles: readonly SubtitleLink[];
  readonly pictures?: PictureSubtitle;
  // Where the stream's sounds come apart from its picture.
  readonly sound?: SeparateSound;
  // From the beginning, playing, unless it says otherwise.
  readonly start?: PlayerStart;
  // The film's length as the server knows it; without it, as the browser reports it.
  readonly lengthMs?: number;
}

// The subtitle the server sends in place of the source's own once a stream has moved, or none.
export type MovedSubtitle = Pick<PlayerSource, "subtitles" | "pictures">;

export interface PlayerTrack {
  readonly id: string;
  readonly label: string;
  // The track's ISO language code, for ordering choices by the interface language.
  readonly language?: string;
  // A subtitle the server sent outside the file or stream, at its own link: the one a Play picked.
  readonly outside?: boolean;
  // Said under its name, as an audio row's note is.
  readonly note?: string;
  // The note says this track failed, so the open menu announces it.
  readonly failed?: boolean;
  // Said only to a screen reader.
  readonly description?: string;
  // A subtitle this device can't show: listed, never chosen.
  readonly disabled?: boolean;
  // Signs and foreign speech, which the server may show without being asked.
  readonly forced?: boolean;
  // A copy of a picture track's words as text.
  readonly textCopy?: boolean;
}

export type TrackKind = "audio" | "subtitles";

export interface Tracks {
  readonly audio: readonly PlayerTrack[];
  // The track playing; a choice counts only once its own data arrives.
  readonly audioId?: string;
  readonly subtitles: readonly PlayerTrack[];
  readonly subtitleId?: string;
  // A subtitle chosen whose cues have not come yet.
  readonly pendingSubtitleId?: string;
  // A subtitle chosen while a pick of sound is on its way: shown checked before either lands.
  readonly joinedSubtitleId?: string;
  // The subtitle that is on its way, its text or its pictures for the time showing, and whether it has been for long.
  readonly late?: { readonly id: string; readonly slow: boolean };
  // The last choice that didn't load, so the menu can say so where it was made.
  // Unavailable where the server said it can't deliver the track, so trying again is no use in this play.
  readonly notLoaded?: { readonly kind: TrackKind; readonly choice: string; readonly unavailable?: boolean };
}

export interface EngineListener {
  tracks(tracks: Tracks): void;
  // The media element's error code where it gave one; never its message, which can carry the link.
  failed(code?: number): void;
}

export interface Engine {
  chooseAudio(id: string): void;
  chooseSubtitles(id: string | undefined): void;
  // The stream moved, and this is the subtitle the server sends from here on. Only a stream moves.
  carryOn?(moved: MovedSubtitle): void;
  // Whether the engine is still asking for what the film waits for, retries included; it says when it gives up.
  fetching?(): boolean;
  // Whether the server's last answer for what the film waits for said it is still being made.
  notReady?(): boolean;
  destroy(): void;
}

// The row of the subtitle of pictures, which the player draws itself.
export const pictureRowId = "pictures";

export const noTracks: Tracks = { audio: [], subtitles: [] };

const idle: Engine = {
  chooseAudio: () => undefined,
  chooseSubtitles: () => undefined,
  destroy: () => undefined,
};

// Whether the element has been given something to play. On an iPhone hls.js gives it in a <source> child and leaves src
// empty. currentSrc is not asked, as it keeps the address of a source since removed.
export function hasSource(video: HTMLVideoElement): boolean {
  return video.src !== "" || video.querySelector("source") !== null;
}

export function hasMediaSource(): boolean {
  return "MediaSource" in window || "ManagedMediaSource" in window;
}

// Whether Media Source Extensions take a type, the way hls.js asks before it adds a source buffer; Safari on iPhone
// has only the managed kind.
export function mediaSourcePlays(type: string): boolean {
  const managed = (window as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource;
  const source = "MediaSource" in window ? MediaSource : managed;
  return source?.isTypeSupported(type) ?? false;
}

// hls.js is fetched only for a stream. Without Media Source Extensions the browser's own HLS would ask for
// every playlist and segment unchecked, so such a browser does not play a stream at all.
export async function startEngine(
  video: HTMLVideoElement,
  source: PlayerSource,
  startAt: number,
  listener: EngineListener,
  signal: AbortSignal,
): Promise<Engine> {
  const scope = mediaScope(source.link);
  if (!scope) {
    listener.failed();
    return idle;
  }
  if (source.kind === "stream" && !hasMediaSource()) {
    listener.failed();
    return idle;
  }
  expectFilmAt(video, startAt);
  if (source.kind === "file") {
    const startsFile = (heard: EngineListener) => startFile(video, source, scope, heard, signal);
    if (!source.pictures) return startsFile(listener);
    const { withPictures } = await import("./pictureEngine.ts");
    if (signal.aborted) return idle;
    return withPictures(video, scope, source.pictures, listener, startsFile);
  }
  // A stream without pictures may come to have them as it moves.
  const [{ startStream }, { withPictures }] = await Promise.all([import("./streamEngine.ts"), import("./pictureEngine.ts")]);
  if (signal.aborted) return idle;
  return withPictures(video, scope, source.pictures, listener, async (heard) =>
    startStream(video, scope, startAt, heard, source.streamStart ?? 0, source.subtitles, source.sound));
}
