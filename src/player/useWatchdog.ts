import { useEffect, useRef, useState } from "react";

// duration.patience: the O shows mid-film only after this long.
const patienceMs = 500;
// Playback that makes no progress this long, while it should be playing or waiting for a source, has stalled.
export const stallLimitMs = 15_000;
// Mid-film, the engine still fetching what the film waits for, retrying or waiting to be back online, gets this long.
export const fetchingLimitMs = 60_000;

function hasSource(video: HTMLVideoElement): boolean {
  return video.src !== "" || video.currentSrc !== "" || video.srcObject !== null;
}

// Says when to show the O mid-film, and calls onStall once when playback stops moving or never gets a source. A film
// held paused for its first frame (starting) is waiting, not paused by the viewer, so it can stall too. Once the film
// has opened, the engine still fetching what it waits for gets up to a minute, so its own retries can bring it.
export function useWatchdog(video: HTMLVideoElement | null, onStall: () => void, starting: boolean, fetching: () => boolean): boolean {
  const [buffering, setBuffering] = useState(false);
  const stalled = useRef(onStall);
  stalled.current = onStall;
  const stillFetching = useRef(fetching);
  stillFetching.current = fetching;
  const waiting = useRef(starting);
  waiting.current = starting;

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
      if (hasSource(video) && (moved || (video.paused && !waiting.current) || video.ended)) {
        lastProgress = performance.now();
        return;
      }
      const limit = !waiting.current && stillFetching.current() ? fetchingLimitMs : stallLimitMs;
      if (performance.now() - lastProgress < limit) return;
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
