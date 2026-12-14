import type { Playback } from "../contract/models.ts";
import type { PlayerSource, PlayerStart } from "./engine.ts";

// What the player takes from a Play answer: how often to report, the link it may play, and where it starts.

// The Play answer sets the cadence in every state, kept inside the server's silence and short of the 45 s gate.
const shortestEveryMs = 1_000;
const longestEveryMs = 40_000;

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

export function sourceOf(playback: Playback, kind: PlayerSource["kind"], link: string, start: PlayerStart): PlayerSource {
  const source = { link, kind, asItIs: playback.how.as === "as-it-is", how: playback.how, subtitles: [], start, lengthMs: playback.lengthMs };
  if (kind === "file") return source;
  return { ...source, streamStart: streamStartOf(playback) };
}
