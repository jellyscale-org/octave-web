import type { SubtitleLink } from "./engine.ts";
import type { MediaScope } from "./linkGuard.ts";
import { ask, SubtitlesFailed, usualLimits, type Lateness } from "./patientFetch.ts";

const largestTextBytes = 8 * 1024 * 1024;

export interface TextListener {
  text(text: string): void;
  // unavailable where the server said it can't deliver the track.
  failed(unavailable: boolean): void;
  // late() has a new answer.
  late(): void;
}

export interface TextSubtitle {
  // Starts the wait, unless one is on.
  ask(): void;
  // Ends the wait: an answer that comes after changes nothing.
  drop(): void;
  late(): Lateness | undefined;
}

// One subtitle of text at its own link, waited for while the server is still reading it.
export function openTextSubtitle(scope: MediaScope, subtitle: SubtitleLink, heard: TextListener, limits = usualLimits): TextSubtitle {
  let wait: AbortController | undefined;
  let late: Lateness | undefined;
  // What a pick waited before its Play took over counts, once.
  let waitedMs = subtitle.waitedMs ?? 0;

  async function read(signal: AbortSignal): Promise<string | undefined> {
    if (subtitle.fetched) return subtitle.fetched.text;
    let began = Date.now() - waitedMs;
    waitedMs = 0;
    const sayAfter = (ms: number, how: Lateness) =>
      setTimeout(() => {
        if (signal.aborted) return;
        late = how;
        heard.late();
      }, Math.max(0, began + ms - Date.now()));
    const timers = [sayAfter(limits.loadingAfterMs, "loading"), sayAfter(limits.slowAfterMs, "slow")];
    try {
      const body = await ask(scope, subtitle.link, largestTextBytes, {
        signal,
        quietMs: limits.quietMs,
        stillReading: () => began + limits.readingMs,
        woke: () => (began = Date.now()),
      });
      return new TextDecoder().decode(body);
    } finally {
      timers.forEach(clearTimeout);
    }
  }

  function drop() {
    wait?.abort();
    wait = undefined;
    late = undefined;
  }

  return {
    ask: () => {
      if (wait) return;
      const mine = (wait = new AbortController());
      const answered = (tell: () => void) => {
        if (mine.signal.aborted) return;
        wait = undefined;
        late = undefined;
        tell();
      };
      read(mine.signal).then(
        (text) => answered(() => (text === undefined ? heard.failed(false) : heard.text(text))),
        (error: unknown) => answered(() => heard.failed(error instanceof SubtitlesFailed && error.why === "unavailable")),
      );
    },
    drop,
    late: () => late,
  };
}
