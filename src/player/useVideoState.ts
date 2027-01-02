import { useEffect, useState } from "react";
import { elementTime, filmTime, placePicked } from "./filmClock.ts";

export interface VideoState {
  readonly paused: boolean;
  readonly seeking: boolean;
  readonly time: number;
  readonly duration: number;
  readonly buffered: number;
  readonly volume: number;
  readonly muted: boolean;
  readonly width: number;
  readonly height: number;
}

const initial: VideoState = { paused: true, seeking: false, time: 0, duration: 0, buffered: 0, volume: 1, muted: false, width: 0, height: 0 };

const events = ["play", "pause", "timeupdate", "durationchange", "progress", "volumechange", "seeking", "seeked", "loadedmetadata", "resize", "emptied", placePicked];

function bufferedEnd(video: HTMLVideoElement): number {
  const ranges = video.buffered;
  for (let index = 0; index < ranges.length; index += 1) {
    if (ranges.start(index) <= video.currentTime && video.currentTime <= ranges.end(index)) return ranges.end(index);
  }
  return video.currentTime;
}

// Times are from the film's start; the duration is the browser's own, which can be wrong for a film the server
// knows the length of.
function read(video: HTMLVideoElement): VideoState {
  const zero = elementTime(video, 0);
  return {
    paused: video.paused,
    seeking: video.seeking,
    time: filmTime(video),
    duration: Number.isFinite(video.duration) ? video.duration : 0,
    buffered: Math.max(0, bufferedEnd(video) - zero),
    volume: video.volume,
    muted: video.muted,
    width: video.videoWidth,
    height: video.videoHeight,
  };
}

export function useVideoState(video: HTMLVideoElement | null): VideoState {
  const [state, setState] = useState(initial);
  useEffect(() => {
    if (!video) return;
    const update = () => setState(read(video));
    events.forEach((name) => video.addEventListener(name, update));
    update();
    return () => events.forEach((name) => video.removeEventListener(name, update));
  }, [video]);
  return state;
}
