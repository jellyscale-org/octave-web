// A phone or tablet browser opens the player sideways by itself: the tap on Play is the gesture that full screen and
// the landscape lock both need, so it is asked for at the tap, before the player has loaded. Kept apart from the
// player, so the pages that start playback load none of its code.

// A phone or tablet: the same test decides the lock and which controls the player leaves to the device.
export const touchScreen = "(pointer: coarse)";

// Whether this page asked for full screen at Play, so leaving the player undoes only what Play did.
let entered = false;

// A browser that refuses either (Safari on iPhone has no full screen for a page; others refuse the lock) plays
// upright, with nothing said.
export function goSideways(): void {
  if (!window.matchMedia(touchScreen).matches) return;
  if (document.fullscreenElement || !document.documentElement.requestFullscreen) return;
  entered = true;
  document.documentElement
    .requestFullscreen()
    .then(() => {
      // Left the player before full screen came: undo it at once.
      if (!entered) return document.exitFullscreen();
      return screen.orientation.lock("landscape");
    })
    .catch(() => undefined);
}

// Off the player: the screen turns freely again and the page leaves full screen.
export function leaveSideways(): void {
  if (!entered) return;
  entered = false;
  try {
    screen.orientation.unlock();
  } catch {
    // A browser that never locked may refuse to unlock; there is nothing to undo.
  }
  if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
}
