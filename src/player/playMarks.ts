const pressedName = "octave:play-pressed";
// The first frame decoded, which the film holds while the O opens; then the film starting to move, as the viewer sees
// it, once the O has begun to open.
const frameName = "octave:first-frame";
const startName = "octave:film-start";

let playbackNumber = 0;
let pendingNumber: number | undefined;

// A Play press numbers its playback; only that number leaves this module.
export function markPlayPressed(): void {
  playbackNumber += 1;
  pendingNumber = playbackNumber;
  performance.mark(pressedName, { detail: playbackNumber });
}

// Only Play-button playbacks are paired. A card, menu or countdown start finds nothing pending, so it leaves no pair.
export function watchFirstFrame(video: HTMLVideoElement): () => void {
  const number = pendingNumber;
  pendingNumber = undefined;
  let decoded = false;
  let moving = false;
  let cancelFrame: (() => void) | undefined;

  const onData = () => {
    if (number === undefined || decoded) return;
    decoded = true;
    performance.mark(frameName, { detail: number });
  };
  const onFrame = () => {
    if (number === undefined || moving) return;
    moving = true;
    performance.mark(startName, { detail: number });
  };
  const onPlay = () => {
    video.removeEventListener("play", onPlay);
    if (video.requestVideoFrameCallback) {
      const handle = video.requestVideoFrameCallback(onFrame);
      cancelFrame = () => video.cancelVideoFrameCallback(handle);
      return;
    }
    // Without a frame callback, the first playing event is the nearest the browser can say a frame is shown.
    video.addEventListener("playing", onFrame, { once: true });
  };

  video.addEventListener("loadeddata", onData);
  video.addEventListener("play", onPlay);
  return () => {
    video.removeEventListener("loadeddata", onData);
    video.removeEventListener("play", onPlay);
    video.removeEventListener("playing", onFrame);
    cancelFrame?.();
    // The number belongs to this watcher alone. Leaving without a frame drops it, so no later start can use it.
  };
}
