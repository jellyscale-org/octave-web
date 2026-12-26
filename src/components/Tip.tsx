import { useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from "react";
import { keepInside } from "../player/keepInside.ts";

const longPressMs = 450;

// A control's name in a tooltip, shown for the pointer, the keyboard and a long touch press. The box its page draws is
// named by the class it gives the tip.
export function Tip({ label, tip, className }: { label: string; tip: RefObject<HTMLSpanElement | null>; className: string }) {
  return <span className={className} aria-hidden="true" ref={tip}>{label}</span>;
}

// The tooltip moves inside the window as it shows, so one at the window's edge is never cut. On touch there is no hover,
// so a long press shows the name instead, and the release that ends it does not also press the control. A control that
// names itself only at times says when: any other press, and the browser's own menu, stay as they are without a tip.
export function useTip(applies?: (control: Element) => boolean) {
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const named = useRef(false);
  // The touch down on the control: its own release still ends the long press, whatever else happens meanwhile, a second
  // finger included.
  const holding = useRef<number | undefined>(undefined);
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
    if (holding.current === undefined) named.current = false;
  };
  // Focus leaving hides the name and stops one from coming. A touch still held is spent: its release presses nothing,
  // however short the hold was.
  const leave = () => {
    cancel();
    setLongPressed(false);
    if (holding.current !== undefined) named.current = true;
    else forget();
  };
  const release = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerId !== holding.current) return;
    holding.current = undefined;
    cancel();
    if (named.current) setLongPressed(false);
  };
  const press = (event: PointerEvent<HTMLElement>) => {
    forget();
    if (event.pointerType !== "touch" || !event.isPrimary) return;
    const control = event.currentTarget;
    if (applies && !applies(control)) return;
    holding.current = event.pointerId;
    cancel();
    timer.current = window.setTimeout(() => {
      if (applies && !applies(control)) {
        // The rest of the press is the browser's own.
        holding.current = undefined;
        return;
      }
      named.current = true;
      setLongPressed(true);
    }, longPressMs);
  };
  // Placed before the name is first drawn, and again as it grows with the text size.
  useLayoutEffect(() => {
    if (!longPressed || !tip.current) return;
    keepInside(tip.current);
    const observer = new ResizeObserver(() => keepInside(tip.current));
    observer.observe(tip.current);
    return () => observer.disconnect();
  }, [longPressed]);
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
      onContextMenu: (event: MouseEvent<HTMLElement>) => {
        // Back can appear under a finger that is already down, so on a control that always has a tip any touch counts.
        const byTouch = !applies && (event.nativeEvent as globalThis.PointerEvent).pointerType === "touch";
        if (byTouch || holding.current !== undefined || named.current) event.preventDefault();
      },
    },
    clickThrough,
  };
}

// A link whose name a long touch press shows: the release goes nowhere, and any other click works as on any link. A key's
// click (detail 0) is never the held touch's own, so it always goes.
export function useLinkTip(onPress?: (event: MouseEvent) => void, applies?: (control: Element) => boolean) {
  const { tip, shown, handlers, clickThrough } = useTip(applies);
  const onClick = (event: MouseEvent) => {
    if (event.detail !== 0 && !clickThrough()) {
      event.preventDefault();
      return;
    }
    onPress?.(event);
  };
  return { tip, shown, press: { ...handlers, onClick, "data-tip": shown || undefined } };
}
