// A strength of the title's ground that is set as paint only: raised at once, lowered with an ease, and, when a change
// of size asks for less, only once the size has held still for `duration.dwell`.
export interface Strength {
  set(target: number, afterResize: boolean): void;
  stop(): void;
}

// A CSS time in milliseconds, in either unit: a minified build writes 250ms as .25s.
export function milliseconds(time: string, fallback: number): number {
  const amount = Number.parseFloat(time);
  if (Number.isNaN(amount)) return fallback;
  return time.trim().endsWith("ms") ? amount : amount * 1000;
}

export function dwellMilliseconds(): number {
  return milliseconds(getComputedStyle(document.documentElement).getPropertyValue("--sys-motion-duration-dwell"), 250);
}

export function strength(start: number, apply: (value: number, eased: boolean) => void): Strength {
  let current = start;
  let waiting: number | undefined;
  const settle = (target: number) => {
    current = target;
    apply(target, true);
  };
  return {
    set(target, afterResize) {
      window.clearTimeout(waiting);
      if (target === current) return;
      if (target > current) {
        current = target;
        apply(target, false);
        return;
      }
      if (!afterResize) {
        settle(target);
        return;
      }
      waiting = window.setTimeout(() => settle(target), dwellMilliseconds());
    },
    stop() {
      window.clearTimeout(waiting);
    },
  };
}
