// Playback that makes no progress this long, while it should be playing or waiting for a source, has stalled.
export const stallLimitMs = 15_000;
// Mid-film, the engine still fetching what the film waits for, retrying or waiting to be back online, gets this long.
export const fetchingLimitMs = 60_000;

// Which bound passed: the start's, with no first frame yet, or the stall's, mid-film.
export type Bound = "start" | "stall";

// What the player knows when it gives up: whether the device is offline, or the server said the segment the film waits
// for is still being made. Anything else is unknown.
export type StopCause = "offline" | "not-ready" | "unknown";

// Why the film stopped: the bound that passed, if one did, and what the player knew. Any failure with the device offline
// is a lost connection, so it carries no bound.
export interface Stop {
  bound?: Bound;
  cause: StopCause;
}

// Whatever failed, with the device offline the connection is what was lost: never the device's fault.
export function offlineStop(online: boolean): Stop | undefined {
  return online ? undefined : { cause: "offline" };
}

// The media element and the engine as one check of the watchdog sees them.
export interface WatchSample {
  now: number;
  time: number;
  hasSource: boolean;
  paused: boolean;
  ended: boolean;
  // Held for its first frame: waiting, not paused by the viewer.
  starting: boolean;
  fetching: boolean;
}

// Where the film was at the last check, and when it last made progress.
export interface Watched {
  time: number;
  progressAt: number;
}

export function startWatching(time: number, now: number): Watched {
  return { time, progressAt: now };
}

// Any movement, a pause by the viewer, or the end counts as progress, so each wait is timed on its own and waits that
// each end before the bound never add up to one that passes it. Only mid-film does the engine still fetching get the
// longer bound.
export function checkProgress(watched: Watched, sample: WatchSample): { watched: Watched; passed?: Bound } {
  const moved = sample.time !== watched.time;
  if (sample.hasSource && (moved || (sample.paused && !sample.starting) || sample.ended)) {
    return { watched: startWatching(sample.time, sample.now) };
  }
  const next = { time: sample.time, progressAt: watched.progressAt };
  const limit = !sample.starting && sample.fetching ? fetchingLimitMs : stallLimitMs;
  if (sample.now - watched.progressAt < limit) return { watched: next };
  return { watched: next, passed: sample.starting ? "start" : "stall" };
}

export function stopCause(online: boolean, notReady: boolean): StopCause {
  if (!online) return "offline";
  if (notReady) return "not-ready";
  return "unknown";
}
