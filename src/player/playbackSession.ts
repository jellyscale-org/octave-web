import type { Playback, PlaybackDelivery } from "../contract/answers.ts";
import type { CannotPlay, DeviceStatement } from "../contract/models.ts";
import type { SessionAudio } from "./audioChoices.ts";
import type { Languages } from "../data/languagePreferences.ts";
import { failedEntry, forgetTracks, isNamed } from "./failedEntry.ts";
import type { MovedSubtitle, PlayerSource, PlayerStart } from "./engine.ts";
import { keptChoices } from "./keptChoices.ts";
import { hintsFor, hintsToTell, savedSoundHeard, type Hints, type LanguageWishes } from "./languageHints.ts";
import { soundNotSent, atAccountLimit, heldByLimitAlone, interrupts, overLimit, leavesFilmPlaying, linkedSubtitle, movedSubtitle, playable, readAnswer, sourceOf, startOf, trackRefused, unavailable, unmetLimit, type Refused } from "./playbackAnswer.ts";
import { notDelivered, withSigns, type Answered } from "./forcedSubtitles.ts";
import { sameSound, sameSubtitle, soleSound } from "./movedVersion.ts";
import { maxPictureOf, type PictureLimit } from "../data/pictureLimit.ts";
import { choosablePick } from "../data/subtitleRule.ts";
import { createReporting } from "./playbackReports.ts";
import { heardSounds, selectedRenditions } from "./separateSound.ts";
import type { PlaybackServer, PlaybackTarget, Session, SessionState, SessionSubtitles, SessionVideo, SubtitleOutcome, UnmetLimit } from "./playbackSessionTypes.ts";
import type { PlayRequest } from "../contract/models.ts";
import type { Stop } from "./watchdog.ts";

export type { KeptIds, PlaybackServer, PlaybackTarget, Session, SessionState, SessionSubtitles, SessionVideo, SubtitleOutcome } from "./playbackSessionTypes.ts";

// Ends, leaves and unanswered Plays sessions on one server started and have not yet seen land, shared by
// every session on that server: a Play in a new session that the account limit refuses for one of them
// waits for it to land, so it is never shown refused for a playback of ours still holding its place.
const pendingEndsByServer = new WeakMap<PlaybackServer, Set<Promise<void>>>();
const pendingPlaysByServer = new WeakMap<PlaybackServer, Set<Promise<unknown>>>();

function trackPending<T>(registry: WeakMap<PlaybackServer, Set<Promise<T>>>, server: PlaybackServer, done: Promise<T>) {
  let pending = registry.get(server);
  if (!pending) {
    pending = new Set();
    registry.set(server, pending);
  }
  pending.add(done);
  const forget = () => pending.delete(done);
  void done.then(forget, forget);
}

function trackPendingEnd(server: PlaybackServer, done: Promise<void>) {
  trackPending(pendingEndsByServer, server, done);
}

function pendingEndsOf(server: PlaybackServer) {
  return pendingEndsByServer.get(server);
}

function pendingPlaysOf(server: PlaybackServer) {
  return pendingPlaysByServer.get(server);
}

// Play again silently at most this many times before a playback is steady, then say why it ended.
const quickRestartLimit = 2;
const haveCurrentData = 2;
const decodeError = 3;
const sourceNotSupported = 4;
const stopsTheFilm: ReadonlySet<string> = new Set(["conversion-stopped", "film-changed", "film-gone"]);

type Kind = "audio" | "subtitles";

// The tracks a pick asked for that no Play has carried yet.
interface Wanted {
  audio?: string;
  subtitles?: string;
}

function only(kind: Kind, trackId: string): Wanted {
  return kind === "audio" ? { audio: trackId } : { subtitles: trackId };
}

// How a pick asked alone as part of two: the subtitle still wanted after it, kept checked as it lands.
interface Apart {
  readonly leftover?: string;
}

// What a Play asks the server to choose: the profile's languages, and the signs.
interface Wishes extends LanguageWishes {
  readonly signs?: boolean;
  // This Play leaves out a subtitle that failed, so it says Off though nothing yet says so.
  readonly off?: boolean;
}

// The answer as it was, or with no subtitle where the viewer has turned them off since it was asked.
function heeding(playback: Playback, turnedOff: boolean): Playback {
  return turnedOff ? { ...playback, selectedSubtitleTrackId: undefined } : playback;
}

