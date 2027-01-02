import type { Playback, PlaybackDelivery } from "../contract/answers.ts";
import type { Action, CannotPlay, DeviceStatement, PlayRequest, PlaybackReport } from "../contract/models.ts";
import type { SessionAudio } from "./audioChoices.ts";
import type { Track, TrackPicks, Version } from "../contract/models.ts";
import type { PictureLimit } from "../data/pictureLimit.ts";
import type { TrackKind } from "../data/keptPicks.ts";
import type { CatalogResult } from "../data/catalog.ts";
import type { Languages } from "../data/languagePreferences.ts";
import type { ReportResult } from "../data/playbacks.ts";
import type { MovedSubtitle, PlayerSource, SubtitleName } from "./engine.ts";
import type { Hints, VersionTracks } from "./languageHints.ts";
import type { Stop } from "./watchdog.ts";

// One title played from the server: Play, reports while it plays and while paused, Play again after any end,
// and its end when the viewer leaves. One report is in flight at a time, and each says where the player is as it goes.
// The media link is secret: it goes only into the source the player plays.

export interface PlaybackServer {
  start(request: PlayRequest): Promise<CatalogResult<Playback>>;
  report(playbackId: string, report: PlaybackReport, keepalive?: boolean): Promise<ReportResult>;
  end(playbackId: string, keepalive?: boolean): Promise<void>;
  delivery(playbackId: string): Promise<PlaybackDelivery | undefined>;
  statement(cannotPlay: readonly CannotPlay[]): Promise<DeviceStatement>;
  // Whether the server answers when asked about a playback.
  answers(playbackId: string): Promise<boolean>;
  // Whether the link still answers with its file or playlist, asked without any credential.
  linkAnswers(link: string, kind: PlayerSource["kind"]): Promise<boolean>;
  // Whether the browser's Media Source Extensions take this type, as a stream carries it.
  typePlays(type: string): boolean;
  // The profile's languages, for the hints on Play; none when they can't be read.
  languages(signal: AbortSignal): Promise<Languages | undefined>;
  // What this page last saved as the profile's choice for a film or a show, once a save on its way has had a moment to
  // land; none where nothing was saved.
  savedPicks(titleId: string, signal: AbortSignal): Promise<TrackPicks | undefined>;
  // Keeps the track, Off, or with null no subtitle, as the profile's choice of its kind for a film or a show. Answers what
  // the server then keeps, or nothing where the save failed.
  keepPick(titleId: string, kind: TrackKind, chosen: Track | "off" | null): Promise<TrackPicks | undefined>;
  // A subtitle's WebVTT at a link inside the media link, asked without any credential; none if it doesn't load.
  subtitleText(mediaLink: string, link: string, signal: AbortSignal): Promise<string | undefined>;
  // The viewer's Picture limit as this browser keeps it now.
  savedLimit(): PictureLimit | null;
}

// The limit a Play couldn't be held to, and whether the viewer had picked the version by hand.
export interface UnmetLimit {
  readonly limit: PictureLimit;
  // The viewer picked the version by hand, and its picture is larger than the limit.
  readonly picked: boolean;
  // The size name of the film without the limit, where that is known.
  readonly plays?: string;
}

// The Subtitles column's own state: the pick that plays, the one on its
// way in a new Play, and the one last picked, when the server didn't play it.
export interface SessionSubtitles {
  readonly pickedId?: string;
  // The picked one, where the viewer picked or kept it; not signs or a saved language's subtitle.
  readonly chosenId?: string;
  readonly pendingId?: string;
  // The pending subtitle, once it joins a pick of sound on its way in the same Play: its check moves at once.
  readonly joinedId?: string;
  readonly refusedId?: string;
  // The subtitle a Play was last refused as one the server can't deliver, a new record for each refusal.
  readonly undeliverable?: { readonly id: string };
  // Signs or a kept subtitle a Play was to bring and didn't, a new record for each.
  readonly missed?: { readonly id: string };
}

// How a subtitle pick ended: playing; not played, so the film plays on as it was with subtitles off; or
// overtaken by another choice.
export type SubtitleOutcome = "playing" | "off" | "overtaken";

// The ids, in the film playing, of the tracks the profile keeps.
export interface KeptIds {
  readonly audio?: string;
  readonly subtitles?: string;
  // The profile keeps subtitles off.
  readonly subtitlesOff?: boolean;
}

