import type { Playback, PlaybackDelivery } from "../contract/answers.ts";
import type { PlaybackReport } from "../contract/models.ts";
import type { ReportResult } from "../data/playbacks.ts";
import { filmTime, isFilmComing, knowsFilmStart } from "./filmClock.ts";
import { interrupts, reportEvery, type Refused } from "./playbackAnswer.ts";
import type { PlaybackServer, SessionVideo } from "./playbackSessionTypes.ts";

// The session's reports: one in flight at a time, each saying where the player is as it goes, and the cadence the
// Play answer asks for.

const tickMs = 1_000;
// A playback is steady once the server takes a report this long after it started.
const steadyMs = 30_000;
// Leaving waits this long for a report's answer before it ends the playback anyway.
const leaveWaitMs = 5_000;
const haveMetadata = 1;

// Whether the promise settles within the time; it is never canceled.
function settlesWithin(promise: Promise<unknown>, limitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), limitMs);
    const settled = () => {
      clearTimeout(timer);
      resolve(true);
    };
    void promise.then(settled, settled);
  });
}

export interface ReportingOptions {
  readonly server: Pick<PlaybackServer, "report" | "end" | "delivery">;
  readonly video: () => SessionVideo | null;
  readonly awaitingPicture: () => boolean;
  readonly refused: (refusal: Refused) => void;
  // Called when a report the server keeps shows the playback has become steady.
  readonly steady: () => void;
  // Told whether each report the server kept forecasts a stop, so a notice can come and go with the answers.
  readonly endsSoon: (soon: boolean) => void;
  // Told what the playback delivers, once a report says that has changed.
  readonly delivered: (playback: Playback, delivery: PlaybackDelivery) => void;
  // Whether the current playback already ended for a replacement Play: a late answer for it then says nothing.
  readonly ended: () => boolean;
}

export interface Reporting {
  readonly current: Playback | undefined;
  readonly pending: Promise<ReportResult> | undefined;
  start(playback: Playback): void;
  stop(): void;
  stopTimer(): void;
  body(paused: boolean): PlaybackReport;
  // Every report from here on names this as the sound playing from a stream of its own, or names none.
  sounding(rendition: string | undefined): void;
  position(): number | undefined;
  placeOn(playback: Playback): number | undefined;
  markFailing(playback: Playback): void;
  send(playback: Playback, paused: boolean): Promise<ReportResult>;
  reportNow(): Promise<void>;
  reportHidden(): Promise<void>;
  leave(playback: Playback, last: PlaybackReport, pending: Promise<ReportResult> | undefined): Promise<void>;
}

export function createReporting(options: ReportingOptions): Reporting {
  let current: Playback | undefined;
  let positionMs: number | undefined;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let lastReportAt = 0;
  let inFlight: Promise<ReportResult> | undefined;
  // A pause, play or seek came while a report was in flight: one more goes as soon as it answers.
  let again = false;
  let startedAt = 0;
  // The playback whose film failed: from then on only the failure's own report decides what follows.
  let failing: Playback | undefined;
  // The last change to what plays that has been read, and the playback a read is in flight for.
  let revision = 0;
  let rendition: string | undefined;
  let reading: Playback | undefined;

  // Where the film is on a playback's clock, which may be one that has stopped reporting.
  function placeOn(playback: Playback): number | undefined {
    const video = options.video();
    // Until the browser says where its time starts, the place is the one the film is on its way to, or the last known.
    const known = video !== null && (isFilmComing(video) || (video.readyState >= haveMetadata && knowsFilmStart(video)));
    return known ? Math.round(playback.fileStartMs + filmTime(video) * 1000) : undefined;
  }

  function position(): number | undefined {
    if (current) positionMs = placeOn(current) ?? positionMs;
    return positionMs;
  }

  function body(paused: boolean): PlaybackReport {
    return { positionMs: Math.max(0, position() ?? 0), paused, ...(rendition === undefined ? {} : { hlsRenditionId: rendition }) };
  }

  function stopTimer() {
    clearInterval(ticker);
    ticker = undefined;
    again = false;
  }

  function stop() {
    stopTimer();
    current = undefined;
  }

  async function send(playback: Playback, paused: boolean): Promise<ReportResult> {
    // The next report is due from the one that actually went out, including one sent early by a seek.
    lastReportAt = Date.now();
    const sending = options.server.report(playback.id, body(paused));
    inFlight = sending;
    try {
      return await sending;
    } finally {
      inFlight = undefined;
    }
  }

  // A read that fails is made again once the next report says the same.
  async function readDelivery(playback: Playback) {
    reading = playback;
    const delivery = await options.server.delivery(playback.id);
    // A read for a playback since replaced says nothing about the one now waited for.
    if (reading === playback) reading = undefined;
    if (!delivery || playback !== current || options.ended()) return;
    revision = delivery.revision;
    options.delivered(playback, delivery);
  }

  function answered(result: ReportResult) {
    if (options.ended()) return;
    if (failing === current) return;
    if (interrupts(result)) return options.refused(result);
    if (result.kind !== "live") return;
    options.endsSoon(result.endsSoon);
    if (current && reading !== current && (result.revision ?? 0) > revision) void readDelivery(current);
    if (Date.now() - startedAt >= steadyMs) options.steady();
  }

  function pausedNow(): boolean {
    return (options.video()?.paused ?? true) || options.awaitingPicture();
  }

  async function reportNow() {
    const playback = current;
    if (!playback || ticker === undefined) return;
    if (inFlight) {
      again = true;
      return;
    }
    const result = await send(playback, pausedNow());
    if (playback === current) answered(result);
    if (!again) return;
    again = false;
    void reportNow();
  }

  // As the page hides, a report goes at once, sent to outlive the page, which may not come back: even beside one still
  // in flight, so it never waits for that one's answer. Its answer counts as any report's does.
  async function reportHidden() {
    const playback = current;
    if (!playback || ticker === undefined) return;
    lastReportAt = Date.now();
    const result = await options.server.report(playback.id, body(pausedNow()), true);
    if (playback === current) answered(result);
  }

  // Checked every second against the state the player is in now, so no missed event stretches a gap.
  function tick() {
    if (!current || inFlight) return;
    if (Date.now() - lastReportAt < reportEvery(current)) return;
    void reportNow();
  }

  function start(playback: Playback) {
    current = playback;
    startedAt = Date.now();
    revision = 0;
    rendition = undefined;
    positionMs = playback.startMs;
    clearInterval(ticker);
    lastReportAt = Date.now();
    ticker = setInterval(tick, tickMs);
  }

  // Leaving the player: the last report goes before the end, so the server keeps the place it says. A report that
  // doesn't answer in time still lets the playback end.
  async function leave(playback: Playback, last: PlaybackReport, pending: Promise<ReportResult> | undefined) {
    if (pending && !(await settlesWithin(pending, leaveWaitMs))) return options.server.end(playback.id, true);
    await settlesWithin(options.server.report(playback.id, last, true), leaveWaitMs);
    await options.server.end(playback.id, true);
  }

  return {
    get current() {
      return current;
    },
    get pending() {
      return inFlight;
    },
    start,
    stop,
    stopTimer,
    body,
    sounding: (playing) => {
      rendition = playing;
    },
    position,
    placeOn,
    markFailing: (playback) => {
      failing = playback;
    },
    send,
    reportNow,
    reportHidden,
    leave,
  };
}
