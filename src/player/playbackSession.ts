import type { Action, CannotPlay, DeviceStatement, PlayRequest, Playback, PlaybackReport } from "../contract/models.ts";
import type { CatalogResult } from "../data/catalog.ts";
import type { ReportResult } from "../data/playbacks.ts";
import type { PlayerSource, PlayerStart } from "./engine.ts";
import { filmTime, knowsFilmStart } from "./filmClock.ts";

// One title played from the server: Play, reports while it plays and while paused, Play again after any end,
// and its end when the viewer leaves. One report is in flight at a time, and each says where the player is as it goes.
// The media link is secret: it goes only into the source the player plays.

export interface PlaybackServer {
  start(request: PlayRequest): Promise<CatalogResult<Playback>>;
  report(playbackId: string, report: PlaybackReport, keepalive?: boolean): Promise<ReportResult>;
  end(playbackId: string, keepalive?: boolean): Promise<void>;
  statement(cannotPlay: readonly CannotPlay[]): Promise<DeviceStatement>;
  // Whether the link still answers with its file or playlist, asked without any credential.
  linkAnswers(link: string, kind: PlayerSource["kind"]): Promise<boolean>;
}

export type SessionState =
  | { status: "starting" }
  | { status: "playing"; source: PlayerSource }
  | { status: "refused"; reason: string; action: Action }
  | { status: "failed" }
  // An answer whose delivery this release does not know: the general message, never a claim about the device.
  | { status: "unknown-answer" };

export interface PlaybackTarget {
  titleId: string;
  versionId?: string;
  // Seconds into the film where this person was when Who's watching? came back: it waits there, paused.
  resumeAt?: number;
}

export type SessionVideo = Pick<HTMLVideoElement, "currentTime" | "paused" | "readyState" | "addEventListener" | "removeEventListener">;

export interface Session {
  open(): void;
  // pageLeaving: the page itself is going, so nothing after this call may run.
  close(pageLeaving?: boolean): void;
  attach(video: SessionVideo | null): () => void;
  retry(paused: boolean): void;
  videoFailed(code: number | undefined): Promise<void>;
  // The page hidden or shown again.
  visibilityChanged(hidden: boolean): void;
}

// The Play answer sets the cadence in every state, kept inside the server's silence and short of the 45 s gate.
const shortestEveryMs = 1_000;
const longestEveryMs = 40_000;
const tickMs = 1_000;
// Play again silently at most this many times before a playback is steady, then say why it ended.
const quickRestartLimit = 2;
// A playback is steady once the server takes a report this long after it started.
const steadyMs = 30_000;
// Leaving waits this long for a report's answer before it ends the playback anyway.
const leaveWaitMs = 5_000;
const haveMetadata = 1;
const haveCurrentData = 2;
const decodeError = 3;
const sourceNotSupported = 4;

export function reportEvery(playback: Pick<Playback, "reportEveryMs" | "endsAfterSilenceMs">): number {
  const wanted = Math.min(playback.reportEveryMs, longestEveryMs, Math.floor(playback.endsAfterSilenceMs / 3));
  return Math.max(shortestEveryMs, wanted);
}

// The link is a path on the address the app reached. One that resolves anywhere else, or outside the stream's
// folders, is never given to the player.
export function mediaLink(link: string, origin: string): string | undefined {
  let url: URL;
  try {
    url = new URL(link, origin);
  } catch {
    return undefined;
  }
  if (url.origin !== origin || !url.pathname.startsWith("/api/stream/")) return undefined;
  return url.href;
}

// The player counts from the film's start, so the version's own clock is the file's start plus the player's time.
function startOf(playback: Playback, paused: boolean): PlayerStart {
  return { at: Math.max(0, (playback.startMs - playback.fileStartMs) / 1000), paused };
}

// How this player takes each delivery it states; any other is one it can't take.
const deliveries: Readonly<Record<string, PlayerSource["kind"]>> = { file: "file", hls: "stream" };

function kindOf(delivery: string): PlayerSource["kind"] | undefined {
  return Object.hasOwn(deliveries, delivery) ? deliveries[delivery] : undefined;
}

// A stream counts from streamStartMs on the version's own clock; one that doesn't say starts with the file.
function streamStartOf(playback: Playback): number {
  return ((playback.streamStartMs ?? playback.fileStartMs) - playback.fileStartMs) / 1000;
}

function sourceOf(playback: Playback, kind: PlayerSource["kind"], link: string, start: PlayerStart): PlayerSource {
  const source = { link, kind, asItIs: playback.how.as === "as-it-is", how: playback.how, subtitles: [], start, lengthMs: playback.lengthMs };
  if (kind === "file") return source;
  return { ...source, streamStart: streamStartOf(playback) };
}

