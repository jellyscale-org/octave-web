import { useEffect, type RefObject } from "react";

const pressEvents = ["mousedown", "mouseup", "click", "auxclick", "contextmenu"];

export function swallow(event: Event): void {
  event.preventDefault();
  event.stopPropagation();
}

// The menu is gone before the dismissing press ends, so the rest of that press is caught here.
export function swallowRestOfPress(): void {
  function finish(event: Event) {
    swallow(event);
    // A click or auxclick ends the press: any later one is a new activation.
    if (event.type === "click" || event.type === "auxclick") stop();
  }
  function stop() {
    for (const name of pressEvents) document.removeEventListener(name, finish, true);
    document.removeEventListener("pointerdown", stop, true);
    document.removeEventListener("keydown", stop, true);
  }
  for (const name of pressEvents) document.addEventListener(name, finish, true);
  document.addEventListener("pointerdown", stop, true);
  document.addEventListener("keydown", stop, true);
}

// A press outside a small panel only closes it: nothing beneath is pressed, followed or opened. A sheet's shade takes
// its own.
export function useDismissOnOutsidePress(panel: RefObject<HTMLElement | null>, asSheet: boolean, onClose: () => void) {
  useEffect(() => {
    if (asSheet) return;
    function guard(event: Event) {
      const node = event.target;
      if (!(node instanceof Node)) return;
      if (panel.current?.contains(node)) return;
      swallow(event);
      if (event.type !== "click") swallowRestOfPress();
      onClose();
    }
    const names = ["pointerdown", "mousedown", "mouseup", "click", "auxclick", "contextmenu"];
    for (const name of names) document.addEventListener(name, guard, true);
    return () => {
      for (const name of names) document.removeEventListener(name, guard, true);
    };
  }, [panel, onClose, asSheet]);
}
