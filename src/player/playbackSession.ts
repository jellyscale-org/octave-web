import type { Action, CannotPlay, DeviceStatement, PlayRequest, Playback, PlaybackReport } from "../contract/models.ts";
import type { SessionAudio } from "./audioChoices.ts";
import type { CatalogResult } from "../data/catalog.ts";
import type { ReportResult, PlayPicks } from "../data/playbacks.ts";
import { forServer } from "./deviceStatement.ts";
import type { PlayerSource, PlayerStart, SubtitleName } from "./engine.ts";
import { filmTime, knowsFilmStart } from "./filmClock.ts";
import { readAnswer, reportEvery, sourceOf, startOf } from "./playbackAnswer.ts";
import type { Stop } from "./watchdog.ts";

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
  // Which exact tracks the server takes on Play.
  picks(): Promise<PlayPicks>;
  // A subtitle's WebVTT at a link inside the media link, asked without any credential; none if it doesn't load.
  subtitleText(mediaLink: string, link: string, signal: AbortSignal): Promise<string | undefined>;
}

// The Subtitles column's own state: whether the server takes a pick, the one the playing Play carries, the one on its
// way in a new Play, and the one last picked, when the server didn't play it.
export interface SessionSubtitles {
  readonly picks: boolean;
  readonly pickedId?: string;
  readonly pendingId?: string;
  readonly refusedId?: string;
}

// How a subtitle pick ended: playing in a new Play; not played, so the film plays on as it was with subtitles off; or
// overtaken by another choice.
export type SubtitleOutcome = "playing" | "off" | "overtaken";

export type SessionState =
  | { status: "starting" }
  | { status: "playing"; source: PlayerSource; audio: SessionAudio; subtitles: SessionSubtitles }
  | { status: "refused"; reason: string; action: Action; versionId?: string }
  // A Play that failed, or a film that couldn't go on; stop says which bound the player gave up at, where it did.
  | { status: "failed"; stop?: Stop }
  // An answer whose delivery this release does not know: the general message, never a claim about the device.
  | { status: "unknown-answer" };

export interface PlaybackTarget {
  titleId: string;
  versionId?: string;
  // Seconds into the film where this person was when Who's watching? came back: it waits there, paused.
  resumeAt?: number;
  // The tracks the title page's pills chose, or the subtitle chosen in the player since, kept only with the player entry.
  audioTrackId?: string;
  subtitleTrackId?: string;
  // The title's subtitle tracks under their own names, for the selected one's WebVTT link.
  subtitles?: readonly SubtitleName[];
}

export type SessionVideo = Pick<HTMLVideoElement, "currentTime" | "paused" | "readyState" | "addEventListener" | "removeEventListener">;

export interface Session {
  open(): void;
  // pageLeaving: the page itself is going, so nothing after this call may run.
  close(pageLeaving?: boolean): void;
  attach(video: SessionVideo | null): () => void;
  retry(paused: boolean): void;
  videoFailed(code: number | undefined, stop?: Stop): Promise<void>;
  // The viewer picked this audio track, for this visit to the player only.
  chooseAudio(trackId: string): void;
  // The viewer picked one of the title's subtitles, which plays in a new Play.
  chooseSubtitles(trackId: string): Promise<SubtitleOutcome>;
  // The viewer turned subtitles off, or chose one the stream carries: the player switches at once, with no Play, and
  // no later Play carries a subtitle pick.
  clearSubtitlePick(): void;
  // The page hidden or shown again.
  visibilityChanged(hidden: boolean): void;
}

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

type Refused = Extract<ReportResult, { kind: "refused" }>;

// The one refusal of a pick that keeps the film playing: the server can't send that track now.
function unavailable(answer: CatalogResult<Playback>): boolean {
  return answer.kind === "refused" && answer.reason === "track-unavailable";
}

