import type { Track } from "../contract/models.ts";
import { profileState, switchingProfile } from "../signIn/profiles.ts";
import { loadTrackPicks, writeTrackPicks } from "../signIn/trackPicks.ts";
import { keptTracksSignal, loadKeptTraits, saveKeptTraits, type TrackKind } from "./preferences.ts";
import { traitsOf, type KeptChoice } from "./trackTraits.ts";

// The tracks a profile keeps for a film or a show: the server keeps their ids, this browser what they are.

export interface KeptPicks {
  readonly audio?: KeptChoice;
  readonly subtitles?: KeptChoice;
}

// How long Play and a title page's pickers wait for the kept choice before going on without it.
export const keptWaitMs = 1000;

// A write replaces the whole pair, so each one for a title starts from what the one before left, and a read waits for
// them.
const writing = new Map<string, Promise<unknown>>();

// Told once a pick has been written, or has failed to be.
const keptListeners = new Set<() => void>();
export function onPickWritten(listener: () => void): void {
  keptListeners.add(listener);
}

const givenUp = (signal: AbortSignal) => new Promise<void>((resolve) => {
  if (signal.aborted) resolve();
  signal.addEventListener("abort", () => resolve(), { once: true });
});

const profileId = () => profileState().current?.id ?? null;

function choiceOf(titleId: string, kind: TrackKind, trackId: string | null): KeptChoice | undefined {
  if (trackId === null) return undefined;
  const like = loadKeptTraits(profileId(), titleId, kind, trackId);
  return { trackId, ...(like && { like }) };
}

export async function loadKeptPicks(titleId: string, signal: AbortSignal): Promise<KeptPicks> {
  const waiting = AbortSignal.any([signal, AbortSignal.timeout(keptWaitMs)]);
  // Only the wait is cut short: a request is left the time the server is owed to answer it.
  const read = Promise.resolve(writing.get(titleId)).then(() => (waiting.aborted ? undefined : loadTrackPicks(titleId, signal)));
  const pair = await Promise.race([read, givenUp(waiting)]);
  if (!pair) return {};
  const audio = choiceOf(titleId, "audio", pair.audioTrackId);
  const subtitles = choiceOf(titleId, "subtitle", pair.subtitleTrackId);
  return { ...(audio && { audio }), ...(subtitles && { subtitles }) };
}

// A write goes out only while no sign-out or profile switch has begun since the pick, so it is never made for someone
// else, and one already on its way is given up.
async function write(profile: string | null, cleared: AbortSignal, titleId: string, kind: TrackKind, kept: Required<KeptChoice> | null): Promise<boolean> {
  const stale = () => cleared.aborted || switchingProfile();
  if (stale()) return false;
  const pair = await loadTrackPicks(titleId, cleared);
  if (!pair || stale()) return false;
  const trackId = kept?.trackId ?? null;
  const change = kind === "audio" ? { audioTrackId: trackId } : { subtitleTrackId: trackId };
  if (!(await writeTrackPicks(titleId, { ...pair, ...change }, cleared))) return false;
  if (!cleared.aborted) saveKeptTraits(profile, titleId, kind, kept);
  return true;
}

// The picks as they stand once this one is saved, by the same rule as the save.
export function keptWith(kept: KeptPicks, kind: TrackKind, track: Track | null, among?: readonly Track[]): KeptPicks {
  const picks: { -readonly [Slot in keyof KeptPicks]: KeptPicks[Slot] } = { ...kept };
  const slot = kind === "audio" ? "audio" : "subtitles";
  delete picks[slot];
  if (track && track.derivedFrom === undefined) picks[slot] = { trackId: track.id, like: traitsOf(track, among) };
  return picks;
}

// Keeps the track as the profile's choice of its kind for the title, or with null keeps none. A text copy made of a
// picture subtitle is never kept: picking one keeps none, so the choice just left can't come back. False where
// nothing was kept: what was kept before then stands.
// `among` is the tracks of the file holding it.
export function keepPick(titleId: string, kind: TrackKind, track: Track | null, among?: readonly Track[]): Promise<boolean> {
  const profile = profileId();
  const chosen = track?.derivedFrom !== undefined ? null : track;
  const kept = chosen && { trackId: chosen.id, like: traitsOf(chosen, among) };
  const cleared = keptTracksSignal();
  const before = writing.get(titleId) ?? Promise.resolve();
  const written = before.then(() => write(profile, cleared, titleId, kind, kept)).catch(() => false);
  writing.set(titleId, written);
  void written.then(() => keptListeners.forEach((kept) => kept()));
  return written;
}