export type SessionState =
  | { status: "starting" }
  // endsSoon: the last report was told the conversion may stop soon. forecasts: how many times that has come anew, after a
  // report without it. hinted: the languages the playing Play asked for. moved: the subtitle in place of the source's own,
  // once the viewer has switched to another or the server has moved the stream.
  | { status: "playing"; source: PlayerSource; moved?: MovedSubtitle; audio: SessionAudio; subtitles: SessionSubtitles; endsSoon: boolean; forecasts: number; hinted: Hints; kept: KeptIds; limit?: PictureLimit; startingAgain?: boolean }
  // placeSeconds: where the film stopped, for a refusal that offers to play again from there.
  | { status: "refused"; reason: string; action: Action; versionId?: string; placeSeconds?: number; unmet?: UnmetLimit }
  // A Play that failed, or a film that couldn't go on; stop says which bound the player gave up at, where it did.
  | { status: "failed"; stop?: Stop }
  // An answer whose delivery this release does not know: the general message, never a claim about the device.
  | { status: "unknown-answer" };

export interface PlaybackTarget {
  titleId: string;
  // What the profile's picks are kept for where that isn't the title played: an episode's show.
  picksTitleId?: string;
  versionId?: string;
  // Seconds into the film where it paused as the page was left: the page drawn again waits there, paused.
  resumeAt?: number;
  // Start over: the film plays from its start, not from the profile's place.
  fromStart?: boolean;
  // The tracks the title page's pills chose, or the subtitle chosen in the player since, kept only with the player entry.
  audioTrackId?: string;
  subtitleTrackId?: string;
  // The viewer chose Off for the subtitles: no language is hinted for them.
  subtitlesOff?: boolean;
  // The title's subtitle tracks under their own names, for the selected one's WebVTT link.
  subtitles?: readonly SubtitleName[];
  // The audio tracks of each version, to tell whether the sound will already be in the subtitle language.
  audioOf?: readonly VersionTracks[];
  // The subtitle tracks of each version, to keep a choice of one and find it again.
  subtitlesOf?: readonly VersionTracks[];
  // The title's ready versions, best first, to speak of a Picture limit and name the version of a picked track.
  versions?: readonly Version[];
  // The viewer picked versionId by hand, not a track in it.
  versionPicked?: boolean;
}

export type SessionVideo = Pick<HTMLVideoElement, "currentTime" | "paused" | "readyState" | "addEventListener" | "removeEventListener">;

export interface Session {
  open(): void;
  // pageLeaving: the page itself is going, so nothing after this call may run.
  close(pageLeaving?: boolean): void;
  attach(video: SessionVideo | null): () => void;
  retry(paused: boolean): void;
  // The saved Picture limit changed: the film starts again where it is, under the new one.
  limitChanged(): void;
  // Play what a limit refused, for this play only.
  playWithoutLimit(): void;
  // While the film is held for the O to open, whether it is to wait paused after; undefined once it is let go.
  filmHeld(waitsPaused: boolean | undefined): void;
  // The link says which source failed, and one already replaced changes nothing; without it, what plays now failed.
  videoFailed(code: number | undefined, stop?: Stop, link?: string): Promise<void>;
  // The viewer picked this audio track: once it plays, it is the profile's choice for the film or show.
  chooseAudio(trackId: string): void;
  // The viewer picked one of the title's subtitles: one with a link of its own takes the place of the one before,
  // and any other plays in a new Play. thisPlayOnly keeps nothing.
  chooseSubtitles(trackId: string, thisPlayOnly?: boolean): Promise<SubtitleOutcome>;
  // The picked subtitle's link gave nothing to show: chosen again, it goes in a new Play, whose link may.
  subtitleNotLoaded(trackId: string): void;
  // The viewer turned subtitles off, or chose one the stream carries (carried): the player switches at once, with no
  // Play, and no later Play carries a subtitle pick; after Off each says so. Unless for this play only, the profile
  // then keeps Off, or after a carried one no subtitle choice.
  clearSubtitlePick(thisPlayOnly?: boolean, carried?: boolean): void;
  // The page hidden or shown again.
  visibilityChanged(hidden: boolean): void;
}
