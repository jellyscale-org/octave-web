import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { Playback, PlaybackDelivery } from "../contract/answers.ts";
import type { CannotPlay, DeviceStatement, PlayRequest, PlaybackReport, SubtitleWishes, Track, TrackPicks, Version } from "../contract/models.ts";
import type { CatalogResult } from "../data/catalog.ts";
import type { Languages } from "../data/languagePreferences.ts";
import type { ReportResult } from "../data/playbacks.ts";
import { answerWait } from "../signIn/client.ts";
import { forgetFilmStart, noteFilmStart, noteStreamStart, seekFilm } from "./filmClock.ts";
import { mediaLink } from "./playbackAnswer.ts";
import { createSession, type PlaybackServer, type Session, type SessionState } from "./playbackSession.ts";
import type { PictureLimit } from "../data/pictureLimit.ts";

const origin = "https://films.example";

function playback(id: string, startMs: number, fileStartMs = 0): Playback {
  return {
    id, titleId: "film", versionId: "version", chosen: null, delivery: "file",
    link: `/api/stream/v1/playbacks/${id.padEnd(43, "x")}/film.mp4`, mimeType: "video/mp4",
    lengthMs: 5_712_000, fileStartMs, startMs,
    how: { as: "as-it-is", picture: { sent: "as-it-is", codec: "h264", width: 1920, height: 1080, hdr: "sdr", shown: "sdr" }, sound: { sent: "as-it-is" }, why: [] },
    audio: [], subtitles: [], reportEveryMs: 10_000, endsAfterSilenceMs: 120_000,
  };
}

class FakeVideo extends EventTarget {
  currentTime = 0;
  paused = false;
  readyState = 4;

  constructor() {
    super();
    noteFilmStart(this);
  }
}

interface FakeOptions {
  // The answer to each report, by its count from 0.
  reportAnswer?: (count: number) => ReportResult;
  // What the read of what a playback delivers answers, and when.
  delivery?: () => Promise<PlaybackDelivery>;
  // Whether the server answers when asked about a playback; it does unless a test says otherwise.
  answers?: () => Promise<boolean>;
  linkAnswers?: boolean;
  // Holds Play's answer until the test lets it go.
  holdPlay?: Promise<void>;
  // Holds a report's answer, by its count from 0, until the test lets it go.
  holdReport?: (count: number) => Promise<void> | undefined;
  fileStartMs?: number;
  // Play's answer as the server would change it, such as a converted stream.
  answer?: (playback: Playback, request: PlayRequest) => Playback;
  // Whether the server refuses an exact track now.
  refusePick?: () => boolean;
  // The types the browser's Media Source Extensions take; all of them by default.
  typePlays?: (type: string) => boolean;
  // The languages the profile keeps.
  languages?: Languages;
  // What the browser says it plays, before cannotPlay.
  statement?: DeviceStatement;
  // A picked subtitle's WebVTT, by its link and close signal; by default it loads at once.
  subtitleText?: (link: string, signal: AbortSignal) => Promise<string | undefined>;
  // Play's answer to a subtitle pick, in place of playing it.
  subtitleAnswer?: () => CatalogResult<Playback> | undefined;
  // A refusal for a Play, by its count from 0.
  startRefusal?: (count: number) => CatalogResult<Playback> | undefined;
  // A refusal for a Play by what it asks for.
  refuseRequest?: (request: PlayRequest) => CatalogResult<Playback> | undefined;
  // Live playbacks past this many on the account refuse a Play as the server does at its limit.
  accountLimit?: number;
  // Whether the languages' answer, by its count from 0, fails to come.
  failLanguages?: (count: number) => boolean;
  // The tracks of this title that the profile keeps, which a Play naming none of their kind goes by.
  kept?: Partial<TrackPicks>;
  // Whether a kept track can't be sent now.
  keptUnsent?: (trackId: string) => boolean;
  // What the title page last saved, and what the server answers a save in the player with.
  savedBefore?: TrackPicks;
  saveAnswer?: (picks: TrackPicks) => TrackPicks | undefined;
  // What an end waits for before its playback stops counting live, as a real end request lands late.
  holdEnd?: () => Promise<void> | undefined;
  // Whether an end, by its count from 0, never lands at all.
  rejectEnd?: (count: number) => boolean;
  // The viewer's Picture limit.
  limit?: () => PictureLimit | null;
}

const nothingKept: TrackPicks = { audioTrackId: null, subtitleTrackId: null, subtitlesOff: false };

// The answer with the kept choice applied to what the request left alone, as the server does it.
function withKept(answer: Playback, request: PlayRequest, kept: TrackPicks, unsent: (trackId: string) => boolean = () => false): Playback {
  const sound = request.audioTrackId === undefined ? kept.audioTrackId : null;
  const left = request.subtitleTrackId === undefined && request.subtitlesOff !== true;
  const subtitle = left ? kept.subtitleTrackId : null;
  const soundSent = sound !== null && !unsent(sound);
  const subtitleSent = subtitle !== null && !unsent(subtitle);
  const beside = { trackId: subtitle ?? "", delivery: "webvtt", fileOrder: null, reason: null, link: `/api/stream/v1/playbacks/${answer.id.padEnd(43, "x")}/subtitles/selected.vtt` };
  const keptChoice = {
    ...(soundSent ? { audio: "used" } : {}),
    ...(sound !== null && !soundSent ? { audio: "not-delivered", audioTrackId: sound } : {}),
    ...(subtitleSent || (left && kept.subtitlesOff) ? { subtitles: "used" } : {}),
    ...(subtitle !== null && !subtitleSent ? { subtitles: "not-delivered", subtitleTrackId: subtitle } : {}),
  };
  return {
    ...answer,
    ...(soundSent ? { selectedAudioTrackId: sound } : {}),
    ...(subtitleSent ? { selectedSubtitleTrackId: subtitle, subtitles: [beside] } : {}),
    ...(Object.keys(keptChoice).length === 0 ? {} : { keptChoice }),
  };
}

function fakeServer(options: FakeOptions = {}) {
  const started: PlayRequest[] = [];
  const reports: { id: string; at: number; report: PlaybackReport; keepalive: boolean }[] = [];
  const ended: { id: string; keepalive: boolean }[] = [];
  // Every call in the order the server took it, and the most reports it ever held at once.
  const calls: string[] = [];
  const most = { inFlight: 0 };
  // The kind of link each check of whether it still answers asked about.
  const asked: string[] = [];
  let inFlight = 0;
  const live = new Set<string>();
  const readAsked = { languages: 0 };
  let kept: TrackPicks = { ...nothingKept, ...options.kept };
  // Every choice kept since.
  const keeps: [string, string, string | null][] = [];
  const server: PlaybackServer = {
    start: async (request) => {
      started.push(request);
      await options.holdPlay;
      const refused = options.startRefusal?.(started.length - 1) ?? options.refuseRequest?.(request);
      if (refused) return refused;
      if (request.audioTrackId !== undefined && options.refusePick?.()) return { kind: "refused", reason: "track-unavailable", action: "retry" };
      if (request.subtitleTrackId !== undefined && options.refusePick?.()) return { kind: "refused", reason: "track-unavailable", action: "retry" };
      const instead = request.subtitleTrackId === undefined ? undefined : options.subtitleAnswer?.();
      if (instead) return instead;
      // The account limit is judged on a Play that would otherwise play, as the server judges it.
      if (options.accountLimit !== undefined && live.size >= options.accountLimit) return { kind: "refused", reason: "account-stream-limit", action: "retry" };
      const id = `p${started.length}`;
      live.add(id);
      const plain = playback(id, request.startMs ?? 0, options.fileStartMs);
      const picked = { trackId: request.subtitleTrackId ?? "", delivery: "webvtt", fileOrder: null, reason: null, link: `/api/stream/v1/playbacks/${id.padEnd(43, "x")}/subtitles/selected.vtt` };
      const named = request.subtitleTrackId === undefined ? plain : { ...plain, selectedSubtitleTrackId: request.subtitleTrackId, subtitles: [picked] };
      const answer = withKept(named, request, kept, options.keptUnsent);
      return { kind: "ok", value: options.answer?.(answer, request) ?? answer };
    },
    report: async (id, report, keepalive = false) => {
      const count = reports.length;
      reports.push({ id, at: Date.now(), report, keepalive });
      calls.push("report");
      inFlight += 1;
      most.inFlight = Math.max(most.inFlight, inFlight);
      await options.holdReport?.(count);
      inFlight -= 1;
      return options.reportAnswer?.(count) ?? { kind: "live", endsSoon: false };
    },
    delivery: async () => options.delivery?.(),
    answers: async () => options.answers?.() ?? true,
    end: async (id, keepalive = false) => {
      const count = ended.length;
      ended.push({ id, keepalive });
      calls.push("end");
      await options.holdEnd?.();
      if (options.rejectEnd?.(count)) throw new Error("the end never landed");
      live.delete(id);
    },
    statement: async (cannotPlay) => ({ ...(options.statement ?? { delivery: ["file"], audio: [], video: [] }), cannotPlay: [...cannotPlay] }),
    typePlays: (type) => options.typePlays?.(type) ?? true,
    languages: async () => {
      readAsked.languages += 1;
      return options.failLanguages?.(readAsked.languages - 1) ? undefined : options.languages;
    },
    savedPicks: async () => options.savedBefore,
    keepPick: async (titleId, kind, chosen) => {
      const trackId = chosen === null || chosen === "off" ? null : chosen.id;
      keeps.push([titleId, kind, chosen === "off" ? "off" : trackId]);
      const change = kind === "audio" ? { audioTrackId: trackId } : { subtitleTrackId: trackId, subtitlesOff: chosen === "off" };
      const next = { ...kept, ...change };
      const answer = options.saveAnswer === undefined ? next : options.saveAnswer(next);
      if (answer !== undefined) kept = answer;
      return answer;
    },
    linkAnswers: async (_link, kind) => {
      asked.push(kind);
      return options.linkAnswers ?? true;
    },
    subtitleText: (_mediaLink, link, signal) => options.subtitleText?.(link, signal) ?? Promise.resolve("WEBVTT"),
    savedLimit: () => options.limit?.() ?? null,
  };
  // The server stops counting a playback live for its silence, as it does after the silence window.
  const silence = (id: string) => live.delete(id);
  return { server, started, reports, ended, calls, most, asked, silence, readAsked, keeps };
}

const playAgain: ReportResult = { kind: "refused", reason: "playback-ended", action: "play-again" };

// Lets the session's awaited answers arrive.
async function settle() {
  for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
}

async function passSeconds(count: number) {
  for (let second = 0; second < count; second += 1) {
    mock.timers.tick(1_000);
    await settle();
  }
}

test("a playback reports as often as Play asks while playing and paused", async () => {
  const cases = [
    { reportEveryMs: 4_000, endsAfterSilenceMs: 120_000, everyMs: 4_000 },
    { reportEveryMs: 20_000, endsAfterSilenceMs: 120_000, everyMs: 20_000 },
    // Long answers still leave headroom under the gate, and a short silence window wins over Play's interval.
    { reportEveryMs: 300_000, endsAfterSilenceMs: 300_000, everyMs: 40_000 },
    { reportEveryMs: 20_000, endsAfterSilenceMs: 30_000, everyMs: 10_000 },
  ];
  for (const { reportEveryMs, endsAfterSilenceMs, everyMs } of cases) {
    mock.timers.enable({ apis: ["setInterval", "Date"] });
    try {
      const { server, reports } = fakeServer({
        answer: (answer) => ({ ...answer, reportEveryMs, endsAfterSilenceMs }),
      });
      const video = new FakeVideo();
      const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
      session.attach(video);
      session.open();
      await settle();

      const seconds = everyMs / 1_000;
      await passSeconds(seconds * 3);
      assert.deepEqual(reports.map((sent) => sent.at), [everyMs, everyMs * 2, everyMs * 3]);

      video.paused = true;
      await passSeconds(seconds * 3);
      assert.deepEqual(reports.slice(3).map((sent) => sent.at), [everyMs * 4, everyMs * 5, everyMs * 6]);
      assert.ok(reports.slice(3).every((sent) => sent.report.paused === true));
      session.close();
    } finally {
      mock.timers.reset();
    }
  }
});

test("a page hidden or shown again reports at once, paused included, and the report as it hides outlives the page", withTimers(async () => {
  const { server, reports } = fakeServer({ answer: (answer) => ({ ...answer, reportEveryMs: 30_000 }) });
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.paused = true;
  await passSeconds(2);

  session.visibilityChanged(true);
  await settle();
  assert.deepEqual(reports.map(({ at, report, keepalive }) => ({ at, paused: report.paused, keepalive })), [{ at: 2_000, paused: true, keepalive: true }]);

  await passSeconds(5);
  session.visibilityChanged(false);
  await settle();
  assert.deepEqual(reports.slice(1).map(({ at, keepalive }) => ({ at, keepalive })), [{ at: 7_000, keepalive: false }]);
  // The cadence counts from the report that went out on return.
  await passSeconds(30);
  assert.deepEqual(reports.slice(2).map(({ at }) => at), [37_000]);
  session.close();
}));

test("a page hidden while a report is in flight reports at once beside it, to outlive the page", withTimers(async () => {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { server, reports, most } = fakeServer({
    answer: (answer) => ({ ...answer, reportEveryMs: 30_000 }),
    holdReport: (count) => (count === 0 ? held : undefined),
  });
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.paused = true;
  video.dispatchEvent(new Event("pause"));
  await settle();
  assert.equal(reports.length, 1);

  session.visibilityChanged(true);
  await settle();
  assert.deepEqual(reports.map(({ report, keepalive }) => ({ paused: report.paused, keepalive })), [
    { paused: true, keepalive: false },
    { paused: true, keepalive: true },
  ]);
  assert.equal(most.inFlight, 2);
  release();
  await settle();
  session.close();
}));

test("a page shown again after the server ended its playback for the silence plays it again from the same place, saying nothing", withTimers(async () => {
  // The server ends the playback while the page is hidden: every report after the one as it hid is refused.
  const { server, started, reports } = fakeServer({
    answer: (answer) => ({ ...answer, reportEveryMs: 30_000 }),
    reportAnswer: (count) => (count === 0 ? { kind: "live", endsSoon: false } : playAgain),
  });
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 5;
  video.paused = true;

  session.visibilityChanged(true);
  await settle();
  session.visibilityChanged(false);
  await settle();

  assert.equal(reports.length, 2);
  assert.equal(started.length, 2);
  assert.equal(started[1]?.startMs, 5_000);
  assert.ok(states.every((state) => state.status === "starting" || state.status === "playing"));
  assert.equal(states.at(-1)?.status, "playing");
  session.close();
}));

test("Start over asks for the film's start until it has played, then from where the viewer is", async () => {
  mock.timers.enable({ apis: ["setInterval", "Date"] });
  try {
    const { server, started } = fakeServer({ startRefusal: (count) => (count === 0 ? { kind: "failed" } : undefined) });
    const video = new FakeVideo();
    const session = createSession({ titleId: "film", fromStart: true }, server, () => undefined, [], origin);
    session.attach(video);
    session.open();
    await settle();

    session.retry(false);
    await settle();
    video.currentTime = 12;
    session.limitChanged();
    await settle();

    assert.deepEqual(started.map((request) => request.startMs), [0, 0, 12_000]);
    session.close();
  } finally {
    mock.timers.reset();
  }
});

test("a seek just after a report keeps the next gap inside the cadence and one tick", async () => {
  mock.timers.enable({ apis: ["setInterval", "Date"] });
  try {
    const { server, reports } = fakeServer({
      answer: (answer) => ({ ...answer, reportEveryMs: 300_000, endsAfterSilenceMs: 300_000 }),
    });
    const video = new FakeVideo();
    const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
    session.attach(video);
    session.open();
    await settle();

    mock.timers.tick(500);
    video.dispatchEvent(new Event("seeked"));
    await settle();
    assert.deepEqual(reports.map((sent) => sent.at), [500]);

    await passSeconds(41);
    const firstAt = reports[0]?.at ?? 0;
    const secondAt = reports[1]?.at ?? 0;
    assert.equal(secondAt, 40_500);
    assert.ok(secondAt - firstAt <= 40_000 + 1_000);
    session.close();
  } finally {
    mock.timers.reset();
  }
});

test("after the server ends a playback it plays again from where the viewer was, with the same version", async () => {
  mock.timers.enable({ apis: ["setInterval", "Date"] });
  try {
    const { server, started } = fakeServer({ reportAnswer: (count) => (count === 0 ? playAgain : { kind: "live", endsSoon: false }) });
    const states: SessionState[] = [];
    const video = new FakeVideo();
    const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
    session.attach(video);
    session.open();
    await settle();
    video.currentTime = 42.5;
    await passSeconds(10);

    assert.equal(started.length, 2);
    assert.equal(started[0]?.startMs, undefined);
    assert.equal(started[1]?.startMs, 42_500);
    assert.equal(started[1]?.versionId, "version");
    // Nothing is said: the viewer sees only the film carry on from the new link, with no track marked in between.
    assert.deepEqual(states.map((state) => state.status), ["playing", "playing", "playing"]);
    assert.deepEqual(playingAudioAt(states, 1)?.tracks, []);
    session.close();
  } finally {
    mock.timers.reset();
  }
});

const forecast: ReportResult = { kind: "live", endsSoon: true };
const noForecast: ReportResult = { kind: "live", endsSoon: false };
const conversionStopped: ReportResult = { kind: "refused", reason: "conversion-stopped", action: "play-again" };

function endsSoonOf(states: SessionState[]) {
  const last = states.at(-1);
  return last?.status === "playing" ? last.endsSoon : undefined;
}

test("a forecast that the conversion may stop shows while the film plays, clears with the next report without it, and shows again", withTimers(async () => {
  const answers = [forecast, noForecast, forecast, forecast];
  const { server, started, reports } = fakeServer({
    answer: (answer) => ({ ...answer, reportEveryMs: 10_000 }),
    reportAnswer: (count) => answers[count] ?? noForecast,
  });
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  assert.equal(endsSoonOf(states), false);

  await passSeconds(10);
  assert.equal(reports.length, 1);
  assert.equal(endsSoonOf(states), true);
  await passSeconds(10);
  assert.equal(endsSoonOf(states), false);
  await passSeconds(10);
  assert.equal(endsSoonOf(states), true);
  await passSeconds(10);
  assert.equal(endsSoonOf(states), true);

  // The notice never stops or restarts the film.
  assert.equal(started.length, 1);
  assert.equal(video.paused, false);
  session.close();
}));

function forecastsOf(states: SessionState[]) {
  const last = states.at(-1);
  return last?.status === "playing" ? last.forecasts : undefined;
}

test("a forecast is a new one only after a report without it, whatever plays again or fails in between", withTimers(async () => {
  const answers: ReportResult[] = [forecast, forecast, { kind: "failed" }, playAgain, forecast, noForecast, forecast];
  const { server, started } = fakeServer({
    answer: (answer) => ({ ...answer, reportEveryMs: 10_000 }),
    reportAnswer: (count) => answers[count] ?? forecast,
  });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  assert.equal(forecastsOf(states), 0);

  await passSeconds(30);
  assert.equal(endsSoonOf(states), true);
  assert.equal(forecastsOf(states), 1);

  // The server ends the playback and the film plays again: no report has come without the forecast.
  await passSeconds(10);
  assert.equal(started.length, 2);
  assert.equal(endsSoonOf(states), false);
  await passSeconds(10);
  assert.equal(endsSoonOf(states), true);
  assert.equal(forecastsOf(states), 1);

  await passSeconds(10);
  assert.equal(endsSoonOf(states), false);
  await passSeconds(10);
  assert.equal(endsSoonOf(states), true);
  assert.equal(forecastsOf(states), 2);
  session.close();
}));

test("a report without the forecast in a new playback makes the next forecast a new one", withTimers(async () => {
  const answers: ReportResult[] = [forecast, playAgain, noForecast, forecast];
  const { server } = fakeServer({
    answer: (answer) => ({ ...answer, reportEveryMs: 10_000 }),
    reportAnswer: (count) => answers[count] ?? forecast,
  });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await passSeconds(40);
  assert.equal(endsSoonOf(states), true);
  assert.equal(forecastsOf(states), 2);
  session.close();
}));

test("after a stop, the film the viewer plays again is warned about anew", withTimers(async () => {
  const answers: ReportResult[] = [forecast, conversionStopped];
  const { server } = fakeServer({
    answer: (answer) => ({ ...answer, reportEveryMs: 10_000 }),
    reportAnswer: (count) => answers[count] ?? forecast,
  });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await passSeconds(20);
  assert.equal(states.at(-1)?.status, "refused");
  session.retry(false);
  await settle();
  await passSeconds(10);
  assert.equal(endsSoonOf(states), true);
  assert.equal(forecastsOf(states), 2);
  session.close();
}));

test("a report that fails leaves the forecast as it was", withTimers(async () => {
  const answers: ReportResult[] = [forecast, { kind: "failed" }];
  const { server } = fakeServer({
    answer: (answer) => ({ ...answer, reportEveryMs: 10_000 }),
    reportAnswer: (count) => answers[count] ?? forecast,
  });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await passSeconds(10);
  assert.equal(endsSoonOf(states), true);
  await passSeconds(10);
  assert.equal(endsSoonOf(states), true);
  session.close();
}));

test("a conversion that stopped shows where the film was, plays nothing again by itself, and Play from there starts at that place", withTimers(async () => {
  const answers = [forecast, conversionStopped];
  const { server, started } = fakeServer({
    fileStartMs: 2_000,
    answer: (answer) => ({ ...answer, reportEveryMs: 10_000 }),
    reportAnswer: (count) => answers[count] ?? noForecast,
  });
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 62;
  await passSeconds(10);
  video.currentTime = 73;
  await passSeconds(10);

  assert.equal(started.length, 1);
  const last = states.at(-1);
  assert.equal(last?.status, "refused");
  assert.equal(last?.status === "refused" ? last.reason : undefined, "conversion-stopped");
  assert.equal(last?.status === "refused" ? last.placeSeconds : undefined, 73);

  session.retry(false);
  await settle();
  assert.equal(started.length, 2);
  assert.equal(started[1]?.startMs, 75_000);
  assert.equal(endsSoonOf(states), false);
  session.close();
}));

test("another play-again reason still plays again by itself, twice, then stops and says so", withTimers(async () => {
  const { server, started } = fakeServer({
    answer: (answer) => ({ ...answer, reportEveryMs: 10_000 }),
    reportAnswer: () => playAgain,
  });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await passSeconds(60);

  assert.equal(started.length, 3);
  const last = states.at(-1);
  assert.equal(last?.status === "refused" ? last.reason : undefined, "playback-ended");
  assert.equal(last?.status === "refused" ? last.placeSeconds : "none", undefined);
  session.close();
}));

// The server stopped converting the film it stalled on: the stop is what the viewer is told, with Play from the place.
test("a film the player gave up on whose last report the server answers conversion-stopped says the conversion stopped, and Play from starts at that place", withTimers(async () => {
  const { server, started } = fakeServer({ reportAnswer: () => conversionStopped });
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 31;
  await session.videoFailed(undefined, { bound: "stall", cause: "unknown" });
  await settle();
  const last = states.at(-1);
  assert.equal(last?.status === "refused" ? last.reason : undefined, "conversion-stopped");
  assert.equal(last?.status === "refused" ? last.placeSeconds : undefined, 31);
  assert.equal(started.length, 1);

  session.retry(false);
  await settle();
  assert.equal(started[1]?.startMs, 31_000);
  session.close();
}));

test("the notice of a playback that ended is gone while the replacement Play is asked", withTimers(async () => {
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const answers = [forecast, playAgain];
  const { server } = fakeServer({
    answer: (answer) => ({ ...answer, reportEveryMs: 10_000 }),
    reportAnswer: (count) => answers[count] ?? noForecast,
  });
  const slow: typeof server = { ...server, start: async (request) => (request.startMs === undefined ? server.start(request) : (await held, server.start(request))) };
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, slow, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 5;
  await passSeconds(10);
  assert.equal(endsSoonOf(states), true);

  await passSeconds(10);
  assert.equal(endsSoonOf(states), false);
  release();
  await settle();
  assert.equal(endsSoonOf(states), false);
  session.close();
}));

test("a media link is played only at the server's own address, inside its stream folders", () => {
  assert.equal(mediaLink("/api/stream/v1/playbacks/abc/film.mp4", origin), `${origin}/api/stream/v1/playbacks/abc/film.mp4`);
  assert.equal(mediaLink("https://elsewhere.example/api/stream/v1/playbacks/abc/film.mp4", origin), undefined);
  assert.equal(mediaLink("//elsewhere.example/api/stream/v1/playbacks/abc/film.mp4", origin), undefined);
  assert.equal(mediaLink("/api/v1/me", origin), undefined);
});

function withTimers(body: () => Promise<void>) {
  return async () => {
    mock.timers.enable({ apis: ["setInterval", "setTimeout", "Date"] });
    try {
      await body();
    } finally {
      mock.timers.reset();
    }
  };
}

test("a playback the server keeps ending before it is steady plays again twice, then says why", withTimers(async () => {
  const { server, started } = fakeServer({ reportAnswer: () => playAgain });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await passSeconds(60);

  assert.equal(started.length, 3);
  assert.deepEqual(states.at(-1), { status: "refused", reason: "playback-ended", action: "play-again" });

  // Try again is the viewer's own: it starts afresh.
  session.retry(false);
  await settle();
  assert.equal(started.length, 4);
  session.close();
}));

test("a machines-too-slow refusal on a later Play carries the version the Play answer named", withTimers(async () => {
  const refused: CatalogResult<Playback> = { kind: "refused", reason: "machines-too-slow", action: "choose-another" };
  const { server, started } = fakeServer({
    answer: (answer) => ({ ...answer, versionId: "small" }),
    startRefusal: (count) => (count === 1 ? refused : undefined),
    reportAnswer: (count) => (count === 0 ? playAgain : { kind: "live", endsSoon: false }),
  });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await passSeconds(10);

  assert.equal(started[0]?.versionId, undefined);
  assert.equal(started[1]?.versionId, "small");
  assert.deepEqual(states.at(-1), { status: "refused", reason: "machines-too-slow", action: "choose-another", versionId: "small" });
  session.close();
}));

test("Try again after a refusal saying the app is out of date lets the server choose the version", withTimers(async () => {
  const { server, started } = fakeServer({ reportAnswer: () => ({ kind: "refused", reason: "film-gone", action: "reload" }) });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film", versionId: "chosen" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await passSeconds(10);
  assert.deepEqual(states.at(-1), { status: "refused", reason: "film-gone", action: "reload", placeSeconds: 0 });

  session.retry(false);
  await settle();
  assert.equal(started[0]?.versionId, "chosen");
  assert.equal(started[1]?.versionId, undefined);
  session.close();
}));

test("a film the player gave up on says which bound passed and why, ends its playback, and Try again resumes from that place", withTimers(async () => {
  const { server, started, ended } = fakeServer();
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 42;
  await session.videoFailed(undefined, { bound: "stall", cause: "not-ready" });
  assert.deepEqual(states.at(-1), { status: "failed", stop: { bound: "stall", cause: "not-ready" } });
  assert.deepEqual(ended.map((end) => end.id), ["p1"]);

  session.retry(false);
  await settle();
  assert.equal(started[1]?.startMs, 42_000);
  assert.equal(states.at(-1)?.status, "playing");
  session.close();
}));

