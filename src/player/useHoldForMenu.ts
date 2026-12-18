import { useEffect } from "react";

// While `held`, the picture waits where it is, so the countdown stops with it and the end never comes, whatever tries to
// play it: a key, the system's media controls or a new source. It goes on when the hold ends, if it was playing before.
export function useHoldForMenu(video: HTMLVideoElement | null, held: boolean) {
  useEffect(() => {
    if (!video || !held) return;
    const wasPlaying = !video.paused;
    const hold = () => video.pause();
    hold();
    video.addEventListener("play", hold);
    return () => {
      video.removeEventListener("play", hold);
      if (wasPlaying && video.isConnected && !video.ended) video.play().catch(() => undefined);
    };
  }, [video, held]);
}
