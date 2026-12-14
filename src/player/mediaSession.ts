// The system's own media controls, as the player uses them: Media Session says what plays and does what the
// player's own controls do. The API is checked against the Media Session specification
// (https://w3c.github.io/mediasession/) and MDN's MediaSession pages.

// The parts of the browser's Media Session this app touches.
export type MediaSessionControls = Pick<MediaSession, "metadata" | "playbackState" | "setActionHandler" | "setPositionState">;

// The states the player can be in while its page is open; "none" says there is no state to declare.
export type MediaSessionState = "none" | "starting" | "playing" | "paused" | "buffering" | "seeking";

// Starting declares no state. A stall or a seek keeps the viewer's intent: with none the browser guesses from the
// media element, which would flicker the system's play and pause button.
export function mediaPlaybackState(state: MediaSessionState, paused: boolean): MediaSessionPlaybackState {
  if (state === "none" || state === "starting") return "none";
  if (state === "buffering" || state === "seeking") return paused ? "paused" : "playing";
  return state;
}

// What each of the system's controls does, in the player's own terms.
export interface MediaSessionActions {
  play(): void;
  pause(): void;
  // One skip step back (-1) or forward (1), as long as the viewer set it.
  skip(direction: 1 | -1): void;
  // To an absolute place in the film, in seconds.
  seek(time: number): void;
  // Only where an episode follows this one.
  next?: () => void;
}

// What the controls say: the film's name, or a show's with the episode line under it, and the picture to show
// beside it. The picture is a blob address the app made from bytes it fetched itself, never one the browser fetches.
export function setMediaSessionMetadata(session: MediaSessionControls, title: string, episode: string | undefined, artwork: string | undefined): void {
  const images = artwork === undefined ? [] : [{ src: artwork }];
  session.metadata = new MediaMetadata(episode === undefined ? { title, artwork: images } : { title, artist: episode, artwork: images });
}

// The controls the browser accepted; a browser that offers no such control throws, and the rest stay.
export function setMediaSessionActions(session: MediaSessionControls, actions: MediaSessionActions): MediaSessionAction[] {
  const handlers: Partial<Record<MediaSessionAction, MediaSessionActionHandler>> = {
    play: () => actions.play(),
    pause: () => actions.pause(),
    seekbackward: () => actions.skip(-1),
    seekforward: () => actions.skip(1),
    // The system sends where to go; one with no time says nothing.
    seekto: (details) => {
      if (details.seekTime !== undefined) actions.seek(details.seekTime);
    },
  };
  if (actions.next !== undefined) handlers.nexttrack = () => actions.next?.();
  const accepted: MediaSessionAction[] = [];
  for (const action of Object.keys(handlers) as MediaSessionAction[]) {
    const handler = handlers[action];
    if (handler === undefined) continue;
    try {
      session.setActionHandler(action, handler);
      accepted.push(action);
    } catch {
      // This browser knows no such control: the others still work.
    }
  }
  return accepted;
}

export function clearMediaSessionActions(session: MediaSessionControls, actions: readonly MediaSessionAction[]): void {
  actions.forEach((action) => session.setActionHandler(action, null));
}

// The specification throws where the duration or the playback rate is not a finite number, or the place lies
// outside the duration, so an answer it would refuse clears the position instead of throwing from an event listener.
export function setMediaSessionPosition(session: MediaSessionControls, position: number, duration: number, playbackRate: number): void {
  const inside = Number.isFinite(position) && position >= 0 && position <= duration;
  const known = Number.isFinite(duration) && duration > 0;
  const rate = Number.isFinite(playbackRate) && playbackRate !== 0;
  if (!known || !inside || !rate) return clearMediaSessionPosition(session);
  try {
    session.setPositionState({ duration, playbackRate, position });
  } catch {
    clearMediaSessionPosition(session);
  }
}

// An empty dictionary clears the position. A browser that refuses even that shows none either way.
function clearMediaSessionPosition(session: MediaSessionControls): void {
  try {
    session.setPositionState();
  } catch {
    // Nothing left to clear.
  }
}
