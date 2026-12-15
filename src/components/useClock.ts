import { useEffect, useState } from "react";

const minute = 60_000;

// The device's locale and its 12- or 24-hour setting.
const clockFormat = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });

export function clockTime(date: Date): string {
  return clockFormat.format(date);
}

export function endsAt(now: number, minutesLeft: number): string {
  return clockTime(new Date(now + minutesLeft * minute));
}

// The time now, read again at each new minute, so "ends at" moves on while the page stays open.
export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let timer = 0;
    const next = () => {
      setNow(Date.now());
      timer = window.setTimeout(next, minute - (Date.now() % minute));
    };
    timer = window.setTimeout(next, minute - (Date.now() % minute));
    return () => window.clearTimeout(timer);
  }, []);

  return now;
}
