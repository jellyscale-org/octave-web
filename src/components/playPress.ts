export const primaryButton = '[data-focus-key="title/primary"]';

const onPrimary = (event: Event) => event.target instanceof Element && event.target.closest(primaryButton) !== null;

// Follows presses on a title page's Play, so that a change to it can wait until a press under way is over.
export function followPrimaryPress() {
  let pressing = false;
  let waiting: (() => void) | undefined;
  const listening = new AbortController();

  function release() {
    pressing = false;
    waiting?.();
    waiting = undefined;
  }

  function on<Name extends keyof WindowEventMap>(name: Name, heard: (event: WindowEventMap[Name]) => void) {
    window.addEventListener(name, heard, { signal: listening.signal });
  }

  on("pointerdown", (event) => {
    // A press anywhere else means the one on Play is over.
    if (!onPrimary(event)) return release();
    if (event.button === 0) pressing = true;
  });
  // Space clicks as the key comes up; Enter clicks at once.
  on("keydown", (event) => {
    if (event.key === " " && onPrimary(event)) pressing = true;
  });
  // Heard last, after Play's own handler has run.
  on("click", release);
  on("pointercancel", release);
  // A Space press can end with no click, and its click, where one comes, follows the key coming up.
  on("keyup", (event) => {
    if (pressing && event.key === " " && onPrimary(event)) setTimeout(release);
  });
  on("blur", release);
  // Let go off Play, where no click follows.
  on("pointerup", (event) => {
    if (pressing && !onPrimary(event)) release();
  });
  on("focusout", (event) => {
    if (pressing && onPrimary(event)) release();
  });

  return {
    // Runs `change` now, or once the press under way is over.
    afterPress(change: () => void) {
      if (pressing) waiting = change;
      else change();
    },
    stop() {
      waiting = undefined;
      listening.abort();
    },
  };
}
