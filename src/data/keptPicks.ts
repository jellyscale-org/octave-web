import type { Track, TrackPicks } from "../contract/models.ts";
import { switchingProfile } from "../signIn/profiles.ts";
import { loadTrackPicks, writeTrackPicks } from "../signIn/trackPicks.ts";
import { keptTracksSignal } from "./preferences.ts";

// The sound and subtitles a profile keeps for a film or a show. The server keeps them, and Play applies them.

export type TrackKind = "audio" | "subtitle";

// How long Play and a title page wait for a choice still being saved before they ask without it.
export const keptWaitMs = 1000;

// A write replaces the whole choice, so each one for a title starts from what the one before left.
const writing = new Map<string, Promise<unknown>>();

// What each title was last answered to keep, by a save made since this page loaded, until the profile goes.
const saved = new Map<string, { readonly picks: TrackPicks; readonly cleared: AbortSignal }>();

// Told once a pick has been written, or has failed to be.
const keptListeners = new Set<() => void>();
export function onPickWritten(listener: () => void): () => void {
  keptListeners.add(listener);
  return () => keptListeners.delete(listener);
}

const givenUp = (signal: AbortSignal) => new Promise<void>((resolve) => {
  if (signal.aborted) resolve();
  signal.addEventListener("abort", () => resolve(), { once: true });
});

// What was last saved here for the title, once any save on its way has landed or the wait is over.
export async function savedPicks(titleId: string, signal: AbortSignal): Promise<TrackPicks | undefined> {
  await Promise.race([writing.get(titleId), givenUp(AbortSignal.any([signal, AbortSignal.timeout(keptWaitMs)]))]);
  const last = saved.get(titleId);
  return last?.cleared.aborted ? undefined : last?.picks;
}

// A subtitle kept ends a kept Off. A text copy made of a picture subtitle is never kept: picking one keeps neither a
// subtitle nor Off, so the choice just left can't come back.
function changeOf(kind: TrackKind, chosen: Track | "off" | null): Partial<TrackPicks> {
  const trackId = chosen === null || chosen === "off" || chosen.derivedFrom !== undefined ? null : chosen.id;
  return kind === "audio" ? { audioTrackId: trackId } : { subtitleTrackId: trackId, subtitlesOff: chosen === "off" };
}

// A write goes out only while no sign-out or profile switch has begun since the pick, so it is never made for someone
// else, and one already on its way is given up.
async function write(cleared: AbortSignal, titleId: string, change: Partial<TrackPicks>): Promise<TrackPicks | undefined> {
  const stale = () => cleared.aborted || switchingProfile();
  if (stale()) return undefined;
  const before = await loadTrackPicks(titleId, cleared);
  if (!before || stale()) return undefined;
  const picks = await writeTrackPicks(titleId, { ...before, ...change }, cleared);
  if (!picks || cleared.aborted) return undefined;
  saved.set(titleId, { picks, cleared });
  return picks;
}

// Keeps what the viewer chose of one kind as the profile's choice for the title, and leaves the other kind as it was.
// Answers all the server then keeps, which may not be this choice: a film keeps no commentary. Nothing where the save
// failed: what was kept before then stands.
export function keepPick(titleId: string, kind: TrackKind, chosen: Track | "off" | null): Promise<TrackPicks | undefined> {
  const cleared = keptTracksSignal();
  const before = writing.get(titleId) ?? Promise.resolve();
  const written = before.then(() => write(cleared, titleId, changeOf(kind, chosen))).catch(() => undefined);
  writing.set(titleId, written);
  void written.then(() => keptListeners.forEach((listener) => listener()));
  return written;
}
