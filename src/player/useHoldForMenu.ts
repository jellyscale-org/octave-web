import { useEffect } from "react";

// While `held`, the picture waits where it is, so the countdown stops with it and the end never comes. It goes on only
// if this stopped it: a film the viewer paused stays paused.
export function useHoldForMenu(video: HTMLVideoElement | null, held: boolean) {
  useEffect(() => {
    if (!video || !held || video.paused) return;
    video.pause();
    return () => {
      if (video.isConnected && !video.ended) video.play().catch(() => undefined);
    };
  }, [video, held]);
}