type Refused = Extract<ReportResult, { kind: "refused" }>;

// Whether a report's answer stops the film. A report the server couldn't read changes nothing the viewer sees,
// and one it may take later is sent again when due.
function interrupts(result: ReportResult): result is Refused {
  return result.kind === "refused" && result.action !== "retry" && result.reason !== "invalid-request";
}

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

export function createSession(
  target: PlaybackTarget,
  server: PlaybackServer,
  onState: (state: SessionState) => void,
  // Versions this browser failed on although it said it plays them; shared by every session.
  cannotPlay: CannotPlay[],
  origin: string,
): Session {
  let generation = 0;
  let current: Playback | undefined;
  let currentLink = "";
  let currentKind: PlayerSource["kind"] = "file";
  let versionId = target.versionId;
  let video: SessionVideo | null = null;
  let positionMs: number | undefined;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let lastReportAt = 0;
  let inFlight: Promise<ReportResult> | undefined;
  // A pause, play or seek came while a report was in flight: one more goes as soon as it answers.
  let again = false;
  // Played with no picture in yet, as a browser that loads nothing until play() is: it says paused until the
  // picture moves.
  let awaitingPicture = false;
  let playing = false;
  let startedAt = 0;
  let quickRestarts = 0;
  // After a refusal saying what the app holds is out of date, Try again lets the server choose the version.
  let outOfDate = false;

  const set = (state: SessionState) => {
    playing = state.status === "playing";
    outOfDate = state.status === "refused" && state.action === "reload";
    onState(state);
  };

  function position(): number | undefined {
    // Until the browser says where its time starts, the place is the last one known.
    if (current && video && video.readyState >= haveMetadata && knowsFilmStart(video)) {
      positionMs = Math.round(current.fileStartMs + filmTime(video) * 1000);
    }
    return positionMs;
  }

  function reportBody(paused: boolean): PlaybackReport {
    return { positionMs: Math.max(0, position() ?? 0), paused };
  }

  function stopTicker() {
    clearInterval(ticker);
    ticker = undefined;
    again = false;
  }

  function stopReports() {
    stopTicker();
    current = undefined;
  }

  function refused(refusal: Refused) {
    if (refusal.action === "play-again" && quickRestarts < quickRestartLimit) {
      quickRestarts += 1;
      return restart(video?.paused ?? false);
    }
    stopReports();
    set({ status: "refused", reason: refusal.reason, action: refusal.action });
  }

  async function send(playback: Playback, paused: boolean): Promise<ReportResult> {
    // The next report is due from the one that actually went out, including one sent early by a seek.
    lastReportAt = Date.now();
    const sending = server.report(playback.id, reportBody(paused));
    inFlight = sending;
    try {
      return await sending;
    } finally {
      inFlight = undefined;
    }
  }

  function answered(result: ReportResult) {
    if (interrupts(result)) return refused(result);
    if (result.kind === "live" && Date.now() - startedAt >= steadyMs) quickRestarts = 0;
  }

  function pausedNow(): boolean {
    return (video?.paused ?? true) || awaitingPicture;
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
    const result = await server.report(playback.id, reportBody(pausedNow()), true);
    if (playback === current) answered(result);
  }

  // Checked every second against the state the player is in now, so no missed event stretches a gap.
  function tick() {
    if (!current || inFlight) return;
    if (Date.now() - lastReportAt < reportEvery(current)) return;
    void reportNow();
  }

  function startReports() {
    clearInterval(ticker);
    lastReportAt = Date.now();
    ticker = setInterval(tick, tickMs);
  }

  async function begin(fromMs: number | undefined, paused: boolean) {
    generation += 1;
    const asked = generation;
    const device = await server.statement(cannotPlay);
    if (asked !== generation) return;
    const answer = await server.start({
      titleId: target.titleId,
      device,
      ...(versionId === undefined ? {} : { versionId }),
      ...(fromMs === undefined ? {} : { startMs: fromMs }),
    });
    if (asked !== generation) {
      if (answer.kind === "ok") void server.end(answer.value.id);
      return;
    }
    if (answer.kind === "refused") return set({ status: "refused", reason: answer.reason, action: answer.action });
    if (answer.kind === "failed") return set({ status: "failed" });
    const playback = answer.value;
    const kind = kindOf(playback.delivery);
    // A delivery this player never stated, from a newer server: an answer this release does not know, whatever its
    // link, so it says so rather than blaming the device. Checked before the link, which such an answer may also break.
    if (!kind) {
      void server.end(playback.id);
      return set({ status: "unknown-answer" });
    }
    const link = mediaLink(playback.link, origin);
    if (!link) {
      void server.end(playback.id);
      return set({ status: "failed" });
    }
    current = playback;
    startedAt = Date.now();
    currentLink = link;
    currentKind = kind;
    versionId = playback.versionId;
    positionMs = playback.startMs;
    const resuming = fromMs === undefined && target.resumeAt !== undefined;
    const start = resuming ? { at: target.resumeAt ?? 0, paused: true } : startOf(playback, paused);
    set({ status: "playing", source: sourceOf(playback, kind, link, start) });
    startReports();
  }

  // After any end, Play again from where the viewer was, saying nothing unless Play is refused.
  function restart(paused: boolean) {
    const from = position();
    const old = current;
    stopReports();
    if (old) void server.end(old.id);
    if (!playing) set({ status: "starting" });
    void begin(from, paused);
  }

  async function videoFailed(code: number | undefined) {
    const playback = current;
    if (!playback) return;
    stopTicker();
    await inFlight;
    if (playback !== current) return;
    const result = await send(playback, true);
    if (playback !== current) return;
    if (interrupts(result)) return refused(result);
    const decoder = code === decodeError || code === sourceNotSupported;
    // A version already named failed again, so the server sent it anyway: asking again could only repeat it.
    const named = cannotPlay.some((entry) => entry.versionId === playback.versionId && entry.trackId === null);
    // The playback lives and its file or stream still answers, so this browser can't play what it said it plays.
    if (result.kind === "live" && decoder && !named && (await server.linkAnswers(currentLink, currentKind))) {
      if (playback !== current) return;
      cannotPlay.push({ versionId: playback.versionId, trackId: null });
      return restart(false);
    }
    if (playback !== current) return;
    stopReports();
    void server.end(playback.id);
    set({ status: "failed" });
  }

  // A pause, play or seek reports at once: the contract asks for reports at least this often, so an extra one is allowed.
  function onChange() {
    void reportNow();
  }

  // Leaving the player: the last report goes before the end, so the server keeps the place it says. A report that
  // doesn't answer in time still lets the playback end.
  async function leave(playback: Playback, last: PlaybackReport, pending: Promise<ReportResult> | undefined) {
    if (pending && !(await settlesWithin(pending, leaveWaitMs))) return server.end(playback.id, true);
    await settlesWithin(server.report(playback.id, last, true), leaveWaitMs);
    await server.end(playback.id, true);
  }

  return {
    open: () => void begin(undefined, false),
    // Where the viewer was is read now, while the player is still there.
    close: (pageLeaving = false) => {
      generation += 1;
      const playback = current;
      const last = reportBody(true);
      const pending = inFlight;
      stopReports();
      if (!playback) return;
      if (!pageLeaving) return void leave(playback, last, pending);
      // Nothing can wait for an answer as the page goes: the last report and then the end are sent at once, both to
      // outlive it. A report in flight doesn't hold the last place back, as the server still counts a late report.
      void server.report(playback.id, last, true);
      void server.end(playback.id, true);
    },
    attach: (element) => {
      video = element;
      if (!element) return () => undefined;
      awaitingPicture = false;
      let playedFrom = element.currentTime;
      const onPlay = () => {
        awaitingPicture = element.readyState < haveCurrentData;
        playedFrom = element.currentTime;
        onChange();
      };
      const onMoving = () => {
        if (!awaitingPicture) return;
        awaitingPicture = false;
        onChange();
      };
      const onTime = () => {
        if (element.currentTime !== playedFrom) onMoving();
      };
      const events: [string, () => void][] = [
        ["pause", onChange], ["play", onPlay], ["seeked", onChange], ["playing", onMoving], ["timeupdate", onTime],
      ];
      events.forEach(([name, then]) => element.addEventListener(name, then));
      return () => events.forEach(([name, then]) => element.removeEventListener(name, then));
    },
    // The viewer asked: start afresh, from the server's own choice of version if what the app held was out of date.
    retry: (paused) => {
      quickRestarts = 0;
      if (outOfDate) versionId = undefined;
      restart(paused);
    },
    videoFailed,
    // While the page is hidden, the browser may run its timers only about once a minute (Chrome does so for a page
    // hidden over 5 minutes: https://developer.chrome.com/blog/timer-throttling-in-chrome-88), short of the cadence Play
    // asks for, which a hidden page therefore can't keep. A report goes as the page hides and another as it comes back.
    // If the server ended the playback for the silence between, that one is refused, and the film plays again from
    // the same place without a word.
    visibilityChanged: (hidden) => void (hidden ? reportHidden() : reportNow()),
  };
}