// The server ended the playback the film stalled on: its answer says to play again, but the player already gave up.
test("a film the player gave up on whose last report the server answers play-again says it keeps stopping, and plays nothing again", withTimers(async () => {
  const { server, started } = fakeServer({ reportAnswer: () => playAgain });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await session.videoFailed(undefined, { bound: "stall", cause: "unknown" });
  await settle();
  assert.deepEqual(states.at(-1), { status: "failed", stop: { bound: "stall", cause: "not-arriving" } });
  assert.equal(started.length, 1);
  session.close();
}));

// The server is asked before a stop with no known cause is put down to anything.
const unanswered: [string, ReportResult, () => Promise<boolean>, string][] = [
  ["whose last report fails but the server still answers says it isn't arriving", { kind: "failed" }, async () => true, "not-arriving"],
  ["the server answers nothing about says the connection was lost", { kind: "failed" }, async () => false, "offline"],
  // A read that never answers would hang the test: the answered report is already enough.
  ["whose last report is answered waits for no other answer", { kind: "live", endsSoon: false }, () => new Promise<boolean>(() => undefined), "not-arriving"],
];
for (const [what, reported, answers, cause] of unanswered) {
  test(`a film the player gave up on ${what}`, withTimers(async () => {
    const { server, ended } = fakeServer({ reportAnswer: () => reported, answers });
    const states: SessionState[] = [];
    const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
    session.attach(new FakeVideo());
    session.open();
    await settle();
    void session.videoFailed(undefined, { bound: "start", cause: "unknown" });
    await settle();
    assert.deepEqual(states.at(-1), { status: "failed", stop: { bound: "start", cause } });
    assert.deepEqual(ended.map((end) => end.id), ["p1"]);
    session.close();
  }));
}

// A report sent before the player gave up answers while the give-up waits for it: only the give-up decides what follows.
test("a report in flight as the player gives up, answered play-again, plays nothing again and says it keeps stopping", withTimers(async () => {
  let answer = () => undefined as void;
  const held = new Promise<void>((resolve) => (answer = resolve));
  const { server, started } = fakeServer({ reportAnswer: () => playAgain, holdReport: (count) => (count === 0 ? held : undefined) });
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.dispatchEvent(new Event("pause"));
  await settle();
  const failing = session.videoFailed(undefined, { bound: "stall", cause: "unknown" });
  answer();
  await failing;
  await settle();
  assert.deepEqual(states.at(-1), { status: "failed", stop: { bound: "stall", cause: "not-arriving" } });
  assert.equal(started.length, 1);
  session.close();
}));

test("leaving while Play is asked ends the playback its answer brings, and plays nothing", withTimers(async () => {
  let answer = () => undefined as void;
  const { server, ended } = fakeServer({ holdPlay: new Promise((resolve) => (answer = resolve)) });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.open();
  await settle();
  session.close();
  answer();
  await settle();

  assert.deepEqual(ended.map((end) => end.id), ["p1"]);
  assert.deepEqual(states, []);
}));

test("leaving ends the playback with a last report, both sent to outlive the page", withTimers(async () => {
  const { server, reports, ended } = fakeServer();
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 12;
  session.close();
  await settle();
  assert.deepEqual(reports.map((sent) => sent.report), [{ positionMs: 12_000, paused: true }]);
  assert.deepEqual(reports.map((sent) => sent.keepalive), [true]);
  assert.deepEqual(ended, [{ id: "p1", keepalive: true }]);
}));

// A promise the test settles, and how to settle it.
function gate() {
  let open = () => undefined as void;
  const closed = new Promise<void>((resolve) => (open = resolve));
  return { closed, open };
}

test("leaving sends the last report first and ends the playback only once it answers", withTimers(async () => {
  const answer = gate();
  const { server, calls, ended } = fakeServer({ holdReport: () => answer.closed });
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  session.close();
  await settle();
  assert.deepEqual(calls, ["report"]);

  answer.open();
  await settle();
  assert.deepEqual(calls, ["report", "end"]);
  assert.deepEqual(ended, [{ id: "p1", keepalive: true }]);
}));

test("as the page goes, the last report and then the end are sent at once, both to outlive it", withTimers(async () => {
  const { server, reports, calls, ended } = fakeServer({ holdReport: () => new Promise(() => undefined) });
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 7;
  session.close(true);

  assert.deepEqual(calls, ["report", "end"]);
  assert.deepEqual(reports.map((sent) => [sent.report, sent.keepalive]), [[{ positionMs: 7_000, paused: true }, true]]);
  assert.deepEqual(ended, [{ id: "p1", keepalive: true }]);
}));

test("as the page goes with a report in flight, the last place is still sent before the end", withTimers(async () => {
  const { server, reports, calls } = fakeServer({ holdReport: (count) => (count === 0 ? new Promise(() => undefined) : undefined) });
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 10;
  await passSeconds(10);
  video.currentTime = 13;
  session.close(true);

  assert.deepEqual(calls, ["report", "report", "end"]);
  assert.deepEqual(reports[1]?.report, { positionMs: 13_000, paused: true });
}));

test("a last report that never answers still ends the playback", withTimers(async () => {
  const { server, calls } = fakeServer({ holdReport: () => new Promise(() => undefined) });
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  session.close();
  await passSeconds(4);
  assert.deepEqual(calls, ["report"]);
  await passSeconds(1);
  assert.deepEqual(calls, ["report", "end"]);
}));

test("leaving while a report is in flight waits for it, then sends where the viewer left before the end", withTimers(async () => {
  const answer = gate();
  const { server, reports, calls, most } = fakeServer({ holdReport: (count) => (count === 0 ? answer.closed : undefined) });
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 9;
  await passSeconds(10);
  video.currentTime = 11;
  session.close();
  await settle();
  assert.deepEqual(calls, ["report"]);

  answer.open();
  await settle();
  assert.deepEqual(calls, ["report", "report", "end"]);
  assert.deepEqual(reports[1]?.report, { positionMs: 11_000, paused: true });
  assert.equal(most.inFlight, 1);
}));

test("a pause or seek while a report is in flight is reported as soon as it answers, from where the player is then", withTimers(async () => {
  const answer = gate();
  const { server, reports, most } = fakeServer({ holdReport: (count) => (count === 0 ? answer.closed : undefined) });
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 10;
  await passSeconds(10);
  assert.equal(reports.length, 1);

  video.paused = true;
  video.dispatchEvent(new Event("pause"));
  video.currentTime = 30;
  video.dispatchEvent(new Event("seeked"));
  await settle();
  assert.equal(reports.length, 1);

  video.currentTime = 31;
  answer.open();
  await settle();
  // The pause and the seek make one report, sent with where the player is when it goes.
  assert.deepEqual(reports.slice(1).map((sent) => sent.report), [{ positionMs: 31_000, paused: true }]);
  assert.equal(most.inFlight, 1);
  session.close();
}));

test("a report refused as an invalid request keeps the film playing, and reports go on", withTimers(async () => {
  const invalid: ReportResult = { kind: "refused", reason: "invalid-request", action: "update-app" };
  const { server, reports, started } = fakeServer({ reportAnswer: () => invalid });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await passSeconds(30);

  assert.deepEqual(states.map((state) => state.status), ["playing"]);
  assert.equal(reports.length, 3);
  assert.equal(started.length, 1);
  session.close();
}));

test("a media error while a report is in flight waits for it before its own report", withTimers(async () => {
  const answer = gate();
  const { server, reports, most } = fakeServer({ holdReport: (count) => (count === 0 ? answer.closed : undefined) });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await passSeconds(10);
  const failing = session.videoFailed(2);
  await settle();
  assert.equal(reports.length, 1);

  answer.open();
  await failing;
  assert.equal(reports.length, 2);
  assert.equal(most.inFlight, 1);
  assert.equal(states.at(-1)?.status, "failed");
}));

test("a film whose own clock starts at 2 s is reported on that clock however the browser counts its time", withTimers(async () => {
  for (const zero of [2, 0]) {
    const { server, reports } = fakeServer({ fileStartMs: 2_000 });
    const video = new FakeVideo();
    const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
    session.attach(video);
    session.open();
    await settle();
    // Chromium counts on the file's own clock, from 2 s; Firefox counts from 0.
    video.currentTime = zero;
    noteFilmStart(video);
    video.currentTime = zero + 10;
    session.close();
    await settle();
    assert.deepEqual(reports.map((sent) => sent.report.positionMs), [12_000]);
  }
}));

test("a network error says the player failed and names nothing; a decode error names the version and plays again", withTimers(async () => {
  const cannotPlay: CannotPlay[] = [];
  const network = fakeServer();
  const networkStates: SessionState[] = [];
  const first = createSession({ titleId: "film" }, network.server, (state) => networkStates.push(state), cannotPlay, origin);
  first.attach(new FakeVideo());
  first.open();
  await settle();
  await first.videoFailed(2);
  assert.equal(networkStates.at(-1)?.status, "failed");
  assert.deepEqual(cannotPlay, []);
  assert.equal(network.started.length, 1);

  const decode = fakeServer();
  const second = createSession({ titleId: "film" }, decode.server, () => undefined, cannotPlay, origin);
  second.attach(new FakeVideo());
  second.open();
  await settle();
  await second.videoFailed(3);
  await settle();
  assert.deepEqual(cannotPlay, [{ versionId: "version", trackId: null }]);
  assert.deepEqual(decode.started[1]?.device.cannotPlay, [{ versionId: "version", trackId: null }]);
  second.close();
}));

test("a decode error whose link no longer answers is not blamed on the film", withTimers(async () => {
  const cannotPlay: CannotPlay[] = [];
  const { server, started } = fakeServer({ linkAnswers: false });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), cannotPlay, origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await session.videoFailed(4);
  assert.equal(states.at(-1)?.status, "failed");
  assert.deepEqual(cannotPlay, []);
  assert.equal(started.length, 1);
}));

test("until the browser says where its time starts, a report keeps the place Play started at", withTimers(async () => {
  const { server, reports, started } = fakeServer({ reportAnswer: (count) => (count === 0 ? playAgain : { kind: "live", endsSoon: false }) });
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 42;
  await passSeconds(10);
  assert.equal(started[1]?.startMs, 42_000);

  // The new playback's file is loading: the element's time says nothing yet.
  forgetFilmStart(video);
  video.currentTime = 0;
  session.close();
  await settle();
  assert.deepEqual(reports.at(-1)?.report, { positionMs: 42_000, paused: true });
}));

// The viewer picks a place while the film of a new Play loads, so the element's own time says nothing yet.
async function pickedWhileLoading(options: FakeOptions = {}) {
  const fake = fakeServer({ fileStartMs: 2_000, ...options });
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, fake.server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  const load = () => {
    forgetFilmStart(video);
    video.readyState = 0;
    video.currentTime = 0;
  };
  load();
  seekFilm(video, 900);
  return { ...fake, states, session, load };
}

test("a place picked while the film loads is where the next Play starts, and the one after it", withTimers(async () => {
  const { started, session, load } = await pickedWhileLoading();
  session.chooseAudio("french");
  await settle();
  // The film of that Play loads in its turn, and still has no picture.
  load();
  session.chooseAudio("english");
  await settle();
  assert.deepEqual(started.map((request) => request.startMs), [undefined, 902_000, 902_000]);
  session.close();
}));

test("a pause and a leave while the film loads report the place picked", withTimers(async () => {
  const { reports, session } = await pickedWhileLoading();
  await passSeconds(10);
  session.close();
  await settle();
  assert.deepEqual(reports.map((sent) => sent.report.positionMs), [902_000, 902_000]);
}));

test("a conversion that stops while the film loads offers Play from the place picked", withTimers(async () => {
  const { states, session } = await pickedWhileLoading({ reportAnswer: () => conversionStopped });
  await passSeconds(10);
  const last = states.at(-1);
  assert.equal(last?.status === "refused" ? last.placeSeconds : undefined, 900);
  session.close();
}));

// Play's answer for a film converted as it plays: its stream's position 0 is 2 s into the film.
function converted(answer: Playback): Playback {
  return {
    ...answer,
    delivery: "hls",
    link: answer.link.replace("film.mp4", "main.m3u8"),
    mimeType: "application/vnd.apple.mpegurl",
    streamStartMs: 2_000,
    how: { ...answer.how, as: "converted", sound: { sent: "converted", channels: 2, codec: "aac", filmChannels: 6, filmCodec: "dts" }, why: ["container-not-played", "sound-not-played", "fewer-channels"] },
  };
}

test("a converted stream plays from Play's place on its own clock, and is reported on the film's", withTimers(async () => {
  const { server, reports } = fakeServer({ answer: converted });
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();

  const playing = states.at(-1);
  assert.equal(playing?.status, "playing");
  if (playing?.status !== "playing") return;
  assert.equal(playing.source.kind, "stream");
  assert.equal(playing.source.streamStart, 2);
  assert.equal(playing.source.how?.sound.filmChannels, 6);

  // 10 s into the stream is 12 s into the film.
  forgetFilmStart(video);
  noteStreamStart(video, 2);
  video.currentTime = 10;
  await passSeconds(10);
  video.paused = true;
  await passSeconds(30);
  assert.deepEqual(reports.map((sent) => sent.report), [
    { positionMs: 12_000, paused: false },
    { positionMs: 12_000, paused: true },
    { positionMs: 12_000, paused: true },
    { positionMs: 12_000, paused: true },
  ]);
  session.close();
}));

test("a converted stream the browser can't decode names the version, asked of its playlist, and plays again", withTimers(async () => {
  const cannotPlay: CannotPlay[] = [];
  const { server, started, asked } = fakeServer({ answer: converted });
  const session = createSession({ titleId: "film" }, server, () => undefined, cannotPlay, origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await session.videoFailed(3);
  await settle();

  assert.deepEqual(asked, ["stream"]);
  assert.deepEqual(cannotPlay, [{ versionId: "version", trackId: null }]);
  assert.deepEqual(started[1]?.device.cannotPlay, [{ versionId: "version", trackId: null }]);
  session.close();
}));

test("a version that fails again after being named is not asked for again: the player says it failed, with Try again", withTimers(async () => {
  const cannotPlay: CannotPlay[] = [];
  // The server sends the named version anyway.
  const { server, started, ended } = fakeServer({ answer: converted });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), cannotPlay, origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await session.videoFailed(3);
  await settle();
  assert.equal(started.length, 2);

  await session.videoFailed(3);
  await settle();
  assert.equal(started.length, 2);
  assert.deepEqual(cannotPlay, [{ versionId: "version", trackId: null }]);
  assert.equal(states.at(-1)?.status, "failed");
  assert.deepEqual(ended.map((end) => end.id), ["p1", "p2"]);
}));

test("a delivery this app never stated shows the general message, never a device claim, and its playback ends", withTimers(async () => {
  const { server, ended } = fakeServer({ answer: (answer) => ({ ...answer, delivery: "teleport" }) });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.open();
  await settle();

  assert.deepEqual(states, [{ status: "unknown-answer" }]);
  assert.deepEqual(ended.map((end) => end.id), ["p1"]);
}));

test("a delivery this app never stated, with a link it would refuse, still says Octave can't play it rather than blaming the device", withTimers(async () => {
  const { server, ended } = fakeServer({ answer: (answer) => ({ ...answer, delivery: "teleport", link: "//elsewhere.example/film" }) });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.open();
  await settle();

  assert.deepEqual(states, [{ status: "unknown-answer" }]);
  assert.deepEqual(ended.map((end) => end.id), ["p1"]);
}));

test("a report the server never answers leaves every gap inside the 45 s gate, one report at a time", withTimers(async () => {
  const cases = [
    { reportEveryMs: 10_000, endsAfterSilenceMs: 120_000 },
    { reportEveryMs: 300_000, endsAfterSilenceMs: 300_000 },
  ];
  for (const { reportEveryMs, endsAfterSilenceMs } of cases) {
    // A report the server never answers is the client's own to give up on: it waits answerWait, then says it got
    // no answer. The session's next report is due from the one that went out.
    const { server, reports, most } = fakeServer({
      answer: (answer) => ({ ...answer, reportEveryMs, endsAfterSilenceMs }),
      holdReport: () => new Promise((resolve) => setTimeout(resolve, answerWait)),
      reportAnswer: () => ({ kind: "failed" }),
    });
    const states: SessionState[] = [];
    const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
    session.attach(new FakeVideo());
    session.open();
    await settle();
    await passSeconds(140);

    assert.ok(reports.length >= 3, `only ${reports.length} reports went out`);
    const gaps = reports.slice(1).map((sent, index) => sent.at - (reports.at(index)?.at ?? sent.at));
    assert.ok(gaps.every((gap) => gap <= 45_000), `a gap of ${Math.max(...gaps)} ms`);
    assert.equal(most.inFlight, 1);
    // A report that gets no answer changes nothing the viewer sees.
    assert.deepEqual(states.map((state) => state.status), ["playing"]);
    session.close();
  }
}));

// A browser that loads nothing until play(), as an iPhone may: the play comes before any picture.
test("a play before the picture is in says paused until the picture moves, then playing", withTimers(async () => {
  const { server, reports } = fakeServer();
  const video = new FakeVideo();
  video.paused = true;
  video.readyState = 0;
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(video);
  session.open();
  await settle();

  video.paused = false;
  video.dispatchEvent(new Event("play"));
  await settle();
  // Still no picture at the next tick, many seconds on.
  await passSeconds(10);
  assert.ok(reports.length >= 2);
  assert.ok(reports.every((sent) => sent.report.paused));

  video.readyState = 4;
  video.dispatchEvent(new Event("playing"));
  await settle();
  assert.equal(reports.at(-1)?.report.paused, false);
  session.close();
}));

test("a play with the picture already in says playing at once", withTimers(async () => {
  const { server, reports } = fakeServer();
  const video = new FakeVideo();
  video.paused = true;
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(video);
  session.open();
  await settle();

  video.paused = false;
  video.dispatchEvent(new Event("play"));
  await settle();
  assert.deepEqual(reports.map((sent) => sent.report.paused), [false]);
  session.close();
}));

function playingAudioAt(states: readonly SessionState[], index: number) {
  const state = states.at(index);
  return state?.status === "playing" ? state.audio : undefined;
}

function playingAudio(states: readonly SessionState[]) {
  return playingAudioAt(states, -1);
}

function refusedSubtitles(states: readonly SessionState[]) {
  const state = states.at(-1);
  return state?.status === "playing" ? state.subtitles.refusedId : undefined;
}

test("an audio pick plays beside the playback it replaces, from where the film is, which ends only once the pick plays", withTimers(async () => {
  const { server, started, ended } = fakeServer();
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  assert.equal(started[0]?.audioTrackId, undefined);
  video.currentTime = 12;
  session.chooseAudio("french");
  await settle();

  assert.equal(started[1]?.audioTrackId, "french");
  assert.equal(started[1]?.startMs, 12_000);
  assert.equal(started[1]?.versionId, "version");
  assert.deepEqual(ended.map((end) => end.id), ["p1"]);
  // The film never leaves playing: the pick waits, then lands.
  assert.deepEqual(states.map((state) => state.status === "playing" && (state.audio.pendingId ?? "none")), ["none", "french", "none"]);
  session.close();
}));

const startsPaused = (state: SessionState | undefined) => (state?.status === "playing" ? state.source.start?.paused : undefined);

