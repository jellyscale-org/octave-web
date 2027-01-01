import type { Place } from "../data/display.ts";
import { dotted, durationWord, timeLeft } from "../data/display.ts";
import { spoken } from "../player/time.ts";
import { words } from "../words.ts";
import { endsAt } from "./useClock.ts";

// The second line as shown ("1 h 12 min left, ends at 22:52") and as heard, its time left in words
// ("1 hour, 12 minutes left, ends at 22:52").
export interface PlayDetail {
  shown: string;
  heard: string;
  // The shown line's parts, where it has more than one: it breaks only between them, and a dot joins two on one row.
  parts?: readonly string[];
}

// With a place, its time left and when it ends; without one, when it would end, where the length is known.
export function playDetail(now: number, place: Place | undefined, minutes: number | undefined): PlayDetail | undefined {
  if (place) {
    const time = endsAt(now, place.leftMinutes);
    const shown = words["format.endsAt"]({ length: timeLeft(place), time });
    // At or past the end nothing is left to say in words, so it is heard as shown.
    const inWords = spoken(place.leftMinutes * 60);
    if (!inWords) return { shown, heard: shown };
    return { shown, heard: words["format.endsAt"]({ length: words["a11y.timeLeft"]({ time: inWords }), time }) };
  }
  if (!minutes) return undefined;
  const ends = words["player.endsAt"]({ time: endsAt(now, minutes) });
  return { shown: ends, heard: ends };
}

// A start from the beginning where the running time is not already on the page: the running time and when it would end.
export function startDetail(now: number, minutes: number | undefined): PlayDetail | undefined {
  if (!minutes) return undefined;
  const time = endsAt(now, minutes);
  const shown = words["format.endsAt"]({ length: durationWord(minutes), time });
  const inWords = spoken(minutes * 60);
  if (!inWords) return { shown, heard: shown };
  return { shown, heard: words["format.endsAt"]({ length: inWords, time }) };
}

// A line of facts, heard as it is shown.
export function factDetail(facts: readonly (string | undefined)[]): PlayDetail | undefined {
  const parts = facts.filter((fact): fact is string => Boolean(fact));
  if (parts.length === 0) return undefined;
  const line = dotted(parts);
  return { shown: line, heard: line, parts };
}

// The second line led by the version Play takes, named while the first listed can't play.
export function versionFirst(version: string | undefined, detail: PlayDetail | undefined): PlayDetail | undefined {
  if (!version) return detail;
  if (!detail) return { shown: version, heard: version };
  return { shown: dotted([version, detail.shown]), heard: dotted([version, detail.heard]), parts: [version, ...(detail.parts ?? [detail.shown])] };
}

// Resume's second line: where the episode sits, then the time left and when it ends ("Season 2, episode 4 · 38 min
// left, ends at 10:20 PM"). Without a known length only where it sits; a film without one has no second line.
export function resumeDetail(now: number, where: string | undefined, place: Place | undefined): PlayDetail | undefined {
  const timed = place ? playDetail(now, place, undefined) : undefined;
  if (!timed) return where ? { shown: where, heard: where } : undefined;
  if (!where) return timed;
  return { shown: dotted([where, timed.shown]), heard: dotted([where, timed.heard]), parts: [where, timed.shown] };
}

// The second line with the picture's mark as its last part.
export function markLast(detail: PlayDetail | undefined, mark: string | undefined): PlayDetail | undefined {
  if (!mark) return detail;
  if (!detail) return { shown: mark, heard: mark };
  return { shown: dotted([detail.shown, mark]), heard: dotted([detail.heard, mark]), parts: [...(detail.parts ?? [detail.shown]), mark] };
}
