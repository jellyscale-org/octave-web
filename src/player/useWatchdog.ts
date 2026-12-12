import { useEffect, useRef, useState } from "react";

// duration.patience: the buffering ring shows only after this long.
const patienceMs = 500;
// Playback that makes no progress this long, while it should be playing or waiting for a source, has stalled.
export const stallLimitMs = 15_000;

function hasSource(video: HTMLVideoElement): boolean {
  return video.src !== "" || video.currentSrc !== "" || video.srcObject !== null;
}

// Says when to show the buffering ring, and calls onStall once when playback stops moving or never gets a source.
export function useWatchdog(video: HTMLVideoElement | null, onStall: () => void): boolean {
  const [buffering, setBuffering] = useState(false);
  const stalled = useRef(onStall);
  stalled.current = onStall;

  useEffect(() => {
    if (!video) return;
    let patience = 0;
    let lastTime = video.currentTime;
    let lastProgress = performance.now();

    const onWaiting = () => {
      window.clearTimeout(patience);
      patience = window.setTimeout(() => setBuffering(true), patienceMs);
    };
    const onMoving = () => {
      window.clearTimeout(patience);
      setBuffering(false);
    };
    const check = () => {
      const moved = video.currentTime !== lastTime;
      lastTime = video.currentTime;
      if (hasSource(video) && (moved || video.paused || video.ended)) {
        lastProgress = performance.now();
        return;
      }
      if (performance.now() - lastProgress < stallLimitMs) return;
      window.clearInterval(watch);
      stalled.current();
    };

    const watch = window.setInterval(check, 1000);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("playing", onMoving);
    video.addEventListener("pause", onMoving);
    video.addEventListener("seeked", onMoving);
    return () => {
      window.clearInterval(watch);
      window.clearTimeout(patience);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("playing", onMoving);
      video.removeEventListener("pause", onMoving);
      video.removeEventListener("seeked", onMoving);
    };
  }, [video]);

  return buffering;
}
