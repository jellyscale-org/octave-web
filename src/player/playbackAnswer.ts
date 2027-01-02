import type { Playback } from "../contract/answers.ts";
import type { CatalogResult } from "../data/catalog.ts";
import { isAbove, type PictureLimit } from "../data/pictureLimit.ts";
import { sizeName } from "../data/titleDetails.ts";
import { limitSize } from "./howItPlays.ts";
import type { ReportResult } from "../data/playbacks.ts";
import type { PlaybackTarget, UnmetLimit } from "./playbackSessionTypes.ts";
import type { MovedSubtitle, PictureSubtitle, PlayerSource, PlayerStart, SubtitleLink, SubtitleName } from "./engine.ts";

// What the player takes from a Play answer: how often to report, the link it may play, and where it starts.

// The Play answer sets the cadence in every state, kept inside the server's silence and short of the 45 s gate.
const shortestEveryMs = 1_000;
const longestEveryMs = 40_000;

export type Refused = Extract<ReportResult, { kind: "refused" }>;

// The one refusal of a pick that keeps the film playing: the server can't send that track now.
export function unavailable(answer: CatalogResult<Playback>): boolean {
  return answer.kind === "refused" && answer.reason === "track-unavailable";
}

// The refusals that are about a named track, not the film.
export function trackRefused(answer: CatalogResult<Playback>): boolean {
  return answer.kind === "refused" && (answer.reason === "track-unavailable" || answer.reason === "track-not-found");
}

// Refusals that say the server can't make this pick now, however the film itself is. Any other refusal is about the
// film or the app, and reaches the viewer as it does for any Play.
const capacityReasons: ReadonlySet<string> = new Set(["picture-limit-not-met", "machines-too-slow", "machines-busy", "cannot-convert-now", "too-busy", "failed"]);

// Whether a pick the server didn't play leaves the film playing as it was: its track can't be sent now, or the server
// is too busy, too slow, failing or silent.
export function leavesFilmPlaying(answer: CatalogResult<Playback>): boolean {
  if (answer.kind === "failed") return true;
  return answer.kind === "refused" && (unavailable(answer) || capacityReasons.has(answer.reason));
}

// Whether Play refused the exact sound it was asked for, or the conversion that sound forces: asked without it, the film
// may play as it is. A server too busy, failing or silent, and any refusal about the film, are not here: asking again
// would only add load or meet the same answer.
export function soundNotSent(answer: CatalogResult<Playback>): boolean {
  if (answer.kind !== "refused") return false;
  return trackRefused(answer) || overLimit(answer) || answer.reason === "machines-too-slow" || answer.reason === "cannot-convert-now";
}

// Whether Play refused because nothing it could send fits the viewer's Picture limit.
export function overLimit(answer: CatalogResult<Playback>): boolean {
  return answer.kind === "refused" && answer.reason === "picture-limit-not-met";
}

// The limits a refusal can name. A name this release doesn't know says nothing.
const limitNames: ReadonlySet<string> = new Set(["maxPicture", "maxBitrate"]);

// Whether the server says leaving the Picture limit off is all it takes to play the film.
export function heldByLimitAlone(answer: CatalogResult<Playback>): boolean {
  if (answer.kind !== "refused" || !overLimit(answer)) return false;
  const named = (answer.playsWithout ?? []).filter((name) => limitNames.has(name));
  return named.length === 1 && named[0] === "maxPicture";
}

// What to say of a limit the film can't be held to. The version chosen by hand is spoken of only where its picture
// really is larger, and the size without the limit only where every version that could play has it and it reads unlike
// the limit: a picture barely over 720p is still named "720p".
export function unmetLimit(limit: PictureLimit, versionId: string | undefined, { versions = [], versionId: chosen, versionPicked }: PlaybackTarget): UnmetLimit {
  const asked = versionId === undefined ? versions : versions.filter((version) => version.id === versionId);
  const picked = versionPicked === true && versionId === chosen && isAbove(asked[0]?.picture ?? null, limit);
  const sizes = new Set(asked.map((version) => (version.picture ? sizeName(version.picture.width, version.picture.height) : "")));
  const [plays] = sizes;
  return { limit, picked, ...(sizes.size === 1 && plays && plays !== limitSize(limit) ? { plays } : {}) };
}

