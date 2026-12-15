import { useCallback, useEffect, useState } from "react";

const hideAfterMs = 5000;

// The band starts hidden, as the film opens, shows on any movement and hides 5 s later, never while something holds
// it (paused, a menu open, the pointer or keyboard focus on it).
export function useBand(held: boolean) {
  const [shown, setShown] = useState(false);
  const [movedAt, setMovedAt] = useState(0);

  useEffect(() => {
    if (held || !shown) return;
    const timer = window.setTimeout(() => setShown(false), hideAfterMs);
    return () => window.clearTimeout(timer);
  }, [held, shown, movedAt]);

  const show = useCallback(() => {
    setShown(true);
    setMovedAt(performance.now());
  }, []);
  const hide = useCallback(() => setShown(false), []);

  return { shown: shown || held, show, hide };
}
