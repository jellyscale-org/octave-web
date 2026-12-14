import { useEffect, useState } from "react";
import { filmTime } from "./filmClock.ts";
import { artworkAddress } from "./mediaSessionArtwork.ts";
import {
  clearMediaSessionActions,
  mediaPlaybackState,
  setMediaSessionActions,
  setMediaSessionMetadata,
  setMediaSessionPosition,
  type MediaSessionControls,
  type MediaSessionState,
} from "./mediaSession.ts";
import type { Controls } from "./useControls.ts";

// A browser without Media Session keeps the system's own default controls.
function mediaSession(): MediaSessionControls | undefined {
  if (!("mediaSession" in navigator)) return undefined;
  return navigator.mediaSession;
}

export interface MediaSessionProps {
  title: string;
  episode: string | undefined;
  // The address of the picture the system's controls show, where the page has one.
  artwork: string | undefined;
  // Where the next episode goes, where one follows.
  next: (() => void) | undefined;
  video: HTMLVideoElement | null;
  controls: Controls;
  // The film's length, in seconds, 0 until known.
  duration: number;
  // What the player is doing now, as its own state reports it.
  state: MediaSessionState;
  // Whether the viewer has paused, which a stall or a seek leaves in place.
  paused: boolean;
}

// The system's media controls follow the film while the player is open: its name and picture, its place, and
// buttons that do what the player's own do. Leaving the player takes them away.
export function useMediaSession({ title, episode, artwork, next, video, controls, duration, state, paused }: MediaSessionProps): void {
  const [session] = useState(mediaSession);
  // The picture's blob address, kept with the address it was made from so a replaced picture is never shown.
  const [showing, setShowing] = useState<{ picture: string; address: string }>();

  // The picture's bytes are fetched through the app's client; replacing the picture revokes the address it
  // replaces, and leaving revokes the last one.
  useEffect(() => {
    if (artwork === undefined) return;
    let current = true;
    let made: string | undefined;
    void artworkAddress(artwork).then((address) => {
      if (!current || address === undefined) {
        if (address !== undefined) URL.revokeObjectURL(address);
        return;
      }
      made = address;
      setShowing({ picture: artwork, address });
    });
    return () => {
      current = false;
      if (made !== undefined) URL.revokeObjectURL(made);
    };
  }, [artwork]);

  const picture = showing !== undefined && showing.picture === artwork ? showing.address : undefined;

  useEffect(() => {
    if (!session) return;
    setMediaSessionMetadata(session, title, episode, picture);
    return () => {
      session.metadata = null;
    };
  }, [session, title, episode, picture]);

  useEffect(() => {
    if (!session) return;
    session.playbackState = mediaPlaybackState(state, paused);
  }, [session, state, paused]);

  // Leaving the player leaves no state for the system to show.
  useEffect(() => {
    if (!session) return;
    return () => {
      session.playbackState = "none";
    };
  }, [session]);

  const { playPause, skip, seek } = controls;
  useEffect(() => {
    if (!session) return;
    const actions = setMediaSessionActions(session, {
      play: () => {
        if (video?.paused) playPause();
      },
      pause: () => {
        if (video?.paused === false) playPause();
      },
      skip,
      seek,
      ...(next === undefined ? {} : { next }),
    });
    return () => clearMediaSessionActions(session, actions);
  }, [session, video, next, playPause, skip, seek]);

  // The position is sent as it changes: the system can show and scrub it without the page ticking along.
  useEffect(() => {
    if (!session || !video) return;
    const update = () => setMediaSessionPosition(session, filmTime(video), duration, video.playbackRate);
    update();
    const events = ["play", "pause", "seeked", "durationchange", "ratechange"];
    events.forEach((name) => video.addEventListener(name, update));
    return () => {
      events.forEach((name) => video.removeEventListener(name, update));
      session.setPositionState();
    };
  }, [session, video, duration]);
}
