import { words } from "../words.ts";

function parts(totalSeconds: number) {
  const whole = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  return { hours: Math.floor(whole / 3600), minutes: Math.floor((whole % 3600) / 60), seconds: whole % 60 };
}

// 4:05, or 1:02:15 past an hour.
export function clock(totalSeconds: number): string {
  const { hours, minutes, seconds } = parts(totalSeconds);
  const tail = String(seconds).padStart(2, "0");
  if (hours === 0) return `${minutes}:${tail}`;
  return `${hours}:${String(minutes).padStart(2, "0")}:${tail}`;
}

const spokenFormat = new Intl.DurationFormat(undefined, { style: "long" });

export function spoken(totalSeconds: number): string {
  return spokenFormat.format(parts(totalSeconds));
}

// "12 minutes, 45 seconds of 51 minutes", the timeline's value for a screen reader.
export function spokenPlace(time: number, duration: number): string {
  return words["player.timeOf"]({ elapsed: spoken(time), total: spoken(duration) });
}
