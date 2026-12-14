import { useId, type Ref, type RefObject } from "react";
import { Link } from "react-router";
import { Tip, useTip } from "../components/Tip.tsx";
import { useGoBack } from "../components/goBack.ts";

function Face({ icon, label, tip }: { icon: string; label: string; tip: RefObject<HTMLSpanElement | null> }) {
  return (
    <>
      <span className={`player-icon__glyph player-icon__glyph--${icon}`} aria-hidden="true" />
      <Tip className="player-tip" label={label} tip={tip} />
    </>
  );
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

export function IconLink({ icon, label, to }: { icon: string; label: string; to: string }) {
  const { tip, shown, handlers } = useTip();
  const goBack = useGoBack(to);
  return (
    <Link className="player-icon player-icon--back" to={to} aria-label={label} data-tip={shown || undefined} onClick={goBack} {...handlers}>
      <Face icon={icon} label={label} tip={tip} />
    </Link>
  );
}