// Whether Play refused because the account already holds its limit of live playbacks, this one included.
export function atAccountLimit(answer: CatalogResult<Playback>): boolean {
  return answer.kind === "refused" && answer.reason === "account-stream-limit";
}

// Whether the answer is a Play this player can play.
export function playable(answer: CatalogResult<Playback>, origin: string): boolean {
  return answer.kind === "ok" && !("status" in readAnswer(answer.value, origin));
}

// Whether a report's answer stops the film. A report the server couldn't read changes nothing the viewer sees,
// and one it may take later is sent again when due.
export function interrupts(result: ReportResult): result is Refused {
  return result.kind === "refused" && result.action !== "retry" && result.reason !== "invalid-request";
}

export function reportEvery(playback: Pick<Playback, "reportEveryMs" | "endsAfterSilenceMs">): number {
  const wanted = Math.min(playback.reportEveryMs, longestEveryMs, Math.floor(playback.endsAfterSilenceMs / 3));
  return Math.max(shortestEveryMs, wanted);
}

// The link is a path on the address the app reached. One that resolves anywhere else, or outside the stream's
// folders, is never given to the player.
export function mediaLink(link: string, origin: string): string | undefined {
  let url: URL;
  try {
    url = new URL(link, origin);
  } catch {
    return undefined;
  }
  if (url.origin !== origin || !url.pathname.startsWith("/api/stream/")) return undefined;
  return url.href;
}

// The player counts from the film's start, so the version's own clock is the file's start plus the player's time.
export function startOf(playback: Playback, paused: boolean): PlayerStart {
  return { at: Math.max(0, (playback.startMs - playback.fileStartMs) / 1000), paused };
}

// The kind and link to play, or what to show instead. A delivery this player never stated, from a newer server, is an
// answer this release does not know, whatever its link, so it says so rather than blaming the device. Checked before
// the link, which such an answer may also break.
export function readAnswer(playback: Playback, origin: string): { kind: PlayerSource["kind"]; link: string } | { status: "unknown-answer" | "failed" } {
  const kind = kindOf(playback.delivery);
  if (!kind) return { status: "unknown-answer" };
  const link = mediaLink(playback.link, origin);
  if (!link) return { status: "failed" };
  return { kind, link };
}

// How this player takes each delivery it states; any other is one it can't take.
const deliveries: Readonly<Record<string, PlayerSource["kind"]>> = { file: "file", hls: "stream" };

function kindOf(delivery: string): PlayerSource["kind"] | undefined {
  return Object.hasOwn(deliveries, delivery) ? deliveries[delivery] : undefined;
}

// A stream counts from streamStartMs on the version's own clock; one that doesn't say starts with the file.
function streamStartOf(playback: Playback): number {
  return ((playback.streamStartMs ?? playback.fileStartMs) - playback.fileStartMs) / 1000;
}

// The selected subtitle rides outside the file or stream at its WebVTT link, named as the title names its track.
// Its cues start at the file's start: on a stream's clock they shift by fileStartMs minus streamStartMs, whatever
// place the player starts or seeks to. Beside a file there is nothing to add here: the file engine moves them onto
// whichever clock the browser counts the file by.
function webvttSubtitles(
  playback: Playback,
  kind: PlayerSource["kind"],
  origin: string,
  names: readonly SubtitleName[] = [],
): readonly SubtitleLink[] {
  const offset = kind === "stream" ? (playback.fileStartMs - (playback.streamStartMs ?? playback.fileStartMs)) / 1000 : 0;
  const subtitles: SubtitleLink[] = [];
  for (const entry of playback.subtitles) {
    // With no selection, nothing is shown, whatever links the other tracks carry.
    if (entry.delivery !== "webvtt" || entry.trackId !== playback.selectedSubtitleTrackId) continue;
    const link = entry.link === undefined ? undefined : mediaLink(entry.link, origin);
    const named = names.find((candidate) => candidate.trackId === entry.trackId);
    const naming = { language: named?.language ?? "", ...(named ? { label: named.label } : {}), offset, selected: true };
    // A selected subtitle with no link to ask for is one that didn't load, so its row says so.
    subtitles.push(link ? { link, ...naming } : { link: "", ...naming, fetched: { text: undefined } });
  }
  return subtitles;
}

