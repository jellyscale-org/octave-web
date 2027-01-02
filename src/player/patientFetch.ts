import { decodeRefusal } from "../contract/answers.ts";
import { patienceMs } from "../data/patience.ts";
import { isInScope, type MediaScope } from "./linkGuard.ts";
import { fetchMedia } from "./mediaFetch.ts";

// Asking the server for a subtitle it may still be reading. It says so while it is, at once for pictures and after
// holding the request for text, so the wait spans requests and is this player's: it asks again when the server says
// to, until its patience ends.

const ownPauseMs = 2_000;
// A timer asked to wait longer than this fires at once.
const longestPauseMs = 2 ** 31 - 1;

export interface WaitLimits {
  // How long no answer, or a failure that may pass, is borne.
  readonly quietMs: number;
  // How long a server still reading is borne with nothing new from it.
  readonly readingMs: number;
  readonly loadingAfterMs: number;
  readonly slowAfterMs: number;
}

export const usualLimits: WaitLimits = { quietMs: 10_000, readingMs: 60_000, loadingAfterMs: patienceMs, slowAfterMs: 10_000 };

// How long a subtitle has been on its way, where that is long enough to say.
export type Lateness = "loading" | "slow";

// Why no subtitle will come: the server can't deliver this track, it was still reading for too long, or anything else.
export class SubtitlesFailed extends Error {
  readonly why: "unavailable" | "stalled" | "failed";
  constructor(why: SubtitlesFailed["why"]) {
    super(why);
    this.why = why;
  }
}

export interface Patience {
  // Aborted once the answer is no longer wanted.
  readonly signal: AbortSignal;
  // How long no answer, or a failure that may pass, is borne.
  readonly quietMs: number;
  // Told each time the server says it is still reading; answers with the time to give up.
  stillReading(pauseMs: number): number | Promise<number>;
  // Told that the page slept, which is no part of the wait.
  woke?(): void;
}

function mayAnswerLater(status: number): boolean {
  return status === 429 || status >= 500;
}

function pauseBefore(response: Response | undefined): number {
  const seconds = Number(response?.headers.get("Retry-After"));
  return seconds > 0 ? Math.min(seconds * 1000, longestPauseMs) : ownPauseMs;
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal.addEventListener("abort", stop, { once: true });
  });
}

async function refused(response: Response): Promise<SubtitlesFailed> {
  const reason = await response.json().then((body) => decodeRefusal(body).reason, () => undefined);
  return new SubtitlesFailed(reason === "track-unavailable" ? "unavailable" : "failed");
}

function unlessTooLarge(error: unknown): undefined {
  if (error instanceof SubtitlesFailed) throw error;
  return undefined;
}

// shortcut: a body with no stated length is read whole before its size is checked; stream it if a server ever sends one.
async function bodyUpTo(response: Response, limit: number): Promise<ArrayBuffer> {
  if (Number(response.headers.get("Content-Length")) > limit) {
    void response.body?.cancel().catch(() => undefined);
    throw new SubtitlesFailed("failed");
  }
  const body = await response.arrayBuffer();
  if (body.byteLength > limit) throw new SubtitlesFailed("failed");
  return body;
}

// Watches for the page being put to sleep: a beat that comes far late means it was not running.
function watchForSleep(beatMs: number) {
  // A shorter gap is a busy page, not a sleeping one.
  const lateMs = Math.max(3 * beatMs, 500);
  let last = Date.now();
  let slept = false;
  const beat = () => {
    const now = Date.now();
    slept ||= now - last > lateMs;
    last = now;
  };
  const timer = setInterval(beat, beatMs);
  return {
    // Whether it slept since this was last asked.
    slept() {
      beat();
      const was = slept;
      slept = false;
      return was;
    },
    stop: () => clearInterval(timer),
  };
}

type SleepWatch = ReturnType<typeof watchForSleep>;

// Asks until there is an answer or patience ends. Time the page slept is not the server's: a try or a pause it slept
// through starts the wait for an answer again.
async function askAwake(scope: MediaScope, address: string, limit: number, patience: Patience, page: SleepWatch): Promise<ArrayBuffer> {
  const { signal, quietMs } = patience;
  let failingSince: number | undefined;
  // Timers slowed, as in a tab long hidden, look like sleep at every beat, so a wait starts again only once.
  // shortcut: a second sleep in the same wait counts against it; tell the two apart if viewers meet that.
  let startedAgain = false;
  const slept = () => {
    if (!page.slept() || startedAgain) return false;
    startedAgain = true;
    failingSince = undefined;
    patience.woke?.();
    return true;
  };
  for (;;) {
    signal.throwIfAborted();
    slept();
    let asked = Date.now();
    // Never so short that a timer run late leaves no time to answer.
    const left = failingSince === undefined ? quietMs : Math.max(failingSince + quietMs - asked, quietMs / 5);
    const response = await fetchMedia(scope, address, AbortSignal.any([signal, AbortSignal.timeout(left)])).catch(() => undefined);
    if (response && !response.ok && !mayAnswerLater(response.status)) throw await refused(response);
    // A body cut off is no answer either.
    const body = response?.ok ? await bodyUpTo(response, limit).catch(unlessTooLarge) : undefined;
    if (body) return body;
    void response?.body?.cancel().catch(() => undefined);
    if (slept()) {
      // A server that said when to ask again is still waited for that long, its wait counted from now.
      if (!response?.headers.has("Retry-After")) continue;
      asked = Date.now();
    }
    const pauseMs = pauseBefore(response);
    const reading = response?.status === 503 && response.headers.has("Retry-After");
    failingSince = reading ? undefined : (failingSince ?? asked);
    const giveUpAt = failingSince === undefined ? await patience.stillReading(pauseMs) : failingSince + quietMs;
    if (Date.now() + pauseMs >= giveUpAt) {
      await pause(Math.max(giveUpAt - Date.now(), 0), signal);
      throw new SubtitlesFailed(reading ? "stalled" : "failed");
    }
    await pause(pauseMs, signal);
  }
}

// The body at an address inside the link, up to a size, once the server has it.
export async function ask(scope: MediaScope, address: string, limit: number, patience: Patience): Promise<ArrayBuffer> {
  if (!isInScope(scope, address)) throw new SubtitlesFailed("failed");
  const page = watchForSleep(patience.quietMs / 10);
  try {
    return await askAwake(scope, address, limit, patience, page);
  } finally {
    page.stop();
  }
}
