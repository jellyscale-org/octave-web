import type { Track } from "../contract/models.ts";
import { profileState } from "../signIn/profiles.ts";
import { loadTrackPicks, serverKeepsTrackPicks, writeTrackPicks } from "../signIn/trackPicks.ts";
import { keptTracksClears, loadKeptTraits, saveKeptTraits, type TrackKind } from "./preferences.ts";
import { traitsOf, type KeptChoice } from "./trackTraits.ts";

// The tracks a profile keeps for a film or a show: the server keeps their ids, this browser what they are.

export interface KeptPicks {
  readonly audio?: KeptChoice;
  readonly subtitles?: KeptChoice;
}

// A write replaces the whole pair, so each one starts from what the one before left, and a read waits for them all.
let writing: Promise<unknown> = Promise.resolve();

const profileId = () => profileState().current?.id ?? null;

function choiceOf(titleId: string, kind: TrackKind, trackId: string | null): KeptChoice | undefined {
  if (trackId === null) return undefined;
  const like = loadKeptTraits(profileId(), titleId, kind, trackId);
  return { trackId, ...(like && { like }) };
}

export async function loadKeptPicks(titleId: string, signal: AbortSignal): Promise<KeptPicks> {
  await writing;
  const pair = await loadTrackPicks(titleId, signal);
  if (!pair) return {};
  const audio = choiceOf(titleId, "audio", pair.audioTrackId);
  const subtitles = choiceOf(titleId, "subtitle", pair.subtitleTrackId);
  return { ...(audio && { audio }), ...(subtitles && { subtitles }) };
}

// A write starts only while no sign-out or profile switch has happened since the pick, so it is never made for
// someone else.
async function write(profile: string | null, clears: number, titleId: string, kind: TrackKind, track: Track | null): Promise<boolean> {
  if (clears !== keptTracksClears() || !(await serverKeepsTrackPicks())) return false;
  const pair = await loadTrackPicks(titleId);
  if (!pair) return false;
  const trackId = track?.id ?? null;
  const change = kind === "audio" ? { audioTrackId: trackId } : { subtitleTrackId: trackId };
  if (!(await writeTrackPicks(titleId, { ...pair, ...change }))) return false;
  if (clears === keptTracksClears()) saveKeptTraits(profile, titleId, kind, track && { trackId: track.id, like: traitsOf(track) });
  return true;
}

// Keeps the track as the profile's choice of its kind for the title, or with null keeps none. A text copy made of a
// picture subtitle is never kept: picking one keeps none, so the choice just left can't come back. False where
// nothing was kept: what was kept before then stands.
export function keepPick(titleId: string, kind: TrackKind, track: Track | null): Promise<boolean> {
  const profile = profileId();
  const chosen = track?.derived === true ? null : track;
  const clears = keptTracksClears();
  const written = writing.then(() => write(profile, clears, titleId, kind, chosen)).catch(() => false);
  writing = written;
  return written;
}
