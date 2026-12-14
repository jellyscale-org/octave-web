import { useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { keepInside } from "../player/keepInside.ts";

const longPressMs = 450;

// A control's name in a tooltip, shown for the pointer, the keyboard and a long touch press. The box its page draws is
// named by the class it gives the tip.
export function Tip({ label, tip, className }: { label: string; tip: RefObject<HTMLSpanElement | null>; className: string }) {
  return <span className={className} aria-hidden="true" ref={tip}>{label}</span>;
}

// The tooltip moves inside the window as it shows, so one at the window's edge is never cut. On touch there is no hover,
// so a long press shows the name instead, and the release that ends it does not also press the control.
export function useTip() {
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const named = useRef(false);
  // A touch is down on the control: its own release still ends the long press, whatever else happens meanwhile.
  const holding = useRef(false);
  const [longPressed, setLongPressed] = useState(false);
  const place = () => keepInside(tip.current);
  const cancel = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  };
  // The release hides the name but leaves the flag set: the click that follows the release is the long press's own, and
  // only it may consume the flag. With no touch down, the next press, a key or a blur clears a flag no click ever
  // consumed, so a long press the browser canceled never swallows a key press.
  const forget = () => {
    if (!holding.current) named.current = false;
  };
  // Focus leaving hides the name and stops one from coming. A touch still held is spent: its release presses nothing,
  // however short the hold was.
  const leave = () => {
    cancel();
    setLongPressed(false);
    if (holding.current) named.current = true;
    else forget();
  };
  const release = () => {
    holding.current = false;
    cancel();
    if (named.current) setLongPressed(false);
  };
  const press = (event: PointerEvent<HTMLElement>) => {
    forget();
    if (event.pointerType !== "touch") return;
    holding.current = true;
    cancel();
    timer.current = window.setTimeout(() => {
      named.current = true;
      setLongPressed(true);
      place();
    }, longPressMs);
  };
  // A click that ends a long press named the control without pressing it.
  const clickThrough = () => {
    if (!named.current) return true;
    named.current = false;
    setLongPressed(false);
    return false;
  };
  return {
    tip,
    shown: longPressed,
    handlers: {
      onPointerEnter: place,
      onFocus: place,
      onBlur: leave,
      onKeyDown: forget,
      onPointerDown: press,
      onPointerUp: release,
      onPointerLeave: release,
      onPointerCancel: release,
      onContextMenu: (event: MouseEvent<HTMLElement>) => event.preventDefault(),
    },
    clickThrough,
  };
}
