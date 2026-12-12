import { useEffect, useState } from "react";

// duration.patience: placeholders wait this long, so a quick answer never flashes them.
const patience = 500;

// False until the wait is over, then true while still waiting; each new wait starts the time again.
export function usePatience(waiting = true): boolean {
  const [over, setOver] = useState(false);

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => setOver(true), patience);
    return () => {
      window.clearTimeout(timer);
      setOver(false);
    };
  }, [waiting]);

  return waiting && over;
}
