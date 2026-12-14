import assert from "node:assert/strict";
import { test } from "node:test";
import {
  clearMediaSessionActions,
  mediaPlaybackState,
  setMediaSessionActions,
  setMediaSessionPosition,
  type MediaSessionActions,
  type MediaSessionControls,
} from "./mediaSession.ts";

// A Media Session that keeps what it is given, and knows only the controls the browser offers.
function fakeSession(unsupported: readonly MediaSessionAction[] = []) {
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler | null>();
  const positions: (MediaPositionState | undefined)[] = [];
  const session: MediaSessionControls = {
    metadata: null,
    playbackState: "none",
    setActionHandler: (action, handler) => {
      if (unsupported.includes(action)) throw new TypeError(`This browser offers no ${action}.`);
      handlers.set(action, handler);
    },
    setPositionState: (state) => {
      positions.push(state);
    },
  };
  return { session, handlers, positions };
}

// The player's own controls, noting what each was asked to do.
function recordingActions() {
  const called: string[] = [];
  const actions: MediaSessionActions = {
    play: () => called.push("play"),
    pause: () => called.push("pause"),
    skip: (direction) => called.push(`skip ${direction}`),
    seek: (time) => called.push(`seek ${time}`),
  };
  return { actions, called };
}

function press(handlers: Map<MediaSessionAction, MediaSessionActionHandler | null>, details: MediaSessionActionDetails) {
  handlers.get(details.action)?.(details);
}

test("the system's buttons do what the player's own do, and no next track where no episode follows", () => {
  const { session, handlers } = fakeSession();
  const { actions, called } = recordingActions();
  setMediaSessionActions(session, actions);

  press(handlers, { action: "play" });
  press(handlers, { action: "pause" });
  press(handlers, { action: "seekbackward" });
  press(handlers, { action: "seekforward" });
  press(handlers, { action: "seekto", seekTime: 42.5 });
  // A seek to no stated time moves nowhere.
  press(handlers, { action: "seekto" });

  assert.deepEqual(called, ["play", "pause", "skip -1", "skip 1", "seek 42.5"]);
  assert.equal(handlers.has("nexttrack"), false);
});

test("the next track button goes to the next episode where one follows", () => {
  const { session, handlers } = fakeSession();
  const { actions, called } = recordingActions();
  setMediaSessionActions(session, { ...actions, next: () => called.push("next") });

  press(handlers, { action: "nexttrack" });

  assert.deepEqual(called, ["next"]);
});

test("a control this browser doesn't offer leaves the others working", () => {
  const { session, handlers } = fakeSession(["seekto"]);
  const { actions } = recordingActions();

  const accepted = setMediaSessionActions(session, actions);

  assert.deepEqual(accepted, ["play", "pause", "seekbackward", "seekforward"]);
  assert.equal(handlers.has("seekto"), false);
});

test("the controls it took are cleared again when the player leaves", () => {
  const { session, handlers } = fakeSession();
  const { actions } = recordingActions();
  const accepted = setMediaSessionActions(session, actions);

  clearMediaSessionActions(session, accepted);

  assert.deepEqual([...handlers.keys()], [...accepted]);
  assert.deepEqual([...handlers.values()], accepted.map(() => null));
});

test("the position is stated inside the film's length, and no position where it lies outside", () => {
  const { session, positions } = fakeSession();

  setMediaSessionPosition(session, 12.5, 100, 1);
  assert.deepEqual(positions, [{ duration: 100, playbackRate: 1, position: 12.5 }]);

  setMediaSessionPosition(session, 101, 100, 1);
  setMediaSessionPosition(session, -1, 100, 1);
  setMediaSessionPosition(session, 12.5, 0, 1);
  setMediaSessionPosition(session, 12.5, Number.POSITIVE_INFINITY, 1);
  setMediaSessionPosition(session, 12.5, Number.NaN, 1);
  setMediaSessionPosition(session, 12.5, 100, 0);
  setMediaSessionPosition(session, 12.5, 100, Number.POSITIVE_INFINITY);
  assert.deepEqual(positions.slice(1), [undefined, undefined, undefined, undefined, undefined, undefined, undefined]);
});

test("a stall or a seek keeps the state the viewer chose", () => {
  assert.equal(mediaPlaybackState("starting", false), "none");
  assert.equal(mediaPlaybackState("none", false), "none");
  assert.equal(mediaPlaybackState("playing", false), "playing");
  assert.equal(mediaPlaybackState("paused", true), "paused");
  assert.equal(mediaPlaybackState("buffering", false), "playing");
  assert.equal(mediaPlaybackState("buffering", true), "paused");
  assert.equal(mediaPlaybackState("seeking", false), "playing");
  assert.equal(mediaPlaybackState("seeking", true), "paused");
});

test("a position the browser refuses is cleared rather than thrown", () => {
  const cleared: (MediaPositionState | undefined)[] = [];
  const session: MediaSessionControls = {
    metadata: null,
    playbackState: "none",
    setActionHandler: () => undefined,
    setPositionState: (state) => {
      if (state !== undefined) throw new TypeError("This browser refuses the position.");
      cleared.push(state);
    },
  };

  setMediaSessionPosition(session, 12.5, 100, 1);

  assert.deepEqual(cleared, [undefined]);
});