// With no selection nothing is drawn, whatever tracks of pictures are offered.
function pictureSubtitle(playback: Playback, origin: string, names: readonly SubtitleName[]): { pictures?: PictureSubtitle } {
  const entry = playback.subtitles.find((candidate) => candidate.delivery === "bitmap-cues" && candidate.trackId === playback.selectedSubtitleTrackId);
  if (!entry) return {};
  const link = entry.link === undefined ? undefined : mediaLink(entry.link, origin);
  const named = names.find((candidate) => candidate.trackId === entry.trackId);
  return { pictures: { link, language: named?.language ?? "", ...(named ? { label: named.label } : {}) } };
}

function subtitlesOf(playback: Playback, kind: PlayerSource["kind"], origin: string, names: readonly SubtitleName[]): MovedSubtitle {
  return { subtitles: webvttSubtitles(playback, kind, origin, names), ...pictureSubtitle(playback, origin, names) };
}

// The deliveries that come beside the file or stream, at a link of their own.
const besideTheFilm: ReadonlySet<string> = new Set(["webvtt", "bitmap-cues"]);

// The subtitle this playback can switch to by itself; none where it has no link for it, which takes a new Play.
export function linkedSubtitle(playback: Playback, trackId: string, kind: PlayerSource["kind"], origin: string, names: readonly SubtitleName[] = []): MovedSubtitle | undefined {
  const entry = playback.subtitles.find((candidate) => candidate.trackId === trackId && besideTheFilm.has(candidate.delivery));
  if (entry?.link === undefined || mediaLink(entry.link, origin) === undefined) return undefined;
  return subtitlesOf({ ...playback, selectedSubtitleTrackId: trackId }, kind, origin, names);
}

// Text the server selected is at the one link whichever it is; any other text, and each track of pictures, is by its id.
function subtitlePath(trackId: string, pictures: boolean, selected: boolean): string {
  if (pictures) return `subtitles/${encodeURIComponent(trackId)}/bitmap/manifest.json`;
  return selected ? "subtitles/selected.vtt" : `subtitles/${encodeURIComponent(trackId)}/text.vtt`;
}

// The subtitle a stream carries on with after the server moved it. Nothing says its link again, but it is beside the
// stream's own.
export function movedSubtitle(playback: Playback, trackId: string | undefined, pictures: boolean, origin: string, names: readonly SubtitleName[] = []): MovedSubtitle {
  if (trackId === undefined) return { subtitles: [] };
  const path = subtitlePath(trackId, pictures, trackId === playback.selectedSubtitleTrackId);
  const link = new URL(path, new URL(playback.link, origin)).pathname;
  const sent = { trackId, delivery: pictures ? "bitmap-cues" : "webvtt", fileOrder: null, reason: null, link };
  return subtitlesOf({ ...playback, selectedSubtitleTrackId: trackId, subtitles: [sent] }, "stream", origin, names);
}

export function sourceOf(
  playback: Playback,
  kind: PlayerSource["kind"],
  link: string,
  start: PlayerStart,
  origin: string,
  names: readonly SubtitleName[] = [],
): PlayerSource {
  const chosen = playback.chosen ? { chosen: playback.chosen } : {};
  const source = { link, kind, how: playback.how, ...chosen, ...subtitlesOf(playback, kind, origin, names), start, lengthMs: playback.lengthMs };
  if (kind === "file") return source;
  return { ...source, streamStart: streamStartOf(playback) };
}