// A film held on its first frame for the O to open: it is paused, whatever the viewer wants.
async function heldFilm(options: FakeOptions = {}) {
  const fake = fakeServer(options);
  const states: SessionState[] = [];
  const video = new FakeVideo();
  video.paused = true;
  const session = createSession({ titleId: "film" }, fake.server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  return { ...fake, states, video, session };
}

// What takes a held film's place, by what asked for it.
const replacements: [string, FakeOptions, (session: Session) => Promise<void>][] = [
  ["another sound", {}, async (session) => session.chooseAudio("french")],
  ["the server ending the playback", { reportAnswer: (count) => (count === 0 ? playAgain : { kind: "live", endsSoon: false }) }, () => passSeconds(10)],
  ["a film this browser can't play", { linkAnswers: true }, (session) => session.videoFailed(3)],
];

for (const [name, options, replace] of replacements) {
  test(`${name}, while the film is held to open, plays unless the viewer last asked for Pause`, withTimers(async () => {
    for (const asked of [undefined, false, true]) {
      const { started, states, session } = await heldFilm(options);
      if (asked !== undefined) session.filmHeld(asked);
      await replace(session);
      await settle();
      assert.equal(started.length, 2);
      assert.equal(startsPaused(states.at(-1)), asked ?? false);
      session.close();
    }
  }));
}

test("Pause asked while the server is yet to answer the Play that replaces a held film is heeded", withTimers(async () => {
  const options: FakeOptions = { reportAnswer: (count) => (count === 0 ? playAgain : { kind: "live", endsSoon: false }) };
  const { started, states, session, video } = await heldFilm(options);
  let answer = () => {};
  options.holdPlay = new Promise((resolve) => { answer = resolve; });
  await passSeconds(10);
  assert.equal(started.length, 2);
  session.filmHeld(true);
  answer();
  await settle();
  assert.equal(startsPaused(states.at(-1)), true);
  assert.equal(video.paused, true);
  session.close();
}));

test("what a playback delivers, answered only after the film started again, changes nothing", withTimers(async () => {
  let answer: (delivery: PlaybackDelivery) => void = () => undefined;
  const late = new Promise<PlaybackDelivery>((resolve) => { answer = resolve; });
  const { started, states, session } = await heldFilm({ delivery: () => late, reportAnswer: () => ({ kind: "live", endsSoon: false, revision: 1 }) });
  await passSeconds(10);
  session.chooseAudio("french");
  await settle();
  assert.equal(started.length, 2);
  const before = states.length;
  answer({ revision: 1, versionId: "another", selectedAudioTrackId: null, how: playback("late", 0).how });
  await settle();
  assert.equal(states.length, before);
  session.close();
}));

// A film the server moves to another version after its first report, then a subtitle picked: what was asked for.
async function pickedAfterMove(target: Partial<Parameters<typeof createSession>[0]>, languages: Languages | undefined, playing: string | null) {
  const moved = { revision: 1, versionId: "smaller", selectedAudioTrackId: playing, how: playback("moved", 0).how };
  const { server, started } = fakeServer({ languages, delivery: async () => moved, reportAnswer: () => ({ kind: "live", endsSoon: false, revision: 1 }) });
  const session = createSession({ titleId: "film", ...target }, server, () => undefined, [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await passSeconds(10);
  await session.chooseSubtitles("sdh");
  session.close();
  return started;
}

test("after a move to another version, a later Play names the picked sound by its id there, and a saved one by its language", withTimers(async () => {
  const picked = await pickedAfterMove({ audioTrackId: "en" }, undefined, "smaller-en");
  assert.deepEqual(picked.map(({ versionId, audioTrackId }) => [versionId, audioTrackId]), [[undefined, "en"], ["smaller", "smaller-en"]]);

  const saved = await pickedAfterMove({ audioOf: [englishThenFrench] }, frenchSaved, "smaller-fr");
  assert.deepEqual(saved.map(asked), [{ audio: undefined, language: "fra", version: undefined }, { audio: undefined, language: "fra", version: "smaller" }]);
}));

test("after a move to another version, a sound the answer doesn't name, or nobody asked for, is not named", withTimers(async () => {
  const unnamed = await pickedAfterMove({ audioTrackId: "en" }, undefined, null);
  const unasked = await pickedAfterMove({}, undefined, "smaller-en");
  for (const started of [unnamed, unasked]) {
    assert.equal(started[1]?.versionId, "smaller");
    assert.equal("audioTrackId" in (started[1] ?? {}), false);
  }
}));

test("a read still out for the film replaced neither holds back the new one's read nor ends its wait", withTimers(async () => {
  const reads: ((delivery: PlaybackDelivery) => void)[] = [];
  const delivery = () => new Promise<PlaybackDelivery>((resolve) => { reads.push(resolve); });
  const { session } = await heldFilm({ delivery, reportAnswer: () => ({ kind: "live", endsSoon: false, revision: 1 }) });
  await passSeconds(10);
  assert.equal(reads.length, 1);
  session.chooseAudio("french");
  await settle();
  await passSeconds(10);
  assert.equal(reads.length, 2);
  reads[0]?.({ revision: 1, versionId: "version", selectedAudioTrackId: null, how: playback("late", 0).how });
  await passSeconds(10);
  assert.equal(reads.length, 2);
  session.close();
}));

test("once the film is let go, a sound picked waits paused where the film itself is paused", withTimers(async () => {
  for (const paused of [false, true]) {
    const { states, video, session } = await heldFilm();
    session.filmHeld(undefined);
    video.paused = paused;
    session.chooseAudio("french");
    await settle();
    assert.equal(startsPaused(states.at(-1)), paused);
    session.close();
  }
}));

test("a replaced film that fails before the player lets it go leaves the pick that replaced it playing", withTimers(async () => {
  const { server, reports, ended } = fakeServer();
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  const playingLink = () => {
    const last = states.at(-1);
    return last?.status === "playing" ? last.source.link : undefined;
  };
  session.attach(new FakeVideo());
  session.open();
  await settle();
  const replaced = playingLink();
  session.chooseAudio("french");
  await settle();
  assert.notEqual(playingLink(), replaced);

  await session.videoFailed(undefined, undefined, replaced);
  await session.videoFailed(undefined, { bound: "stall", cause: "unknown" }, replaced);
  assert.equal(states.at(-1)?.status, "playing");
  assert.deepEqual(ended.map(({ id }) => id), ["p1"]);
  assert.equal(reports.some(({ id }) => id === "p2"), false);

  await session.videoFailed(undefined, undefined, playingLink());
  assert.equal(states.at(-1)?.status, "failed");
  assert.deepEqual(ended.map(({ id }) => id), ["p1", "p2"]);
  session.close();
}));

test("a refused audio pick keeps the playback playing, its source unchanged, and names the refused track", withTimers(async () => {
  const { server, started, ended } = fakeServer({ refusePick: () => true });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  const before = states.at(-1);
  session.chooseAudio("french");
  await settle();

  assert.equal(started.length, 2);
  assert.deepEqual(ended, []);
  const after = states.at(-1);
  assert.equal(after?.status, "playing");
  assert.equal(after?.status === "playing" && before?.status === "playing" && after.source === before.source, true);
  assert.equal(playingAudio(states)?.refusedId, "french");
  session.close();
}));

test("a restart in the same visit keeps the audio pick; one the server then refuses plays again with its own choice", withTimers(async () => {
  let refusing = false;
  const ending = new Set([1, 3]);
  const { server, started } = fakeServer({
    refusePick: () => refusing,
    reportAnswer: (count) => (ending.has(count) ? playAgain : { kind: "live", endsSoon: false }),
  });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  session.chooseAudio("french");
  await settle();
  // Reports go on: the second is refused, and the film plays again with the pick.
  await passSeconds(25);
  assert.equal(started[2]?.audioTrackId, "french");

  refusing = true;
  await passSeconds(25);
  assert.equal(started[3]?.audioTrackId, "french");
  assert.equal(started[4]?.audioTrackId, undefined);
  assert.equal(states.at(-1)?.status, "playing");
  assert.equal(playingAudio(states)?.refusedId, "french");
  session.close();
}));

// A browser whose Media Source Extensions decode no FLAC, which it plays from a file.
const narrowerStreams: DeviceStatement = {
  delivery: ["file", "hls"],
  video: [],
  audio: [{ codec: "aac", maxChannels: 8 }, { codec: "flac", maxChannels: 8 }],
  hls: { audio: [{ codec: "aac", maxChannels: 8 }] },
};

test("a browser whose streams decode less than its files sends their own lists", withTimers(async () => {
  const { server, started } = fakeServer({ statement: narrowerStreams });
  const failed: CannotPlay = { versionId: "failed", trackId: null };
  const session = createSession({ titleId: "film" }, server, () => undefined, [failed], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();

  assert.deepEqual(started[0]?.device.delivery, ["file", "hls"]);
  assert.deepEqual(started[0]?.device.hls, narrowerStreams.hls);
  assert.deepEqual(started[0]?.device.cannotPlay, [failed]);
  session.close();
}));

async function firstPlay(languages: Languages | undefined, target: Partial<Parameters<typeof createSession>[0]> = {}) {
  const { server, started } = fakeServer({ languages });
  const session = createSession({ titleId: "film", ...target }, server, () => undefined, [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  session.close();
  return started[0];
}

const sounds = (languages: readonly [string, string][], original?: string) => ({
  versionId: "version",
  tracks: languages.map(([id, language]) => ({ id, language, kind: "audio", default: id === languages[0]?.[0], original: id === original, commentary: false, audioDescription: false, beside: false, channels: 2, codec: "aac", forced: false, hearingImpaired: false, image: false, text: false, title: null })),
});

// What a Play asked the server to do about subtitles.
const subtitlesAsked = (request: PlayRequest | undefined) => ({ language: request?.preferredSubtitleLanguage, mode: request?.subtitleMode, signs: request?.showSigns, track: request?.subtitleTrackId });
const onlySigns = { language: undefined, mode: undefined, signs: true, track: undefined };
const nothingAsked = { ...onlySigns, signs: undefined };

test("a Play carries the profile's languages and when it wants subtitles, and always asks for the signs", withTimers(async () => {
  for (const subtitles of ["always", "when-needed"] as const) {
    const hinted = await firstPlay({ audio: "fra", subtitles, subtitleLanguage: "eng" });
    assert.equal(hinted?.preferredAudioLanguage, "fra");
    assert.deepEqual(subtitlesAsked(hinted), { language: "eng", mode: subtitles, signs: true, track: undefined });
  }

  const off = await firstPlay({ audio: null, subtitles: "off", subtitleLanguage: "eng" });
  assert.equal("preferredAudioLanguage" in (off ?? {}), false);
  assert.deepEqual(subtitlesAsked(off), onlySigns);
  const unread = await firstPlay(undefined);
  assert.deepEqual(subtitlesAsked(unread), onlySigns);
}));

test("a Play still starts when the languages don't answer, and the next Play asks again", withTimers(async () => {
  const languages = { audio: "fra", subtitles: "always", subtitleLanguage: "eng" } as const;
  const { server, started, readAsked } = fakeServer({ languages, failLanguages: (count) => count === 0 });
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  assert.equal(started.length, 1);
  assert.equal("preferredAudioLanguage" in (started[0] ?? {}), false);

  session.retry(false);
  await settle();
  assert.equal(started.length, 2);
  assert.equal(started[1]?.preferredAudioLanguage, "fra");
  assert.equal(started[1]?.preferredSubtitleLanguage, "eng");

  session.retry(false);
  await settle();
  assert.equal(started[2]?.preferredAudioLanguage, "fra");
  assert.deepEqual(readAsked, { languages: 2 });
  session.close();
}));

test("the profile's languages are not asked for where picks already settle both hints", withTimers(async () => {
  const languages = { audio: "fra", subtitles: "always", subtitleLanguage: "eng" } as const;
  const { server, started, readAsked } = fakeServer({ languages });
  const session = createSession({ titleId: "film", audioTrackId: "en", subtitleTrackId: "sdh" }, server, () => undefined, [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  assert.equal(started.length, 1);
  assert.equal(readAsked.languages, 0);
  session.close();
}));

test("a subtitle the viewer chose that the server refuses on a restart plays with none rather than a hinted one", withTimers(async () => {
  const languages = { audio: null, subtitles: "always", subtitleLanguage: "eng" } as const;
  const { server, started } = fakeServer({ languages, refusePick: () => true });
  const session = createSession({ titleId: "film", subtitleTrackId: "sdh" }, server, () => undefined, [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  assert.equal(started.length, 2);
  assert.equal(started[0]?.subtitleTrackId, "sdh");
  assert.deepEqual(subtitlesAsked(started[1]), nothingAsked);
  session.close();
}));

function hintedNow(states: readonly SessionState[]) {
  const state = states.at(-1);
  return state?.status === "playing" ? state.hinted : undefined;
}

test("what a Play was hinted stays what is said of the film until another Play lands, whatever a pick that fails does", withTimers(async () => {
  let refuse = false;
  const hinting = { audio: "fra", subtitles: "always", subtitleLanguage: "eng" } as const;
  const { server } = fakeServer({ languages: hinting, refusePick: () => refuse });
  const states: SessionState[] = [];
  // With no track list to pick the saved sound from, its language is hinted.
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  assert.deepEqual(hintedNow(states), { audio: "fra", subtitles: "eng" });

  refuse = true;
  await session.chooseSubtitles("sdh");
  assert.deepEqual(hintedNow(states), { audio: "fra", subtitles: "eng" });

  refuse = false;
  session.clearSubtitlePick();
  await settle();
  assert.deepEqual(hintedNow(states), { audio: "fra" });
  session.close();
}));

test("a sound pick the server refuses does not raise a subtitle hint it never carried", withTimers(async () => {
  let refuse = false;
  const needed = { audio: null, subtitles: "when-needed", subtitleLanguage: "eng" } as const;
  const answer = (plain: Playback) => ({ ...plain, subtitleWishes: { language: "not-needed" } });
  const { server } = fakeServer({ languages: needed, answer, refusePick: () => refuse });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  assert.deepEqual(hintedNow(states), {});

  refuse = true;
  session.chooseAudio("fr");
  await settle();
  assert.deepEqual(hintedNow(states), {});
  session.close();
}));

test("a pick of the viewer's own, or Off, is never given way to by a hint", withTimers(async () => {
  const hinted = { audio: "fra", subtitles: "always", subtitleLanguage: "eng" } as const;
  const picked = await firstPlay(hinted, { audioTrackId: "en", subtitleTrackId: "sdh" });
  assert.equal(picked?.audioTrackId, "en");
  assert.deepEqual(subtitlesAsked(picked), { ...nothingAsked, track: "sdh" });
  assert.equal("preferredAudioLanguage" in (picked ?? {}), false);

  const off = await firstPlay(hinted, { subtitlesOff: true });
  assert.equal(off?.preferredAudioLanguage, "fra");
  assert.deepEqual(subtitlesAsked(off), nothingAsked);
}));

// A subtitle the server sends as text at its own link.
const sentAsText = (answer: Playback, trackId: string): Partial<Playback> => ({
  selectedSubtitleTrackId: trackId,
  subtitles: [{ trackId, delivery: "webvtt", fileOrder: null, reason: null, link: `/api/stream/v1/playbacks/${answer.id.padEnd(43, "x")}/subtitles/selected.vtt` }],
});

// Answers as jellyscale does where subtitles are wanted only when needed: it shows one over any sound but the English.
function hearing(sound: string | undefined) {
  return (answer: Playback, request: PlayRequest): Playback => {
    const named = request.audioTrackId ?? sound;
    const heard = named === undefined ? answer : { ...answer, selectedAudioTrackId: named };
    if (request.preferredSubtitleLanguage === undefined) return heard;
    if (named !== "ja") return { ...heard, subtitleWishes: { language: "not-needed" } };
    return { ...heard, ...sentAsText(answer, "sub"), subtitleWishes: { language: "shown" } };
  };
}

const whenNeeded = { audio: null, subtitles: "when-needed", subtitleLanguage: "eng" } as const;

// A dub the file plays by default, ahead of the track marked original.
const englishDefault = sounds([["en", "eng"], ["ja", "jpn"]], "ja");

test("the subtitle follows the server's choice, each from one Play: at the start, with another sound and after Try again", withTimers(async () => {
  const { started, session, states } = await opened({ audioOf: [englishDefault] }, { languages: whenNeeded, answer: hearing(undefined) });
  const shown = () => ({ subtitle: playingSubtitles(states)?.pickedId, sent: playingSource(states)?.subtitles?.length, hinted: hintedNow(states)?.subtitles });
  const withNone = { subtitle: undefined, sent: 0, hinted: undefined };
  const withSubtitles = { subtitle: "sub", sent: 1, hinted: "eng" };
  assert.deepEqual(shown(), withNone);

  session.chooseAudio("ja");
  await settle();
  assert.deepEqual(shown(), withSubtitles);

  session.retry(false);
  await settle();
  assert.deepEqual(shown(), withSubtitles);

  session.chooseAudio("en");
  await settle();
  assert.deepEqual(shown(), withNone);
  assert.equal(started.length, 4);
  session.close();
}));

test("Off chosen while Play's answer is on its way wins over subtitles the sound would need", withTimers(async () => {
  const answered = gate();
  const { server, started } = fakeServer({ languages: whenNeeded, answer: hearing("ja"), holdPlay: answered.closed });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film", audioOf: [englishDefault] }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  assert.equal(started.length, 1);
  session.clearSubtitlePick();
  answered.open();
  await settle();
  assert.deepEqual(playingSource(states)?.subtitles, []);
  assert.equal(hintedNow(states)?.subtitles, undefined);
  session.close();
}));

// A server whose second Play waits to be answered, or refused for the film, as the test says.
function heldPlays(server: PlaybackServer) {
  const held = gate();
  let refusing = false;
  let asked = 0;
  const gated: PlaybackServer = {
    ...server,
    start: async (request) => {
      asked += 1;
      if (asked !== 2) return server.start(request);
      await held.closed;
      return refusing ? { kind: "refused", reason: "title-unavailable", action: "retry" } : server.start(request);
    },
  };
  return { gated, answer: () => held.open(), refuse: () => ((refusing = true), held.open()) };
}

const selected = (states: readonly SessionState[]) => (playingSource(states)?.subtitles ?? []).filter((subtitle) => subtitle.selected).length;

// A film with a subtitle the viewer picked, or one hinted for when needed, on a server that names no other sound.
async function openWithSubtitles(picked: string | undefined, options: FakeOptions = {}) {
  const fake = fakeServer({ languages: whenNeeded, answer: hearing(undefined), ...options });
  const held = heldPlays(fake.server);
  const states: SessionState[] = [];
  const target = { titleId: "film", audioOf: [englishDefault], ...(picked === undefined ? {} : { subtitleTrackId: picked }) };
  const session = createSession(target, held.gated, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  return { ...fake, ...held, session, states };
}

test("Off chosen while a sound change loads its subtitle's text wins, over a hinted subtitle and a picked one", withTimers(async () => {
  for (const picked of [undefined, "sub"]) {
    const text = gate();
    const { session, states, started, answer } = await openWithSubtitles(picked, { subtitleText: () => text.closed.then(() => "WEBVTT") });
    answer();
    session.chooseAudio("ja");
    await settle();
    session.clearSubtitlePick();
    text.open();
    await settle();
    assert.equal(started.length, 2);
    assert.equal(selected(states), 0, picked);

    session.retry(false);
    await settle();
    assert.equal(started[2]?.subtitleTrackId, undefined);
    session.close();
  }
}));

test("Off chosen while a restart is on its way wins over the subtitle it asked for", withTimers(async () => {
  const { session, states, answer } = await openWithSubtitles("sub");
  session.retry(false);
  await settle();
  session.clearSubtitlePick();
  answer();
  await settle();
  assert.equal(selected(states), 0);
  session.close();
}));

test("a sound change refused for the film after Off was chosen doesn't bring the subtitle back with Try again", withTimers(async () => {
  const { session, states, started, refuse } = await openWithSubtitles("sub");
  session.chooseAudio("ja");
  await settle();
  session.clearSubtitlePick();
  refuse();
  await settle();
  assert.equal(states.at(-1)?.status, "refused");
  session.retry(false);
  await settle();
  assert.equal(started.at(-1)?.subtitleTrackId, undefined);
  assert.equal(selected(states), 0);
  session.close();
}));

const frenchSaved = { audio: "fra", subtitles: "off", subtitleLanguage: null } as const;
const englishThenFrench = sounds([["en", "eng"], ["fr", "fra"]]);

// The server plays the saved language where it can, and names the sound it sends.
const answeringIn = (sound: string) => (answer: Playback): Playback => ({ ...answer, selectedAudioTrackId: sound });

const asked = (request: PlayRequest | undefined) => ({ audio: request?.audioTrackId, language: request?.preferredAudioLanguage, version: request?.versionId });

async function openSaved(options: FakeOptions = {}, cannotPlay: CannotPlay[] = [], target: Partial<Parameters<typeof createSession>[0]> = {}) {
  const fake = fakeServer({ languages: frenchSaved, answer: answeringIn("fr"), ...options });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film", audioOf: [englishThenFrench], ...target }, fake.server, (state) => states.push(state), cannotPlay, origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  return { ...fake, states, session };
}

test("the saved sound language goes to the server with no sound or version the app chose, on later Plays too", withTimers(async () => {
  const { started, session } = await openSaved();
  assert.deepEqual(asked(started[0]), { audio: undefined, language: "fra", version: undefined });

  // The version the server answered is the one playing, so a later Play keeps to it.
  assert.equal(await session.chooseSubtitles("sdh"), "playing");
  assert.deepEqual(asked(started[1]), { audio: undefined, language: "fra", version: "version" });

  session.chooseAudio("en");
  await settle();
  assert.deepEqual(asked(started[2]), { audio: "en", language: undefined, version: "version" });
  session.close();
}));

test("a saved language the server answers without is said on its row, judged by the language of the sound it names", withTimers(async () => {
  for (const answer of [answeringIn("en"), (plain: Playback) => plain]) {
    const { started, states, session } = await openSaved({ answer });
    assert.equal(started.length, 1);
    assert.equal(states.at(-1)?.status, "playing");
    assert.equal(playingAudio(states)?.refusedId, "fr");
    session.close();
  }
  const met = await openSaved();
  assert.equal(playingAudio(met.states)?.refusedId, undefined);
  met.session.close();

  const absent = await openSaved({ languages: { ...frenchSaved, audio: "jpn" }, answer: answeringIn("en") });
  assert.equal(playingAudio(absent.states)?.refusedId, undefined);
  absent.session.close();
}));

test("a saved sound the browser can't play starts the film again without the language, and the row says so until Try again", withTimers(async () => {
  // Whether or not a check pins the failure on the sound, and on a second visit meeting the first's entry.
  for (const typePlays of [flacRefused, () => true, () => { throw new Error("no answer"); }]) {
    const cannotPlay: CannotPlay[] = [];
    for (const visit of [1, 2]) {
      const answer = (plain: Playback, request: PlayRequest) => answeringIn(request.preferredAudioLanguage === undefined ? "en" : "fr")(streaming("flac")(plain));
      const { started, states, session } = await openSaved({ answer, typePlays }, cannotPlay);
      await session.videoFailed(3);
      await settle();

      assert.deepEqual(started.map((request) => request.preferredAudioLanguage), ["fra", undefined], `visit ${visit}`);
      assert.equal(states.at(-1)?.status, "playing", `visit ${visit}`);
      assert.equal(playingAudio(states)?.refusedId, "fr", `visit ${visit}`);

      session.retry(false);
      await settle();
      assert.equal(started.at(-1)?.preferredAudioLanguage, "fra", `visit ${visit}`);
      session.close();
    }
  }
}));

test("a sound that failed is marked as waiting for the new Play until that answers, so nothing is told half", withTimers(async () => {
  const { states, session } = await openSaved({ answer: (plain) => answeringIn("fr")(streaming("flac")(plain)), typePlays: flacRefused });
  await session.videoFailed(3);
  await settle();

  const told = states.flatMap((state) => (state.status === "playing" && state.audio.refusedId === "fr" ? [state.audio.asking === true] : []));
  assert.deepEqual([told[0], told.at(-1)], [true, false]);
  assert.equal(states.some((state) => state.status === "playing" && state.audio.refusedId === "fr" && state.audio.tracks.length === 0 && !state.audio.asking), false);
  session.close();
}));

test("a pick of the viewer's own wins over the saved language", withTimers(async () => {
  const picked = await openSaved({}, [], { audioTrackId: "en" });
  assert.deepEqual(asked(picked.started[0]), { audio: "en", language: undefined, version: undefined });
  picked.session.close();
}));

test("a kept sound in use leaves nothing to say of the saved language, on a later Play too", withTimers(async () => {
  const { started, states, session } = await openSaved({ kept: { audioTrackId: "en" }, answer: undefined });
  assert.deepEqual(asked(started[0]), { audio: undefined, language: "fra", version: undefined });
  for (const pick of ["sdh", "full"]) {
    assert.equal(hintedNow(states)?.audio, undefined);
    assert.equal(playingAudio(states)?.refusedId, undefined);
    await session.chooseSubtitles(pick);
    assert.deepEqual(asked(started.at(-1)), { audio: undefined, language: "fra", version: "version" });
  }
  session.close();
}));

test("a kept sound the server can't send is told once however often it is asked, until it plays", withTimers(async () => {
  let unsent = true;
  const { started, states, session } = await openSaved({ kept: { audioTrackId: "fr" }, keptUnsent: () => unsent, languages: undefined, answer: undefined });
  assert.deepEqual([playingAudio(states)?.refusedId, playingAudio(states)?.refusals], ["fr", 1]);
  session.retry(false);
  await settle();
  assert.deepEqual([playingAudio(states)?.refusedId, playingAudio(states)?.refusals], ["fr", 1]);

  unsent = false;
  session.retry(false);
  await settle();
  assert.equal(playingAudio(states)?.refusedId, undefined);
  assert.deepEqual(started.map((request) => request.audioTrackId), [undefined, undefined, undefined]);
  session.close();
}));

test("a kept sound this browser can't play is told of once the film plays again in another, and not where it plays after all", withTimers(async () => {
  const otherVersion = (plain: Playback) => ({ ...plain, versionId: "other", selectedAudioTrackId: "other-en", keptChoice: { audio: "no-match" } });
  const converted = (plain: Playback) => ({ ...plain, selectedAudioTrackId: "other-fr", keptChoice: { audio: "used" } });
  for (const [again, refusedId] of [[otherVersion, "fr"], [converted, undefined]] as const) {
    let plays = 0;
    const inFrench = (plain: Playback) => ({ ...plain, selectedAudioTrackId: "fr", keptChoice: { audio: "used" } });
    const { started, states, session } = await openSaved({ languages: undefined, answer: (plain) => ((plays += 1) === 1 ? inFrench : again)(streaming("flac")(plain)) });
    await session.videoFailed(3);
    await settle();
    assert.equal(playingAudio(states)?.refusedId, refusedId);
    assert.deepEqual(started.map((request) => request.audioTrackId), [undefined, undefined]);
    session.close();
  }
}));

test("a kept sound in use when the film fails is named beside the version, so the server converts it, and a film that fails on is not asked for again", withTimers(async () => {
  const version = { versionId: "version", trackId: null };
  const inKeptFrench = (plain: Playback) => ({ ...streaming("flac", "as-it-is", "fr")(plain), selectedAudioTrackId: "fr", keptChoice: { audio: "used" } });
  // The version may have failed before, in another sound.
  for (const failedBefore of [[], [version]]) {
    const { started, states, session } = await openSaved({ languages: undefined, answer: inKeptFrench }, [...failedBefore]);
    await session.videoFailed(3);
    await settle();
    assert.equal(started[1]?.audioTrackId, undefined);
    assert.deepEqual(started[1]?.device.cannotPlay, [version, { versionId: "version", trackId: "fr" }]);
    assert.equal(states.at(-1)?.status, "playing");

    await session.videoFailed(3);
    await settle();
    assert.equal(started.length, 2);
    assert.equal(states.at(-1)?.status, "failed");
    session.close();
  }
}));

test("a subtitle pick never changes the sound: where the languages were read late, no language goes with it", withTimers(async () => {
  const { started, session } = await openSaved({ failLanguages: (count) => count === 0, answer: answeringIn("en") });
  assert.equal(started[0]?.preferredAudioLanguage, undefined);
  assert.equal(await session.chooseSubtitles("sdh"), "playing");
  assert.deepEqual(asked(started[1]), { audio: undefined, language: undefined, version: "version" });
  session.close();
}));

test("a title page's picks go with that Play and its restarts", withTimers(async () => {
  const { server, started } = fakeServer();
  const session = createSession({ titleId: "film", audioTrackId: "french", subtitleTrackId: "sdh" }, server, () => undefined, [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  assert.equal(started[0]?.audioTrackId, "french");
  assert.equal(started[0]?.subtitleTrackId, "sdh");

  // A pick of the audio column plays from where the film is, and keeps the title page's subtitle pick with it.
  session.chooseAudio("english");
  await settle();
  assert.equal(started[1]?.audioTrackId, "english");
  assert.equal(started[1]?.subtitleTrackId, "sdh");
  session.close();
}));

test("a title page's pick the server refuses leaves the film playing with the server's own choice, and its row says so", withTimers(async () => {
  const { server, started } = fakeServer({ refusePick: () => true });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film", audioTrackId: "french", subtitleTrackId: "sdh" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();

  assert.equal(started.length, 2);
  assert.equal(started[0]?.audioTrackId, "french");
  assert.equal(started[0]?.subtitleTrackId, "sdh");
  assert.equal(started[1]?.audioTrackId, undefined);
  assert.equal(started[1]?.subtitleTrackId, undefined);
  assert.equal(states.at(-1)?.status, "playing");
  assert.equal(playingAudio(states)?.refusedId, "french");
  // A refused subtitle pick says so too, though the player's subtitle rows are the stream's own.
  assert.equal(refusedSubtitles(states), "sdh");
  session.close();
}));

function playingSubtitles(states: readonly SessionState[]) {
  const state = states.at(-1);
  return state?.status === "playing" ? state.subtitles : undefined;
}

function playingSource(states: readonly SessionState[]) {
  const state = states.at(-1);
  return state?.status === "playing" ? state.source : undefined;
}

test("a subtitle turned on and changed plays each from where the film is, with the audio pick in force; off sends no Play", withTimers(async () => {
  const { server, started, ended } = fakeServer();
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film", audioTrackId: "french" }, server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  assert.equal(playingSubtitles(states)?.pickedId, undefined);

  video.currentTime = 12;
  assert.equal(await session.chooseSubtitles("sdh"), "playing");
  assert.deepEqual({ startMs: started[1]?.startMs, audio: started[1]?.audioTrackId, subtitle: started[1]?.subtitleTrackId }, { startMs: 12_000, audio: "french", subtitle: "sdh" });
  assert.equal(playingSubtitles(states)?.pickedId, "sdh");

  assert.equal(await session.chooseSubtitles("english"), "playing");
  assert.equal(started[2]?.subtitleTrackId, "english");
  assert.deepEqual(ended.map((end) => end.id), ["p1", "p2"]);

  // Off keeps the playback: no Play, no end.
  session.clearSubtitlePick();
  await settle();
  assert.equal(started.length, 3);
  assert.deepEqual(ended.map((end) => end.id), ["p1", "p2"]);
  assert.equal(states.at(-1)?.status, "playing");

  // A restart by itself carries no subtitle, and keeps the audio pick.
  session.retry(false);
  await settle();
  assert.equal(started[3]?.subtitleTrackId, undefined);
  assert.equal(started[3]?.audioTrackId, "french");
  session.close();
}));

test("a picked subtitle's playback takes over only once its WebVTT is in, at the place the film has reached", withTimers(async () => {
  let release: (text: string | undefined) => void = () => undefined;
  const { server, started, ended } = fakeServer({ subtitleText: () => new Promise((resolve) => (release = resolve)) });
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  const before = playingSource(states);

  video.currentTime = 12;
  const outcome = session.chooseSubtitles("sdh");
  await settle();
  // Asked, answered, and still loading: the film before it plays on, and the pick is on its way.
  assert.equal(started[1]?.startMs, 12_000);
  assert.equal(playingSource(states), before);
  assert.equal(ended.length, 0);
  assert.equal(playingSubtitles(states)?.pendingId, "sdh");
  // Alone, it keeps the mark on the subtitle before it until it loads.
  assert.equal(playingSubtitles(states)?.joinedId, undefined);

  video.currentTime = 14;
  release("WEBVTT\n\n00:00.000 --> 00:01.000\nHello");
  assert.equal(await outcome, "playing");
  const after = playingSource(states);
  assert.notEqual(after, before);
  assert.deepEqual(ended.map((end) => end.id), ["p1"]);
  assert.equal(after?.start?.at, 14);
  assert.deepEqual(after?.subtitles.map((subtitle) => subtitle.fetched?.text), ["WEBVTT\n\n00:00.000 --> 00:01.000\nHello"]);
  assert.equal(playingSubtitles(states)?.pendingId, undefined);
  session.close();
}));

test("a picked subtitle whose WebVTT has yet to come takes over without it, saying how long it has been waited for", withTimers(async () => {
  let release: (text: string | undefined) => void = () => undefined;
  const { server } = fakeServer({ subtitleText: () => new Promise((resolve) => (release = resolve)) });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();

  const outcome = session.chooseSubtitles("sdh");
  await settle();
  mock.timers.tick(1_800);
  release(undefined);
  assert.equal(await outcome, "playing");
  assert.deepEqual(playingSource(states)?.subtitles.map(({ selected, fetched, waitedMs }) => ({ selected, fetched, waitedMs })), [{ selected: true, fetched: undefined, waitedMs: 1_800 }]);
  session.close();
}));

test("closing the player while a picked subtitle's WebVTT is applying cancels the fetch, ends its Play, and changes no state", withTimers(async () => {
  let aborted = false;
  const { server, started, ended } = fakeServer({
    subtitleText: (_link, signal) => new Promise((resolve) => {
      signal.addEventListener("abort", () => {
        aborted = true;
        resolve(undefined);
      }, { once: true });
    }),
  });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();

  const outcome = session.chooseSubtitles("sdh");
  await settle();
  assert.equal(started.length, 2);
  assert.equal(ended.length, 0);
  assert.equal(playingSubtitles(states)?.pendingId, "sdh");
  const statesBeforeClose = states.length;

  session.close();
  assert.equal(aborted, true);
  assert.equal(await outcome, "overtaken");
  await settle();
  assert.deepEqual(ended.map((end) => end.id), ["p2", "p1"]);
  assert.equal(states.length, statesBeforeClose);
}));

test("a subtitle Play answer that arrives after close ends its playback and plays nothing", withTimers(async () => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (release = resolve));
  let asked = 0;
  let sawSecond: () => void = () => undefined;
  const secondAsked = new Promise<void>((resolve) => (sawSecond = resolve));
  const { server, started, ended } = fakeServer();
  const delayed: PlaybackServer = {
    ...server,
    start: async (request) => {
      asked += 1;
      if (asked === 2) {
        sawSecond();
        await held;
      }
      return server.start(request);
    },
  };
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, delayed, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();

  const outcome = session.chooseSubtitles("sdh");
  await secondAsked;
  const statesBeforeClose = states.length;
  session.close();
  release();
  assert.equal(await outcome, "overtaken");
  await settle();

  assert.equal(started.length, 2);
  assert.deepEqual(ended.map((end) => end.id).sort(), ["p1", "p2"]);
  assert.equal(states.length, statesBeforeClose);
}));

test("off while a subtitle pick is on its way drops the pick and ends its playback, with no Play of its own", withTimers(async () => {
  let release: (text: string | undefined) => void = () => undefined;
  const { server, started, ended } = fakeServer({ subtitleText: () => new Promise((resolve) => (release = resolve)) });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  const before = playingSource(states);

  const outcome = session.chooseSubtitles("sdh");
  await settle();
  session.clearSubtitlePick();
  release("WEBVTT");
  assert.equal(await outcome, "overtaken");
  await settle();
  assert.equal(started.length, 2);
  assert.deepEqual(ended.map((end) => end.id), ["p2"]);
  assert.equal(playingSource(states), before);
  assert.equal(playingSubtitles(states)?.pendingId, undefined);
  session.close();
}));

test("a subtitle pick the server doesn't play, for any reason, keeps the film playing as it was with subtitles off, and names the track", withTimers(async () => {
  const answers: CatalogResult<Playback>[] = [
    { kind: "refused", reason: "track-unavailable", action: "choose-another" },
    { kind: "refused", reason: "too-busy", action: "retry" },
    { kind: "refused", reason: "unavailable", action: "retry" },
    { kind: "refused", reason: "a-reason-from-a-newer-server", action: "retry" },
    { kind: "failed" },
    // A delivery this app never stated: that playback ends, and this one plays on.
    { kind: "ok", value: { ...playback("new", 0), delivery: "a-delivery-from-a-newer-server" } },
  ];
  for (const answer of answers) {
    const { server, started, ended } = fakeServer({ subtitleAnswer: () => answer });
    const states: SessionState[] = [];
    const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
    session.attach(new FakeVideo());
    session.open();
    await settle();
    const before = playingSource(states);
    assert.equal(await session.chooseSubtitles("sdh"), "off");
    await settle();

    assert.equal(started.length, 2);
    assert.deepEqual(ended.map((end) => end.id), answer.kind === "ok" ? ["new"] : []);
    assert.equal(states.at(-1)?.status, "playing");
    assert.equal(playingSource(states), before);
    assert.equal(playingSubtitles(states)?.refusedId, "sdh");

    // Another choice says nothing of it any more.
    session.clearSubtitlePick();
    assert.equal(playingSubtitles(states)?.refusedId, undefined);
    session.close();
  }
}));

test("an audio pick the server refuses for any reason, or never answers, keeps the film playing and names the track; a later pick plays", withTimers(async () => {
  const tooSlow: CatalogResult<Playback> = { kind: "refused", reason: "machines-too-slow", action: "choose-another" };
  const answers: (CatalogResult<Playback> | undefined)[] = [tooSlow, { kind: "failed" }, { kind: "refused", reason: "too-busy", action: "retry" }];
  for (const answer of answers) {
    let instead: CatalogResult<Playback> | undefined;
    const { server, started, ended } = fakeServer();
    const picking: PlaybackServer = { ...server, start: async (request) => (instead && request.audioTrackId !== undefined ? instead : server.start(request)) };
    const states: SessionState[] = [];
    const session = createSession({ titleId: "film" }, picking, (state) => states.push(state), [], origin);
    session.attach(new FakeVideo());
    session.open();
    await settle();
    const sourceBefore = playingSource(states);
    instead = answer;
    session.chooseAudio("french");
    await settle();

    // The film plays on from the same source, the playback it would replace never ended, and the row says so.
    assert.equal(states.at(-1)?.status, "playing", JSON.stringify(answer));
    assert.equal(playingSource(states), sourceBefore);
    assert.deepEqual(ended, []);
    assert.equal(playingAudio(states)?.refusedId, "french", JSON.stringify(answer));

    // Picked again once the server can, the track plays and the note goes.
    instead = undefined;
    session.chooseAudio("french");
    await settle();
    assert.equal(started.at(-1)?.audioTrackId, "french");
    assert.equal(states.at(-1)?.status, "playing");
    assert.equal(playingAudio(states)?.refusedId, undefined);
    session.close();
  }
}));

// A refusal that isn't about the pick says something about the film or the app, so it reaches the viewer as it does for
// any Play; only a pick the server can't send now leaves the film as it was.
const refusalsAboutTheFilm: readonly Extract<CatalogResult<Playback>, { kind: "refused" }>[] = [
  { kind: "refused", reason: "title-not-found", action: "reload" },
  { kind: "refused", reason: "film-gone", action: "reload" },
  { kind: "refused", reason: "version-not-found", action: "reload" },
  { kind: "refused", reason: "wrong-origin", action: "ask-operator" },
  { kind: "refused", reason: "invalid-request", action: "update-app" },
  { kind: "refused", reason: "not-signed-in", action: "sign-in" },
];

test("an audio pick refused for a reason about the film or the app ends the film with that reason", withTimers(async () => {
  for (const refusal of refusalsAboutTheFilm) {
    const { server } = fakeServer();
    const picking: PlaybackServer = { ...server, start: async (request) => (request.audioTrackId !== undefined ? refusal : server.start(request)) };
    const states: SessionState[] = [];
    const session = createSession({ titleId: "film" }, picking, (state) => states.push(state), [], origin);
    session.attach(new FakeVideo());
    session.open();
    await settle();
    session.chooseAudio("french");
    await settle();

    assert.deepEqual(states.at(-1), { status: "refused", reason: refusal.reason, action: refusal.action }, refusal.reason);
    session.close();
  }
}));

// At the account limit the live playback being replaced is the one holding the place, so its replacement is
// refused until it ends; the pick then plays, from playing and paused alike.
test("at the account playback limit an audio pick ends the playback it replaces and plays the chosen track, playing and paused", withTimers(async () => {
  for (const paused of [false, true]) {
    const { server, started, ended } = fakeServer({ accountLimit: 1 });
    const states: SessionState[] = [];
    const video = new FakeVideo();
    const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
    session.attach(video);
    session.open();
    await settle();
    video.currentTime = 12;
    session.filmHeld(undefined);
    video.paused = paused;
    session.chooseAudio("french");
    await settle();

    // The first replacement Play is refused at the limit, the second plays after the old playback ends.
    assert.equal(started.length, 3);
    assert.equal(started[1]?.audioTrackId, "french");
    assert.equal(started[2]?.audioTrackId, "french");
    assert.equal(started[2]?.startMs, 12_000);
    assert.deepEqual(ended.map((end) => end.id), ["p1"]);
    assert.ok(states.every((state) => state.status === "playing"));
    assert.equal(playingAudio(states)?.refusedId, undefined);
    assert.equal(playingSource(states)?.start?.paused, paused);
    session.close();
  }
}));

test("at the account playback limit a subtitle pick ends the playback it replaces and plays the chosen track, playing and paused", withTimers(async () => {
  for (const paused of [false, true]) {
    const { server, started, ended } = fakeServer({ accountLimit: 1 });
    const states: SessionState[] = [];
    const video = new FakeVideo();
    const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
    session.attach(video);
    session.open();
    await settle();
    video.currentTime = 12;
    video.paused = paused;
    assert.equal(await session.chooseSubtitles("sdh"), "playing");
    await settle();

    assert.equal(started.length, 3);
    assert.equal(started[1]?.subtitleTrackId, "sdh");
    assert.equal(started[2]?.subtitleTrackId, "sdh");
    assert.equal(started[2]?.startMs, 12_000);
    assert.deepEqual(ended.map((end) => end.id), ["p1"]);
    assert.ok(states.every((state) => state.status === "playing"));
    assert.equal(playingSubtitles(states)?.pickedId, "sdh");
    assert.equal(playingSubtitles(states)?.refusedId, undefined);
    assert.equal(playingSubtitles(states)?.pendingId, undefined);
    session.close();
  }
}));

// A track the server can't send is refused as unavailable before the limit is judged, so the current playback
// is never ended for it, at the limit as away from it.
test("a track-unavailable pick at the account playback limit keeps the current playback and names the refused track", withTimers(async () => {
  const audioFake = fakeServer({ accountLimit: 1, refusePick: () => true });
  const audioStates: SessionState[] = [];
  const audioSession = createSession({ titleId: "film" }, audioFake.server, (state) => audioStates.push(state), [], origin);
  audioSession.attach(new FakeVideo());
  audioSession.open();
  await settle();
  const audioBefore = playingSource(audioStates);
  audioSession.chooseAudio("french");
  await settle();
  assert.equal(audioFake.started.length, 2);
  assert.deepEqual(audioFake.ended, []);
  assert.equal(audioStates.at(-1)?.status, "playing");
  assert.equal(playingSource(audioStates), audioBefore);
  assert.equal(playingAudio(audioStates)?.refusedId, "french");
  audioSession.close();

  const subtitleFake = fakeServer({ accountLimit: 1, refusePick: () => true });
  const subtitleStates: SessionState[] = [];
  const subtitleSession = createSession({ titleId: "film" }, subtitleFake.server, (state) => subtitleStates.push(state), [], origin);
  subtitleSession.attach(new FakeVideo());
  subtitleSession.open();
  await settle();
  const subtitleBefore = playingSource(subtitleStates);
  assert.equal(await subtitleSession.chooseSubtitles("sdh"), "off");
  await settle();
  assert.equal(subtitleFake.started.length, 2);
  assert.deepEqual(subtitleFake.ended, []);
  assert.equal(subtitleStates.at(-1)?.status, "playing");
  assert.equal(playingSource(subtitleStates), subtitleBefore);
  assert.equal(playingSubtitles(subtitleStates)?.refusedId, "sdh");
  subtitleSession.close();
}));

// The account-limit retry's Play (the third asked) held until the test lets it go.
function gatedRetry(server: PlaybackServer) {
  let releasePlay = () => undefined as void;
  const held = new Promise<void>((resolve) => (releasePlay = resolve));
  let sawRetry = () => undefined as void;
  const retryAsked = new Promise<void>((resolve) => (sawRetry = resolve));
  let asked = 0;
  const gated: PlaybackServer = {
    ...server,
    start: async (request) => {
      asked += 1;
      if (asked === 3) {
        sawRetry();
        await held;
      }
      return server.start(request);
    },
  };
  return { gated, retryAsked, letRetryPlay: () => releasePlay() };
}

function assertEndedOnceEach(ended: readonly { id: string }[], ...ids: string[]) {
  const counts = new Map<string, number>();
  for (const end of ended) counts.set(end.id, (counts.get(end.id) ?? 0) + 1);
  for (const id of ids) assert.equal(counts.get(id), 1, `${id} ended ${counts.get(id) ?? 0} times`);
  assert.equal(new Set(ended.map((end) => end.id)).size, ended.length, "a playback was ended twice");
}

function assertNoReportOn(reports: readonly { id: string }[], id: string) {
  assert.ok(reports.every((report) => report.id !== id), `a report went out for ended ${id}`);
}

// The limit frees the place, then the second Play is refused as track-unavailable: the replaced playback is
// already ended, so the film says why it ended and Try again keeps the pick.
test("at the account limit a second Play refused as track-unavailable ends as refused, keeping the pick for Try again", withTimers(async () => {
  const unavailableSecond: CatalogResult<Playback> = { kind: "refused", reason: "track-unavailable", action: "choose-another" };
  const refusal = (count: number) => (count === 2 ? unavailableSecond : undefined);

  const audioFake = fakeServer({ accountLimit: 1, startRefusal: refusal });
  const audioStates: SessionState[] = [];
  const audioSession = createSession({ titleId: "film" }, audioFake.server, (state) => audioStates.push(state), [], origin);
  audioSession.attach(new FakeVideo());
  audioSession.open();
  await settle();
  audioSession.chooseAudio("french");
  await settle();
  assert.equal(audioFake.started.length, 3);
  assertEndedOnceEach(audioFake.ended, "p1");
  assert.deepEqual(audioStates.at(-1), { status: "refused", reason: "track-unavailable", action: "choose-another" });
  audioSession.retry(false);
  await settle();
  assert.equal(audioFake.started.at(-1)?.audioTrackId, "french");
  assert.equal(audioStates.at(-1)?.status, "playing");
  audioSession.close();

  const subtitleFake = fakeServer({ accountLimit: 1, startRefusal: refusal });
  const subtitleStates: SessionState[] = [];
  const subtitleSession = createSession({ titleId: "film" }, subtitleFake.server, (state) => subtitleStates.push(state), [], origin);
  subtitleSession.attach(new FakeVideo());
  subtitleSession.open();
  await settle();
  assert.equal(await subtitleSession.chooseSubtitles("sdh"), "overtaken");
  await settle();
  assert.equal(subtitleFake.started.length, 3);
  assertEndedOnceEach(subtitleFake.ended, "p1");
  assert.deepEqual(subtitleStates.at(-1), { status: "refused", reason: "track-unavailable", action: "choose-another" });
  subtitleSession.retry(false);
  await settle();
  assert.equal(subtitleFake.started.at(-1)?.subtitleTrackId, "sdh");
  assert.equal(subtitleStates.at(-1)?.status, "playing");
  assert.equal(playingSubtitles(subtitleStates)?.pickedId, "sdh");
  subtitleSession.close();
}));

// Any other second refusal, the limit again included, asks no third Play of this pick: the film ends as refused
// or failed with the pick kept, and the ended playback is ended once only.
test("at the account limit a second Play refused for any other reason asks once only and ends once", withTimers(async () => {
  const cases: { kind: "audio" | "subtitles"; answer: CatalogResult<Playback>; last: SessionState }[] = [
    { kind: "audio", answer: { kind: "refused", reason: "account-stream-limit", action: "retry" }, last: { status: "refused", reason: "account-stream-limit", action: "retry" } },
    { kind: "audio", answer: { kind: "failed" }, last: { status: "failed" } },
    { kind: "subtitles", answer: { kind: "refused", reason: "too-busy", action: "retry" }, last: { status: "refused", reason: "too-busy", action: "retry" } },
    { kind: "subtitles", answer: { kind: "failed" }, last: { status: "failed" } },
  ];
  for (const { kind, answer, last } of cases) {
    const { server, started, ended, reports } = fakeServer({
      accountLimit: 1,
      startRefusal: (count) => (count === 2 ? answer : undefined),
    });
    const states: SessionState[] = [];
    const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
    session.attach(new FakeVideo());
    session.open();
    await settle();
    if (kind === "audio") {
      session.chooseAudio("french");
      await settle();
    } else {
      assert.equal(await session.chooseSubtitles("sdh"), "overtaken");
      await settle();
    }
    assert.equal(started.length, 3);
    assertEndedOnceEach(ended, "p1");
    assertNoReportOn(reports, "p1");
    assert.deepEqual(states.at(-1), last);

    session.retry(false);
    await settle();
    assert.equal(started.at(-1)?.audioTrackId, kind === "audio" ? "french" : undefined);
    assert.equal(started.at(-1)?.subtitleTrackId, kind === "subtitles" ? "sdh" : undefined);
    assert.equal(states.at(-1)?.status, "playing");
    session.close();
  }
}));

// Turning subtitles off while the retry Play is still asked: the pick is dropped, its answer's playback ends,
// and the film plays again from the same place with no subtitle, never showing the ended playback as playing.
test("turning subtitles off while the account-limit retry Play is asked plays again without the pick", withTimers(async () => {
  const fake = fakeServer({ accountLimit: 1 });
  const { gated, retryAsked, letRetryPlay } = gatedRetry(fake.server);
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, gated, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 12;
  const outcome = session.chooseSubtitles("sdh");
  await retryAsked;
  assertEndedOnceEach(fake.ended, "p1");
  const shownBeforeOff = states.length;
  session.clearSubtitlePick();
  assert.equal(states.length, shownBeforeOff);
  letRetryPlay();
  assert.equal(await outcome, "overtaken");
  await settle();
  assertEndedOnceEach(fake.ended, "p1", "p3");
  assertNoReportOn(fake.reports, "p1");
  assert.equal(fake.started.at(-1)?.subtitleTrackId, undefined);
  assert.equal(fake.started.at(-1)?.startMs, 12_000);
  assert.equal(states.at(-1)?.status, "playing");
  assert.equal(playingSubtitles(states)?.pickedId, undefined);
  assert.equal(playingSubtitles(states)?.pendingId, undefined);
  session.close();
}));

test("turning subtitles off while the account-limit pick's subtitle loads plays again without the pick", withTimers(async () => {
  let releaseText: (text: string) => void = () => undefined;
  const { server, started, ended, reports } = fakeServer({
    accountLimit: 1,
    subtitleText: () => new Promise<string>((resolve) => (releaseText = resolve)),
  });
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 12;
  const outcome = session.chooseSubtitles("sdh");
  await settle();
  assert.equal(started.length, 3);
  assertEndedOnceEach(ended, "p1");
  const shownBeforeOff = states.length;
  session.clearSubtitlePick();
  assert.equal(states.length, shownBeforeOff);
  releaseText("WEBVTT");
  assert.equal(await outcome, "overtaken");
  await settle();
  assertEndedOnceEach(ended, "p1", "p3");
  assertNoReportOn(reports, "p1");
  assert.equal(started.at(-1)?.subtitleTrackId, undefined);
  assert.equal(started.at(-1)?.startMs, 12_000);
  assert.equal(states.at(-1)?.status, "playing");
  assert.equal(playingSubtitles(states)?.pickedId, undefined);
  session.close();
}));

// Leaving while the retry Play is still asked or its subtitle loads ends the answer's playback, sends no
// report or second end for the playback the limit already ended, and says nothing more.
test("leaving while the account-limit retry Play is asked or its subtitle loads ends only the new playback", withTimers(async () => {
  const askedFake = fakeServer({ accountLimit: 1 });
  const { gated, retryAsked, letRetryPlay } = gatedRetry(askedFake.server);
  const askedStates: SessionState[] = [];
  const askedSession = createSession({ titleId: "film" }, gated, (state) => askedStates.push(state), [], origin);
  askedSession.attach(new FakeVideo());
  askedSession.open();
  await settle();
  const askedOutcome = askedSession.chooseSubtitles("sdh");
  await retryAsked;
  const askedShown = askedStates.length;
  askedSession.close();
  letRetryPlay();
  assert.equal(await askedOutcome, "overtaken");
  await settle();
  assertEndedOnceEach(askedFake.ended, "p1", "p3");
  assertNoReportOn(askedFake.reports, "p1");
  assert.equal(askedStates.length, askedShown);

  let releaseText: (text: string) => void = () => undefined;
  const loadingFake = fakeServer({
    accountLimit: 1,
    subtitleText: () => new Promise<string>((resolve) => (releaseText = resolve)),
  });
  const loadingStates: SessionState[] = [];
  const loadingSession = createSession({ titleId: "film" }, loadingFake.server, (state) => loadingStates.push(state), [], origin);
  loadingSession.attach(new FakeVideo());
  loadingSession.open();
  await settle();
  const loadingOutcome = loadingSession.chooseSubtitles("sdh");
  await settle();
  const loadingShown = loadingStates.length;
  loadingSession.close();
  releaseText("WEBVTT");
  assert.equal(await loadingOutcome, "overtaken");
  await settle();
  assertEndedOnceEach(loadingFake.ended, "p1", "p3");
  assertNoReportOn(loadingFake.reports, "p1");
  assert.equal(loadingStates.length, loadingShown);
}));

// A newer pick during the retry Play or its subtitle load takes over truthfully: the ended playback is ended
// once, reported on never, and the film ends playing, with the canceled pick's answer playback ended.
test("a newer audio pick while the account-limit retry is in flight plays truthfully", withTimers(async () => {
  const askedFake = fakeServer({ accountLimit: 1 });
  const { gated, retryAsked, letRetryPlay } = gatedRetry(askedFake.server);
  const askedStates: SessionState[] = [];
  const askedSession = createSession({ titleId: "film" }, gated, (state) => askedStates.push(state), [], origin);
  askedSession.attach(new FakeVideo());
  askedSession.open();
  await settle();
  const askedOutcome = askedSession.chooseSubtitles("sdh");
  await retryAsked;
  askedSession.chooseAudio("german");
  await settle();
  letRetryPlay();
  // The audio pick carries the subtitle pick it overtook, so that one ends as the audio pick's Play does.
  assert.equal(await askedOutcome, "playing");
  await settle();
  assertEndedOnceEach(askedFake.ended, "p1", "p3");
  assertNoReportOn(askedFake.reports, "p1");
  assert.equal(askedStates.at(-1)?.status, "playing");
  assert.deepEqual(askedFake.started.at(-1), { ...askedFake.started.at(-1), audioTrackId: "german", subtitleTrackId: "sdh" });
  askedSession.close();

  let releaseText: (text: string) => void = () => undefined;
  const loadingFake = fakeServer({
    accountLimit: 1,
    subtitleText: () => new Promise<string>((resolve) => (releaseText = resolve)),
  });
  const loadingStates: SessionState[] = [];
  const loadingSession = createSession({ titleId: "film" }, loadingFake.server, (state) => loadingStates.push(state), [], origin);
  loadingSession.attach(new FakeVideo());
  loadingSession.open();
  await settle();
  const loadingOutcome = loadingSession.chooseSubtitles("sdh");
  await settle();
  loadingSession.chooseAudio("german");
  await settle();
  releaseText("WEBVTT");
  // The audio pick's Play carries the subtitle too, so its WebVTT loads again.
  await settle();
  releaseText("WEBVTT");
  assert.equal(await loadingOutcome, "playing");
  await settle();
  assertEndedOnceEach(loadingFake.ended, "p1", "p3");
  assertNoReportOn(loadingFake.reports, "p1");
  assert.equal(loadingStates.at(-1)?.status, "playing");
  assert.equal(loadingFake.started.at(-1)?.audioTrackId, "german");
  assert.equal(loadingFake.started.at(-1)?.subtitleTrackId, "sdh");
  loadingSession.close();
}));

// Try again during the retry Play or its subtitle load plays again at once: the ended playback stays ended
// once and unreported, its replacement answer is ended, and the film ends playing the newest Play.
test("Try again while the account-limit retry is in flight plays truthfully", withTimers(async () => {
  const askedFake = fakeServer({ accountLimit: 1 });
  const { gated, retryAsked, letRetryPlay } = gatedRetry(askedFake.server);
  const askedStates: SessionState[] = [];
  const askedSession = createSession({ titleId: "film" }, gated, (state) => askedStates.push(state), [], origin);
  askedSession.attach(new FakeVideo());
  askedSession.open();
  await settle();
  const askedOutcome = askedSession.chooseSubtitles("sdh");
  await retryAsked;
  askedSession.retry(false);
  await settle();
  letRetryPlay();
  assert.equal(await askedOutcome, "overtaken");
  await settle();
  assertEndedOnceEach(askedFake.ended, "p1", "p3");
  assertNoReportOn(askedFake.reports, "p1");
  assert.equal(askedStates.at(-1)?.status, "playing");
  askedSession.close();

  let releaseText: (text: string) => void = () => undefined;
  const loadingFake = fakeServer({
    accountLimit: 1,
    subtitleText: () => new Promise<string>((resolve) => (releaseText = resolve)),
  });
  const loadingStates: SessionState[] = [];
  const loadingSession = createSession({ titleId: "film" }, loadingFake.server, (state) => loadingStates.push(state), [], origin);
  loadingSession.attach(new FakeVideo());
  loadingSession.open();
  await settle();
  const loadingOutcome = loadingSession.chooseSubtitles("sdh");
  await settle();
  loadingSession.retry(false);
  await settle();
  releaseText("WEBVTT");
  assert.equal(await loadingOutcome, "overtaken");
  await settle();
  assertEndedOnceEach(loadingFake.ended, "p1", "p3");
  assertNoReportOn(loadingFake.reports, "p1");
  assert.equal(loadingStates.at(-1)?.status, "playing");
  loadingSession.close();
}));

// An end lands late, as a real one does: turning subtitles off while the retry Play is asked ends the canceled
// answer's playback and waits for that end to land before the film plays again, so the next Play never meets
// the canceled playback still holding the only place.
test("turning subtitles off waits for the canceled retry answer's end to land before playing again", withTimers(async () => {
  let releaseEnd = () => undefined as void;
  const endHeld = new Promise<void>((resolve) => (releaseEnd = resolve));
  let endCount = 0;
  const fake = fakeServer({
    accountLimit: 1,
    holdEnd: () => {
      endCount += 1;
      return endCount === 1 ? undefined : endHeld;
    },
  });
  const { gated, retryAsked, letRetryPlay } = gatedRetry(fake.server);
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, gated, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 12;
  const outcome = session.chooseSubtitles("sdh");
  await retryAsked;
  session.clearSubtitlePick();
  letRetryPlay();
  await settle();
  // The canceled answer's end is asked for but has not landed: no replacement Play yet.
  assertEndedOnceEach(fake.ended, "p1", "p3");
  assert.equal(fake.started.length, 3);
  releaseEnd();
  assert.equal(await outcome, "overtaken");
  await settle();
  assert.equal(fake.started.length, 4);
  assert.equal(fake.started.at(-1)?.subtitleTrackId, undefined);
  assert.equal(fake.started.at(-1)?.startMs, 12_000);
  assert.equal(states.at(-1)?.status, "playing");
  assertNoReportOn(fake.reports, "p1");
  session.close();
}));

// Try again while the pick's subtitle loads waits for the applying playback's end to land before asking, so
// no refused state shows for the place that playback still held.
test("Try again while the account-limit pick's subtitle loads waits for its end and never shows refused", withTimers(async () => {
  let releaseText: (text: string) => void = () => undefined;
  let releaseEnd = () => undefined as void;
  const endHeld = new Promise<void>((resolve) => (releaseEnd = resolve));
  let endCount = 0;
  const { server, started, ended, reports } = fakeServer({
    accountLimit: 1,
    subtitleText: () => new Promise<string>((resolve) => (releaseText = resolve)),
    holdEnd: () => {
      endCount += 1;
      return endCount === 1 ? undefined : endHeld;
    },
  });
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 12;
  const outcome = session.chooseSubtitles("sdh");
  await settle();
  assert.equal(started.length, 3);
  session.retry(false);
  await settle();
  // Try again's Play waits behind the pick still loading: not asked yet, and nothing was refused.
  assertEndedOnceEach(ended, "p1");
  assert.equal(started.length, 3);
  assert.ok(states.every((state) => state.status === "playing"));
  releaseText("WEBVTT");
  await settle();
  // The canceled pick's answer playback ends, but its end has not landed: still no next Play.
  assertEndedOnceEach(ended, "p1", "p3");
  assert.equal(started.length, 3);
  releaseEnd();
  assert.equal(await outcome, "overtaken");
  await settle();
  assert.equal(started.length, 4);
  assert.equal(states.at(-1)?.status, "playing");
  assertEndedOnceEach(ended, "p1", "p3");
  assertNoReportOn(reports, "p1");
  assert.ok(states.every((state) => state.status === "playing"));
  session.close();
}));

// A newer pick asked while the retry Play is still in flight owns settling: the canceled pick ending and
// settling asks no Play of its own, and the newer pick then plays in its chosen track.
test("a newer pick in flight is not overtaken by settling the canceled account-limit pick", withTimers(async () => {
  const fake = fakeServer({ accountLimit: 1 });
  let releaseThird = () => undefined as void;
  let releaseFourth = () => undefined as void;
  const thirdHeld = new Promise<void>((resolve) => (releaseThird = resolve));
  const fourthHeld = new Promise<void>((resolve) => (releaseFourth = resolve));
  let sawThird = () => undefined as void;
  let sawFourth = () => undefined as void;
  const thirdAsked = new Promise<void>((resolve) => (sawThird = resolve));
  const fourthAsked = new Promise<void>((resolve) => (sawFourth = resolve));
  let askedCount = 0;
  const gated: PlaybackServer = {
    ...fake.server,
    start: async (request) => {
      askedCount += 1;
      const count = askedCount;
      if (count === 3) {
        sawThird();
        await thirdHeld;
      }
      if (count === 4) {
        sawFourth();
        await fourthHeld;
      }
      return fake.server.start(request);
    },
  };
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, gated, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  const outcome = session.chooseSubtitles("sdh");
  await thirdAsked;
  session.chooseAudio("german");
  releaseThird();
  await fourthAsked;
  await settle();
  // Settling the canceled pick asked no Play of its own: only the newer pick's gated Play comes next.
  assert.equal(fake.started.length, 3);
  releaseFourth();
  // The subtitle pick the newer one carried ends as the newer one's Play does.
  assert.equal(await outcome, "playing");
  await settle();
  assert.equal(fake.started.length, 4);
  assert.equal(fake.started.at(-1)?.audioTrackId, "german");
  assert.equal(fake.started.at(-1)?.subtitleTrackId, "sdh");
  assert.equal(states.at(-1)?.status, "playing");
  assertEndedOnceEach(fake.ended, "p1", "p3");
  assertNoReportOn(fake.reports, "p1");
  session.close();
}));

// A report sent before the limit ended its playback answers late, while the retry Play is still asked: it
// says nothing, so the pick plays in its chosen track and no Play of its own is asked for the report.
test("a late report answer for the playback the account limit ended does not cancel the pick", withTimers(async () => {
  let releaseReport = () => undefined as void;
  const reportHeld = new Promise<void>((resolve) => (releaseReport = resolve));
  const fake = fakeServer({
    accountLimit: 1,
    holdReport: (count) => (count === 0 ? reportHeld : undefined),
    reportAnswer: (count) => (count === 0 ? playAgain : { kind: "live", endsSoon: false }),
  });
  const { gated, retryAsked, letRetryPlay } = gatedRetry(fake.server);
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, gated, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.paused = true;
  video.dispatchEvent(new Event("pause"));
  await settle();
  assert.deepEqual(fake.reports.map((report) => report.id), ["p1"]);
  session.chooseAudio("french");
  await retryAsked;
  releaseReport();
  await settle();
  assert.equal(fake.started.length, 2);
  assert.ok(states.every((state) => state.status === "playing"));
  letRetryPlay();
  await settle();
  assert.equal(fake.started.length, 3);
  assert.equal(fake.started.at(-1)?.audioTrackId, "french");
  assert.equal(states.at(-1)?.status, "playing");
  assertEndedOnceEach(fake.ended, "p1");
  assert.deepEqual(fake.reports.map((report) => report.id), ["p1"]);
  session.close();
}));

// Two audio picks at the limit with the first end still landing: the second pick waits for the real end
// before asking, so it plays in its track instead of staying refused for the first pick's place.
test("a second audio pick at the limit waits for the first end to land and plays its track", withTimers(async () => {
  let releaseEnd = () => undefined as void;
  const endHeld = new Promise<void>((resolve) => (releaseEnd = resolve));
  let endCount = 0;
  const { server, started, ended, reports } = fakeServer({
    accountLimit: 1,
    holdEnd: () => {
      endCount += 1;
      return endCount === 1 ? endHeld : undefined;
    },
  });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  session.chooseAudio("french");
  await settle();
  // The first pick's end is asked for but has not landed: its retry Play is not asked yet.
  assertEndedOnceEach(ended, "p1");
  assert.equal(started.length, 2);
  session.chooseAudio("german");
  await settle();
  assert.equal(started.length, 2);
  releaseEnd();
  await settle();
  assert.equal(started.at(-1)?.audioTrackId, "german");
  assert.equal(states.at(-1)?.status, "playing");
  assertEndedOnceEach(ended, "p1");
  assertNoReportOn(reports, "p1");
  session.close();
}));

// The account limit ended the first pick's playback, then subtitles are turned off, canceling the newer
// subtitle pick before its Play: settling at that pick's exit plays the film again with no subtitle,
// instead of leaving the ended playback shown as playing.
test("turning subtitles off canceling a newer pick after the limit ended the old playback plays again", withTimers(async () => {
  const fake = fakeServer({ accountLimit: 1 });
  const { gated, retryAsked, letRetryPlay } = gatedRetry(fake.server);
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, gated, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 12;
  const firstOutcome = session.chooseSubtitles("sdh");
  await retryAsked;
  const newerOutcome = session.chooseSubtitles("english");
  session.clearSubtitlePick();
  letRetryPlay();
  assert.equal(await firstOutcome, "overtaken");
  assert.equal(await newerOutcome, "overtaken");
  await settle();
  assert.equal(states.at(-1)?.status, "playing");
  assert.equal(fake.started.at(-1)?.subtitleTrackId, undefined);
  assert.equal(fake.started.at(-1)?.startMs, 12_000);
  assert.equal(playingSubtitles(states)?.pickedId, undefined);
  assertEndedOnceEach(fake.ended, "p1", "p3");
  assertNoReportOn(fake.reports, "p1");
  session.close();
}));

// Try again while a canceled pick's retry Play answer is still delayed (its playback already live on the
// server): the restart waits behind that Play and its end, so neither Play is refused for the other's place
// and no refused state shows.
test("Try again while a canceled pick's delayed retry answer is live plays again truthfully", withTimers(async () => {
  const fake = fakeServer({ accountLimit: 1 });
  let releaseAnswer = () => undefined as void;
  const answerHeld = new Promise<void>((resolve) => (releaseAnswer = resolve));
  let sawRetry = () => undefined as void;
  const retryLive = new Promise<void>((resolve) => (sawRetry = resolve));
  let askedCount = 0;
  const gated: PlaybackServer = {
    ...fake.server,
    start: async (request) => {
      askedCount += 1;
      const count = askedCount;
      const answer = await fake.server.start(request);
      if (count === 3) {
        sawRetry();
        await answerHeld;
      }
      return answer;
    },
  };
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, gated, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 12;
  const outcome = session.chooseSubtitles("sdh");
  await retryLive;
  session.retry(false);
  await settle();
  // The delayed answer's playback holds the only place: the restart's Play is not asked yet.
  assert.equal(fake.started.length, 3);
  assert.ok(states.every((state) => state.status === "playing"));
  releaseAnswer();
  assert.equal(await outcome, "overtaken");
  await settle();
  assert.equal(fake.started.length, 4);
  assert.equal(states.at(-1)?.status, "playing");
  assert.ok(states.every((state) => state.status === "playing"));
  assertEndedOnceEach(fake.ended, "p1", "p3");
  assertNoReportOn(fake.reports, "p1");
  session.close();
}));

// At the account limit a restart asks its Play at once and is refused in silence while the end of the
// playback it replaces is still landing, then asks once more and plays, however late that end answers.
test("at the account playback limit a restart refused while the replaced end lands plays once it lands, with no refusal shown", withTimers(async () => {
  let releaseEnd = () => undefined as void;
  const endHeld = new Promise<void>((resolve) => (releaseEnd = resolve));
  const { server, started, ended } = fakeServer({ accountLimit: 1, holdEnd: () => endHeld });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();

  session.retry(false);
  await settle();
  assertEndedOnceEach(ended, "p1");
  // The restart's first Play was asked and refused at the limit: the viewer is told nothing yet.
  assert.equal(started.length, 2);
  assert.ok(states.every((state) => state.status === "playing"));

  releaseEnd();
  await settle();
  assert.equal(started.length, 3);
  assert.ok(states.every((state) => state.status === "playing"));
  session.close();
  await settle();
}));

// Leaving for another title: the last report goes first, then the end, and the next player's Play, refused at
// the limit for that playback still holding its place, asks again once the leaving player's end has landed.
test("at the account playback limit the next title plays once the leaving player's report and end have landed, with no refusal shown", withTimers(async () => {
  let releaseEnd = () => undefined as void;
  const endHeld = new Promise<void>((resolve) => (releaseEnd = resolve));
  let endsHeld = 0;
  const { server, started, ended, calls } = fakeServer({
    accountLimit: 1,
    holdEnd: () => {
      endsHeld += 1;
      return endsHeld === 1 ? endHeld : undefined;
    },
  });
  const firstStates: SessionState[] = [];
  const first = createSession({ titleId: "film" }, server, (state) => firstStates.push(state), [], origin);
  first.attach(new FakeVideo());
  first.open();
  await settle();
  assert.equal(firstStates.at(-1)?.status, "playing");

  first.close();
  const nextStates: SessionState[] = [];
  const next = createSession({ titleId: "other" }, server, (state) => nextStates.push(state), [], origin);
  next.attach(new FakeVideo());
  next.open();
  await settle();

  assert.deepEqual(calls, ["report", "end"]);
  assert.deepEqual(ended, [{ id: "p1", keepalive: true }]);
  // The next player's first Play was asked and refused at the limit: nothing is shown for it.
  assert.equal(started.length, 2);
  assert.ok(nextStates.every((state) => state.status !== "refused"));

  releaseEnd();
  await settle();
  assert.equal(started.length, 3);
  assert.equal(nextStates.at(-1)?.status, "playing");
  assert.ok(nextStates.every((state) => state.status === "playing"));
  assertEndedOnceEach(ended, "p1");
  next.close();
  await settle();
}));

// As the page goes at the limit, the last report and the end are sent at once to outlive it, both keepalive,
// and a player opened straight after is refused in silence until that end lands, then plays.
test("at the account playback limit as the page goes the keepalive report and end go at once and the next title plays once the end lands", withTimers(async () => {
  let releaseEnd = () => undefined as void;
  const endHeld = new Promise<void>((resolve) => (releaseEnd = resolve));
  let endsHeld = 0;
  const { server, started, reports, ended, calls } = fakeServer({
    accountLimit: 1,
    holdEnd: () => {
      endsHeld += 1;
      return endsHeld === 1 ? endHeld : undefined;
    },
  });
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 7;

  session.close(true);
  assert.deepEqual(calls, ["report", "end"]);
  assert.deepEqual(reports.map((sent) => [sent.report, sent.keepalive]), [[{ positionMs: 7_000, paused: true }, true]]);
  assert.deepEqual(ended, [{ id: "p1", keepalive: true }]);

  const nextStates: SessionState[] = [];
  const next = createSession({ titleId: "other" }, server, (state) => nextStates.push(state), [], origin);
  next.attach(new FakeVideo());
  next.open();
  await settle();
  assert.equal(started.length, 2);
  assert.ok(nextStates.every((state) => state.status !== "refused"));

  releaseEnd();
  await settle();
  assert.equal(started.length, 3);
  assert.equal(nextStates.at(-1)?.status, "playing");
  assertEndedOnceEach(ended, "p1");
  next.close();
  await settle();
}));

// A reload or crash left the old playback live past this page's memory: the refusal stands with no automatic
// second Play, and the viewer's own Try again plays once the old playback has gone silent.
test("at the account playback limit after a reload left the old playback live, Play is refused once with no automatic retry and Try again plays once it goes silent", withTimers(async () => {
  const { server, started, ended, silence } = fakeServer({ accountLimit: 1 });
  const crashedStates: SessionState[] = [];
  const crashed = createSession({ titleId: "film" }, server, (state) => crashedStates.push(state), [], origin);
  crashed.attach(new FakeVideo());
  crashed.open();
  await settle();
  assert.equal(crashedStates.at(-1)?.status, "playing");
  // The page goes without its end reaching the server: nothing here ends that playback or waits for it.
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();

  assert.equal(started.length, 2);
  assert.deepEqual(states.at(-1), { status: "refused", reason: "account-stream-limit", action: "retry" });

  session.retry(false);
  await settle();
  assert.equal(started.length, 3);
  assert.deepEqual(states.at(-1), { status: "refused", reason: "account-stream-limit", action: "retry" });

  silence("p1");
  session.retry(false);
  await settle();
  assert.equal(started.length, 4);
  assert.equal(states.at(-1)?.status, "playing");
  assert.deepEqual(ended, []);
  session.close();
  crashed.close();
  await settle();
}));

// With no account limit, leaving for the next title must not sit behind the leaving player's last report:
// the next Play is asked at once and plays while that report, and so the end behind it, is still held.
test("with no account limit the next title plays at once while the leaving player's last report is still held", withTimers(async () => {
  let releaseReport = () => undefined as void;
  const reportHeld = new Promise<void>((resolve) => (releaseReport = resolve));
  const { server, started, ended, calls } = fakeServer({ holdReport: (count) => (count === 0 ? reportHeld : undefined) });
  const first = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  first.attach(new FakeVideo());
  first.open();
  await settle();

  first.close();
  assert.deepEqual(calls, ["report"]);
  const nextStates: SessionState[] = [];
  const next = createSession({ titleId: "other" }, server, (state) => nextStates.push(state), [], origin);
  next.attach(new FakeVideo());
  next.open();
  await settle();

  // No clock time has passed and the leave is still held, yet the next title is already playing.
  assert.equal(started.length, 2);
  assert.equal(nextStates.at(-1)?.status, "playing");
  assert.deepEqual(ended, []);

  releaseReport();
  await settle();
  assert.deepEqual(calls, ["report", "end"]);
  assertEndedOnceEach(ended, "p1");
  next.close();
  await settle();
}));

// With no account limit, replay must not sit behind the replaced playback's end either.
test("with no account limit replay plays at once while the replaced playback's end is still landing", withTimers(async () => {
  let releaseEnd = () => undefined as void;
  const endHeld = new Promise<void>((resolve) => (releaseEnd = resolve));
  let endsHeld = 0;
  const { server, started, ended } = fakeServer({
    holdEnd: () => {
      endsHeld += 1;
      return endsHeld === 1 ? endHeld : undefined;
    },
  });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();

  session.retry(false);
  await settle();

  assertEndedOnceEach(ended, "p1");
  assert.equal(started.length, 2);
  assert.equal(states.at(-1)?.status, "playing");

  releaseEnd();
  await settle();
  assertEndedOnceEach(ended, "p1");
  session.close();
  await settle();
}));

// A Play left unanswered across a session boundary holds its place on the server. The replacement is refused
// at the limit for it, waits in silence for the late answer to end it (an end added while it waits included),
// then plays: no refusal is shown, and no Try again is needed for a playback of ours still settling.
test("at the account playback limit a replacement waiting on an unanswered prior Play plays once its late answer ends it", withTimers(async () => {
  let releaseEnd = () => undefined as void;
  const endHeld = new Promise<void>((resolve) => (releaseEnd = resolve));
  let endsHeld = 0;
  const fake = fakeServer({
    accountLimit: 1,
    holdEnd: () => {
      endsHeld += 1;
      return endsHeld === 1 ? endHeld : undefined;
    },
  });
  let releaseAnswer = () => undefined as void;
  const answerHeld = new Promise<void>((resolve) => (releaseAnswer = resolve));
  let sawFirst = () => undefined as void;
  const firstLive = new Promise<void>((resolve) => (sawFirst = resolve));
  let askedCount = 0;
  const gated: PlaybackServer = {
    ...fake.server,
    start: async (request) => {
      askedCount += 1;
      const count = askedCount;
      const answer = await fake.server.start(request);
      if (count === 1) {
        sawFirst();
        await answerHeld;
      }
      return answer;
    },
  };
  const first = createSession({ titleId: "film" }, gated, () => undefined, [], origin);
  first.attach(new FakeVideo());
  first.open();
  await firstLive;
  first.close();

  const states: SessionState[] = [];
  const session = createSession({ titleId: "other" }, gated, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();

  // Refused at the limit for the unanswered Play, and waiting for it in silence.
  const refusalShown = () => states.some((state) => state.status === "refused");
  assert.equal(fake.started.length, 2);
  assert.equal(refusalShown(), false);

  releaseAnswer();
  await settle();
  // The late answer ended its playback, but that end is still landing and the replacement has not asked again.
  assertEndedOnceEach(fake.ended, "p1");
  assert.equal(fake.started.length, 2);
  assert.equal(refusalShown(), false);

  releaseEnd();
  await settle();
  assert.equal(fake.started.length, 3);
  assert.equal(states.at(-1)?.status, "playing");
  assert.ok(states.every((state) => state.status === "playing"));
  session.close();
  await settle();
}));

// An end whose answer never comes stays unresolved until the one client's answer wait bounds it, as a real
// end request is bounded: the replacement sits in silence until then and no longer, the wait settles, the
// refusal stands once the retry meets the same live playback, and one Try again plays once it goes silent.
test("at the account playback limit a pending end that never lands settles the wait at the client answer wait and Try again plays once the old playback goes silent", withTimers(async () => {
  let endsHeld = 0;
  const { server, started, ended, silence } = fakeServer({
    accountLimit: 1,
    rejectEnd: (count) => count === 0,
    holdEnd: () => {
      endsHeld += 1;
      // Unresolved until the client gives up waiting for its answer, then settled without landing.
      return endsHeld === 1 ? new Promise<void>((resolve) => { setTimeout(resolve, answerWait); }) : undefined;
    },
  });
  const first = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  first.attach(new FakeVideo());
  first.open();
  await settle();
  first.close();

  const states: SessionState[] = [];
  const session = createSession({ titleId: "other" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();

  // Refused at the limit and waiting in silence on the leave's unresolved end, sent behind its last report.
  const refusalShown = () => states.some((state) => state.status === "refused");
  assertEndedOnceEach(ended, "p1");
  assert.equal(started.length, 2);
  assert.equal(refusalShown(), false);

  await passSeconds(answerWait / 1_000 - 1);
  assert.equal(started.length, 2);
  assert.equal(refusalShown(), false);

  await passSeconds(1);
  await settle();

  // The client answer wait elapsed and the end never landed: the wait settled, the retry met the same live
  // playback, and the refusal stands.
  assert.equal(started.length, 3);
  assert.deepEqual(states.at(-1), { status: "refused", reason: "account-stream-limit", action: "retry" });

  silence("p1");
  session.retry(false);
  await settle();
  assert.equal(started.length, 4);
  assert.equal(states.at(-1)?.status, "playing");
  session.close();
  await settle();
  assertEndedOnceEach(ended, "p1", "p4");
}));

// As the page goes, the keepalive report and end are sent at once and a player opened in the same page
// waits in silence for that end at the limit. A reload is a new page with no memory of the old one's
// pending ends: judged afresh here by importing the session module again, as a new document would load
// it, its Play is refused at once for the old playback still holding its place, and one Try again plays
// once the keepalive end has landed.
test("as the page goes at the account playback limit the next player in the same page waits for the keepalive end, and a reloaded page waits for no pending end of the old page", withTimers(async () => {
  let releaseFirstEnd = () => undefined as void;
  const firstEndHeld = new Promise<void>((resolve) => (releaseFirstEnd = resolve));
  let releaseSecondEnd = () => undefined as void;
  const secondEndHeld = new Promise<void>((resolve) => (releaseSecondEnd = resolve));
  let endsHeld = 0;
  const { server, started, ended, calls } = fakeServer({
    accountLimit: 1,
    holdEnd: () => {
      endsHeld += 1;
      if (endsHeld === 1) return firstEndHeld;
      if (endsHeld === 2) return secondEndHeld;
      return undefined;
    },
  });
  const first = createSession({ titleId: "film" }, server, () => undefined, [], origin);
  first.attach(new FakeVideo());
  first.open();
  await settle();

  first.close(true);
  assert.deepEqual(calls, ["report", "end"]);

  const nextStates: SessionState[] = [];
  const next = createSession({ titleId: "other" }, server, (state) => nextStates.push(state), [], origin);
  next.attach(new FakeVideo());
  next.open();
  await settle();
  assert.equal(started.length, 2);
  assert.ok(nextStates.every((state) => state.status !== "refused"));

  releaseFirstEnd();
  await settle();
  assert.equal(started.length, 3);
  assert.equal(nextStates.at(-1)?.status, "playing");

  // The page goes again, its keepalive end still landing, and this time the app reloads: the new page
  // loads the session module afresh and knows nothing of that pending end.
  next.close(true);
  assert.deepEqual(calls, ["report", "end", "report", "end"]);
  assertEndedOnceEach(ended, "p1", "p3");

  // A query in the address loads the module afresh, as a reloaded page loads it.
  // @ts-expect-error -- the query address has no types of its own; the cast names them
  const fresh = (await import("./playbackSession.ts?reloaded-page")) as typeof import("./playbackSession.ts");
  const states: SessionState[] = [];
  const session = fresh.createSession({ titleId: "other" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();

  // Refused at once for the old playback still holding its place: the pending end is the old page's to
  // land, and this page waits for no settlement it never started.
  assert.equal(started.length, 4);
  assert.deepEqual(states.at(-1), { status: "refused", reason: "account-stream-limit", action: "retry" });

  releaseSecondEnd();
  await settle();
  assert.equal(started.length, 4);
  assert.deepEqual(states.at(-1), { status: "refused", reason: "account-stream-limit", action: "retry" });

  session.retry(false);
  await settle();
  assert.equal(started.length, 5);
  assert.equal(states.at(-1)?.status, "playing");
  session.close();
  await settle();
  assertEndedOnceEach(ended, "p1", "p3", "p5");
}));


// A stream carrying the English track in the given sound and picture, as Play answers it.
function streaming(sound: string, picture = "as-it-is", trackId = "english") {
  return (answer: Playback): Playback => {
    const stream = converted(answer);
    return {
      ...stream,
      audio: [{ trackId, delivery: "in-stream", fileOrder: null, reason: null }],
      how: { ...stream.how, picture: { ...stream.how.picture, sent: picture }, sound: { sent: "as-it-is", codec: sound, channels: 6 } },
    };
  };
}

const flacRefused = (type: string) => !type.includes("flac");

test("a stream whose sound alone the browser refuses names that track, so the next Play asks only for the sound to change", withTimers(async () => {
  const cannotPlay: CannotPlay[] = [];
  const { server, started } = fakeServer({ answer: streaming("flac"), typePlays: flacRefused });
  const session = createSession({ titleId: "film" }, server, () => undefined, cannotPlay, origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await session.videoFailed(3);
  await settle();

  assert.deepEqual(cannotPlay, [{ versionId: "version", trackId: "english" }]);
  assert.deepEqual(started[1]?.device.cannotPlay, [{ versionId: "version", trackId: "english" }]);
  session.close();
}));

test("a failure that no check pins on the sound names the whole version", withTimers(async () => {
  for (const typePlays of [() => true, () => false, () => { throw new Error("no answer"); }]) {
    const cannotPlay: CannotPlay[] = [];
    const { server } = fakeServer({ answer: streaming("flac"), typePlays });
    const session = createSession({ titleId: "film" }, server, () => undefined, cannotPlay, origin);
    session.attach(new FakeVideo());
    session.open();
    await settle();
    await session.videoFailed(3);
    await settle();

    assert.deepEqual(cannotPlay, [{ versionId: "version", trackId: null }]);
    session.close();
  }
}));

test("a connection, stall or give-up failure names nothing, even where the sound is refused", withTimers(async () => {
  for (const [code, stop] of [[2, undefined], [undefined, { bound: "stall", cause: "unknown" }], [undefined, { cause: "offline" }]] as const) {
    const cannotPlay: CannotPlay[] = [];
    const { server, started } = fakeServer({ answer: streaming("flac"), typePlays: flacRefused });
    const session = createSession({ titleId: "film" }, server, () => undefined, cannotPlay, origin);
    session.attach(new FakeVideo());
    session.open();
    await settle();
    await session.videoFailed(code, stop);
    await settle();

    assert.deepEqual(cannotPlay, []);
    assert.equal(started.length, 1);
    session.close();
  }
}));

test("a track named failed again is not asked for again: the player says it failed, with Try again", withTimers(async () => {
  const cannotPlay: CannotPlay[] = [];
  // The server sends the named track as it is anyway.
  const { server, started } = fakeServer({ answer: streaming("flac"), typePlays: flacRefused });
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), cannotPlay, origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await session.videoFailed(3);
  await settle();
  await session.videoFailed(3);
  await settle();

  assert.equal(started.length, 2);
  assert.equal(states.at(-1)?.status, "failed");
  assert.deepEqual(cannotPlay, [{ versionId: "version", trackId: "english" }]);
}));

test("a named track stays named as its replay plays on, and goes when the viewer picks another track", withTimers(async () => {
  const cannotPlay: CannotPlay[] = [];
  const { server, started } = fakeServer({ answer: streaming("flac"), typePlays: flacRefused });
  const session = createSession({ titleId: "film" }, server, () => undefined, cannotPlay, origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await session.videoFailed(3);
  await settle();
  await passSeconds(40);
  assert.deepEqual(cannotPlay, [{ versionId: "version", trackId: "english" }]);

  session.chooseAudio("french");
  await settle();
  assert.equal(started.at(-1)?.audioTrackId, "french");
  assert.deepEqual(cannotPlay, []);
  session.close();
}));

test("a version-level entry keeps the failed picture", withTimers(async () => {
  const cannotPlay: CannotPlay[] = [];
  const { server, started } = fakeServer({ answer: streaming("aac", "re-encoded") });
  const session = createSession({ titleId: "film" }, server, () => undefined, cannotPlay, origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  await session.videoFailed(3);
  await settle();

  assert.deepEqual(started[1]?.device.cannotPlay, [{ versionId: "version", trackId: null, picture: "re-encoded" }]);
  session.close();
}));

// Holds the nth Play the session asks until the test lets it go, so a second pick can be made while it is on its way.
function holdingPlay(server: PlaybackServer, nth: number) {
  let release = () => undefined as void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let sawIt = () => undefined as void;
  const asked = new Promise<void>((resolve) => (sawIt = resolve));
  let count = 0;
  const gated: PlaybackServer = {
    ...server,
    start: async (request) => {
      count += 1;
      if (count === nth) {
        sawIt();
        await held;
      }
      return server.start(request);
    },
  };
  return { gated, asked, release: () => release() };
}

const unavailableTrack: CatalogResult<Playback> = { kind: "refused", reason: "track-unavailable", action: "choose-another" };

// Both picks made before the first lands: the Play after them is the one that lands, and a restart keeps both.
test("an audio pick and a subtitle pick made close together land in one Play carrying both, in either order", withTimers(async () => {
  for (const order of ["audio first", "subtitle first"]) {
    const fake = fakeServer();
    const { gated, asked, release } = holdingPlay(fake.server, 2);
    const states: SessionState[] = [];
    const session = createSession({ titleId: "film" }, gated, (state) => states.push(state), [], origin);
    session.attach(new FakeVideo());
    session.open();
    await settle();
    const outcomes = order === "audio first"
      ? await pickAudioThenSubtitles(session, asked)
      : await pickSubtitlesThenAudio(session, asked);
    // The subtitle joined the pick of sound, so its check moves at once.
    assert.equal(playingSubtitles(states)?.pendingId, "sdh");
    assert.equal(playingSubtitles(states)?.joinedId, "sdh");
    release();
    assert.equal(await outcomes.subtitles, "playing");
    await settle();

    assert.equal(fake.started.length, 3);
    assert.equal(fake.started.at(-1)?.audioTrackId, "french");
    assert.equal(fake.started.at(-1)?.subtitleTrackId, "sdh");
    assert.equal(playingSubtitles(states)?.pickedId, "sdh");
    assert.equal(playingSubtitles(states)?.pendingId, undefined);
    assertEndedOnceEach(fake.ended, "p1", "p2");
    // A restart asks with both.
    session.retry(false);
    await settle();
    assert.equal(fake.started.at(-1)?.audioTrackId, "french");
    assert.equal(fake.started.at(-1)?.subtitleTrackId, "sdh");
    session.close();
  }
}));

async function pickAudioThenSubtitles(session: Session, asked: Promise<void>) {
  session.chooseAudio("french");
  await asked;
  const subtitles = session.chooseSubtitles("sdh");
  await settle();
  return { subtitles };
}

async function pickSubtitlesThenAudio(session: Session, asked: Promise<void>) {
  const subtitles = session.chooseSubtitles("sdh");
  await asked;
  session.chooseAudio("french");
  await settle();
  return { subtitles };
}

// From the moment the subtitle row is checked ahead of its Play, it never falls back to Off before the subtitle shows.
function assertSubtitleStaysChecked(states: readonly SessionState[]) {
  const shown = states.flatMap((state) => (state.status === "playing" ? [state.subtitles] : []));
  const first = shown.findIndex((subtitles) => subtitles.joinedId === "sdh");
  assert.notEqual(first, -1);
  for (const subtitles of shown.slice(first)) {
    assert.ok(subtitles.joinedId === "sdh" || subtitles.pickedId === "sdh" || subtitles.refusedId === "sdh", "the subtitle row stays checked until it plays or is refused");
  }
}

// A refusal does not say which pick it was for, so each is asked alone, the earlier first: the refused one is named on
// its own row and the other still plays, with the film never stopped.
test("a refusal of either of two picks made close together names that pick and plays the other", withTimers(async () => {
  const cases = [
    { name: "audio", pick: pickAudioThenSubtitles, refusedAudio: "french", refusedSubtitle: undefined, subtitles: "playing" },
    { name: "subtitle", pick: pickSubtitlesThenAudio, refusedAudio: undefined, refusedSubtitle: "sdh", subtitles: "off" },
  ] as const;
  for (const one of cases) {
    // Asks, by count: the film, the pick held, both picks together, then each alone; the together and the earlier alone
    // are refused.
    const fake = fakeServer({ startRefusal: (count) => (count === 2 || count === 3 ? unavailableTrack : undefined) });
    const { gated, asked, release } = holdingPlay(fake.server, 2);
    const states: SessionState[] = [];
    const session = createSession({ titleId: "film" }, gated, (state) => states.push(state), [], origin);
    session.attach(new FakeVideo());
    session.open();
    await settle();
    const { subtitles } = await one.pick(session, asked);
    release();
    assert.equal(await subtitles, one.subtitles, one.name);
    await settle();

    assert.equal(fake.started.length, 5, one.name);
    assert.equal(states.at(-1)?.status, "playing", one.name);
    assert.equal(playingAudio(states)?.refusedId, one.refusedAudio, one.name);
    assert.equal(playingSubtitles(states)?.refusedId, one.refusedSubtitle, one.name);
    if (one.name === "audio") assertSubtitleStaysChecked(states);
    // The pick that was not refused is the one in force.
    const last = fake.started.at(-1);
    assert.equal(one.name === "audio" ? last?.subtitleTrackId : last?.audioTrackId, one.name === "audio" ? "sdh" : "french", one.name);
    session.close();
  }
}));

// Whatever refuses the audio pick, a pick made beside a subtitle is asked apart too, and the film never stops.
test("two picks made close together, the sound refused as too slow or unanswered, name that pick and play the other", withTimers(async () => {
  const tooSlow: CatalogResult<Playback> = { kind: "refused", reason: "machines-too-slow", action: "choose-another" };
  for (const refusal of [tooSlow, { kind: "failed" } as CatalogResult<Playback>]) {
    // Asks, by count: the film, the pick held, both picks together, then each alone; the together and the earlier alone
    // are refused.
    const fake = fakeServer({ startRefusal: (count) => (count === 2 || count === 3 ? refusal : undefined) });
    const { gated, asked, release } = holdingPlay(fake.server, 2);
    const states: SessionState[] = [];
    const session = createSession({ titleId: "film" }, gated, (state) => states.push(state), [], origin);
    session.attach(new FakeVideo());
    session.open();
    await settle();
    const { subtitles } = await pickAudioThenSubtitles(session, asked);
    release();
    assert.equal(await subtitles, "playing", JSON.stringify(refusal));
    await settle();

    assert.equal(fake.started.length, 5, JSON.stringify(refusal));
    assert.equal(states.at(-1)?.status, "playing", JSON.stringify(refusal));
    assert.equal(playingAudio(states)?.refusedId, "french", JSON.stringify(refusal));
    assertSubtitleStaysChecked(states);
    session.close();
  }
}));

// Off drops only the subtitle: the audio pick it travels with is asked again alone.
test("turning subtitles off while a subtitle and an audio pick are on their way still plays the audio pick", withTimers(async () => {
  const fake = fakeServer();
  const { gated, asked, release } = holdingPlay(fake.server, 2);
  const session = createSession({ titleId: "film" }, gated, () => undefined, [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  const { subtitles } = await pickAudioThenSubtitles(session, asked);
  session.clearSubtitlePick();
  release();
  assert.equal(await subtitles, "overtaken");
  await settle();

  assert.equal(fake.started.at(-1)?.audioTrackId, "french");
  assert.equal(fake.started.at(-1)?.subtitleTrackId, undefined);
  session.close();
}));

// Holds each of the listed Plays, by the count the session asks them, until the test lets that one go.
function holdingPlays(server: PlaybackServer, nths: readonly number[]) {
  const holds = new Map(nths.map((nth) => {
    let release = () => undefined as void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let sawIt = () => undefined as void;
    const asked = new Promise<void>((resolve) => (sawIt = resolve));
    return [nth, { held, release, asked, sawIt }] as const;
  }));
  let count = 0;
  const gated: PlaybackServer = {
    ...server,
    start: async (request) => {
      count += 1;
      const hold = holds.get(count);
      hold?.sawIt();
      await hold?.held;
      return server.start(request);
    },
  };
  const hold = (nth: number) => {
    const found = holds.get(nth);
    if (!found) throw new Error(`Play ${nth} is not held`);
    return found;
  };
  return { gated, asked: (nth: number) => hold(nth).asked, release: (nth: number) => hold(nth).release() };
}

function startSession(server: PlaybackServer) {
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  return { session, states };
}

// A Play carrying both picks that fails or is refused for any reason doesn't stop the film: each pick is asked alone,
// and with the server answering them, both play.
test("a Play carrying both picks that fails for any reason but an unavailable track is asked again as each pick alone", withTimers(async () => {
  const answers: CatalogResult<Playback>[] = [
    { kind: "failed" },
    { kind: "refused", reason: "too-busy", action: "retry" },
  ];
  for (const answer of answers) {
    for (const pick of [pickAudioThenSubtitles, pickSubtitlesThenAudio]) {
      const fake = fakeServer({ startRefusal: (count) => (count === 2 ? answer : undefined) });
      const { gated, asked, release } = holdingPlay(fake.server, 2);
      const { session, states } = startSession(gated);
      await settle();
      const { subtitles } = await pick(session, asked);
      release();
      await subtitles;
      await settle();

      // The film, the pick held, the two together, then each alone.
      assert.equal(fake.started.length, 5);
      assert.equal(states.at(-1)?.status, "playing");
      assert.equal(fake.started.at(-1)?.audioTrackId, "french");
      assert.equal(fake.started.at(-1)?.subtitleTrackId, "sdh");
      assert.equal(playingAudio(states)?.refusedId, undefined);
      assert.equal(playingSubtitles(states)?.refusedId, undefined);
      session.close();
    }
  }
}));

test("a Play carrying both picks refused for a reason about the film or the app ends the film with that reason", withTimers(async () => {
  for (const refusal of refusalsAboutTheFilm) {
    const fake = fakeServer({ startRefusal: (count) => (count === 2 ? refusal : undefined) });
    const { gated, asked, release } = holdingPlay(fake.server, 2);
    const { session, states } = startSession(gated);
    await settle();
    const { subtitles } = await pickAudioThenSubtitles(session, asked);
    release();
    await subtitles;
    await settle();

    assert.deepEqual(states.at(-1), { status: "refused", reason: refusal.reason, action: refusal.action }, refusal.reason);
    assert.equal(fake.started.length, 3, refusal.reason);
    session.close();
  }
}));

// A refused pick of either kind never stops the film, whichever came first.
test("a refusal of either pick, in either order, plays the film on with the other pick", withTimers(async () => {
  const cases = [
    { name: "audio first, subtitle refused", pick: pickAudioThenSubtitles, refused: [2, 4], subtitles: "off", refusedSubtitle: "sdh", refusedAudio: undefined },
    { name: "subtitle first, audio refused", pick: pickSubtitlesThenAudio, refused: [2, 4], subtitles: "playing", refusedSubtitle: undefined, refusedAudio: "french" },
  ] as const;
  for (const one of cases) {
    const fake = fakeServer({ startRefusal: (count) => (one.refused.some((refused) => refused === count) ? unavailableTrack : undefined) });
    const { gated, asked, release } = holdingPlay(fake.server, 2);
    const { session, states } = startSession(gated);
    await settle();
    const { subtitles } = await one.pick(session, asked);
    release();
    assert.equal(await subtitles, one.subtitles, one.name);
    await settle();

    assert.equal(fake.started.length, 5, one.name);
    assert.equal(states.at(-1)?.status, "playing", one.name);
    assert.equal(playingSubtitles(states)?.refusedId, one.refusedSubtitle, one.name);
    assert.equal(playingAudio(states)?.refusedId, one.refusedAudio, one.name);
    assertSubtitleStaysChecked(states);
    session.close();
  }
}));

// A subtitle a newer pick carries ends as the Play that finally carries it does, however many picks come after.
test("a subtitle carried by one audio pick stays carried when a second audio pick arrives while that Play is on its way", withTimers(async () => {
  for (const refusal of [undefined, unavailableTrack]) {
    // Asks, by count: the film, the subtitle alone, both with the first sound, both with the second, then the earlier alone.
    const fake = fakeServer({ startRefusal: (count) => (refusal && (count === 3 || count === 4) ? refusal : undefined) });
    const { gated, asked, release } = holdingPlays(fake.server, [2, 3]);
    const { session, states } = startSession(gated);
    await settle();
    const subtitles = session.chooseSubtitles("sdh");
    await asked(2);
    session.chooseAudio("french");
    await settle();
    release(2);
    await asked(3);
    session.chooseAudio("german");
    await settle();
    release(3);
    assert.equal(await subtitles, refusal ? "off" : "playing");
    await settle();

    assert.equal(states.at(-1)?.status, "playing");
    const german = fake.started.filter((request) => request.audioTrackId === "german").at(-1);
    assert.equal(german?.subtitleTrackId, refusal ? undefined : "sdh");
    assert.equal(playingSubtitles(states)?.pickedId, refusal ? undefined : "sdh");
    assert.equal(playingSubtitles(states)?.refusedId, refusal ? "sdh" : undefined);
    session.close();
  }
}));

// A subtitle pick the account limit is still asking for, passed by a newer subtitle, is overtaken by it.
test("at the account limit a subtitle pick passed by a newer subtitle pick is overtaken", withTimers(async () => {
  const fake = fakeServer({ accountLimit: 1 });
  const { gated, asked, release } = holdingPlays(fake.server, [3]);
  const { session, states } = startSession(gated);
  await settle();
  const first = session.chooseSubtitles("sdh");
  await asked(3);
  const second = session.chooseSubtitles("english");
  await settle();
  release(3);
  assert.equal(await first, "overtaken");
  assert.equal(await second, "playing");
  await settle();

  assert.equal(states.at(-1)?.status, "playing");
  assert.equal(playingSubtitles(states)?.pickedId, "english");
  session.close();
}));

// At the account limit the film is ended before the pick is asked again; a subtitle taken back then restarts the film.
test("turning subtitles off while a refused pair is asked apart at the account limit still restarts the film", withTimers(async () => {
  // Asks, by count: the film, both together, the audio alone, the subtitle alone (at the limit), and its retry.
  const fake = fakeServer({ accountLimit: 1, startRefusal: (count) => (count === 1 || count === 2 ? unavailableTrack : undefined) });
  const { gated, asked, release } = holdingPlays(fake.server, [5]);
  const { session, states } = startSession(gated);
  await settle();
  session.chooseAudio("french");
  const subtitles = session.chooseSubtitles("sdh");
  await asked(5);
  session.clearSubtitlePick();
  await settle();
  release(5);
  await subtitles;
  await settle();

  assert.equal(states.at(-1)?.status, "playing");
  assert.equal(fake.started.length, 6);
  assert.equal(fake.started.at(-1)?.subtitleTrackId, undefined);
  assert.equal(playingSubtitles(states)?.pendingId, undefined);
  assert.equal(playingSubtitles(states)?.joinedId, undefined);
  assertEndedOnceEach(fake.ended, "p1", "p5");
  session.close();
}));

// With the playing film already ended for the account limit, a subtitle that joins the pick of sound is asked apart
// with it: a refusal of either never stops the film, and each refusal is named on its own row.
test("at the account limit a subtitle joining an audio pick never stops the film for a refusal", withTimers(async () => {
  // Asks, by count: the film, the audio pick at the limit, its held retry, both together, then each alone.
  const cases = [
    { name: "subtitle refused", refused: [3, 5], subtitles: "off", refusedSubtitle: "sdh", refusedAudio: undefined, asks: 6 },
    { name: "audio refused", refused: [3, 4], subtitles: "playing", refusedSubtitle: undefined, refusedAudio: "french", asks: 6 },
    { name: "both refused", refused: [3, 4, 5], subtitles: "off", refusedSubtitle: "sdh", refusedAudio: "french", asks: 7 },
  ] as const;
  for (const one of cases) {
    const fake = fakeServer({ accountLimit: 1, startRefusal: (count) => (one.refused.some((refused) => refused === count) ? unavailableTrack : undefined) });
    const { gated, asked, release } = holdingPlays(fake.server, [3]);
    const { session, states } = startSession(gated);
    await settle();
    session.chooseAudio("french");
    await asked(3);
    const subtitles = session.chooseSubtitles("sdh");
    await settle();
    release(3);
    assert.equal(await subtitles, one.subtitles, one.name);
    await settle();

    assert.equal(fake.started.length, one.asks, one.name);
    assert.ok(states.every((state) => state.status === "playing"), one.name);
    assert.equal(playingSubtitles(states)?.refusedId, one.refusedSubtitle, one.name);
    assert.equal(playingAudio(states)?.refusedId, one.refusedAudio, one.name);
    session.close();
  }
}));

// An episode, whose show the profile keeps a sound and a subtitle for.
const episodeSounds = sounds([["e2-en", "eng"], ["e2-fr", "fra"]]);
const episodeTexts = {
  versionId: "version",
  tracks: sounds([["e2-sub", "eng"]]).tracks.map((sound) => ({ ...sound, kind: "subtitle", default: false, channels: null, codec: "subrip", text: true })),
};
const showKept = { audioTrackId: "e2-fr", subtitleTrackId: "e2-sub" };
const episode = { titleId: "episode", picksTitleId: "show", audioOf: [episodeSounds], subtitlesOf: [episodeTexts] };

async function episodeOpen(options: FakeOptions = {}, target: Partial<Parameters<typeof createSession>[0]> = {}) {
  const fake = fakeServer({ kept: showKept, ...options });
  const states: SessionState[] = [];
  const session = createSession({ ...episode, ...target }, fake.server, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  const kept = () => {
    const state = states.at(-1);
    return state?.status === "playing" ? state.kept : undefined;
  };
  return { ...fake, session, states, kept };
}

const asks = (started: readonly PlayRequest[]) => started.map((request) => [request.audioTrackId, request.subtitleTrackId]);

test("what the profile keeps plays with nothing named, beside a pick of the other kind too", withTimers(async () => {
  const { session, started, states, keeps, kept } = await episodeOpen();
  assert.deepEqual([kept()?.audio, kept()?.subtitles], ["e2-fr", "e2-sub"]);
  assert.equal(playingSubtitles(states)?.chosenId, "e2-sub");
  assert.deepEqual(keeps, []);

  session.chooseAudio("e2-en");
  await settle();
  assert.deepEqual(asks(started), [[undefined, undefined], ["e2-en", undefined]]);
  assert.deepEqual([kept()?.audio, kept()?.subtitles], ["e2-en", "e2-sub"]);
  session.close();
}));

test("a kept Off is known as one, until the viewer chooses a subtitle", withTimers(async () => {
  const { session, started, states, kept } = await episodeOpen({ kept: { subtitlesOff: true } });
  assert.deepEqual([kept()?.subtitles, kept()?.subtitlesOff], [undefined, true]);
  assert.equal(started[0]?.subtitlesOff, undefined);

  await session.chooseSubtitles("e2-sub");
  await settle();
  assert.equal(playingSubtitles(states)?.pickedId, "e2-sub");
  assert.deepEqual([kept()?.subtitles, kept()?.subtitlesOff], ["e2-sub", false]);
  session.close();
}));

test("a kept choice the title has no match for, or a word this release doesn't know, says nothing", withTimers(async () => {
  for (const word of ["no-match", "a-later-word"]) {
    const answer = (plain: Playback) => ({ ...plain, selectedAudioTrackId: "e2-en", keptChoice: { audio: word, audioTrackId: "e2-fr", subtitles: word, subtitleTrackId: "e2-sub" } });
    const { session, states, kept } = await episodeOpen({ kept: {}, answer });
    assert.deepEqual([kept()?.audio, kept()?.subtitles, kept()?.subtitlesOff], [undefined, undefined, false], word);
    assert.equal(playingAudio(states)?.refusedId, undefined, word);
    assert.equal(playingSubtitles(states)?.missed, undefined, word);
    session.close();
  }
}));

test("the viewer's own Off is said to Play, over a kept subtitle", withTimers(async () => {
  const { session, started, states } = await episodeOpen({}, { subtitlesOff: true });
  assert.deepEqual(saidOfSubtitles(started[0]), saidOff);
  assert.equal(playingSubtitles(states)?.pickedId, undefined);
  session.close();
}));

test("a pick is kept for the show once it plays, and so is Off", withTimers(async () => {
  const { session, keeps, kept } = await episodeOpen({ kept: {} });
  session.chooseAudio("e2-en");
  await settle();
  assert.equal(await session.chooseSubtitles("e2-sub"), "playing");
  await settle();
  assert.deepEqual(keeps, [["show", "audio", "e2-en"], ["show", "subtitle", "e2-sub"]]);
  assert.deepEqual(kept(), { audio: "e2-en", subtitles: "e2-sub", subtitlesOff: false });

  session.clearSubtitlePick();
  await settle();
  assert.deepEqual(keeps.at(-1), ["show", "subtitle", "off"]);
  assert.deepEqual(kept(), { audio: "e2-en", subtitles: undefined, subtitlesOff: true });

  session.clearSubtitlePick(false, true);
  await settle();
  assert.deepEqual(keeps.at(-1), ["show", "subtitle", null]);
  session.close();
}));

test("a pick is said to be kept only where the server answers that it is", withTimers(async () => {
  // A save that failed, and a film's commentary, which leaves the sound kept before it.
  for (const saved of [undefined, { ...nothingKept, audioTrackId: "e2-fr" }]) {
    const { session, kept } = await episodeOpen({ saveAnswer: () => saved });
    session.chooseAudio("e2-en");
    await settle();
    assert.equal(kept()?.audio, saved?.audioTrackId);
    session.close();
  }
}));

test("a pick of the title page's is known as kept once it has been saved", withTimers(async () => {
  const target = { audioTrackId: "e2-en", subtitleTrackId: "e2-sub" };
  const saved = await episodeOpen({ kept: {}, savedBefore: { audioTrackId: "e2-en", subtitleTrackId: "e2-sub", subtitlesOff: false } }, target);
  assert.deepEqual(asks(saved.started), [["e2-en", "e2-sub"]]);
  assert.deepEqual([saved.kept()?.audio, saved.kept()?.subtitles], ["e2-en", "e2-sub"]);
  saved.session.close();

  const unsaved = await episodeOpen({ kept: {} }, target);
  assert.deepEqual([unsaved.kept()?.audio, unsaved.kept()?.subtitles], [undefined, undefined]);
  unsaved.session.close();

  const off = await episodeOpen({ kept: {}, savedBefore: { ...nothingKept, subtitlesOff: true } }, { subtitlesOff: true });
  assert.equal(off.kept()?.subtitlesOff, true);
  off.session.close();
}));

test("a choice for this play only, and a pick that doesn't play, leave what is kept as it was", withTimers(async () => {
  let refusing = true;
  const { session, keeps } = await episodeOpen({ kept: {}, refusePick: () => refusing });
  session.chooseAudio("e2-en");
  await settle();
  assert.equal(await session.chooseSubtitles("e2-sub"), "off");
  refusing = false;
  assert.equal(await session.chooseSubtitles("e2-sub", true), "playing");
  session.clearSubtitlePick(true);
  assert.deepEqual(keeps, []);
  session.close();
}));

test("a kept sound and subtitle stay known as kept in the version the server moves to", withTimers(async () => {
  const smaller = { versionId: "smaller", tracks: episodeTexts.tracks.map((text) => ({ ...text, id: "small-sub" })) };
  const delivery = { revision: 1, versionId: "smaller", selectedAudioTrackId: "small-fr", selectedSubtitleTrackId: "small-sub", how: playback("moved", 0).how };
  const { session, kept } = await episodeOpen({ delivery: async () => delivery, reportAnswer: () => ({ kind: "live", endsSoon: false, revision: 1 }) }, { subtitlesOf: [episodeTexts, smaller] });
  await passSeconds(10);
  assert.deepEqual([kept()?.audio, kept()?.subtitles], ["small-fr", "small-sub"]);
  session.close();
}));

test("a kept subtitle the server stops sending as it moves the film is told of", withTimers(async () => {
  const delivery = { revision: 1, versionId: "version", selectedAudioTrackId: "e2-fr", selectedSubtitleTrackId: null, how: playback("moved", 0).how };
  const { session, states } = await episodeOpen({ delivery: async () => delivery, reportAnswer: () => ({ kind: "live", endsSoon: false, revision: 1 }) });
  await passSeconds(10);
  assert.deepEqual([playingSubtitles(states)?.pickedId, playingSubtitles(states)?.missed], [undefined, { id: "e2-sub" }]);
  session.close();
}));

const subtitleList = (tracks: readonly [id: string, language: string, marks?: Partial<Track>][]) => ({
  versionId: "version",
  tracks: tracks.map(([id, language, marks]): Track => ({ id, language, kind: "subtitle", default: false, forced: false, hearingImpaired: false, commentary: false, audioDescription: false, beside: false, channels: null, codec: "subrip", image: false, text: true, title: null, ...marks })),
});

const oneSound = [sounds([["en", "eng"]])];
const signs = subtitleList([["full", "eng"], ["signs", "eng", { forced: true }]]);
const oneVersion = { audioOf: oneSound, subtitlesOf: [signs] };

// A subtitle the server was asked for and doesn't send, with why.
const unsent = (trackId: string, reason: string) => ({ subtitles: [{ trackId, delivery: "unavailable", fileOrder: null, reason }] });

// Answers as jellyscale does where the signs are wished for: those of the sound that plays, shown or with why not.
function answeringSigns(sent: string) {
  return (answer: Playback, request: PlayRequest): Playback => {
    const heard = request.audioTrackId === undefined ? answer : { ...answer, selectedAudioTrackId: request.audioTrackId };
    if (!request.showSigns) return heard;
    const trackId = request.audioTrackId === "french" ? "signes" : "signs";
    if (sent === "shown") return { ...heard, ...sentAsText(answer, trackId), subtitleWishes: { signs: "shown" } };
    return { ...heard, ...unsent(trackId, sent), subtitleWishes: { signs: "not-delivered", signsTrackId: trackId } };
  };
}
const signsNotYet = answeringSigns("not-yet");

async function opened(target: Partial<Parameters<typeof createSession>[0]>, options: FakeOptions = {}, serving: (server: PlaybackServer) => PlaybackServer = (server) => server) {
  const fake = fakeServer(options);
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film", ...target }, serving(fake.server), (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  const subtitles = () => playingSubtitles(states);
  const link = () => playingSource(states)?.link;
  return { ...fake, states, session, subtitles, link };
}

const named = (requests: readonly PlayRequest[]) => requests.map((request) => request.subtitleTrackId);
const endedIn = (ended: readonly { id: string }[]) => ended.map((end) => end.id);
const refusingNamed = (trackId: string, reason: string) => (request: PlayRequest): CatalogResult<Playback> | undefined =>
  request.subtitleTrackId === trackId ? { kind: "refused", reason, action: "retry" } : undefined;

// A server whose Play naming a subtitle is held until the test lets it go.
function holdingNamed(held: Promise<void>) {
  return (server: PlaybackServer): PlaybackServer => ({
    ...server,
    start: async (request) => {
      const answer = await server.start(request);
      if (request.subtitleTrackId !== undefined) await held;
      return answer;
    },
  });
}

test("signs the server sends show from the one Play, which names no track", withTimers(async () => {
  const { started, session, subtitles } = await opened(oneVersion, { answer: answeringSigns("shown") });
  assert.deepEqual(named(started), [undefined]);
  assert.equal(subtitles()?.pickedId, "signs");
  session.close();
}));

test("signs the server has yet to make ready are asked for in a second Play of the version the first chose, and only that one plays", withTimers(async () => {
  const { started, ended, session, states, subtitles, link, keeps } = await opened(oneVersion, { answer: signsNotYet });
  assert.deepEqual(started.map(subtitlesAsked), [onlySigns, { ...nothingAsked, track: "signs" }]);
  assert.equal(started[1]?.versionId, "version");
  assert.equal(started[1]?.startMs, 0);
  assert.deepEqual(endedIn(ended), ["p1"]);
  assert.equal(subtitles()?.pickedId, "signs");
  assert.deepEqual(states.map((state) => state.status), ["playing"]);
  assert.match(link() ?? "", /playbacks\/p2x/);
  assert.deepEqual(keeps, []);
  session.close();
}));

test("signs and subtitles the server can't send are said so, with no second Play where none would bring them", withTimers(async () => {
  const cases: [SubtitleWishes, string, { undeliverable?: string; missed?: string }][] = [
    [{ signs: "not-delivered", signsTrackId: "signs" }, "cannot-play", { undeliverable: "signs" }],
    [{ signs: "not-delivered", signsTrackId: "signs" }, "player-cannot-show", { undeliverable: "signs" }],
    [{ signs: "not-delivered", signsTrackId: "signs" }, "a reason from a newer server", { missed: "signs" }],
    [{ language: "not-delivered", languageTrackId: "full", signs: "no-track" }, "cannot-play", { undeliverable: "full" }],
    [{ language: "not-delivered", languageTrackId: "full", signs: "no-track" }, "not-yet", { missed: "full" }],
    [{ language: "something new", signs: "something new" }, "not-yet", {}],
  ];
  for (const [subtitleWishes, reason, said] of cases) {
    const trackId = subtitleWishes.signsTrackId ?? subtitleWishes.languageTrackId ?? "full";
    const { started, session, subtitles } = await opened(oneVersion, { answer: (answer) => ({ ...answer, ...unsent(trackId, reason), subtitleWishes }) });
    const why = JSON.stringify([subtitleWishes, reason]);
    assert.equal(started.length, 1, why);
    assert.equal(subtitles()?.pickedId, undefined, why);
    assert.equal(subtitles()?.undeliverable?.id, said.undeliverable, why);
    assert.equal(subtitles()?.missed?.id, said.missed, why);
    session.close();
  }
}));

test("a track this browser can't show already says so on its row, so nothing more is said of it", withTimers(async () => {
  const unshown = { audioOf: oneSound, subtitlesOf: [subtitleList([["odd", "eng", { text: false }]])] };
  const subtitleWishes = { language: "not-delivered", languageTrackId: "odd" };
  const { session, subtitles } = await opened(unshown, { answer: (answer) => ({ ...answer, ...unsent("odd", "player-cannot-show"), subtitleWishes }) });
  assert.equal(subtitles()?.undeliverable, undefined);
  assert.equal(subtitles()?.missed, undefined);
  session.close();
}));

test("a second Play the server refuses or fails leaves the film playing from the first, the signs said to be missing", withTimers(async () => {
  const failing = (request: PlayRequest): CatalogResult<Playback> | undefined => (request.subtitleTrackId === "signs" ? { kind: "failed" } : undefined);
  for (const refuseRequest of [refusingNamed("signs", "account-stream-limit"), refusingNamed("signs", "machines-busy"), failing]) {
    const { started, ended, session, subtitles, link } = await opened(oneVersion, { answer: signsNotYet, refuseRequest });
    assert.equal(started.length, 2);
    assert.deepEqual(ended, []);
    assert.match(link() ?? "", /playbacks\/p1x/);
    assert.equal(subtitles()?.pickedId, undefined);
    assert.deepEqual(subtitles()?.missed, { id: "signs" });
    // Nothing is wrong with the track, so it can still be chosen.
    assert.equal(subtitles()?.undeliverable, undefined);
    session.clearSubtitlePick();
    session.retry(false);
    await settle();
    assert.equal(subtitles()?.missed, undefined);
    session.close();
  }
}));

test("a second Play that is slow to answer holds the film a moment and no longer, and its late answer is ended", withTimers(async () => {
  let answer = () => {};
  const held = new Promise<void>((resolve) => { answer = resolve; });
  const { started, ended, session, states, link } = await opened(oneVersion, { answer: signsNotYet }, holdingNamed(held));
  assert.equal(started.length, 2);
  assert.deepEqual(states, []);
  mock.timers.tick(1_500);
  await settle();
  assert.match(link() ?? "", /playbacks\/p1x/);
  assert.deepEqual(playingSubtitles(states)?.missed, { id: "signs" });
  answer();
  await settle();
  assert.deepEqual(endedIn(ended), ["p2"]);
  assert.match(link() ?? "", /playbacks\/p1x/);
  session.close();
}));

test("leaving while the second Play is unanswered ends both", withTimers(async () => {
  let answer = () => {};
  const held = new Promise<void>((resolve) => { answer = resolve; });
  const { ended, session } = await opened(oneVersion, { answer: signsNotYet }, holdingNamed(held));
  session.close();
  answer();
  await settle();
  assert.deepEqual(endedIn(ended).sort(), ["p1", "p2"]);
}));

test("a new Play while the second Play is unanswered ends both, and only the new one plays", withTimers(async () => {
  let answer = () => {};
  const held = new Promise<void>((resolve) => { answer = resolve; });
  const { started, ended, session, states, link } = await opened(oneVersion, { answer: signsNotYet }, holdingNamed(held));
  assert.equal(started.length, 2);
  session.retry(false);
  await settle();
  answer();
  await settle();

  assert.equal(started.length, 4);
  assert.deepEqual(endedIn(ended).sort(), ["p1", "p2", "p3"]);
  assert.match(link() ?? "", /playbacks\/p4x/);
  assert.deepEqual(states.map((state) => state.status).filter((status) => status === "playing"), ["playing"]);
  session.close();
}));

test("signs refused as unavailable leave the film playing with none, their row saying so until Try again", withTimers(async () => {
  const { started, session, subtitles } = await opened(twoLanguages, { answer: signsNotYet, refuseRequest: refusingNamed("signs", "track-unavailable") });
  const told = subtitles()?.undeliverable;
  assert.equal(subtitles()?.pickedId, undefined);
  assert.deepEqual(told, { id: "signs" });

  // They aren't asked for with another Play, but those of another sound still are.
  session.chooseAudio("french");
  await settle();
  assert.equal(subtitles()?.pickedId, "signes");
  session.chooseAudio("en");
  await settle();
  assert.deepEqual(named(started), [undefined, "signs", undefined, "signes", undefined]);
  assert.equal(subtitles()?.undeliverable, told);

  session.retry(false);
  await settle();
  assert.equal(named(started).at(-1), "signs");
  session.close();
}));

const busyOrFailing = (trackId: string) => [
  refusingNamed(trackId, "machines-busy"),
  (request: PlayRequest): CatalogResult<Playback> | undefined => (request.subtitleTrackId === trackId ? { kind: "failed" } : undefined),
];

test("signs the server can't send now don't keep a picked sound from playing", withTimers(async () => {
  for (const refuseRequest of busyOrFailing("signes")) {
    const { started, session, states, subtitles } = await opened(twoLanguages, { answer: signsNotYet, refuseRequest });
    session.chooseAudio("french");
    await settle();
    assert.deepEqual(named(started), [undefined, "signs", undefined, "signes"]);
    assert.equal(started[2]?.audioTrackId, "french");
    assert.equal(playingAudio(states)?.refusedId, undefined);
    assert.deepEqual(subtitles()?.missed, { id: "signes" });
    assert.equal(subtitles()?.undeliverable, undefined);
    session.close();
  }
}));

test("the viewer's Off hides the signs through every later Play", withTimers(async () => {
  const { started, session, subtitles } = await opened(oneVersion, { answer: answeringSigns("shown") });
  session.clearSubtitlePick();
  await settle();
  session.retry(false);
  await settle();
  assert.deepEqual(subtitlesAsked(started.at(-1)), nothingAsked);
  assert.equal(subtitles()?.pickedId, undefined);
  session.close();
}));

test("where the film has no subtitle in the saved language, the signs show and what is said of the language is still said", withTimers(async () => {
  const always = { audio: null, subtitles: "always", subtitleLanguage: "fra" } as const;
  const answer = (plain: Playback) => ({ ...plain, ...sentAsText(plain, "signs"), subtitleWishes: { language: "no-track", signs: "shown" } });
  const { session, states, subtitles } = await opened(oneVersion, { languages: always, answer });
  assert.equal(subtitles()?.pickedId, "signs");
  assert.equal(hintedNow(states)?.subtitles, "fra");
  session.close();
}));

const twoLanguages = {
  audioOf: [sounds([["en", "eng"], ["french", "fra"]])],
  subtitlesOf: [subtitleList([["signs", "eng", { forced: true }], ["signes", "fra", { forced: true }]])],
};

test("another sound picked mid-play brings the signs of its language, unless the viewer has chosen Off", withTimers(async () => {
  const { started, session, subtitles } = await opened(twoLanguages, { answer: answeringSigns("shown") });
  session.chooseAudio("french");
  await settle();
  assert.deepEqual(started.map(subtitlesAsked), [onlySigns, onlySigns]);
  assert.equal(subtitles()?.pickedId, "signes");
  session.clearSubtitlePick();
  await settle();
  session.chooseAudio("en");
  await settle();
  assert.deepEqual(subtitlesAsked(started.at(-1)), nothingAsked);
  session.close();
}));

test("signs refused beside a sound pick don't keep the sound from playing", withTimers(async () => {
  const { started, session, states, subtitles } = await opened(twoLanguages, { answer: signsNotYet, refuseRequest: refusingNamed("signes", "track-unavailable") });
  session.chooseAudio("french");
  await settle();
  assert.deepEqual(named(started), [undefined, "signs", undefined, "signes"]);
  assert.equal(started[2]?.audioTrackId, "french");
  assert.equal(playingAudio(states)?.refusedId, undefined);
  assert.deepEqual(subtitles()?.undeliverable, { id: "signes" });
  session.close();
}));

test("Off chosen while a Play naming the signs is unanswered leaves nothing said of them", withTimers(async () => {
  for (const reason of ["machines-busy", "track-unavailable"]) {
    let answer = () => {};
    const held = new Promise<void>((resolve) => { answer = resolve; });
    const atStart = await opened(oneVersion, { answer: signsNotYet, refuseRequest: refusingNamed("signs", reason) }, holdingNamed(held));
    atStart.session.clearSubtitlePick();
    answer();
    await settle();
    assert.equal(atStart.subtitles()?.missed, undefined, `${reason} at the start`);
    assert.equal(atStart.subtitles()?.undeliverable, undefined, `${reason} at the start`);
    atStart.session.close();

    let hold: ReturnType<typeof holdingPlay> | undefined;
    const beside = await opened(twoLanguages, { answer: signsNotYet, refuseRequest: refusingNamed("signes", reason) }, (server) => (hold = holdingPlay(server, 4)).gated);
    beside.session.chooseAudio("french");
    await hold?.asked;
    beside.session.clearSubtitlePick();
    hold?.release();
    await settle();
    assert.equal(playingAudio(beside.states)?.refusedId, undefined, `${reason} beside a sound`);
    assert.equal(beside.subtitles()?.missed, undefined, `${reason} beside a sound`);
    assert.equal(beside.subtitles()?.undeliverable, undefined, `${reason} beside a sound`);
    beside.session.close();
  }
}));

test("Off chosen while the second Play is unanswered keeps the first playing and ends the second", withTimers(async () => {
  let answer = () => {};
  const held = new Promise<void>((resolve) => { answer = resolve; });
  const { ended, session, subtitles, link } = await opened(oneVersion, { answer: signsNotYet }, holdingNamed(held));
  session.clearSubtitlePick();
  answer();
  await settle();
  assert.deepEqual(endedIn(ended), ["p2"]);
  assert.match(link() ?? "", /playbacks\/p1x/);
  assert.equal(subtitles()?.missed, undefined);
  session.close();
}));

test("Off chosen while a sound pick's second Play is unanswered keeps its first and ends the second", withTimers(async () => {
  const fake = fakeServer({ answer: signsNotYet });
  const { gated, asked, release } = holdingPlay(fake.server, 4);
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film", ...twoLanguages }, gated, (state) => states.push(state), [], origin);
  const video = new FakeVideo();
  session.attach(video);
  session.open();
  await settle();
  session.chooseAudio("french");
  await asked;
  session.clearSubtitlePick();
  release();
  await settle();

  assert.deepEqual(named(fake.started), [undefined, "signs", undefined, "signes"]);
  // The second Play of the sound pick is ended unopened, and its first takes over from the playback before.
  assert.deepEqual(endedIn(fake.ended), ["p1", "p4", "p2"]);
  assert.equal(playingSubtitles(states)?.pickedId, undefined);
  assert.equal(playingSubtitles(states)?.missed, undefined);
  session.close();
}));

test("signs are never asked for while a subtitle the viewer picked is still to be played", withTimers(async () => {
  const target = { audioOf: [sounds([["en", "eng"], ["french", "fra"]])], subtitlesOf: [subtitleList([["sdh", "eng"], ["signes", "fra", { forced: true }]])] };
  for (const [order, pickBoth] of [["audio first", pickAudioThenSubtitles], ["subtitle first", pickSubtitlesThenAudio]] as const) {
    const refuseRequest = refusingNamed("sdh", "track-unavailable");
    const fake = fakeServer({ refuseRequest, answer: answeringSigns("shown") });
    const { gated, asked, release } = holdingPlay(fake.server, 2);
    const states: SessionState[] = [];
    const session = createSession({ titleId: "film", ...target }, gated, (state) => states.push(state), [], origin);
    session.attach(new FakeVideo());
    session.open();
    await settle();
    const { subtitles } = await pickBoth(session, asked);
    release();
    await subtitles;
    await settle();

    // The held Play went before the second pick was made; nothing after it asks for the signs.
    assert.ok(fake.started.slice(2).every((request) => request.showSigns === undefined), order);
    assert.equal(playingSubtitles(states)?.pickedId, undefined, order);
    assert.equal(playingSubtitles(states)?.refusedId, "sdh", order);
    assert.equal(playingAudio(states)?.refusedId, undefined, order);
    session.close();
  }
}));

test("a subtitle the viewer picked that wouldn't play is still their pick: another sound brings no signs", withTimers(async () => {
  const { started, session } = await opened(twoLanguages, { answer: answeringSigns("shown"), refuseRequest: refusingNamed("full", "track-unavailable") });
  await session.chooseSubtitles("full");
  session.chooseAudio("french");
  await settle();
  assert.deepEqual(named(started), [undefined, "full", undefined]);
  assert.equal(started.at(-1)?.showSigns, undefined);
  session.close();
}));

// Answers the next report after `end` is called as a playback the server ended.
function endingPlayback() {
  let ending = false;
  const reportAnswer = (): ReportResult => {
    if (!ending) return { kind: "live", endsSoon: false };
    ending = false;
    return playAgain;
  };
  return { reportAnswer, end: (session: Session) => ((ending = true), session.visibilityChanged(false)), };
}

const keptGone = (trackId: string) => trackId === "e2-sub";

test("a kept subtitle the server can't send is told of once, whatever is asked while it stays away, and stays kept", withTimers(async () => {
  const server = endingPlayback();
  const { session, started, states, keeps } = await episodeOpen({ keptUnsent: keptGone, reportAnswer: server.reportAnswer });
  const told = playingSubtitles(states)?.missed;
  assert.deepEqual(told, { id: "e2-sub" });
  assert.equal(playingSubtitles(states)?.pickedId, undefined);
  const steps = [
    () => session.retry(false),
    () => server.end(session),
    () => session.chooseAudio("e2-en"),
    () => void session.videoFailed(undefined).then(() => session.retry(false)),
  ];
  for (const step of steps) {
    const asked = started.length;
    step();
    await settle();
    assert.ok(started.length > asked);
    assert.equal(playingSubtitles(states)?.missed, told);
  }
  assert.deepEqual(keeps, [["show", "audio", "e2-en"]]);
  session.close();
}));

test("a kept subtitle that came back with Try again is told of again where a later restart goes without it", withTimers(async () => {
  const server = endingPlayback();
  let gone = true;
  const { session, states } = await episodeOpen({ keptUnsent: (trackId) => gone && keptGone(trackId), reportAnswer: server.reportAnswer });
  const told = playingSubtitles(states)?.missed;
  gone = false;
  session.retry(false);
  await settle();
  assert.equal(playingSubtitles(states)?.pickedId, "e2-sub");
  assert.equal(playingSubtitles(states)?.missed, undefined);
  gone = true;
  server.end(session);
  await settle();
  assert.deepEqual(playingSubtitles(states)?.missed, { id: "e2-sub" });
  assert.notEqual(playingSubtitles(states)?.missed, told);
  session.close();
}));

test("a kept subtitle nothing could send can't be chosen, as signs can't; one a new Play may send can", withTimers(async () => {
  for (const [reason, told] of [["player-cannot-show", ["full", undefined]], ["not-yet", [undefined, "full"]]] as const) {
    const { session, states } = await opened(oneVersion, { kept: { subtitleTrackId: "full" }, keptUnsent: () => true, answer: (answer) => ({ ...answer, ...unsent("full", reason) }) });
    const { undeliverable, missed } = playingSubtitles(states) ?? {};
    assert.deepEqual([undeliverable?.id, missed?.id], told);
    session.close();
  }
}));

test("a kept subtitle the server can't send is told of beside the signs that show in its place", withTimers(async () => {
  const { session, states } = await opened(oneVersion, { kept: { subtitleTrackId: "full" }, keptUnsent: () => true, answer: signsNotYet });
  assert.deepEqual([playingSubtitles(states)?.pickedId, playingSubtitles(states)?.missed], ["signs", { id: "full" }]);
  session.close();
}));

test("turning subtitles off or choosing another after a kept one wasn't sent drops what was to be said of it", withTimers(async () => {
  for (const choose of [(session: Session) => session.clearSubtitlePick(true), (session: Session) => void session.chooseSubtitles("another", true)]) {
    const { session, states } = await episodeOpen({ keptUnsent: keptGone });
    choose(session);
    await settle();
    assert.equal(playingSubtitles(states)?.missed, undefined);
    session.close();
  }
}));

test("Off chosen while a restart without the kept subtitle is unanswered leaves nothing said of it", withTimers(async () => {
  const server = endingPlayback();
  let gone = false;
  const fake = fakeServer({ kept: showKept, keptUnsent: () => gone, reportAnswer: server.reportAnswer });
  const hold = holdingPlay(fake.server, 2);
  const states: SessionState[] = [];
  const session = createSession(episode, hold.gated, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  gone = true;
  server.end(session);
  await hold.asked;
  session.clearSubtitlePick();
  hold.release();
  await settle();
  assert.equal(playingSubtitles(states)?.missed, undefined);
  session.close();
}));

// The sound the session says is waiting for its Play, where the film shows.
function waitingSound(states: readonly SessionState[]): string | undefined {
  const last = states.at(-1);
  assert.equal(last?.status, "playing");
  return last?.status === "playing" ? last.audio.pendingId : undefined;
}

// A film playing, each of whose later Plays waits until the test lets it go.
async function filmWithHeldPlays(options: FakeOptions = {}, target: Partial<Parameters<typeof createSession>[0]> = {}) {
  const fake = fakeServer(options);
  const held: (() => void)[] = [];
  let asked = 0;
  const gated: PlaybackServer = {
    ...fake.server,
    start: async (request) => {
      if (asked++ > 0) await new Promise<void>((resolve) => held.push(resolve));
      return fake.server.start(request);
    },
  };
  const states: SessionState[] = [];
  const session = createSession({ titleId: "film", ...target }, gated, (state) => states.push(state), [], origin);
  session.attach(new FakeVideo());
  session.open();
  await settle();
  const answer = async () => {
    held.shift()?.();
    await settle();
  };
  return { ...fake, states, session, answer };
}

test("a picked sound waits until its Play plays, is refused or fails", withTimers(async () => {
  const outcomes: FakeOptions[] = [
    {},
    { refusePick: () => true },
    { startRefusal: (count) => (count === 1 ? { kind: "failed" } : undefined) },
  ];
  for (const outcome of outcomes) {
    const { session, states, answer } = await filmWithHeldPlays(outcome);
    assert.equal(waitingSound(states), undefined);
    session.chooseAudio("french");
    await settle();
    assert.equal(waitingSound(states), "french");
    await answer();
    assert.equal(waitingSound(states), undefined);
    session.close();
  }
}));

test("a second pick of sound takes the wait, which a late answer to the first leaves alone", withTimers(async () => {
  const { session, states, answer } = await filmWithHeldPlays();
  session.chooseAudio("french");
  await settle();
  session.chooseAudio("german");
  assert.equal(waitingSound(states), "german");
  const shown = states.length;
  await answer();
  assert.equal(states.length, shown, "the first answer changes nothing");
  await answer();
  assert.equal(waitingSound(states), undefined);
  session.close();
}));

test("a subtitle picked while a sound waits leaves the sound waiting", withTimers(async () => {
  const { session, states } = await filmWithHeldPlays();
  session.chooseAudio("french");
  await settle();
  void session.chooseSubtitles("sdh");
  assert.equal(waitingSound(states), "french");
  session.close();
}));

test("a second pick of sound takes the wait after the account limit ended the film for the first", withTimers(async () => {
  const { session, states, answer, ended } = await filmWithHeldPlays({ accountLimit: 1 });
  session.chooseAudio("french");
  await settle();
  // Refused at the limit: the playing playback is ended and the pick asked again.
  await answer();
  assertEndedOnceEach(ended, "p1");
  session.chooseAudio("german");
  assert.equal(waitingSound(states), "german");
  session.close();
}));

// At the account limit the film's playback is ended for the two picks' Play; refused together, each is asked alone,
// in the order they were made.
test("a refused sound stops waiting at once where the account limit ended the film for it and a subtitle", withTimers(async () => {
  const unavailable: CatalogResult<Playback> = { kind: "refused", reason: "track-unavailable", action: "retry" };
  // The sound asked alone is the third Play after the film's where it was picked first, and the fourth where not.
  for (const [order, soundAsked] of [["sound first", 3], ["subtitle first", 4]] as const) {
    const { session, states, answer } = await filmWithHeldPlays({ accountLimit: 1, startRefusal: (count) => (count >= 2 && count <= 4 ? unavailable : undefined) });
    if (order === "sound first") session.chooseAudio("french");
    void session.chooseSubtitles("sdh");
    if (order === "subtitle first") session.chooseAudio("french");
    await settle();
    for (let play = 1; play <= soundAsked; play++) await answer();
    assert.equal(waitingSound(states), undefined, order);
    assert.equal(playingAudio(states)?.refusedId, "french", order);
    session.close();
  }
}));

// A film whose answer names the sound it plays, English unless asked otherwise.
function filmInEnglish(options: FakeOptions = {}) {
  const heard = (answer: Playback, request: PlayRequest): Playback => (
    { ...answer, audio: [{ trackId: request.audioTrackId ?? "en", delivery: "in-stream", fileOrder: null, reason: null }] }
  );
  return filmWithHeldPlays({ answer: heard, ...options }, { audioOf: [sounds([["en", "eng"], ["french", "fra"]])] });
}

test("taking a pick of sound back keeps the sound playing for next time and for every later Play", withTimers(async () => {
  const { session, states, started, keeps, answer } = await filmInEnglish();
  session.chooseAudio("french");
  await settle();
  session.chooseAudio("en");
  assert.equal(waitingSound(states), undefined);
  await answer();
  assert.deepEqual(keeps, [["film", "audio", "en"]]);
  assert.equal(started.length, 2);
  session.retry(false);
  await settle();
  await answer();
  assert.equal(started.at(-1)?.audioTrackId, "en");
  session.close();
}));

test("taking a pick of sound back still asks for the subtitle picked while it waited", withTimers(async () => {
  const { session, states, started, answer } = await filmInEnglish();
  session.chooseAudio("french");
  await settle();
  const outcome = session.chooseSubtitles("sdh");
  await settle();
  session.chooseAudio("en");
  await answer();
  await answer();
  assert.equal(await outcome, "playing");
  assert.equal(started.at(-1)?.audioTrackId, "en");
  assert.equal(started.at(-1)?.subtitleTrackId, "sdh");
  assert.equal(playingSubtitles(states)?.pickedId, "sdh");
  session.close();
}));

test("taking a pick of sound back after the account limit ended the film for it plays the sound before again", withTimers(async () => {
  const { session, states, started, ended, answer } = await filmInEnglish({ accountLimit: 1 });
  session.chooseAudio("french");
  await settle();
  // Refused at the limit: the playing playback is ended and the pick asked again.
  await answer();
  session.chooseAudio("en");
  assert.equal(waitingSound(states), undefined);
  await answer();
  await answer();
  assert.equal(started.at(-1)?.audioTrackId, "en");
  assert.equal(playingAudio(states)?.tracks[0]?.trackId, "en");
  assertEndedOnceEach(ended, "p1", "p3");
  session.close();
}));

const largeFilm: Version = { id: "version", state: "ready", picture: { codec: "hevc", width: 3840, height: 2160, hdr: "hdr10" }, chapters: null, lengthMs: null, tracks: null };

async function openLimited(options: FakeOptions, target: Parameters<typeof createSession>[0] = { titleId: "film", versions: [largeFilm] }) {
  const fake = fakeServer(options);
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession(target, fake.server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  return { ...fake, states, video, session };
}

function sizeAsked(request: PlayRequest | undefined) {
  return { maxPicture: request?.maxPicture, maxBitrate: request?.maxBitrate, renditionId: request?.renditionId, versionId: request?.versionId };
}

const nothingOfTheApps = { maxBitrate: undefined, renditionId: undefined };
const within720 = { width: 1280, height: 720 };

test("a Play under a limit sends the size alone, and a new limit starts again in place with the server's choice of version", withTimers(async () => {
  let limit: PictureLimit | null = 720;
  const withSound: Version = { ...largeFilm, tracks: sounds([["sound", "eng"]]).tracks };
  const { session, started, video, states } = await openLimited({ limit: () => limit }, { titleId: "film", versions: [withSound] });
  assert.deepEqual(sizeAsked(started[0]), { maxPicture: within720, ...nothingOfTheApps, versionId: undefined });
  assert.equal((states.at(-1) as { limit?: number }).limit, 720);

  video.currentTime = 30;
  limit = 240;
  session.limitChanged();
  await settle();
  assert.deepEqual(sizeAsked(started[1]), { maxPicture: { width: 426, height: 240 }, ...nothingOfTheApps, versionId: undefined });
  assert.equal(started[1]?.startMs, 30_000);
  assert.equal((states.at(-1) as { limit?: number }).limit, 240);

  // A sound picked in the film names the version that holds it, after a new limit too.
  session.chooseAudio("sound");
  await settle();
  limit = null;
  session.limitChanged();
  await settle();
  assert.deepEqual(sizeAsked(started[3]), { maxPicture: undefined, ...nothingOfTheApps, versionId: "version" });
  assert.equal(started[3]?.audioTrackId, "sound");
  assert.equal((states.at(-1) as { limit?: number }).limit, undefined);
  session.close();
}));

test("a version the viewer picked is named under a limit, and after the limit changes", withTimers(async () => {
  const { session, started } = await openLimited({ limit: () => 720 }, { titleId: "film", versions: [largeFilm], versionId: "version", versionPicked: true });
  session.limitChanged();
  await settle();
  assert.deepEqual(started.map(({ versionId }) => versionId), ["version", "version"]);
  session.close();
}));

const overLimit = (playsWithout?: readonly string[]): CatalogResult<Playback> => ({
  kind: "refused", reason: "picture-limit-not-met", action: "choose-another", ...(playsWithout === undefined ? {} : { playsWithout }),
});

test("Play without the limit is offered only where removing the limit is all it takes, for this play only", withTimers(async () => {
  const { session, started, states } = await openLimited({ limit: () => 720, refuseRequest: (request) => (request.maxPicture ? overLimit(["maxPicture"]) : undefined) });
  assert.deepEqual(states.at(-1), { status: "refused", reason: "picture-limit-not-met", action: "choose-another", unmet: { limit: 720, picked: false, plays: "4K" } });

  session.playWithoutLimit();
  await settle();
  assert.equal(started.at(-1)?.maxPicture, undefined);
  assert.equal(states.at(-1)?.status, "playing");
  assert.equal((states.at(-1) as { limit?: number }).limit, undefined);
  session.close();

  for (const playsWithout of [undefined, [], ["maxBitrate"], ["maxPicture", "maxBitrate"], ["something-new"]]) {
    const other = await openLimited({ limit: () => 720, refuseRequest: () => overLimit(playsWithout) });
    assert.deepEqual(other.states.at(-1), { status: "refused", reason: "picture-limit-not-met", action: "choose-another" }, String(playsWithout));
    other.session.close();
  }
  const newer = await openLimited({ limit: () => 720, refuseRequest: () => overLimit(["maxPicture", "something-new"]) });
  assert.ok((newer.states.at(-1) as { unmet?: object }).unmet);
  newer.session.close();
}));

test("a refusal under a limit calls a picked picture larger only where it is, and names the film's size only where all versions agree", withTimers(async () => {
  const small: Version = { ...largeFilm, id: "small", picture: { codec: "h264", width: 1280, height: 720, hdr: "sdr" } };
  const cases = [
    { target: { versions: [largeFilm], versionId: "version", versionPicked: true }, unmet: { limit: 540, picked: true, plays: "4K" } },
    { target: { versions: [largeFilm, small], versionId: "small", versionPicked: true }, unmet: { limit: 540, picked: true, plays: "720p" } },
    { target: { versions: [largeFilm, small] }, unmet: { limit: 540, picked: false } },
  ];
  for (const { target, unmet } of cases) {
    const { session, states } = await openLimited({ limit: () => 540, refuseRequest: () => overLimit(["maxPicture"]) }, { titleId: "film", ...target });
    assert.deepEqual((states.at(-1) as { unmet?: object }).unmet, unmet);
    session.close();
  }
}));

test("a refusal under a limit names the film's size by both its sides, and not where that is the limit's own name", withTimers(async () => {
  const cases = [
    { width: 1440, height: 1080, limit: 720, unmet: { limit: 720, picked: false, plays: "1080p" } },
    { width: 1024, height: 768, limit: 720, unmet: { limit: 720, picked: false } },
  ] as const;
  for (const { width, height, limit, unmet } of cases) {
    const versions: Version[] = [{ ...largeFilm, picture: { codec: "h264", width, height, hdr: "sdr" } }];
    const { session, states } = await openLimited({ limit: () => limit, refuseRequest: () => overLimit(["maxPicture"]) }, { titleId: "film", versions });
    assert.deepEqual((states.at(-1) as { unmet?: object }).unmet, unmet);
    session.close();
  }
}));

test("a pick the server can't make within the limit leaves the film playing", withTimers(async () => {
  const { session, states } = await openLimited({ limit: () => 720, startRefusal: (count) => (count >= 1 ? overLimit() : undefined) });
  session.chooseAudio("french");
  await settle();
  assert.equal(states.at(-1)?.status, "playing");
  assert.equal(playingAudio(states)?.refusedId, "french");
  session.close();
}));

test("a new limit sends the last place before the old playback ends", withTimers(async () => {
  const { session, calls, reports, ended, video } = await openLimited({ limit: () => 720 });
  video.currentTime = 30;
  session.limitChanged();
  await settle();
  assert.deepEqual(calls, ["report", "end"]);
  assert.deepEqual([reports[0]?.id, reports[0]?.report.positionMs], ["p1", 30_000]);
  assert.deepEqual(ended.map(({ id }) => id), ["p1"]);
  session.close();
}));

test("a film whose file changed while it played stops and says where, rather than playing the new file unasked", withTimers(async () => {
  const { server, started } = fakeServer({ reportAnswer: () => ({ kind: "refused", reason: "film-changed", action: "play-again" }) });
  const states: SessionState[] = [];
  const video = new FakeVideo();
  const session = createSession({ titleId: "film" }, server, (state) => states.push(state), [], origin);
  session.attach(video);
  session.open();
  await settle();
  video.currentTime = 42;
  await passSeconds(10);
  const last = states.at(-1);
  assert.equal(last?.status, "refused");
  assert.equal(last?.status === "refused" ? last.placeSeconds : undefined, 42);
  assert.equal(started.length, 1);
  session.close();
}));

// A film the server moves to its smaller version, whose tracks have ids of their own, once it has reported.
const small = (id: string) => `small-${id}`;
const movable = {
  audioOf: [sounds([["en", "eng"]]), { ...sounds([["small-en", "eng"]]), versionId: "smaller" }],
  subtitlesOf: [signs, { versionId: "smaller", tracks: [...signs.tracks.map((listed) => ({ ...listed, id: small(listed.id) })), ...subtitleList([["small-drawn", "eng", { text: false, image: true }]]).tracks] }],
  subtitles: [{ trackId: "small-full", language: "eng", label: "English" }, { trackId: "small-drawn", language: "eng", label: "English drawn" }],
};
const asStream = (answer: Playback): Playback => ({ ...converted(answer), fileStartMs: 0, streamStartMs: 10_000 });

async function movedTo(selected: string | null, { target = {}, options = {}, before, wishes }: {
  target?: Partial<Parameters<typeof createSession>[0]>;
  options?: FakeOptions;
  before?: (session: Session) => unknown;
  wishes?: SubtitleWishes;
} = {}) {
  const delivery = { revision: 1, versionId: "smaller", selectedAudioTrackId: "small-en", selectedSubtitleTrackId: selected, how: playback("moved", 0).how, ...(wishes && { subtitleWishes: wishes }) };
  const film = await opened({ ...movable, ...target }, {
    answer: (answer, request) => asStream(answeringSigns("shown")(answer, request)),
    delivery: async () => delivery,
    reportAnswer: () => ({ kind: "live", endsSoon: false, revision: 1 }),
    ...options,
  });
  await before?.(film.session);
  await settle();
  const source = playingSource(film.states);
  await passSeconds(10);
  const last = film.states.at(-1);
  const moved = last?.status === "playing" ? last.moved : undefined;
  return { ...film, source, moved };
}

test("a film moved to another version shows the subtitle the server chose there, from the same Play, without starting over", withTimers(async () => {
  const { session, started, source, states, subtitles, moved } = await movedTo("small-full");
  assert.equal(started.length, 1);
  assert.equal(playingSource(states), source);
  assert.equal(subtitles()?.pickedId, "small-full");
  assert.deepEqual(moved?.subtitles.map(({ label, language, offset }) => ({ label, language, offset })), [{ label: "English", language: "eng", offset: -10 }]);
  assert.match(moved?.subtitles[0]?.link ?? "", /^https?:\/\/[^/]+\/api\/stream\/v1\/playbacks\/p1x+\/subtitles\/selected\.vtt$/);
  assert.equal(moved?.pictures, undefined);
  session.close();
}));

test("a subtitle of pictures chosen as the film moves is drawn from its own link", withTimers(async () => {
  const { session, moved } = await movedTo("small-drawn");
  assert.deepEqual(moved?.subtitles, []);
  assert.equal(moved?.pictures?.label, "English drawn");
  assert.match(moved?.pictures?.link ?? "", /\/playbacks\/p1x+\/subtitles\/small-drawn\/bitmap\/manifest\.json$/);
  session.close();
}));

test("a move that leaves the subtitle as it was fetches nothing again", withTimers(async () => {
  const { session, moved, subtitles } = await movedTo("signs");
  assert.equal(moved, undefined);
  assert.equal(subtitles()?.pickedId, "signs");
  session.close();
}));

test("the viewer's Off, or a subtitle the stream carries, wins over what the server chooses as the film moves", withTimers(async () => {
  const { session, moved, subtitles } = await movedTo("small-full", { before: (film) => film.clearSubtitlePick() });
  assert.deepEqual(moved, { subtitles: [] });
  assert.equal(subtitles()?.pickedId, undefined);
  session.close();
}));

test("after the viewer's Off, signs a move can't bring are not said to be missing", withTimers(async () => {
  const wishes = { signs: "not-delivered", signsTrackId: "small-signs" };
  const { session, subtitles } = await movedTo(null, { before: (film) => film.clearSubtitlePick(), wishes });
  assert.equal(subtitles()?.missed, undefined);
  session.close();
}));

test("after a subtitle pick the server refuses, a move leaves subtitles off until Try again", withTimers(async () => {
  const refusing = { refusePick: () => true };
  const refused = await movedTo("small-full", { options: refusing, before: (film) => film.chooseSubtitles("full") });
  assert.equal(refusedSubtitles(refused.states), "full");
  assert.deepEqual(refused.moved, { subtitles: [] });
  assert.equal(refused.subtitles()?.pickedId, undefined);
  refused.session.close();

  const triedAgain = await movedTo("small-full", { options: refusing, before: (film) => film.chooseSubtitles("full").then(() => film.retry(false)) });
  assert.equal(triedAgain.subtitles()?.pickedId, "small-full");
  assert.equal(triedAgain.moved?.subtitles.length, 1);
  triedAgain.session.close();
}));

test("a subtitle the viewer picked goes by its id in the version moved to, with a later Play and a new limit too", withTimers(async () => {
  const { session, started } = await movedTo("small-full", { target: { subtitleTrackId: "full" } });
  session.chooseAudio("small-en");
  await settle();
  assert.deepEqual(named(started), ["full", "small-full"]);
  session.limitChanged();
  await settle();
  assert.equal(started.at(-1)?.subtitleTrackId, "small-full");
  session.close();
}));

test("signs or a picked subtitle that the server can't send after a move go, and are said to be missing", withTimers(async () => {
  const signsLost = await movedTo(null, { wishes: { signs: "not-delivered", signsTrackId: "small-signs" } });
  const pickLost = await movedTo(null, { target: { subtitleTrackId: "full" } });
  for (const [film, missing] of [[signsLost, "small-signs"], [pickLost, "small-full"]] as const) {
    assert.deepEqual(film.moved, { subtitles: [] });
    assert.equal(film.subtitles()?.pickedId, undefined);
    assert.equal(film.subtitles()?.missed?.id, missing);
    film.session.close();
  }
  const noneThere = await movedTo(null, { wishes: { signs: "no-track" } });
  assert.equal(noneThere.subtitles()?.missed, undefined);
  noneThere.session.close();
}));

test("signs that a move brings are no longer said to be missing", withTimers(async () => {
  const missing = (answer: Playback) => asStream({ ...answer, ...unsent("signs", "busy"), subtitleWishes: { signs: "not-delivered", signsTrackId: "signs" } });
  const { session, subtitles, moved } = await movedTo("small-signs", { options: { answer: missing } });
  assert.equal(subtitles()?.pickedId, "small-signs");
  assert.equal(subtitles()?.missed, undefined);
  assert.equal(moved?.subtitles.length, 1);
  session.close();
}));

test("signs a film first has in the version it moves to, and the server can't send, are said to be missing", withTimers(async () => {
  const withNone = (answer: Playback) => asStream({ ...answer, subtitleWishes: { signs: "no-track" } });
  const { session, subtitles } = await movedTo(null, { options: { answer: withNone }, wishes: { signs: "not-delivered", signsTrackId: "small-signs" } });
  assert.equal(subtitles()?.missed?.id, "small-signs");
  session.close();
}));

test("signs already said to be refused are not said to be missing too as the film moves", withTimers(async () => {
  const notSent: SubtitleWishes = { signs: "not-delivered", signsTrackId: "signs" };
  const never = (answer: Playback) => asStream({ ...answer, ...unsent("signs", "cannot-play"), subtitleWishes: notSent });
  const { session, subtitles } = await movedTo(null, { options: { answer: never }, wishes: notSent });
  assert.equal(subtitles()?.undeliverable?.id, "signs");
  assert.equal(subtitles()?.missed, undefined);
  session.close();
}));

// A film whose Play gives its subtitles a link each, as the server does for a player that can switch by itself.
const offered = subtitleList([
  ["full", "eng"], ["sdh", "eng", { hearingImpaired: true }],
  ["drawn", "eng", { text: false, image: true }], ["drawn-fr", "fra", { text: false, image: true }], ["unlinked", "jpn"],
]);
const offering = {
  audioOf: movable.audioOf,
  subtitlesOf: [offered, { versionId: "smaller", tracks: offered.tracks.map((listed) => ({ ...listed, id: small(listed.id) })) }],
  subtitles: [{ trackId: "sdh", language: "eng", label: "English SDH" }, { trackId: "drawn-fr", language: "fra", label: "French" }],
};

function withLinks(answer: Playback): Playback {
  const beside = `/api/stream/v1/playbacks/${answer.id.padEnd(43, "x")}/subtitles`;
  const subtitles = offered.tracks.map(({ id, text }) => {
    const entry = { trackId: id, fileOrder: null, reason: null };
    if (id === "unlinked") return { ...entry, delivery: "unavailable", reason: "not-yet" };
    if (!text) return { ...entry, delivery: "bitmap-cues", link: `${beside}/${id}/bitmap/manifest.json` };
    return { ...entry, delivery: "webvtt", link: id === answer.selectedSubtitleTrackId ? `${beside}/selected.vtt` : `${beside}/${id}/text.vtt` };
  });
  return asStream({ ...answer, subtitles });
}

async function openOffering(options: FakeOptions = {}, target: Partial<Parameters<typeof createSession>[0]> = {}) {
  options.answer ??= withLinks;
  const film = await opened({ ...offering, ...target }, options);
  const moved = () => {
    const state = film.states.at(-1);
    return state?.status === "playing" ? state.moved : undefined;
  };
  const textLink = () => moved()?.subtitles[0]?.link.split("/subtitles/")[1];
  const pictureLink = () => moved()?.pictures?.link?.split("/subtitles/")[1];
  return { ...film, source: playingSource(film.states), moved, textLink, pictureLink };
}

test("a subtitle with a link of its own is switched to while the film plays on, text and pictures alike, and kept", withTimers(async () => {
  const { session, started, ended, states, source, subtitles, moved, textLink, pictureLink, keeps } = await openOffering({}, { subtitleTrackId: "full" });
  assert.equal(await session.chooseSubtitles("sdh"), "playing");
  assert.equal(textLink(), "sdh/text.vtt");
  assert.deepEqual([moved()?.subtitles[0]?.label, moved()?.subtitles[0]?.offset], ["English SDH", -10]);
  assert.equal(subtitles()?.pickedId, "sdh");

  await session.chooseSubtitles("drawn");
  await session.chooseSubtitles("drawn-fr");
  assert.equal(pictureLink(), "drawn-fr/bitmap/manifest.json");
  assert.deepEqual(moved()?.subtitles, []);

  await session.chooseSubtitles("full");
  assert.equal(textLink(), "selected.vtt");
  assert.equal(moved()?.pictures, undefined);
  await settle();
  assert.deepEqual(keeps.map(([, , track]) => track), ["sdh", "drawn", "drawn-fr", "full"]);
  assert.equal(playingSource(states), source);
  assert.equal(started.length, 1);
  assert.deepEqual(ended, []);
  session.close();
}));

test("a later Play asks for the subtitle switched to, or for none once it is off", withTimers(async () => {
  const { session, started } = await openOffering({}, { subtitleTrackId: "full" });
  await session.chooseSubtitles("sdh");
  session.chooseAudio("en");
  await settle();
  await session.chooseSubtitles("drawn");
  session.limitChanged();
  await settle();
  session.clearSubtitlePick();
  session.retry(false);
  await settle();
  assert.deepEqual(named(started), ["full", "sdh", "drawn", undefined]);
  session.close();
}));

test("the last subtitle or sound picked is the one played where an earlier pick's Play is still on its way", withTimers(async () => {
  const answered = gate();
  const options: FakeOptions = {};
  const { session, started, ended, states, source, subtitles, textLink } = await openOffering(options);
  options.holdPlay = answered.closed;
  const passed = session.chooseSubtitles("unlinked");
  await settle();
  const last = session.chooseSubtitles("sdh");
  answered.open();
  assert.deepEqual([await passed, await last], ["overtaken", "playing"]);
  await settle();
  assert.equal(playingSource(states), source);
  assert.equal(textLink(), "sdh/text.vtt");
  assert.deepEqual([subtitles()?.pickedId, subtitles()?.pendingId], ["sdh", undefined]);
  assert.deepEqual(endedIn(ended), ["p2"]);

  const sound = gate();
  options.holdPlay = sound.closed;
  session.chooseAudio("en");
  await settle();
  const joined = session.chooseSubtitles("drawn");
  sound.open();
  assert.equal(await joined, "playing");
  assert.deepEqual(asks(started).at(-1), ["en", "drawn"]);
  assert.equal(subtitles()?.pickedId, "drawn");
  session.close();
}));

test("the last subtitle picked while the film starts again shows once it has, unless Off was chosen since", withTimers(async () => {
  for (const turnedOff of [false, true]) {
    const answered = gate();
    const options: FakeOptions = {};
    const { session, started, subtitles } = await openOffering(options, { subtitleTrackId: "full" });
    options.holdPlay = answered.closed;
    session.limitChanged();
    await settle();
    const picks = [session.chooseSubtitles("drawn"), session.chooseSubtitles("sdh")];
    if (turnedOff) session.clearSubtitlePick();
    answered.open();
    await Promise.all(picks);
    await settle();
    assert.equal(subtitles()?.pickedId, turnedOff ? undefined : "sdh");
    assert.deepEqual(named(started), ["full", "full"]);
    session.close();
  }
}));

test("the subtitle switched to stays through reports and a move, whatever the server had selected", withTimers(async () => {
  const moves = { sameVersion: ["version", "signs"], otherSelected: ["smaller", "small-full"], noneSelected: ["smaller", null] } as const;
  for (const [versionId, selectedSubtitleTrackId] of Object.values(moves)) {
    const delivery = { revision: 1, versionId, selectedAudioTrackId: "en", selectedSubtitleTrackId, how: playback("moved", 0).how };
    const film = await openOffering({ delivery: async () => delivery, reportAnswer: () => ({ kind: "live", endsSoon: false, revision: 1 }) }, { subtitleTrackId: selectedSubtitleTrackId === null ? undefined : "full" });
    await film.session.chooseSubtitles("sdh");
    await passSeconds(10);
    const kept = versionId === "version" ? "sdh" : "small-sdh";
    assert.equal(film.subtitles()?.pickedId, kept);
    const state = film.states.at(-1);
    assert.equal(state?.status === "playing" && state.kept.subtitles, kept);
    assert.equal(film.subtitles()?.missed, undefined);
    assert.equal(film.textLink(), `${kept}/text.vtt`);
    assert.equal(playingSource(film.states), film.source);
    film.session.chooseAudio("en");
    await settle();
    assert.equal(film.started.at(-1)?.subtitleTrackId, kept);
    film.session.close();
  }
}));

test("the link of the subtitle Play selected, which serves another once the film moves, is not used for it again", withTimers(async () => {
  const delivery = { revision: 1, versionId: "version", selectedAudioTrackId: "en", selectedSubtitleTrackId: "sdh", how: playback("moved", 0).how };
  const { session, started } = await openOffering({ delivery: async () => delivery, reportAnswer: () => ({ kind: "live", endsSoon: false, revision: 1 }) }, { subtitleTrackId: "full" });
  await passSeconds(10);
  assert.equal(await session.chooseSubtitles("full"), "playing");
  assert.deepEqual(named(started), ["full", "full"]);
  session.close();
}));

test("a subtitle whose link gave nothing to show is asked for in a new Play when chosen again", withTimers(async () => {
  const { session, started } = await openOffering({}, { subtitleTrackId: "full" });
  await session.chooseSubtitles("sdh");
  session.subtitleNotLoaded("sdh");
  assert.equal(await session.chooseSubtitles("sdh"), "playing");
  assert.deepEqual(named(started), ["full", "sdh"]);
  session.close();
}));

// What a Play says of subtitles: Off comes with no track, no language and no signs wish.
const saidOfSubtitles = (request: PlayRequest | undefined) =>
  Object.fromEntries(Object.entries(request ?? {}).filter(([field]) => ["subtitlesOff", "subtitleTrackId", "preferredSubtitleLanguage", "subtitleMode", "showSigns"].includes(field)));
const saidOff = { subtitlesOff: true };
const always = { audio: null, subtitles: "always", subtitleLanguage: "eng" } as const;

test("every Play says Off after Off from the title page, until a subtitle is picked", withTimers(async () => {
  const { session, started } = await opened({ subtitlesOff: true }, { languages: always });
  session.retry(false);
  await settle();
  session.chooseAudio("fr");
  await settle();
  session.limitChanged();
  await settle();
  assert.deepEqual(started.map(saidOfSubtitles), [saidOff, saidOff, saidOff, saidOff]);

  await session.chooseSubtitles("sdh");
  session.retry(false);
  await settle();
  assert.deepEqual(started.slice(4).map(saidOfSubtitles), [{ subtitleTrackId: "sdh" }, { subtitleTrackId: "sdh" }]);
  session.close();
}));

test("Off in the player is said by the next Play, and a subtitle the stream carries is not Off", withTimers(async () => {
  const { session, started } = await opened({});
  assert.deepEqual(saidOfSubtitles(started[0]), { showSigns: true });
  await session.chooseSubtitles("sdh");
  session.clearSubtitlePick(true);
  session.retry(false);
  await settle();
  assert.deepEqual(saidOfSubtitles(started.at(-1)), saidOff);

  session.clearSubtitlePick(false, true);
  session.retry(false);
  await settle();
  assert.deepEqual(saidOfSubtitles(started.at(-1)), {});
  session.close();
}));

test("Off chosen while a restart is being prepared is said by that Play", withTimers(async () => {
  const { session, started, server } = await opened({ subtitleTrackId: "sdh" });
  // The restart has read the pick and waits for the saved languages when Off lands.
  let answerLanguages = () => {};
  server.languages = () => new Promise((resolve) => { answerLanguages = () => resolve(undefined); });
  session.retry(false);
  await settle();
  session.clearSubtitlePick();
  answerLanguages();
  await settle();
  assert.deepEqual(saidOfSubtitles(started.at(-1)), saidOff);
  session.close();
}));

test("a picked subtitle that doesn't play leaves later Plays saying Off", withTimers(async () => {
  let refusing = false;
  const { session, started } = await opened({}, { languages: always, refusePick: () => refusing });
  refusing = true;
  assert.equal(await session.chooseSubtitles("sdh"), "off");
  refusing = false;
  session.limitChanged();
  await settle();
  assert.deepEqual(saidOfSubtitles(started.at(-1)), saidOff);
  session.close();
}));

test("with a kept subtitle, a picked one that doesn't play leaves later Plays saying Off until Try again", withTimers(async () => {
  let refusing = false;
  const { session, started, states } = await episodeOpen({ refusePick: () => refusing });
  refusing = true;
  assert.equal(await session.chooseSubtitles("e2-other"), "off");
  refusing = false;
  session.limitChanged();
  await settle();
  assert.deepEqual(saidOfSubtitles(started.at(-1)), saidOff);

  session.retry(false);
  await settle();
  assert.deepEqual(saidOfSubtitles(started.at(-1)), {});
  assert.equal(playingSubtitles(states)?.pickedId, "e2-sub");
  session.close();
}));

test("a picked subtitle refused as the film starts is left out by a Play that says Off", withTimers(async () => {
  const unavailable = { kind: "refused", reason: "track-unavailable", action: "retry" } as const;
  const startRefusal = (count: number) => (count === 0 ? unavailable : undefined);
  const picked = await opened({ subtitleTrackId: "sdh" }, { languages: always, startRefusal });
  assert.deepEqual(saidOfSubtitles(picked.started.at(-1)), saidOff);
  picked.session.close();

}));

test("a subtitle switched to ends Off, so a version without it is asked for with no Off", withTimers(async () => {
  const subtitlesOf = [offered, { versionId: "smaller", tracks: [] }];
  const delivery = { revision: 1, versionId: "smaller", selectedAudioTrackId: "en", selectedSubtitleTrackId: null, how: playback("moved", 0).how };
  const { session, started } = await openOffering({ delivery: async () => delivery, reportAnswer: () => ({ kind: "live", endsSoon: false, revision: 1 }) }, { subtitlesOff: true, subtitlesOf });
  await session.chooseSubtitles("sdh");
  await passSeconds(10);
  session.retry(false);
  await settle();
  assert.deepEqual([started[0], started.at(-1)].map((request) => request?.subtitlesOff), [true, undefined]);
  session.close();
}));

test("a subtitle switched to that doesn't load leaves later Plays saying Off, and can be chosen again", withTimers(async () => {
  const { session, started } = await openOffering({}, { subtitleTrackId: "full" });
  await session.chooseSubtitles("sdh");
  session.subtitleNotLoaded("sdh");
  session.clearSubtitlePick(true);
  session.retry(false);
  await settle();
  assert.deepEqual(saidOfSubtitles(started.at(-1)), saidOff);
  session.subtitleNotLoaded("sdh");
  assert.equal(await session.chooseSubtitles("sdh"), "playing");
  assert.deepEqual(saidOfSubtitles(started.at(-1)), { subtitleTrackId: "sdh" });
  session.close();
}));

// The version moved to lists two subtitles that read like the one picked, the server's match second.
for (const [name, switches] of [["as picked", []], ["switched away from and back to", ["sdh", "full"]]] as const) {
  test(`of two subtitles that read alike, a move takes the server's for one ${name}, and saves nothing`, withTimers(async () => {
    const subtitlesOf = [offered, { versionId: "smaller", tracks: subtitleList([["twin", "eng"], ["small-full", "eng"]]).tracks }];
    const delivery = { revision: 1, versionId: "smaller", selectedAudioTrackId: "en", selectedSubtitleTrackId: "small-full", how: playback("moved", 0).how };
    const film = await openOffering({ delivery: async () => delivery, reportAnswer: () => ({ kind: "live", endsSoon: false, revision: 1 }) }, { subtitleTrackId: "full", subtitlesOf });
    for (const trackId of switches) await film.session.chooseSubtitles(trackId);
    await passSeconds(10);
    assert.equal(film.subtitles()?.pickedId, "small-full");
    assert.equal(film.textLink(), "selected.vtt");
    film.session.retry(false);
    await settle();
    assert.equal(film.started.at(-1)?.subtitleTrackId, "small-full");
    assert.deepEqual(film.keeps.map(([, , track]) => track), switches);
    film.session.close();
  }));
}

test("a move that names no subtitle turns none off: a later Play still asks for the one picked", withTimers(async () => {
  const { session, started } = await movedTo(null, { target: { subtitleTrackId: "full" } });
  session.retry(false);
  await settle();
  assert.deepEqual([started.at(-1)?.subtitleTrackId, started.at(-1)?.subtitlesOff], ["small-full", undefined]);
  session.close();
}));

test("a move that names no subtitle leaves the one switched back to showing", withTimers(async () => {
  const delivery = { revision: 1, versionId: "smaller", selectedAudioTrackId: "en", selectedSubtitleTrackId: null, how: playback("moved", 0).how };
  const subtitlesOf = [offered, { versionId: "smaller", tracks: subtitleList([["small-full", "eng"]]).tracks }];
  const film = await openOffering({ delivery: async () => delivery, reportAnswer: () => ({ kind: "live", endsSoon: false, revision: 1 }) }, { subtitleTrackId: "full", subtitlesOf });
  await film.session.chooseSubtitles("sdh");
  await film.session.chooseSubtitles("full");
  await passSeconds(10);
  assert.equal(film.subtitles()?.pickedId, "small-full");
  assert.equal(film.textLink(), "small-full/text.vtt");
  film.session.close();
}));
