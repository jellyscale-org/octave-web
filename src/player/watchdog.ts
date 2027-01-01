// Playback that makes no progress this long, while it should be playing or waiting for a source, has stalled.
export const stallLimitMs = 15_000;
// Mid-film, the engine still fetching what the film waits for, retrying or waiting to be back online, gets this long.
export const fetchingLimitMs = 60_000;
// The engine stops fetching before the film moves on what came, which it is still adding: this long after, the longer
// bound still holds.
const settleMs = 2_500;

// Which bound passed: the start's, with no first frame yet, or the stall's, mid-film.
export type Bound = "start" | "stall";

// What the player knows when it gives up: whether the device is offline, or the server said the segment the film waits
// for is still being made. Anything else is unknown until the session asks the server: one that answers makes it a film
// not arriving fast enough, and one that doesn't, a lost connection.
export type StopCause = "offline" | "not-ready" | "not-arriving" | "unknown";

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

// Where the film was at the last check, when it last made progress, and when the engine was last fetching mid-film.
export interface Watched {
  time: number;
  progressAt: number;
  fetchedAt: number;
}

export function startWatching(time: number, now: number): Watched {
  return { time, progressAt: now, fetchedAt: -Infinity };
}

// Any movement, a pause by the viewer, or the end counts as progress, so each wait is timed on its own and waits that
// each end before the bound never add up to one that passes it. Only mid-film does the engine fetching, or just done,
// get the longer bound.
export function checkProgress(watched: Watched, sample: WatchSample): { watched: Watched; passed?: Bound } {
  const moved = sample.time !== watched.time;
  if (sample.hasSource && (moved || (sample.paused && !sample.starting) || sample.ended)) {
    return { watched: startWatching(sample.time, sample.now) };
  }
  const fetchedAt = !sample.starting && sample.fetching ? sample.now : watched.fetchedAt;
  const next = { time: sample.time, progressAt: watched.progressAt, fetchedAt };
  const limit = sample.now - fetchedAt < settleMs ? fetchingLimitMs : stallLimitMs;
  if (sample.now - watched.progressAt < limit) return { watched: next };
  return { watched: next, passed: sample.starting ? "start" : "stall" };
}

export function stopCause(online: boolean, notReady: boolean): StopCause {
  if (!online) return "offline";
  if (notReady) return "not-ready";
  return "unknown";
}
