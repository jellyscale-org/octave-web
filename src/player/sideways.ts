// A phone or tablet browser opens the player sideways by itself: the tap on Play is the gesture that full screen and
// the landscape lock both need, so it is asked for at the tap, before the player has loaded. Kept apart from the
// player, so the pages that start playback load none of its code.

// A phone or tablet: the same test decides the lock and which controls the player leaves to the device.
export const touchScreen = "(pointer: coarse)";

// A phone: touch, with the window's shorter side under 600 px.
export const phoneScreen = "(pointer: coarse) and (max-width: 599.98px), (pointer: coarse) and (max-height: 599.98px)";

// The parts of a click that say whether it opens the player in this tab.
interface Press {
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
}

// Each Play is numbered; the one that holds full screen and the lock now, or 0 for none. A later Play or a leaving
// takes it over, so an older one's late answer never undoes a newer one.
let plays = 0;
let holder = 0;
// The last leaving's way out of full screen, which the next Play waits for before asking again.
let leaving: Promise<void> = Promise.resolve();

// A press that opens the player in another tab or window, or that something else already took, leaves this page as
// it is.
export function opensElsewhere(press: Press): boolean {
  return press.defaultPrevented || press.button !== 0 || press.metaKey || press.ctrlKey || press.shiftKey || press.altKey;
}

// A browser that refuses either (Safari on iPhone has no full screen for a page; others refuse the lock) plays
// upright, with nothing said. A link passes its click; a button that always plays here passes nothing.
export function goSideways(press?: Press): void {
  if (press && opensElsewhere(press)) return;
  if (!window.matchMedia(touchScreen).matches || !document.documentElement.requestFullscreen) return;
  plays += 1;
  const play = plays;
  holder = play;
  leaving
    .then(() => (document.fullscreenElement ? undefined : document.documentElement.requestFullscreen()))
    .then(() => {
      if (holder === play) return screen.orientation.lock("landscape");
      // Left the player before full screen came: undo it at once. A newer Play keeps what it has.
      if (holder === 0) return document.exitFullscreen();
    })
    .catch(() => undefined);
}

// Off the player: the screen turns freely again and the page leaves full screen.
export function leaveSideways(): void {
  if (holder === 0) return;
  holder = 0;
  try {
    screen.orientation.unlock();
  } catch {
    // A browser that never locked may refuse to unlock; there is nothing to undo.
  }
  if (!document.fullscreenElement) return;
  leaving = document.exitFullscreen().catch(() => undefined);
}
