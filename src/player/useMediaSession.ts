import { useEffect, useState } from "react";
import { filmTime } from "./filmClock.ts";
import {
  clearMediaSessionActions,
  setMediaSessionActions,
  setMediaSessionMetadata,
  setMediaSessionPosition,
  type MediaSessionControls,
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
  // Where the next episode goes, where one follows.
  next: (() => void) | undefined;
  video: HTMLVideoElement | null;
  controls: Controls;
  // The film's length, in seconds, 0 until known.
  duration: number;
}

// The system's media controls follow the film while the player is open: its name, its place, and buttons that
// do what the player's own do. Leaving the player takes them away.
export function useMediaSession({ title, episode, next, video, controls, duration }: MediaSessionProps): void {
  const [session] = useState(mediaSession);

  useEffect(() => {
    if (!session) return;
    setMediaSessionMetadata(session, title, episode);
    return () => {
      session.metadata = null;
    };
  }, [session, title, episode]);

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
