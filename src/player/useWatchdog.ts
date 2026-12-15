import { useEffect, useRef, useState } from "react";
import { checkProgress, startWatching, type Bound } from "./watchdog.ts";

// duration.patience: the O shows mid-film only after this long.
const patienceMs = 500;

function hasSource(video: HTMLVideoElement): boolean {
  return video.src !== "" || video.currentSrc !== "" || video.srcObject !== null;
}

// Says when to show the O mid-film, and calls onStall once, with the bound that passed, when playback stops moving or
// never gets a source. A film held paused for its first frame (starting) is waiting, not paused by the viewer, so it
// can pass the start bound. Once the film has opened, the engine still fetching what it waits for gets up to a minute,
// so its own retries can bring it (checkProgress).
export function useWatchdog(video: HTMLVideoElement | null, onStall: (bound: Bound) => void, starting: boolean, fetching: () => boolean): boolean {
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
    let watched = startWatching(video.currentTime, performance.now());

    const onWaiting = () => {
      window.clearTimeout(patience);
      patience = window.setTimeout(() => setBuffering(true), patienceMs);
    };
    const onMoving = () => {
      window.clearTimeout(patience);
      setBuffering(false);
    };
    const check = () => {
      const checked = checkProgress(watched, {
        now: performance.now(),
        time: video.currentTime,
        hasSource: hasSource(video),
        paused: video.paused,
        ended: video.ended,
        starting: waiting.current,
        fetching: stillFetching.current(),
      });
      watched = checked.watched;
      if (!checked.passed) return;
      window.clearInterval(watch);
      stalled.current(checked.passed);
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