// Whether the answer is a Play this player can play.
function playable(answer: CatalogResult<Playback>, origin: string): boolean {
  return answer.kind === "ok" && !("status" in readAnswer(answer.value, origin));
}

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
  let closed = false;
  const leaving = new AbortController();
  // A play a pick asked for and answered, still loading its WebVTT as the player closes.
  const applyingPlays = new Set<string>();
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
  // The viewer's audio pick: sent with every Play of this visit, restarts included, and never stored. The title page's
  // picks start it.
  let pick: string | undefined = target.audioTrackId;
  let subtitlePick: string | undefined = target.subtitleTrackId;
  let refusedPick: string | undefined;
  let refusedSubtitlePick: string | undefined;
  // The subtitle pick a new Play is on its way with, while that Play is still the latest thing asked.
  let pendingSubtitle: { id: string; asked: number } | undefined;
  // Asked of identity once a visit; the first Play waits for it only when it carries a pick or a stream's own lists.
  let askedPicks: Promise<PlayPicks> | undefined;
  let takes: PlayPicks = { audio: false, subtitles: false, streamLists: false };
  let shown: { source: PlayerSource; audio: SessionAudio; pickedId?: string } | undefined;
  // The playback whose film failed: from then on only the failure's own report decides what follows.
  let failing: Playback | undefined;

  const set = (state: SessionState) => {
    playing = state.status === "playing";
    outOfDate = state.status === "refused" && state.action === "reload";
    // The version this play asked for, or the Play answer named: machines-too-slow needs it to know what it tried.
    const refused = state.status === "refused" && state.reason === "machines-too-slow" && versionId !== undefined
      ? { ...state, versionId }
      : state;
    onState(refused);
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
    if (failing === current) return;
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

  function askPicks(): Promise<PlayPicks> {
    askedPicks ??= server.picks().then((answer) => {
      if (!closed) {
        takes = answer;
        showPlaying();
      }
      return answer;
    });
    return askedPicks;
  }

  function ask(device: DeviceStatement, fromMs: number | undefined, audioTrackId: string | undefined, subtitleTrackId: string | undefined) {
    return server.start({
      titleId: target.titleId,
      device,
      ...(versionId === undefined ? {} : { versionId }),
      ...(fromMs === undefined ? {} : { startMs: fromMs }),
      ...(audioTrackId === undefined ? {} : { audioTrackId }),
      ...(subtitleTrackId === undefined ? {} : { subtitleTrackId }),
    });
  }

  function subtitlesNow(): SessionSubtitles {
    const pendingId = pendingSubtitle?.asked === generation ? pendingSubtitle.id : undefined;
    return { picks: takes.subtitles, pickedId: shown?.pickedId, pendingId, refusedId: refusedSubtitlePick };
  }

  function showPlaying() {
    if (closed) return;
    if (shown && playing) {
      const audio = { ...shown.audio, picks: takes.audio, refusedId: refusedPick };
      set({ status: "playing", source: shown.source, audio, subtitles: subtitlesNow() });
    }
  }

  function play(playback: Playback, source: PlayerSource, device: DeviceStatement) {
    current = playback;
    startedAt = Date.now();
    currentLink = source.link;
    currentKind = source.kind;
    versionId = playback.versionId;
    positionMs = playback.startMs;
    const plays = device.audio ?? [];
    const audio = { versionId: playback.versionId, tracks: playback.audio, how: playback.how, plays, picks: takes.audio };
    shown = { source, audio, pickedId: playback.selectedSubtitleTrackId };
    set({ status: "playing", source: shown.source, audio: { ...audio, refusedId: refusedPick }, subtitles: subtitlesNow() });
    startReports();
  }

  async function begin(fromMs: number | undefined, paused: boolean) {
    generation += 1;
    const asked = generation;
    const mayPick = askPicks();
    const statement = await server.statement(cannotPlay);
    if (asked !== generation) return;
    // A pick is kept only where the server takes one, and so are a stream's own lists, so a Play that carries either
    // waits for identity's answer.
    const waits = pick !== undefined || subtitlePick !== undefined || statement.hls !== undefined;
    const takesPicks = waits ? await mayPick : undefined;
    if (asked !== generation) return;
    const device = forServer(statement, takesPicks?.streamLists === true);
    const audioTrackId = takesPicks?.audio ? pick : undefined;
    const subtitleTrackId = takesPicks?.subtitles ? subtitlePick : undefined;
    const answer = await ask(device, fromMs, audioTrackId, subtitleTrackId);
    if (asked !== generation) {
      if (answer.kind === "ok") void server.end(answer.value.id);
      return;
    }
    // A pick the server refuses as unavailable on a restart: the film plays again with the server's own choice, and the
    // picked row says so. Any other failure keeps the pick, for Try again.
    if (unavailable(answer) && (audioTrackId !== undefined || subtitleTrackId !== undefined)) {
      if (audioTrackId !== undefined) refusedPick = audioTrackId;
      if (subtitleTrackId !== undefined) refusedSubtitlePick = subtitleTrackId;
      pick = undefined;
      subtitlePick = undefined;
      return begin(fromMs, paused);
    }
    if (answer.kind === "refused") return set({ status: "refused", reason: answer.reason, action: answer.action });
    if (answer.kind === "failed") return set({ status: "failed" });
    const playback = answer.value;
    const read = readAnswer(playback, origin);
    if ("status" in read) {
      void server.end(playback.id);
      return set(read);
    }
    const resuming = fromMs === undefined && target.resumeAt !== undefined;
    const start = resuming ? { at: target.resumeAt ?? 0, paused: true } : startOf(playback, paused);
    play(playback, sourceOf(playback, read.kind, read.link, start, origin, target.subtitles), device);
  }

  // A subtitle pick the server doesn't play, for any reason: the film plays on as it was, with subtitles off, and the
  // picked row says so. Choosing it again asks again.
  function subtitleNotPlayed(trackId: string): SubtitleOutcome {
    pendingSubtitle = undefined;
    subtitlePick = undefined;
    refusedSubtitlePick = trackId;
    showPlaying();
    return "off";
  }

  // The picked subtitle's WebVTT, loaded while the film before it plays on, so its picture and subtitle stay until the
  // new one's cues are in. One that doesn't load goes as not loaded, and its row says so.
  async function withPickedText(source: PlayerSource, signal: AbortSignal): Promise<PlayerSource> {
    const subtitles = await Promise.all(source.subtitles.map(async (subtitle) => {
      if (!subtitle.selected) return subtitle;
      return { ...subtitle, fetched: { text: await server.subtitleText(source.link, subtitle.link, signal) } };
    }));
    return { ...source, subtitles };
  }

  // Where the film is now, for a Play the server answered a while ago: the new one takes over at the same place.
  function startNow(playback: Playback): PlayerStart {
    const paused = video?.paused ?? false;
    const at = position();
    return startOf(at === undefined ? playback : { ...playback, startMs: at }, paused);
  }

  // A pick plays from where the film is, in a playback of its own: the one playing goes on until the server answers
  // and the new one's subtitle is in, and plays on if the server refuses, the picked row saying so. Each pick goes with
  // the other kind's pick in force.
  async function repick(kind: "audio" | "subtitles", trackId: string): Promise<SubtitleOutcome> {
    const playback = current;
    if (!playback) return "overtaken";
    generation += 1;
    const asked = generation;
    const overtaken = () => asked !== generation || playback !== current;
    if (kind === "subtitles") {
      pendingSubtitle = { id: trackId, asked };
      refusedSubtitlePick = undefined;
      showPlaying();
    }
    const [statement, takesPick] = await Promise.all([server.statement(cannotPlay), askPicks()]);
    if (closed) return "overtaken";
    if (asked !== generation) return "overtaken";
    if (!takesPick[kind]) {
      pendingSubtitle = undefined;
      showPlaying();
      return "overtaken";
    }
    const device = forServer(statement, takesPick.streamLists);
    const audioTrackId = kind === "audio" ? trackId : pick;
    const subtitleTrackId = kind === "subtitles" ? trackId : subtitlePick;
    const answer = await ask(device, position(), takesPick.audio ? audioTrackId : undefined, takesPick.subtitles ? subtitleTrackId : undefined);
    if (overtaken()) {
      if (answer.kind === "ok") void server.end(answer.value.id);
      return "overtaken";
    }
    if (kind === "subtitles" && !playable(answer, origin)) {
      if (answer.kind === "ok") void server.end(answer.value.id);
      return subtitleNotPlayed(trackId);
    }
    if (unavailable(answer)) {
      refusedPick = trackId;
      showPlaying();
      return "overtaken";
    }
    // Any other failure of an audio pick ends the film as a failed Play does, keeping the pick for Try again.
    if (answer.kind !== "ok") {
      pick = audioTrackId;
      return endFor(playback, answer.kind === "refused" ? answer : { status: "failed" });
    }
    const read = readAnswer(answer.value, origin);
    if ("status" in read) {
      void server.end(answer.value.id);
      pick = audioTrackId;
      return endFor(playback, read);
    }
    const applying = answer.value.id;
    applyingPlays.add(applying);
    const source = await withPickedText(sourceOf(answer.value, read.kind, read.link, startOf(answer.value, false), origin, target.subtitles), leaving.signal);
    applyingPlays.delete(applying);
    if (closed) return "overtaken";
    if (overtaken()) {
      void server.end(applying);
      return "overtaken";
    }
    const start = startNow(answer.value);
    pendingSubtitle = undefined;
    pick = audioTrackId;
    subtitlePick = subtitleTrackId;
    refusedPick = undefined;
    refusedSubtitlePick = undefined;
    stopReports();
    void server.end(playback.id);
    play(answer.value, { ...source, start }, device);
    return "playing";
  }

  // The film the pick was asked from ends, and the player says why.
  function endFor(playback: Playback, state: Refused | { status: "failed" | "unknown-answer" }): SubtitleOutcome {
    stopReports();
    void server.end(playback.id);
    refusedPick = undefined;
    set("kind" in state ? { status: "refused", reason: state.reason, action: state.action } : state);
    return "overtaken";
  }

  // After any end, Play again from where the viewer was, saying nothing unless Play is refused.
  function restart(paused: boolean) {
    const from = position();
    const old = current;
    stopReports();
    if (old) void server.end(old.id);
    if (!playing) set({ status: "starting" });
    // No track is known to play until the new answer says which.
    if (shown) shown = { ...shown, audio: { ...shown.audio, tracks: [] } };
    showPlaying();
    void begin(from, paused);
  }

  async function videoFailed(code: number | undefined, stop?: Stop) {
    const playback = current;
    if (!playback) return;
    failing = playback;
    stopTicker();
    await inFlight;
    if (playback !== current) return;
    const result = await send(playback, true);
    if (playback !== current) return;
    // A film the player gave up on stays stopped where it is, even where the server asks to play it again.
    const gaveUp = stop !== undefined && result.kind === "refused" && result.action === "play-again";
    if (interrupts(result) && !gaveUp) return refused(result);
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
    set({ status: "failed", stop });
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
      if (closed) return;
      closed = true;
      leaving.abort();
      generation += 1;
      for (const id of applyingPlays) void server.end(id, pageLeaving);
      applyingPlays.clear();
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
      // Tracks belong to a version, so a pick goes with it.
      if (outOfDate) {
        versionId = undefined;
        pick = undefined;
        subtitlePick = undefined;
      }
      restart(paused);
    },
    videoFailed,
    chooseAudio: (trackId) => void repick("audio", trackId),
    chooseSubtitles: (trackId) => repick("subtitles", trackId),
    clearSubtitlePick: () => {
      // A subtitle pick still on its way is dropped, and its playback ended if the server answers it.
      if (pendingSubtitle?.asked === generation) generation += 1;
      subtitlePick = undefined;
      refusedSubtitlePick = undefined;
      showPlaying();
    },
    // While the page is hidden, the browser may run its timers only about once a minute (Chrome does so for a page
    // hidden over 5 minutes: https://developer.chrome.com/blog/timer-throttling-in-chrome-88), short of the cadence Play
    // asks for, which a hidden page therefore can't keep. A report goes as the page hides and another as it comes back.
    // If the server ended the playback for the silence between, that one is refused, and the film plays again from
    // the same place without a word.
    visibilityChanged: (hidden) => void (hidden ? reportHidden() : reportNow()),
  };
}