function bothWanted(wanted: Wanted): wanted is Required<Wanted> {
  return wanted.audio !== undefined && wanted.subtitles !== undefined;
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
  let currentLink = "";
  let currentKind: PlayerSource["kind"] = "file";
  // The viewer asked to play without the Picture limit, for this play only.
  let unlimited = false;
  // The Picture limit each playback was asked with, by its id.
  const limits = new Map<string, PictureLimit>();
  // The limit the last Play couldn't be held to, and where that Play was to start.
  let unmet: UnmetLimit | undefined;
  let askedFrom: number | undefined;
  // Start over asks for the film's start until it has played; from then the place is the viewer's.
  let fromStart = target.fromStart ?? false;
  let versionId = target.versionId;
  let video: SessionVideo | null = null;
  // Played with no picture in yet, as a browser that loads nothing until play() is: it says paused until the
  // picture moves.
  let awaitingPicture = false;
  // While the film is held, paused, for the O to open onto it: whether it is to wait paused after, as the player tells.
  let waitsPaused: boolean | undefined;
  let playing = false;
  let quickRestarts = 0;
  // After a refusal saying what the app holds is out of date, Try again lets the server choose the version.
  let outOfDate = false;
  // The viewer's audio pick: sent with every Play of this visit, restarts included, and never stored. The title page's
  // picks start it.
  // The tracks the viewer picked by hand in this visit: they go with a new Picture limit, and name their version.
  const byHand = new Set([target.audioTrackId, target.subtitleTrackId]);
  let pick: string | undefined = target.audioTrackId;
  let subtitlePick: string | undefined = target.subtitleTrackId;
  let refusedPick: string | undefined;
  // How many picked sounds have been refused: the same one refused again is told anew.
  let soundRefusals = 0;
  // The sound the profile kept, which the server couldn't send, or the one it kept or saved, which the browser couldn't
  // play: no later Play of this visit asks for it again unless the viewer does, by choosing it or by Try again.
  let refusedProfileSound: string | undefined;
  // The profile's sound the playing Play carries, which a later Play of a pick carries too, so a pick of a subtitle
  // never changes the sound.
  let profileSound: string | undefined;
  // The sound the server plays for the saved language, where that isn't the version's default: the app names no track
  // for it, and knows it only to drop the language should this browser fail on it.
  let savedPlaying: string | undefined;
  let refusedSubtitlePick: string | undefined;
  // A refused pick left subtitles off, and they stay off as the film moves, until the viewer chooses again or the film
  // is asked for afresh.
  let offAfterRefusal = false;
  // The viewer's own Off, said on every Play until a subtitle is named. A subtitle the stream carries is no Off.
  let viewerOff = target.subtitlesOff === true;
  // The subtitle a Play was last refused as one the server can't deliver, a new record for each refusal.
  let undeliverable: { readonly id: string } | undefined;
  // The kept subtitle wasn't sent: no later Play of this visit asks for it again, unless by Try again.
  let refusedKeptSubtitle = false;
  // The signs the server refused: no second Play asks for them again until Try again.
  const refusedSigns = new Set<string>();
  let missedSigns: { readonly id: string } | undefined;
  // The subtitles said not to have come, by track, until they show: a notice tells each record once.
  const toldSubtitles = new Map<string, { readonly id: string }>();
  // The picks a new Play is on its way with, while that Play is still the latest thing asked: a pick made meanwhile
  // asks one Play for both.
  // joined: the subtitle that shares its Play with a pick of sound, whose row is checked before the Play lands.
  let pending: (Wanted & { asked: number; joined?: string }) | undefined;
  // The newest pick's own outcome: an earlier subtitle pick it carried ends as it does.
  let latestPick: Promise<SubtitleOutcome> | undefined;
  // The profile's languages, read once a visit where a Play carries a hint for them, and again after a read that failed.
  let askedLanguages: Promise<Languages | undefined> | undefined;
  const kept = keptChoices(target, server, leaving.signal, () => showPlaying());
  // The viewer turned subtitles off or chose a subtitle the stream carries, or one they picked was refused: no language
  // is hinted for them again.
  let subtitlesChosen = target.subtitlesOff === true;
  // Counts each Off, or choice of a subtitle the stream carries. One made while a Play is on its way wins over the
  // subtitle it asked for.
  let subtitlesCleared = 0;
  // The languages the latest Play asked for.
  let hinted: Hints = {};
  // switched: the viewer has switched to another subtitle since its Play, which the server isn't told of.
  let shown: { source: PlayerSource; moved?: MovedSubtitle; audio: SessionAudio; pickedId?: string; switched?: boolean; startingAgain?: boolean } | undefined;
  // The current playback was already ended to free its account-limit place for a replacement Play: it is no
  // longer live, so nothing may present it as playing, report on it, or end it again until a new Play takes over.
  let endedCurrent = false;
  // The latest report's answer forecast a stop: the player shows a notice while it holds, for this playback only.
  let endsSoon = false;
  // How many times a forecast has come anew: only a report without one, or a stop, ends the last. A silent restart
  // clears the notice but not this, so the forecast it meets again is not a new one.
  let forecasts = 0;
  let warned = false;
  // Ends this session started and has not yet seen land, and every playback it has already ended: an end is
  // asked once only. A replacement Play the account limit refuses waits for these and the shared pending
  // ends before asking again, so it is not shown refused for our own place still held.
  const ending = new Map<string, Promise<void>>();
  const endedIds = new Set<string>();
  // The generation the latest pick and the latest begin each asked at: whichever bumped last owns what follows.
  let pickAsked = 0;
  let beginAsked = 0;

  function endPlayback(id: string, keepalive = false): Promise<void> {
    const landing = ending.get(id);
    if (landing) return landing;
    if (endedIds.has(id)) return Promise.resolve();
    endedIds.add(id);
    const done = server.end(id, keepalive).finally(() => ending.delete(id));
    ending.set(id, done);
    trackPendingEnd(server, done);
    return done;
  }

  // Plays of this session are asked one at a time, in the order they were chosen, and the answer of a
  // superseded Play is ended before this session asks its next Play. Ends are not waited for before asking,
  // so a Play may run while an end is still landing; only an account-limit refusal waits, for this session's
  // and the shared pending settlements, before asking again. A pick or begin asked from inside one
  // continues inline instead.
  let playQueue: Promise<void> = Promise.resolve();
  function enqueuePlay<T>(operation: () => Promise<T>): Promise<T> {
    const run = playQueue.then(operation);
    playQueue = run.then(() => undefined, () => undefined);
    return run;
  }

  // Ends and unanswered Plays landing before a refused replacement Play is asked again, the applying pick's
  // playback included: each holds its place until it lands or its answer ends it, however long its subtitle
  // is still loading. Ends added while waiting are waited for too. In the app each settlement is bounded by
  // the one client's answer wait, so this wait ends even when no answer comes.
  async function awaitEnds() {
    for (const id of applyingPlays) void endPlayback(id);
    while (ending.size > 0 || (pendingEndsOf(server)?.size ?? 0) > 0 || (pendingPlaysOf(server)?.size ?? 0) > 0) {
      await Promise.allSettled([...ending.values(), ...(pendingEndsOf(server) ?? []), ...(pendingPlaysOf(server) ?? [])]);
    }
  }

  const reports = createReporting({
    server,
    video: () => video,
    awaitingPicture: () => awaitingPicture,
    refused: (refusal) => refused(refusal),
    steady: () => {
      quickRestarts = 0;
    },
    ended: () => endedCurrent,
    delivered: (playback, delivery) => delivered(playback, delivery),
    endsSoon: (soon) => {
      if (soon && !warned) forecasts += 1;
      warned = soon;
      if (soon === endsSoon) return;
      endsSoon = soon;
      showPlaying();
    },
  });

  const set = (state: SessionState) => {
    playing = state.status === "playing";
    outOfDate = state.status === "refused" && state.action === "reload";
    // The version this play asked for, or the Play answer named: offering another version needs it to know what was tried.
    const refused = state.status === "refused" && (state.reason === "machines-too-slow" || state.reason === "rendition-unavailable")
      ? { ...state, ...(versionId === undefined ? {} : { versionId }) }
      : state;
    onState(refused.status === "refused" && refused.reason === "picture-limit-not-met" && unmet ? { ...refused, unmet } : refused);
  };

  const viewerPaused = () => waitsPaused ?? video?.paused ?? false;

  // Where the film was, in the player's own seconds, as the server stopped converting it.
  function stoppedAt(): number | undefined {
    const playback = reports.current;
    const at = reports.position();
    if (!playback || at === undefined) return undefined;
    return Math.max(0, at - playback.fileStartMs) / 1000;
  }

  function refused(refusal: Refused) {
    // A film that stopped for one of these says so, and where: playing it again unasked would meet the same stop, or a
    // file that isn't the one being watched.
    const stopped = stopsTheFilm.has(refusal.reason);
    if (refusal.action === "play-again" && !stopped && quickRestarts < quickRestartLimit) {
      quickRestarts += 1;
      return restart(viewerPaused());
    }
    const placeSeconds = stopped ? stoppedAt() : undefined;
    reports.stop();
    set({ status: "refused", reason: refusal.reason, action: refusal.action, ...(placeSeconds === undefined ? {} : { placeSeconds }) });
  }

  function askLanguages(): Promise<Languages | undefined> {
    askedLanguages ??= server.languages(leaving.signal).then(
      (answer) => {
        if (answer === undefined) askedLanguages = undefined;
        return answer;
      },
      () => {
        askedLanguages = undefined;
        return undefined;
      },
    );
    return askedLanguages;
  }

  // The profile's languages, asked only where this Play would carry a hint for them: a pick of each kind, or the
  // viewer's own Off, already settles it.
  function languagesFor(audioTrackId: string | undefined, subtitleTrackId: string | undefined): Promise<Languages | undefined> {
    const settled = audioTrackId !== undefined && (subtitleTrackId !== undefined || subtitlesChosen);
    return settled ? Promise.resolve(undefined) : askLanguages();
  }

  // The sound a Play names: the viewer's own pick, else the title's kept choice. The saved language goes as a hint, as
  // any track the app chose would switch the server's rule for it off.
  function soundFor(keptSound: string | undefined, audioTrackId: string | undefined): string | undefined {
    if (audioTrackId !== undefined || refusedProfileSound !== undefined) return audioTrackId;
    // The viewer's refused pick may be the very sound the profile keeps: it isn't asked for twice.
    return keptSound === refusedPick ? undefined : keptSound;
  }

  function hintsAt(languages: Languages | undefined, audioTrackId: string | undefined, subtitleTrackId: string | undefined, withoutKeptSubtitle = false): LanguageWishes {
    return hintsFor({
      languages,
      audioPick: audioTrackId,
      subtitlePick: subtitleTrackId,
      // A kept subtitle that wasn't sent leaves subtitles off, so the viewer can be told they are.
      subtitlesChosen: subtitlesChosen || offAfterRefusal || withoutKeptSubtitle || refusedKeptSubtitle,
    });
  }

  function ask(device: DeviceStatement, fromMs: number | undefined, audioTrackId: string | undefined, subtitleTrackId: string | undefined, wishes: Wishes, version = versionId) {
    // Off wins over what the server would keep or pick, so it goes alone: no track, language or signs beside it.
    const off = subtitleTrackId === undefined && (viewerOff || offAfterRefusal || refusedKeptSubtitle || wishes.off === true);
    const request: PlayRequest = {
      titleId: target.titleId,
      device,
      ...(version === undefined ? {} : { versionId: version }),
      ...(fromMs === undefined ? {} : { startMs: fromMs }),
      ...(audioTrackId === undefined ? {} : { audioTrackId }),
      ...(subtitleTrackId === undefined ? {} : { subtitleTrackId }),
      // A sound that failed here isn't asked for again by its language either.
      ...(wishes.audio === undefined || refusedProfileSound !== undefined ? {} : { preferredAudioLanguage: wishes.audio }),
      ...(off || wishes.subtitles === undefined ? {} : { preferredSubtitleLanguage: wishes.subtitles, subtitleMode: wishes.mode }),
      ...(off || !wishes.signs ? {} : { showSigns: true }),
      ...(off ? { subtitlesOff: true } : {}),
    };
    askedFrom = fromMs;
    unmet = undefined;
    const limit = unlimited ? null : server.savedLimit();
    const answer = limit === null ? server.start(request) : askWithin(limit, request);
    // Tracked until it answers, across sessions on this server: an answer arriving after this session closed
    // ends its playback, and a replacement the limit refuses meanwhile waits for that end below.
    trackPending(pendingPlaysByServer, server, answer);
    return answer;
  }

  async function askWithin(limit: PictureLimit, request: PlayRequest) {
    const answer = await server.start({ ...request, maxPicture: maxPictureOf(limit) });
    if (answer.kind === "ok") limits.set(answer.value.id, limit);
    if (heldByLimitAlone(answer)) unmet = unmetLimit(limit, request.versionId, target);
    return answer;
  }

  // Signs show only where nothing else decided the subtitles: not a pick, a kept choice or Off.
  function signsMayShow(subtitleTrackId: string | undefined): boolean {
    // A pick the server wouldn't play is still the viewer's pick.
    return subtitleTrackId === undefined && refusedSubtitlePick === undefined && !subtitlesChosen && !refusedKeptSubtitle;
  }

  // The film's first answer, or the one that brings the signs the server had yet to make ready.
  async function settledSigns(asked: number, device: DeviceStatement, audioTrackId: string | undefined, first: Playback, wishes: Wishes): Promise<Answered> {
    applyingPlays.add(first.id);
    const settled = await withSigns(first, refusedSigns, {
      ask: (signs) => ask(device, first.startMs, first.selectedAudioTrackId ?? audioTrackId, signs, { audio: wishes.audio }, first.versionId),
      playable: (answer) => playable(answer, origin),
      current: () => asked === generation && !subtitlesChosen,
      end: (id) => void endPlayback(id),
    });
    applyingPlays.delete(first.id);
    return settled;
  }

  function toldOf(id: string) {
    const record = toldSubtitles.get(id) ?? { id };
    toldSubtitles.set(id, record);
    return record;
  }

  function toTell(id: string | undefined) {
    const choosable = choosablePick(target.subtitlesOf ?? [], id);
    return choosable === undefined ? undefined : toldOf(choosable);
  }

  // A subtitle the server was to show by itself and can't send says so on its row; one that only didn't come is said to
  // be missing. One this browser can't show says so there already.
  function noteUnsent({ refused, missed }: Answered) {
    // Off, chosen while they were asked for, leaves nothing to say of them.
    if (subtitlesChosen) return;
    missedSigns = toTell(missed);
    if (refused === undefined) return;
    refusedSigns.add(refused);
    undeliverable = toTell(refused) ?? undeliverable;
  }

  function inFlight() {
    return pending?.asked === generation ? pending : undefined;
  }

  function subtitlesNow(): SessionSubtitles {
    const wanted = inFlight();
    const chosenId = shown?.pickedId === subtitlePick ? subtitlePick : undefined;
    return { pickedId: shown?.pickedId, chosenId, pendingId: wanted?.subtitles, joinedId: wanted?.joined, refusedId: refusedSubtitlePick, undeliverable, missed: missedSigns };
  }

  function audioNow(audio: SessionAudio): SessionAudio {
    return { ...audio, refusedId: refusedPick, refusals: soundRefusals, pendingId: inFlight()?.audio };
  }

  function limitNow() {
    const limit = limits.get(reports.current?.id ?? "");
    return limit === undefined ? {} : { limit };
  }

  // soundChanged: the Audio rows say so even where the account limit ended the playback the film is still playing from.
  function showPlaying(soundChanged = false) {
    if (closed || (endedCurrent && !soundChanged)) return;
    if (shown && playing) {
      set({ status: "playing", source: shown.source, moved: shown.moved, audio: audioNow(shown.audio), subtitles: subtitlesNow(), endsSoon, forecasts, hinted, kept: kept.ids(), startingAgain: shown.startingAgain, ...limitNow() });
    }
  }

  // A sound in a stream of its own: the player is told which, and says which plays, for the reports.
  function withSound(playback: Playback, source: PlayerSource): PlayerSource {
    const renditions = selectedRenditions(playback);
    if (renditions.length === 0) return source;
    const playing = (rendition: string | undefined) => {
      if (reports.current === playback) reports.sounding(rendition);
    };
    return { ...source, sound: { renditions, playing } };
  }

  // A saved language the server answers without is said on its sound's row.
  function noteSavedSound(playback: Playback, language: string | undefined) {
    const saved = savedSoundHeard(playback, target.audioOf, refusedProfileSound === undefined ? language : undefined);
    savedPlaying = saved?.met && !saved.byDefault ? saved.id : undefined;
    if (!saved) return;
    if (!saved.met) refusedPick ??= saved.id;
    else if (refusedPick === saved.id) refusedPick = undefined;
  }

  function play(playback: Playback, source: PlayerSource, device: DeviceStatement, hints: Hints) {
    // Subtitles that show are lost anew the next time they don't come.
    if (playback.selectedSubtitleTrackId !== undefined) toldSubtitles.delete(playback.selectedSubtitleTrackId);
    if (playback.selectedSubtitleTrackId === undeliverable?.id) undeliverable = undefined;
    hinted = hints;
    noteSavedSound(playback, hints.audio);
    endedCurrent = false;
    endsSoon = false;
    fromStart = false;
    reports.start(playback);
    playback.audio = heardSounds(playback);
    currentLink = source.link;
    currentKind = source.kind;
    waitsPaused = source.start?.paused ?? false;
    versionId = playback.versionId;
    const plays = device.audio ?? [];
    const audio = { versionId: playback.versionId, tracks: playback.audio, how: playback.how, plays, pictures: device.video };
    shown = { source: withSound(playback, source), audio, pickedId: playback.selectedSubtitleTrackId };
    set({ status: "playing", source: shown.source, audio: audioNow(audio), subtitles: subtitlesNow(), endsSoon, forecasts, hinted, kept: kept.ids(), ...limitNow() });
  }

  // The subtitle the server now sends, unless the viewer turned subtitles off or chose another: one the stream carries,
  // or one the film has switched to.
  function followSubtitle(showing: NonNullable<typeof shown>, playback: Playback, { versionId: now, selectedSubtitleTrackId, subtitleWishes }: PlaybackDelivery) {
    const sent = selectedSubtitleTrackId ?? undefined;
    const before = playback.selectedSubtitleTrackId;
    const picked = subtitlePick;
    // The link of the one it selected serves the new one from here on.
    if (sent !== before) playback.subtitles = playback.subtitles.filter((track) => track.trackId !== before);
    if (showing.switched && picked !== undefined) return keepSwitched(showing, playback, picked, sent, now);
    if (picked !== undefined) subtitlePick = sent ?? sameSubtitle(target.subtitlesOf, picked, now);
    if (byHand.has(picked)) byHand.add(subtitlePick);
    const turnedOff = (subtitlesChosen || offAfterRefusal) && picked === undefined;
    hinted = hintsToTell(hinted, subtitleWishes, turnedOff);
    if (sent !== before) {
      playback.selectedSubtitleTrackId = sent;
      showing.pickedId = turnedOff ? undefined : sent;
      showing.moved = movedSubtitle(playback, showing.pickedId, isPictures(showing.pickedId), origin, target.subtitles);
      if (sent !== undefined) toldSubtitles.delete(sent);
    }
    if (turnedOff) return;
    // One refused already says so on its row.
    const missing = sent === undefined ? notDelivered(subtitleWishes)?.id ?? subtitlePick : undefined;
    missedSigns = missing === undefined || refusedSigns.has(missing) ? undefined : toTell(missing);
  }

  // The viewer's own choice goes by its id in the version moved to, whatever the server selected there.
  function keepSwitched(showing: NonNullable<typeof shown>, playback: Playback, picked: string, sent: string | undefined, now: string) {
    playback.selectedSubtitleTrackId = sent;
    subtitlePick = sameSubtitle(target.subtitlesOf, picked, now);
    if (subtitlePick === picked) return;
    if (byHand.has(picked)) byHand.add(subtitlePick);
    showing.pickedId = subtitlePick;
    showing.moved = movedSubtitle(playback, subtitlePick, isPictures(subtitlePick), origin, target.subtitles);
  }

  function isPictures(trackId: string | undefined): boolean {
    const track = target.subtitlesOf?.flatMap((version) => version.tracks).find((listed) => listed.id === trackId);
    return track !== undefined && track.image && !track.text;
  }

  // What plays has changed under the film, as when the server moves it to another version: the menus, the facts and
  // later Plays follow. The source stays as it is, or the player would start the film again.
  function delivered(playback: Playback, delivery: PlaybackDelivery) {
    if (!shown) return;
    const { versionId: now, how, selectedAudioTrackId } = delivery;
    followSubtitle(shown, playback, delivery);
    if (now !== playback.versionId) {
      pick = sameSound(pick, selectedAudioTrackId);
      byHand.add(pick);
      profileSound = sameSound(profileSound, selectedAudioTrackId);
      savedPlaying = sameSound(savedPlaying, selectedAudioTrackId);
      playback.versionId = now;
      playback.audio = soleSound(selectedAudioTrackId);
    }
    playback.how = how;
    versionId = now;
    shown.audio = { ...shown.audio, versionId: now, tracks: playback.audio, how };
    showPlaying();
  }

  function begin(fromMs: number | undefined, paused: boolean) {
    restartedFrom = undefined;
    generation += 1;
    const asked = generation;
    beginAsked = asked;
    return enqueuePlay(() => beginBody(asked, fromMs ?? (fromStart ? 0 : undefined), paused));
  }

  // keptRefused: set where the kept subtitle is left out, as the one the refused Play named and the count of Offs then.
  // What the profile keeps can change while this asks, so it is not worked out again.
  async function beginBody(asked: number, fromMs: number | undefined, paused: boolean, keptRefused: { readonly id: string; readonly clearedAt: number } | undefined = undefined) {
    if (asked !== generation) return;
    const withoutKeptSubtitle = keptRefused !== undefined;
    const device = await server.statement(cannotPlay);
    if (asked !== generation) return;
    const pickedAudio = pick;
    // Held here, as Off can clear the pick while the kept choice and the languages are still being read.
    const pickedSubtitle = withoutKeptSubtitle ? undefined : subtitlePick;
    const clearedBefore = subtitlesCleared;
    const found = await kept.find(versionId ?? target.shownVersionId);
    if (asked !== generation) return;
    // What the profile keeps comes after the viewer's own pick or Off, and isn't asked again once it couldn't play.
    const keptSound = refusedProfileSound === undefined ? found.audio : undefined;
    const languages = await languagesFor(pickedAudio ?? keptSound, pickedSubtitle);
    if (asked !== generation) return;
    const audioTrackId = soundFor(keptSound, pickedAudio);
    const listedSubtitle = found.subtitlesFor(audioTrackId);
    const keptSubtitle = pickedSubtitle === undefined && !subtitlesChosen && !offAfterRefusal && !refusedKeptSubtitle && !withoutKeptSubtitle ? listedSubtitle : undefined;
    // Off chosen since the pick was read drops it from this Play too.
    const subtitleTrackId = subtitlesCleared === clearedBefore ? pickedSubtitle ?? keptSubtitle : undefined;
    const wishes: Wishes = { ...hintsAt(languages, audioTrackId, subtitleTrackId, withoutKeptSubtitle), signs: signsMayShow(subtitleTrackId) && !withoutKeptSubtitle, off: withoutKeptSubtitle };
    // The applying pick's playback is superseded by this Play: end it now, but ask at once without waiting for
    // ends or leaves to land. With no account limit the film starts; at the limit the refusal below waits for
    // every such settlement and asks once more, so slow leave reporting never holds a start it need not hold.
    for (const id of applyingPlays) void endPlayback(id);
    let answer = await ask(device, fromMs, audioTrackId, subtitleTrackId, wishes);
    // Refused at the account limit by a playback of ours whose end is still landing, or whose Play is still
    // unanswered and ends it when the answer arrives: wait for every such settlement, then ask once more rather
    // than leave the film refused for our own place. With nothing of ours in flight (a reload or crash left the
    // old playback live past this page's memory) asking again at once could only meet the same refusal, so the
    // refusal stands for the viewer's own Try again once it has ended or gone silent.
    if (atAccountLimit(answer) && asked === generation && (ending.size > 0 || (pendingEndsOf(server)?.size ?? 0) > 0 || (pendingPlaysOf(server)?.size ?? 0) > 0)) {
      await awaitEnds();
      if (asked === generation) answer = await ask(device, fromMs, audioTrackId, subtitleTrackId, wishes);
    }
    if (asked !== generation) {
      if (answer.kind === "ok") await endPlayback(answer.value.id);
      return;
    }
    // A refusal that may be the kept subtitle's, which the viewer didn't just choose, carried from an earlier Play or
    // not: ask without it, and say so only once that plays.
    if (subtitleTrackId !== undefined && subtitleTrackId === listedSubtitle && (trackRefused(answer) || overLimit(answer))) {
      generation += 1;
      beginAsked = generation;
      return beginBody(generation, fromMs, paused, { id: subtitleTrackId, clearedAt: clearedBefore });
    }
    // The profile's sound the server won't send: the viewer didn't choose it just now, so the film plays with its own
    // sound, and that sound's row says so. Any other refusal or failure is the film's, and stands.
    // A refused track beside a subtitle pick doesn't say which was refused: it is the viewer's subtitle pick that is read
    // as refused below, and the sound is asked again with it gone, so a subtitle refusal never marks the sound's row.
    const beside = unavailable(answer) && subtitleTrackId !== undefined;
    if (audioTrackId !== pickedAudio && soundNotSent(answer) && !beside) {
      refusedPick = audioTrackId;
      refusedProfileSound = audioTrackId;
      generation += 1;
      beginAsked = generation;
      return beginBody(generation, fromMs, paused);
    }
    // A pick the server refuses as unavailable on a restart: the film plays again with the server's own choice, and the
    // picked row says so. Any other failure keeps the pick, for Try again.
    if (unavailable(answer) && (audioTrackId !== undefined || subtitleTrackId !== undefined)) {
      // A sound the profile asked for goes on being asked for without the subtitle; only the viewer's own is refused here.
      if (audioTrackId !== undefined && audioTrackId === pickedAudio) refusedPick = audioTrackId;
      if (subtitleTrackId !== undefined) {
        refusedSubtitlePick = subtitleTrackId;
        undeliverable = { id: subtitleTrackId };
        // The viewer chose that subtitle, so the retry plays with none rather than one the profile's languages hint.
        subtitlesChosen = true;
        offAfterRefusal = true;
      }
      pick = undefined;
      subtitlePick = undefined;
      generation += 1;
      beginAsked = generation;
      return beginBody(generation, fromMs, paused);
    }
    if (answer.kind === "refused") return set({ status: "refused", reason: answer.reason, action: answer.action });
    if (answer.kind === "failed") return set({ status: "failed" });
    const settled = playable(answer, origin) && !subtitlesChosen ? await settledSigns(asked, device, audioTrackId, answer.value, wishes) : { playback: answer.value };
    if (asked !== generation) return endPlayback(settled.playback.id);
    const playback = settled.playback;
    const read = readAnswer(playback, origin);
    if ("status" in read) {
      void endPlayback(playback.id);
      return set(read);
    }
    noteUnsent(settled);
    profileSound = audioTrackId === pickedAudio ? undefined : audioTrackId;
    refusedKeptSubtitle ||= withoutKeptSubtitle;
    // Only now that the film plays without it: a sound refused beside it may have been the cause.
    // Off chosen since the refused Play was asked leaves nothing to say.
    if (keptRefused?.clearedAt === subtitlesCleared) undeliverable = toldOf(keptRefused.id);
    if (withoutKeptSubtitle) subtitlePick = undefined;
    // The kept subtitle goes with this visit's later Plays, as a pick does, unless Off was chosen meanwhile.
    if (!subtitlesChosen) subtitlePick ??= sameSubtitle(target.subtitlesOf, keptSubtitle, playback.versionId);
    const resuming = fromMs === undefined && target.resumeAt !== undefined;
    // A place picked while a restart was asked wins over the one it asked for.
    const since = restartedFrom && reports.placeOn(restartedFrom);
    const placed = since === undefined ? playback : { ...playback, startMs: since };
    const start = resuming ? { at: target.resumeAt ?? 0, paused: true } : startOf(placed, waitsPaused ?? paused);
    const turnedOff = subtitlesCleared !== clearedBefore;
    const landed = heeding(playback, turnedOff);
    play(landed, sourceOf(landed, read.kind, read.link, start, origin, target.subtitles), device, hintsToTell(wishes, answer.value.subtitleWishes, turnedOff));
  }

  // A subtitle pick the server doesn't play, for any reason: the film plays on as it was, with subtitles off, and the
  // picked row says so. Choosing it again asks again.
  function subtitleNotPlayed(trackId: string): SubtitleOutcome {
    pending = undefined;
    subtitlePick = undefined;
    refusedSubtitlePick = trackId;
    offAfterRefusal = true;
    showPlaying();
    return "off";
  }

  // The picked subtitle's WebVTT, loaded while the film before it plays on, so its picture and subtitle stay until the
  // new one's cues are in. One still on its way by then goes without it, for the player to wait out: nothing is held
  // for it, neither the new Play nor another pick.
  async function withPickedText(source: PlayerSource, signal: AbortSignal): Promise<PlayerSource> {
    const subtitles = await Promise.all(source.subtitles.map(async (subtitle) => {
      if (!subtitle.selected || subtitle.fetched) return subtitle;
      const asked = Date.now();
      const text = await server.subtitleText(source.link, subtitle.link, signal);
      return text === undefined ? { ...subtitle, waitedMs: Date.now() - asked } : { ...subtitle, fetched: { text } };
    }));
    return { ...source, subtitles };
  }

  // Where the film is now, for a Play the server answered a while ago: the new one takes over at the same place.
  function startNow(playback: Playback): PlayerStart {
    const paused = viewerPaused();
    const at = reports.position();
    return startOf(at === undefined ? playback : { ...playback, startMs: at }, paused);
  }

  // Every pick exit settles here: after the account limit ended the playback it replaces, a pick that neither
  // played nor was refused leaves the ended playback shown as playing with nothing reporting, unless a newer
  // pick or a later begin owns what follows. Then play again from where the film is.
  function settleEnded(playback: Playback, asked: number) {
    if (closed || !endedCurrent || !playing) return;
    if (pickAsked !== asked) return;
    if (beginAsked > asked) return;
    if (reports.current !== undefined && reports.current !== playback) return;
    restart(viewerPaused());
  }

  // A subtitle pick answers whatever was said of the one before it.
  function forgetLostSubtitle() {
    refusedSubtitlePick = undefined;
    offAfterRefusal = false;
    undeliverable = undefined;
    missedSigns = undefined;
  }

  // Shows a subtitle the playing playback has a link for, with no new Play. A pick of sound on its way starts the film
  // again whatever this does, so the subtitle joins its Play instead.
  function switchSubtitle(trackId: string): boolean {
    const playback = reports.current;
    const before = inFlight();
    if (!playback || !shown || endedCurrent || before?.audio !== undefined) return false;
    const moved = linkedSubtitle(playback, trackId, currentKind, origin, target.subtitles);
    if (!moved) return false;
    // Another subtitle's Play still on its way is passed by, and its playback ended once answered.
    if (before) {
      pending = undefined;
      generation += 1;
    }
    byHand.add(trackId);
    subtitlePick = trackId;
    subtitlesNamed();
    forgetLostSubtitle();
    toldSubtitles.delete(trackId);
    dropSubtitleHint();
    shown = { ...shown, moved, pickedId: trackId, switched: true };
    showPlaying();
    return true;
  }

  // What the Play was asked for by language is no longer what shows, so nothing is said of it.
  function dropSubtitleHint() {
    hinted = hinted.audio === undefined ? {} : { audio: hinted.audio };
  }

  // A pick plays from where the film is, in a playback of its own: the one playing goes on until the server answers
  // and the new one's subtitle is in, and plays on if the server refuses, the picked row saying so. A pick made while
  // another is on its way asks one Play for both; otherwise each goes with the other kind's pick in force.
  async function repick(kind: Kind, trackId: string): Promise<SubtitleOutcome> {
    const playback = reports.current;
    if (!playback) return "overtaken";
    byHand.add(trackId);
    const before = inFlight();
    generation += 1;
    const asked = generation;
    pickAsked = asked;
    const wanted = { audio: before?.audio, subtitles: before?.subtitles, ...only(kind, trackId) };
    pending = { ...wanted, joined: wanted.audio === undefined ? undefined : wanted.subtitles, asked };
    if (kind === "subtitles") forgetLostSubtitle();
    // The rows show what is asked at once: the subtitle checked, the sound waiting.
    showPlaying(kind === "audio");
    const run = enqueuePlay(() => repickBody(playback, asked, kind, trackId, wanted)).finally(() => settleEnded(playback, asked));
    latestPick = run;
    return endedWithCarrier(run, kind, trackId);
  }

  // A pick a newer one carries ends as the newest Play carrying it does, however many picks later that is.
  async function endedWithCarrier(run: Promise<SubtitleOutcome>, kind: Kind, trackId: string): Promise<SubtitleOutcome> {
    let outcome = await run;
    let ran = run;
    while (outcome === "overtaken" && inFlight()?.[kind] === trackId && latestPick !== undefined && latestPick !== ran) {
      ran = latestPick;
      outcome = await ran;
    }
    return outcome;
  }

  async function repickBody(playback: Playback, asked: number, kind: Kind, trackId: string, wanted: Wanted, apart: Apart | undefined = undefined): Promise<SubtitleOutcome> {
    const overtaken = () => asked !== generation || playback !== reports.current;
    if (asked !== generation) return "overtaken";
    const device = await server.statement(cannotPlay);
    if (closed) return "overtaken";
    if (asked !== generation) return "overtaken";
    const audioTrackId = wanted.audio ?? pick;
    const subtitleTrackId = wanted.subtitles ?? subtitlePick;
    const clearedBefore = subtitlesCleared;
    const turnedOff = () => subtitlesCleared !== clearedBefore;
    const subtitleStillWanted = () => (turnedOff() ? undefined : subtitleTrackId);
    const askedAudio = audioTrackId ?? profileSound;
    const languages = await languagesFor(askedAudio, subtitleTrackId);
    if (asked !== generation) return "overtaken";
    // A pick never changes the sound, so it brings no language the playing Play didn't carry.
    const { audio: language, ...unheard } = hintsAt(languages, askedAudio, subtitleTrackId);
    const wishes: Wishes = {
      ...unheard,
      ...(hinted.audio === undefined || language === undefined ? {} : { audio: language }),
      // A sound asked by itself may have a picked subtitle still to be played after it.
      signs: signsMayShow(subtitleTrackId) && apart?.leftover === undefined,
    };
    const askPick = () => ask(device, reports.position(), askedAudio, subtitleStillWanted(), wishes);
    let answer = await askPick();
    if (overtaken()) {
      if (answer.kind === "ok") await endPlayback(answer.value.id);
      return "overtaken";
    }
    // At the account limit this live playback itself counts, so the replacement Play is refused for our own
    // place. Ending it frees the place: end it, then ask once more, once only. The timer stops so no report
    // follows the end; the film itself plays on until the new Play takes over, as it does for any pick.
    if (atAccountLimit(answer)) {
      endedCurrent = true;
      reports.stopTimer();
      await endPlayback(playback.id);
      // A newer pick's applying playback may be the one holding the place now: ending it frees the place too.
      for (const id of [...applyingPlays]) await endPlayback(id);
      if (closed || asked !== generation) return "overtaken";
      answer = await askPick();
      if (overtaken()) {
        if (answer.kind === "ok") await endPlayback(answer.value.id);
        return "overtaken";
      }
    }
    // A refusal or failure of two picks doesn't say which one it was for: ask each alone, the earlier first, as any
    // single pick is asked, so a pick the server won't send never holds back the other.
    if (bothWanted(wanted) && (unavailable(answer) || (!endedCurrent && leavesFilmPlaying(answer)))) return askApart(playback, kind, wanted);
    if (kind === "subtitles" && !bothWanted(wanted) && !playable(answer, origin)) {
      if (answer.kind === "ok") void endPlayback(answer.value.id);
      // The playback it replaces is already ended, so there is no film to play on as it was: say why it ended,
      // keeping the pick for Try again. A refused track asked alone beside another pick doesn't end it: the other
      // still plays.
      if (endedCurrent && !(apart && unavailable(answer))) {
        keepPicks(audioTrackId, subtitleStillWanted());
        pending = undefined;
        if (answer.kind === "refused") return endFor(playback, answer);
        if (answer.kind === "ok") {
          const read = readAnswer(answer.value, origin);
          return endFor(playback, "status" in read ? read : { status: "failed" });
        }
        return endFor(playback, { status: "failed" });
      }
      if (unavailable(answer)) undeliverable = { id: trackId };
      return subtitleNotPlayed(trackId);
    }
    // A pick the server can't play now, or never answers, keeps the film playing and says so on its row, unless the
    // playback it replaces already ended above and no other pick is left to play it.
    if (leavesFilmPlaying(answer) && (!endedCurrent || (apart && unavailable(answer)))) {
      // A subtitle still wanted goes on in its own Play, so its row stays checked.
      pending = pending && { ...pending, audio: undefined };
      refusedPick = trackId;
      soundRefusals += 1;
      showPlaying(true);
      return "overtaken";
    }
    // Any other failed Play ends the film as it does for any Play, keeping the pick for Try again.
    if (answer.kind !== "ok") {
      keepPicks(audioTrackId, subtitleStillWanted());
      return endFor(playback, answer.kind === "refused" ? answer : { status: "failed" });
    }
    const settled = playable(answer, origin) && !turnedOff() ? await settledSigns(asked, device, askedAudio, answer.value, wishes) : { playback: answer.value };
    if (closed) return "overtaken";
    const read = readAnswer(settled.playback, origin);
    if ("status" in read) {
      void endPlayback(settled.playback.id);
      keepPicks(audioTrackId, subtitleStillWanted());
      return endFor(playback, read);
    }
    const applying = settled.playback.id;
    applyingPlays.add(applying);
    const sourceFor = (played: Playback) => sourceOf(played, read.kind, read.link, startOf(settled.playback, false), origin, target.subtitles);
    const loaded = await withPickedText(sourceFor(heeding(settled.playback, turnedOff())), leaving.signal);
    applyingPlays.delete(applying);
    if (closed) return "overtaken";
    if (overtaken()) {
      await endPlayback(applying);
      return "overtaken";
    }
    // Read again only now: Off may have been chosen while the subtitle's text loaded.
    const landed = heeding(settled.playback, turnedOff());
    const source = turnedOff() ? sourceFor(landed) : loaded;
    const start = startNow(settled.playback);
    pending = apart?.leftover === undefined ? undefined : { subtitles: apart.leftover, joined: apart.leftover, asked };
    // A track failed on stays named while it is the choice; another choice may play as it is.
    if (wanted.audio !== undefined) forgetTracks(cannotPlay, answer.value.versionId);
    if (wanted.audio !== undefined) profileSound = undefined;
    if (wanted.audio !== undefined) void kept.keep("audio", wanted.audio);
    keepPicks(audioTrackId, subtitleStillWanted());
    // A pick refused alongside this one keeps saying so.
    if (wanted.audio !== undefined) refusedPick = undefined;
    if (wanted.subtitles !== undefined) refusedSubtitlePick = undefined;
    noteUnsent(settled);
    reports.stop();
    void endPlayback(playback.id);
    play(landed, { ...source, start }, device, hintsToTell(wishes, answer.value.subtitleWishes, turnedOff()));
    return "playing";
  }

  function keepPicks(audioTrackId: string | undefined, subtitleTrackId: string | undefined) {
    pick = audioTrackId;
    subtitlePick = subtitleTrackId;
    if (subtitleTrackId !== undefined) subtitlesNamed();
  }

  // A subtitle named ends every Off.
  function subtitlesNamed() {
    viewerOff = false;
    offAfterRefusal = false;
    refusedKeptSubtitle = false;
  }

  // Two picks asked alone, the earlier first. The later one goes only if nothing newer was chosen meanwhile, and from the
  // playback now playing, which the earlier one may have replaced. A subtitle pick ends as its own Play does.
  async function askApart(playback: Playback, later: Kind, wanted: Required<Wanted>): Promise<SubtitleOutcome> {
    const earlier = later === "audio" ? "subtitles" : "audio";
    // A subtitle still wanted after the first Play stays checked as it lands.
    const leftover = later === "subtitles" ? wanted.subtitles : undefined;
    const asking = askAlone(playback, earlier, wanted[earlier], wanted, wanted.subtitles, { leftover });
    const askedFirst = generation;
    const first = await asking;
    const current = reports.current;
    if (!current || generation !== askedFirst) return first;
    // A refused subtitle is no longer joined: its row goes back to the track playing.
    const second = await askAlone(current, later, wanted[later], only(later, wanted[later]), leftover, {});
    return earlier === "subtitles" ? first : second;
  }

  // The rows keep showing every pick still wanted while this one is asked.
  function askAlone(playback: Playback, kind: Kind, trackId: string, stillWanted: Wanted, joined: string | undefined, apart: Apart): Promise<SubtitleOutcome> {
    generation += 1;
    pending = { ...stillWanted, joined, asked: generation };
    showPlaying();
    return repickBody(playback, generation, kind, trackId, only(kind, trackId), apart);
  }

  // The film the pick was asked from ends, and the player says why, unless the account limit already ended it
  // to free its place for the replacement Play, which then failed too.
  function endFor(playback: Playback, state: Refused | { status: "failed" | "unknown-answer" }): SubtitleOutcome {
    reports.stop();
    if (!endedCurrent) void endPlayback(playback.id);
    pending = undefined;
    refusedPick = undefined;
    set("kind" in state ? { status: "refused", reason: state.reason, action: state.action } : state);
    return "overtaken";
  }

  // The playback a restart replaces, whose film the viewer may still pick places in while Play is asked.
  let restartedFrom: Playback | undefined;

  // After any end, Play again from where the viewer was, saying nothing unless Play is refused.
  // sendPlace: the old playback's last place goes before its end, so leaving before the new one starts keeps it.
  function restart(paused: boolean, sendPlace = false) {
    // The viewer may still ask otherwise before the server answers.
    if (waitsPaused !== undefined) waitsPaused = paused;
    const from = reports.position();
    const old = reports.current;
    const last = reports.body(true);
    const pending = reports.pending;
    reports.stop();
    if (old && !endedCurrent) {
      if (sendPlace) {
        // Ended by the leave, so nothing else ends it again.
        endedIds.add(old.id);
        void trackPendingEnd(server, reports.leave(old, last, pending));
      } else {
        void endPlayback(old.id);
      }
    }
    if (!playing) {
      warned = false;
      set({ status: "starting" });
    }
    // The notice belonged to the playback that ended.
    endsSoon = false;
    // No track is known to play until the new answer says which.
    if (shown) shown = { ...shown, ...(sendPlace ? { startingAgain: true } : {}), audio: { ...shown.audio, tracks: [], asking: true } };
    showPlaying();
    void begin(from, paused);
    restartedFrom = old;
  }

  // The sound the profile asked for failed in this browser: the film starts again in its own, and that row says so.
  function refuseProfileSound(trackId: string) {
    refusedProfileSound = trackId;
    refusedPick = trackId;
    profileSound = undefined;
  }

  async function videoFailed(code: number | undefined, stop?: Stop, link = currentLink) {
    // A pick's playback takes over before the player lets go of the source it replaces, whose stream then ends.
    if (link !== currentLink) return;
    const playback = reports.current;
    if (!playback || endedCurrent) return;
    reports.markFailing(playback);
    reports.stopTimer();
    // A stop with no known cause asks the server now, beside the last report, so a server that is down costs one wait.
    const unexplained = stop?.bound !== undefined && stop.cause === "unknown";
    const asked = unexplained ? server.answers(playback.id) : undefined;
    await reports.pending;
    if (playback !== reports.current || endedCurrent) return;
    const result = await reports.send(playback, true);
    if (playback !== reports.current || endedCurrent) return;
    // A film the player gave up on stays stopped where it is, even where the server asks to play it again, unless
    // the server says why: a stopped conversion has its own screen, which offers Play from this place.
    const gaveUp = stop !== undefined && result.kind === "refused" && result.action === "play-again" && !stopsTheFilm.has(result.reason);
    if (interrupts(result) && !gaveUp) return refused(result);
    const decoder = code === decodeError || code === sourceNotSupported;
    const entry = failedEntry(playback, server.typePlays);
    // A part already named failed again, so the server sent it anyway: asking again could only repeat it.
    const named = isNamed(cannotPlay, entry);
    // A playing profile sound is dropped after one failure, whatever the failure names, and so on a later visit that
    // meets the same list: the film starts again in its own sound instead of ending failed.
    const fromProfile = profileSound ?? savedPlaying;
    const dropsSound = fromProfile !== undefined;
    // The playback lives and its file or stream still answers, so this browser can't play what it said it plays.
    if (result.kind === "live" && decoder && (!named || dropsSound) && (await server.linkAnswers(currentLink, currentKind))) {
      if (playback !== reports.current || endedCurrent) return;
      if (!named) cannotPlay.push(entry);
      if (fromProfile !== undefined) refuseProfileSound(fromProfile);
      return restart(waitsPaused ?? false);
    }
    // An answered report is answer enough, so the screen never waits on the other read.
    const cause = asked && (result.kind !== "failed" || await asked ? "not-arriving" : "offline");
    if (playback !== reports.current || endedCurrent) return;
    reports.stop();
    void endPlayback(playback.id);
    set({ status: "failed", stop: stop && cause ? { ...stop, cause } : stop });
  }

  // A pause, play or seek reports at once: the contract asks for reports at least this often, so an extra one is allowed.
  function onChange() {
    void reports.reportNow();
  }

  // The viewer asks afresh, so the profile's sound and subtitle are tried again.
  function askKeptAgain() {
    if (refusedPick === refusedProfileSound) refusedPick = undefined;
    refusedProfileSound = undefined;
    refusedKeptSubtitle = false;
  }

  return {
    open: () => void begin(undefined, false),
    // Where the viewer was is read now, while the player is still there.
    close: (pageLeaving = false) => {
      if (closed) return;
      closed = true;
      leaving.abort();
      generation += 1;
      for (const id of applyingPlays) void endPlayback(id, pageLeaving);
      applyingPlays.clear();
      const playback = reports.current;
      const last = reports.body(true);
      const pending = reports.pending;
      reports.stop();
      // Already ended for the account limit: no last report and no second end for it.
      if (!playback || endedCurrent) return;
      // The leave (last report, then end) joins the shared pending ends: a player opened next asks its Play at
      // once and, only if the account limit refuses it for this playback still holding its place, waits for the
      // leave to land before asking again.
      if (!pageLeaving) return trackPendingEnd(server, reports.leave(playback, last, pending));
      // Nothing can wait for an answer as the page goes: the last report and then the end are sent at once, both to
      // outlive it. A report in flight doesn't hold the last place back, as the server still counts a late report.
      void server.report(playback.id, last, true);
      void endPlayback(playback.id, true);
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
      askKeptAgain();
      offAfterRefusal = false;
      refusedSigns.clear();
      undeliverable = undefined;
      // Tracks belong to a version, so a pick goes with it.
      if (outOfDate) {
        versionId = undefined;
        pick = undefined;
        subtitlePick = undefined;
      }
      restart(paused);
    },
    limitChanged: () => {
      unlimited = false;
      askKeptAgain();
      // The server chooses anew under the new limit: only the viewer's own version and picks go with the Play.
      const picks = [pick, subtitlePick].filter((trackId) => byHand.has(trackId));
      versionId = target.versions?.find((version) => version.tracks?.some((track) => picks.includes(track.id)))?.id ?? target.versionId;
      if (!byHand.has(subtitlePick)) subtitlePick = undefined;
      restart(viewerPaused(), true);
    },
    playWithoutLimit: () => {
      unlimited = true;
      askKeptAgain();
      offAfterRefusal = false;
      set({ status: "starting" });
      void begin(askedFrom, false);
    },
    filmHeld: (paused) => {
      waitsPaused = paused;
    },
    videoFailed,
    chooseAudio: (trackId) => void repick("audio", trackId),
    chooseSubtitles: async (trackId, thisPlayOnly = false) => {
      const clearedBefore = subtitlesCleared;
      // A film starting again has nothing to show the pick in until its Play is answered.
      if (!reports.current) await playQueue;
      if (subtitlesCleared !== clearedBefore) return "overtaken";
      const outcome = switchSubtitle(trackId) ? "playing" : await repick("subtitles", trackId);
      if (outcome === "playing" && !thisPlayOnly) void kept.keep("subtitles", trackId);
      return outcome;
    },
    subtitleNotLoaded: (trackId) => {
      const playback = reports.current;
      if (playback) playback.subtitles = playback.subtitles.filter((track) => track.trackId !== trackId);
    },
    clearSubtitlePick: (thisPlayOnly = false, carried = false) => {
      if (!thisPlayOnly) void kept.keep("subtitles", null);
      // A subtitle pick still on its way is dropped, and its playback ended if the server answers it; an audio pick
      // it travels with is asked again alone.
      const before = inFlight();
      if (before?.subtitles !== undefined) {
        pending = undefined;
        generation += 1;
        if (before.audio !== undefined) void repick("audio", before.audio);
      }
      subtitlePick = undefined;
      refusedSubtitlePick = undefined;
      undeliverable = undefined;
      missedSigns = undefined;
      subtitlesChosen = true;
      if (carried) subtitlesNamed();
      viewerOff = !carried;
      subtitlesCleared += 1;
      dropSubtitleHint();
      showPlaying();
    },
    // While the page is hidden, the browser may run its timers only about once a minute (Chrome does so for a page
    // hidden over 5 minutes: https://developer.chrome.com/blog/timer-throttling-in-chrome-88), short of the cadence Play
    // asks for, which a hidden page therefore can't keep. A report goes as the page hides and another as it comes back.
    // If the server ended the playback for the silence between, that one is refused, and the film plays again from
    // the same place without a word.
    visibilityChanged: (hidden) => void (hidden ? reports.reportHidden() : reports.reportNow()),
  };
}
