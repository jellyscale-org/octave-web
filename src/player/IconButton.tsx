import { useId, useRef, useState, type MouseEvent, type PointerEvent, type Ref, type RefObject } from "react";
import { Link } from "react-router";
import { keepInside } from "./keepInside.ts";
import { useGoBack } from "../components/goBack.ts";

function Face({ icon, label, tip }: { icon: string; label: string; tip: RefObject<HTMLSpanElement | null> }) {
  return (
    <>
      <span className={`player-icon__glyph player-icon__glyph--${icon}`} aria-hidden="true" />
      <span className="player-tip" aria-hidden="true" ref={tip}>{label}</span>
    </>
  );
}

const longPressMs = 450;

// The tooltip moves inside the window as it shows, so one at the window's edge is never cut. On touch there is
// no hover, so a long press shows the name instead, and the release that ends it does not also press the button.
function useTip() {
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const named = useRef(false);
  // A touch is down on the button: its own release still ends the long press, whatever else happens meanwhile.
  const holding = useRef(false);
  const [longPressed, setLongPressed] = useState(false);
  const place = () => keepInside(tip.current);
  const cancel = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  };
  // The release hides the name but leaves the flag set: the click that follows the release is the long press's
  // own, and only it may consume the flag. With no touch down, the next press, a key or a blur clears a flag no
  // click ever consumed, so a long press the browser canceled never swallows a key press.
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
  // A click that ends a long press named the button without pressing it.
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

// A quiet icon alone, named, with its name in a tooltip for the pointer, the keyboard and a long touch press.
// One that opens a menu opens it with Down too, as with Enter and Space. A tooltip may say more than the name, such
// as its key, and a description says what the key does.
export function IconButton({ icon, label, tipLabel, description, onPress, pressed, expanded, popup, className, ref }: {
  icon: string;
  label: string;
  tipLabel?: string;
  description?: string;
  onPress: () => void;
  pressed?: boolean;
  expanded?: boolean;
  popup?: boolean;
  className?: string;
  ref?: Ref<HTMLButtonElement>;
}) {
  const { tip, shown, handlers, clickThrough } = useTip();
  const describedBy = useId();
  const classes = ["player-icon", className ?? ""].filter(Boolean).join(" ");
  return (
    <button
      ref={ref}
      className={classes}
      type="button"
      aria-label={label}
      aria-describedby={description === undefined ? undefined : describedBy}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-haspopup={popup ? "dialog" : undefined}
      data-tip={shown || undefined}
      onClick={(event) => {
        // A key's click (detail 0) is never the held touch's own, so it always presses and leaves the touch's flag.
        if (event.detail === 0 || clickThrough()) onPress();
      }}
      {...handlers}
      onKeyDown={(event) => {
        handlers.onKeyDown();
        if (!popup || expanded || event.key !== "ArrowDown") return;
        event.preventDefault();
        onPress();
      }}
    >
      <Face icon={icon} label={tipLabel ?? label} tip={tip} />
      {description !== undefined && <span id={describedBy} hidden>{description}</span>}
    </button>
  );
}

export function IconLink({ icon, label, caption, to }: { icon: string; label: string; caption?: string; to: string }) {
  const { tip, shown, handlers } = useTip();
  const goBack = useGoBack(to);
  return (
    <Link className="player-icon player-icon--back" to={to} aria-label={label} data-tip={shown || undefined} onClick={goBack} {...handlers}>
      <Face icon={icon} label={caption ?? label} tip={tip} />
    </Link>
  );
}
