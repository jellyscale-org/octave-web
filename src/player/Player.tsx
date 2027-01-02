import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { PictureLimit } from "../data/pictureLimit.ts";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router";
import type { Track } from "../contract/models.ts";
import { useGoBack } from "../components/goBack.ts";
import { useViewer } from "../data/viewer.tsx";
import { opened, pressed, startedByItself, startsByItself, tookNextEpisode } from "./autoPlay.ts";
import type { AudioChoice, RefusedSound } from "./audioChoices.ts";
import { PlayerControls, type PlayerMenu } from "./Controls.tsx";
import { useFootCues } from "./cuesAbove.ts";
import { useTopCues } from "./topCues.ts";
import { CantPlay } from "./CantPlay.tsx";
import { Countdown } from "./Countdown.tsx";
import { pictureRowId, type MovedSubtitle, type PlayerSource, type Tracks } from "./engine.ts";
import { filmTime } from "./filmClock.ts";
import { forgetPlayerStart, onPageLeft } from "./playerStart.ts";
import { actionFor, type PlayerAction } from "./keys.ts";
import type { MediaSessionState } from "./mediaSession.ts";
import type { NextUp } from "./nextEpisode.ts";
import { ShortcutsDialog } from "../components/ShortcutsDialog.tsx";
import { StillWatching } from "./StillWatching.tsx";
import { useBand } from "./useBand.ts";
import { useControls, type Controls } from "./useControls.ts";
import { pictureBox } from "./doubleTap.ts";
import { useDoubleTap, usePhone } from "./useDoubleTap.ts";
import { SkipArrow } from "./SkipArrow.tsx";
import { countdownLeft, opensBeforeEndSeconds } from "./useCountdown.ts";
import { useEngine, type ErrorTaker } from "./useEngine.ts";
import { useHoldForMenu } from "./useHoldForMenu.ts";
import { slowToTell, useNotice } from "./useNotice.ts";
import { useMediaSession } from "./useMediaSession.ts";
import { watchFirstFrame } from "./playMarks.ts";
import { useVideoState } from "./useVideoState.ts";
import { useWatchdog } from "./useWatchdog.ts";
import { Loader } from "./Loader.tsx";
import { Notice } from "./Notice.tsx";
import { PhoneOffer } from "./PhoneOffer.tsx";
import { placeLoader } from "./placeLoader.ts";
import { useOpening, type OpeningPhase } from "./useOpening.ts";
import { useResumedAt } from "./useResumedAt.ts";
import type { SubtitleChoice } from "./subtitleChoices.ts";
import { signsHeldOff, subtitleForC } from "./forcedSubtitles.ts";
import { useLostSubtitles } from "./useLostSubtitles.ts";
import { useSubtitleWait } from "./useSubtitleWait.ts";
import { subtitleFoot, subtitleSize } from "./subtitleFoot.ts";
import type { UnmetNotes } from "./languageHints.ts";
import type { Opening } from "./opening.ts";
import { words } from "../words.ts";

export interface PlayerProps {
  title: string;
  episode: string | undefined;
  // The address of the picture the system's media controls show, where the page has one.
  artwork?: string;
  kind: string;
  back: { to: string; word: string; name?: string };
  source: PlayerSource;
  // The subtitle in place of the source's own, once the viewer has switched or the stream has moved.
  moved?: MovedSubtitle;
  // The server's audio tracks, in place of the stream's own.
  audio?: AudioChoice;
  // What the server says it delivers now, where that changed after the source was made.
  how?: PlayerSource["how"];
  // The film's track playing, for How it plays's Sound row.
  playingSound?: Track;
  // The tracks of the version playing, as the title lists them, for Technical details.
  versionTracks?: readonly Track[];
  // Which version plays, when the server chose another, for How it plays.
  version?: string;
  limit?: PictureLimit;
  // The screen is the only reason the film's HDR isn't shown.
  heldByScreen?: boolean;
  // The film is starting again under a new Picture limit: the loader shows over it until the answer comes.
  startingAgain?: boolean;
  onLimit?: () => void;
  // How it plays says why for each subtitle of pictures this browser can't show.
  // The title's subtitles to choose from.
  subtitles?: SubtitleChoice;
  // What the profile keeps for this film or show: whether the sound playing is it, and the subtitle or the Off it keeps.
  kept?: { title: string; sound: boolean; subtitleId?: string; subtitlesOff?: boolean };
  // The viewer chose Off in the title page's Subtitles pill: the film starts with subtitles off, whatever the stream
  // offers. A choice made in the menu after it stands.
  subtitlesOff?: boolean;
  // The subtitle picked on the title page.
  pickedSubtitle?: string;
  // The server refused the subtitle last picked, on the title page or in the menu, and the film plays on.
  refusedSubtitle?: boolean;
  // What the profile's languages asked for that the film can't give, said under the list it belongs to.
  unmet?: UnmetNotes;
  // The conversion may stop soon: a note says so over the film, which plays on.
  endsSoon?: boolean;
  // How many times that has come anew; each is said once on its own.
  forecasts?: number;
  // A chosen sound that couldn't play, until the viewer has been told.
  refusedSound?: RefusedSound;
  onSoundTold?: (id: string) => void;
  // The title's subtitle that was picked, which the player failed to fetch.
  onSubtitleNotLoaded?: (id: string) => void;
  toldLost?: Set<object>;
  // The episode that follows this one, and where playing it goes; episodes only.
  next?: NextUp & { to: string };
  // The page's own address, so a page that starts by itself is told apart from one the viewer opened.
  id: string;
  // Told of the <video> once it is there, for a caller that reports on it.
  onVideo?: (video: HTMLVideoElement | null) => void;
  // While the film is held for the O to open, whether it is to wait paused after; undefined once it is let go.
  onHeld?: (waitsPaused: boolean | undefined) => void;
  // Takes a media error first; see useEngine.
  takeError?: ErrorTaker;
  // Try again, when the caller starts the source again itself.
  onRetry?: () => void;
  // What the player's own failure names: an episode by its own name, with its show and place above it.
  failureNames?: { title?: string; context?: string };
}

// C turns subtitles off, a subtitle on its way included, or turns one on.
function toggleSubtitles(tracks: Tracks, choose: (id: string | undefined) => void, lastPlayed: string | undefined, handPicked: ReadonlySet<string>, sound: string | undefined) {
  if (tracks.subtitleId !== undefined || tracks.pendingSubtitleId !== undefined) return choose(undefined);
  const id = subtitleForC(tracks.subtitles, lastPlayed, handPicked, sound);
  if (id !== undefined) choose(id);
}

function perform(action: PlayerAction, controls: Controls) {
  const actions: Partial<Record<PlayerAction, () => void>> = {
    playPause: controls.playPause,
    back: () => controls.skip(-1),
    forward: () => controls.skip(1),
    volumeUp: () => controls.stepVolume(1),
    volumeDown: () => controls.stepVolume(-1),
    mute: controls.toggleMute,
    fullScreen: controls.toggleFullScreen,
  };
  actions[action]?.();
}

// The bar's own controls, an open menu with its catcher, and the notice's Close.
const barSelector = ".player__controls, .player-notice";

function isOnBar(target: EventTarget): boolean {
  return target instanceof Element && target.closest(barSelector) !== null;
}

// A browser's own duration can be wrong for a file whose clock starts after 0, so the server's length is taken first.
// Without it, a stream runs from where it starts in the film to the film's end.
function filmLength(browserSeconds: number, source: PlayerSource): number {
  if (source.lengthMs !== undefined && source.lengthMs > 0) return source.lengthMs / 1000;
  if (browserSeconds <= 0) return 0;
  return browserSeconds + (source.streamStart ?? 0);
}

// Subtitles, the transport and the menus keep clear of the panel, whose height changes as it wraps; on a short
// screen they keep clear of the top band too, which wraps in a narrow window. Each band also notes whether it reaches
// the picture, full width and centered, so upright it takes the short screen's scrim only where it does.
function usePanelSize(panel: HTMLElement | null, container: HTMLElement | null, video: HTMLVideoElement | null) {
  useEffect(() => {
    const top = container?.querySelector<HTMLElement>(".player-top");
    if (!panel || !container || !top || !video) return;
    const measure = () => {
      container.style.setProperty("--panel-block-size", `${panel.offsetHeight}px`);
      container.style.setProperty("--top-block-size", `${top.offsetHeight}px`);
      container.style.setProperty("--top-band-end", `${parseFloat(getComputedStyle(top).marginBlockStart) + top.offsetHeight}px`);
      const margin = pictureMargin(container, video);
      container.style.setProperty("--picture-margin", `${margin}px`);
      const room = { width: container.clientWidth, height: container.clientHeight };
      const picture = { width: video.videoWidth, height: video.videoHeight };
      container.style.setProperty("--subtitle-foot", `${subtitleFoot(room, picture)}px`);
      const size = subtitleSize(room, picture);
      container.style.setProperty("--subtitle-size", size ? `${size}px` : "");
      container.toggleAttribute("data-top-over-picture", margin < top.offsetHeight);
      container.toggleAttribute("data-foot-over-picture", margin < panel.offsetHeight);
      container.style.setProperty("--picture-side", `${pictureBox(room, picture).left}px`);
      placeLoader(container, top, panel);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    observer.observe(top);
    observer.observe(container);
    video.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      video.removeEventListener("resize", measure);
    };
  }, [panel, container, video]);
}

// The black above and below the picture, which fits the window's width or height whole; none until its size is known.
function pictureMargin(container: HTMLElement, video: HTMLVideoElement): number {
  if (!video.videoWidth || !video.videoHeight) return container.clientHeight / 2;
  const height = Math.min(container.clientHeight, (container.clientWidth * video.videoHeight) / video.videoWidth);
  return (container.clientHeight - height) / 2;
}

// What the system's media controls declare, from the player's own state in the order it settles.
function mediaSessionState(failed: boolean, starting: boolean, buffering: boolean, seeking: boolean, paused: boolean): MediaSessionState {
  if (failed) return "none";
  if (starting) return "starting";
  if (buffering) return "buffering";
  if (seeking) return "seeking";
  if (paused) return "paused";
  return "playing";
}

// The opening's step while the film starts; none once it has opened.
function stepOf(opening: OpeningPhase): "waiting" | Opening["name"] | undefined {
  if (opening === "done") return undefined;
  if (opening === "waiting") return "waiting";
  return opening.name;
}

// Said while the sound playing, or the subtitle or Off in use, is the one the profile keeps.
function keptLine(kept: PlayerProps["kept"], tracks: Tracks): string | undefined {
  if (!kept?.title) return undefined;
  const subtitleInUse = tracks.subtitleId === undefined ? kept.subtitlesOff === true : tracks.subtitleId === kept.subtitleId;
  if (!kept.sound && !subtitleInUse) return undefined;
  return words["tracks.keptFor"]({ title: kept.title });
}

export function Player({ title, episode, artwork, kind, back, source, moved, how, audio, playingSound, versionTracks, version, limit, heldByScreen, startingAgain, onLimit, subtitles, onSubtitleNotLoaded, kept, subtitlesOff, pickedSubtitle, refusedSubtitle, unmet, endsSoon = false, forecasts = 0, refusedSound, onSoundTold, toldLost, next, id, onVideo, onHeld, takeError, onRetry, failureNames }: PlayerProps) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [panelBox, setPanelBox] = useState<HTMLDivElement | null>(null);
  const [offerBox, setOfferBox] = useState<HTMLDivElement | null>(null);
  const [menu, setMenu] = useState<PlayerMenu>(undefined);
  const [shortcuts, setShortcuts] = useState(false);
  const shortcutOpener = useRef<HTMLElement | null>(null);
  // The pointer and the keyboard each hold the bar on their own. The pointer holds it while it is over the bar, asked
  // again of whatever comes under it, since a control that goes from under it is never said to be left. The keyboard's
  // hold starts when focus arrives on a control with its ring showing, and ends when focus moves or the ring goes.
  const [pointerHeld, setPointerHeld] = useState(false);
  const [keyboardOn, setKeyboardOn] = useState<Element | null>(null);
  // A control can go, its ring with it, with no blur to say so. Only ever ends the hold. Asked after each commit, not
  // while rendering: React drops the effects of a render whose state has not changed. The keyboard may have moved on
  // before this runs, so it ends only the hold it asked about.
  useEffect(() => {
    if (keyboardOn?.matches(":focus-visible") === false) setKeyboardOn((now) => (now === keyboardOn ? null : now));
  });
  // The viewer said "Watch the credits": this page ends by itself without offering the next one again.
  const [countdownStopped, setCountdownStopped] = useState(false);
  // Three pages ran on with nothing pressed, so the next one waits for an answer.
  const [asking, setAsking] = useState(false);
  // The countdown took this page there: it says which episode now plays, and the keyboard goes to the transport.
  const [arrived, setArrived] = useState(false);
  // The status region is put in empty and given its words after, so screen readers announce them.
  const [canSay, setCanSay] = useState(false);
  const arriving = useRef(false);
  const lastSubtitle = useRef<string | undefined>(undefined);
  const pause = useRef<HTMLButtonElement>(null);
  // On touch a tap shows or hides the band; with a mouse a click plays or pauses.
  const pointer = useRef("mouse");
  const navigate = useNavigate();
  const goBack = useGoBack(back.to);
  const { singleKeys, skipStep } = useViewer().preferences;
  useEffect(() => {
    if (!video) return;
    return watchFirstFrame(video);
  }, [video]);

  const shown = useVideoState(video);
  const state = { ...shown, duration: filmLength(shown.duration, source) };
  const engine = useEngine(video, source, takeError, moved);
  const { tracks, lost } = useLostSubtitles(engine.tracks, subtitles, onSubtitleNotLoaded);
  const subtitleWait = useSubtitleWait(pickedSubtitle, tracks, subtitles);
  // Off, from the title page or the menu, holds for every source this visit plays until the viewer chooses a subtitle:
  // each new source may carry a subtitle its stream marks as the default.
  const holdOff = useRef(subtitlesOff === true);
  // The subtitle the viewer chose, on the title page or here; any other showing came by itself.
  const chosenSubtitle = useRef(pickedSubtitle);
  // Every subtitle the viewer has chosen, which C may turn back on even where it is signs.
  const handPicked = useRef(new Set(pickedSubtitle === undefined ? [] : [pickedSubtitle]));
  const turnSubtitlesOff = () => {
    holdOff.current = true;
    engine.chooseSubtitles(undefined);
  };
  // The row already checked is no new choice; any other row acts, the one showing included while another is on its way.
  // The session plays the title's own; the player switches to the stream's and Off by itself.
  const chooseSubtitles = (id: string | undefined, thisPlayOnly?: boolean) => {
    if (id !== undefined && id === (tracks.joinedSubtitleId ?? tracks.subtitleId)) return;
    holdOff.current = id === undefined;
    chosenSubtitle.current = id;
    if (id !== undefined) handPicked.current.add(id);
    subtitleWait.picked(id);
    if (subtitles?.choose(id, turnSubtitlesOff, thisPlayOnly)) return;
    engine.chooseSubtitles(id);
  };
  // A subtitle the Play was to bring and didn't leaves subtitles off, as the notice over the film says, the stream's
  // default too, until a later Play brings one.
  const leftOff = subtitles?.pickedId === undefined && (subtitles?.undeliverable ?? subtitles?.missed) !== undefined;
  // So does a kept Off, the file's own default and signs included, until the viewer chooses a subtitle.
  const keptOff = kept?.subtitlesOff === true && subtitles?.pickedId === undefined;
  const offAppliedTo = useRef<string>(undefined);
  const subtitleTracks = engine.tracks.subtitles.length;
  useEffect(() => {
    // Only once the engine is there to be told: a file lists its subtitles as it starts.
    const off = holdOff.current || leftOff || (keptOff && chosenSubtitle.current === undefined);
    if (!off || !engine.started || subtitleTracks === 0 || offAppliedTo.current === source.link) return;
    offAppliedTo.current = source.link;
    engine.chooseSubtitles(undefined);
  }, [subtitleTracks, engine, source.link, leftOff, keptOff]);
  const { phase: opening, resumed, askPaused } = useOpening(video, engine.started, engine.failed, (openedPartway) => {
    if (openedPartway) band.show();
    // A page the countdown or Next episode took the viewer to gives the keyboard to its transport once it has opened.
    if (!arriving.current) return;
    arriving.current = false;
    flushSync(band.show);
    pause.current?.focus();
  }, onHeld);
  const controls = useControls(video, container, skipStep, state.duration, askPaused);
  const step = engine.failed ? undefined : stepOf(opening);
  const starting = step !== undefined;
  // A start that waits paused, where a page left behind it stopped, keeps its Play and waits as long as the viewer does; only
  // a start waiting to play gives up on a first frame that never comes.
  const pausedStart = source.start?.paused === true;
  const buffering = useWatchdog(engine.failed ? null : video, engine.stall, opening === "waiting" && !pausedStart, engine.fetching);
  // A failure takes the controls away, and an open menu with them: Try again starts with none open.
  if (engine.failed && menu !== undefined) setMenu(undefined);
  // jellyscale marks no credits for the web yet, so the end stands in for them.
  // The countdown is fixed in this release: the next episode is offered at the credits, with no setting.
  const atCredits = next !== undefined && state.duration > 0 && state.time >= state.duration - opensBeforeEndSeconds;
  const offering = atCredits && !countdownStopped && !asking;
  // The offer comes with the bar, so it waits until the film has opened.
  const counting = offering && !starting;
  const left = counting ? countdownLeft(state.time, state.duration) : undefined;
  // An open menu sits above the offer and the offer waits: the picture holds, so the count and the end hold with it.
  const holding = counting && menu !== undefined;
  useHoldForMenu(video, holding);
  const phone = usePhone();
  // The bar stays hidden as the film starts: paused only while it waits to open doesn't hold it, unless the start
  // itself waits paused. The offer opens above the bar and holds it, except on a phone, where it stands in the bar's
  // place and waits while the bar shows.
  const band = useBand((state.paused && (!starting || pausedStart)) || menu !== undefined || pointerHeld || keyboardOn !== null || (counting && !phone) || asking);
  const offerInBarsPlace = phone && counting && !band.shown;
  const resumedAt = useResumedAt(resumed, starting, band.shown);
  const toggleBar = () => (band.shown ? band.hide() : band.show());
  const skips = useDoubleTap(video, { skip: controls.skip, toggleBar, barShown: band.shown, opening: starting });
  // A skip's arrow is the loader while it shows; with the bar up, the O takes a slow skip over, paused too.
  const midLoading = startingAgain || (skips.taken ? skips.slow || buffering : buffering && (!skips.arrow || band.shown));
  const smallWindow = controls.pictureInPicture && engine.tracks.subtitleId === pictureRowId;
  const notice = useNotice({ endsSoon, forecasts, refusedSound, onSoundTold, lost, keptTold: toldLost, slow: slowToTell(tracks, chosenSubtitle.current), smallWindow, opened: !starting, menuOpen: menu !== undefined, bandShown: band.shown });
  usePanelSize(offerBox ?? panelBox, container, video);
  useTopCues(container, video);
  useFootCues(container, video);

  // The wait clears the bar from the picture, even with the pointer resting on it. An open menu, or a control the
  // keyboard is on, keeps it, so focus is never lost; any movement or key brings it back, so the viewer can leave.
  const hideBand = band.hide;
  useEffect(() => {
    if (!buffering) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && isOnBar(focused) && focused.matches(":focus-visible")) return;
    setPointerHeld(false);
    hideBand();
  }, [buffering, hideBand]);

  // A page the viewer opened starts the run of untouched pages again; one the countdown started carries it on.
  useEffect(() => {
    if (!opened(id)) return;
    setArrived(true);
    arriving.current = true;
  }, [id]);

  function playNext() {
    if (!next) return;
    tookNextEpisode(next.id);
    navigate(next.to, { replace: true });
  }

  // The system's own media controls say what plays and do what the player does.
  const activity = mediaSessionState(engine.failed, starting, buffering, shown.seeking, shown.paused);
  useMediaSession({ title, episode, artwork, next: next === undefined ? undefined : playNext, video, controls, duration: state.duration, state: activity, paused: shown.paused });

  function startNext() {
    if (!next) return;
    if (!startsByItself()) return setAsking(true);
    startedByItself(next.id);
    playNext();
  }

  // The offer closes: its own buttons go with it, so the keyboard waits on the transport.
  function stopCountdown() {
    setCountdownStopped(true);
    pause.current?.focus();
  }

  // The episode's own end: with the offer on, the next one plays as its zero says; else the player closes, back to
  // where it was opened.
  function atTheEnd() {
    if (offering) return startNext();
    goBack();
  }

  // The subtitle that last played, never one that didn't load, for C to turn back on.
  const playingSubtitle = tracks.subtitleId;
  useEffect(() => {
    if (playingSubtitle !== undefined) lastSubtitle.current = playingSubtitle;
  }, [playingSubtitle]);

  useEffect(() => onVideo?.(video), [video, onVideo]);

  useEffect(() => setCanSay(true), []);

  // The page is being left: pause first, as any pause does, and keep the place for the page drawn again.
  useEffect(() => {
    if (!video) return;
    const stopListening = onPageLeft(() => {
      video.pause();
      return filmTime(video);
    });
    video.addEventListener("play", forgetPlayerStart);
    return () => {
      stopListening();
      video.removeEventListener("play", forgetPlayerStart);
    };
  }, [video]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (shortcuts || asking || engine.failed) return;
      // An open menu keeps the keyboard. While it is a modal sheet no player shortcut acts, wherever focus is; with
      // focus anywhere outside the open menu, Escape closes it and nothing else acts; and the shortcut list never
      // opens over it.
      if (container?.querySelector("[aria-modal=true]")) return;
      const inMenu = event.target instanceof Element && event.target.closest("[role=dialog]") !== null;
      if (menu !== undefined && !inMenu) {
        if (event.key === "Escape") setMenu(undefined);
        return;
      }
      if (offerInBarsPlace) {
        // Tab moves between the offer's buttons and a press is theirs; any other key brings the bar, with the keyboard on it.
        const pressesButton = ["Enter", " "].includes(event.key) && event.target instanceof HTMLButtonElement;
        if (pressesButton || event.key === "Tab" || event.key === "Shift") return;
        flushSync(band.show);
        pause.current?.focus();
      }
      // Tab onto the hidden bar shows it and enters it at a notice's Close or its first control, or at its last going back, as the
      // browser would skip controls it can't see.
      if (event.key === "Tab" && !band.shown && container) {
        event.preventDefault();
        flushSync(band.show);
        const stops = [...container.querySelectorAll<HTMLElement>(".player-notice button, .player__controls :is(a[href], button, input)")];
        (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
        return;
      }
      const action = actionFor(event, singleKeys);
      // Any key shows the bar.
      if (!action) return band.show();
      // The picture is held under the menu: its transport keys wait, so none of them runs it on to the end.
      if (holding && (action === "playPause" || action === "back" || action === "forward")) return;
      if (menu !== undefined && action === "shortcuts") return;
      event.preventDefault();
      // A key is a press, even with nothing focused in the page (after the countdown took it there).
      pressed();
      band.show();
      if (action === "hideBand") {
        if (counting && (!phone || offerInBarsPlace)) return stopCountdown();
        return band.hide();
      }
      if (action === "shortcuts") {
        shortcutOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        return setShortcuts(true);
      }
      // The key is for this play: it neither keeps a subtitle nor forgets the kept one.
      if (action === "subtitles") {
        // A kept subtitle is one the viewer chose, on an earlier visit.
        const chosen = kept?.subtitleId === undefined ? handPicked.current : new Set([...handPicked.current, kept.subtitleId]);
        const sound = playingSound?.language ?? undefined;
        const last = lastSubtitle.current ?? (kept?.subtitlesOff ? signsHeldOff(tracks.subtitles, sound) : undefined);
        return toggleSubtitles(tracks, (id) => chooseSubtitles(id, true), last, chosen, sound);
      }
      if (action === "nextEpisode") return playNext();
      perform(action, controls);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shortcuts, asking, counting, phone, offerInBarsPlace, holding, singleKeys, engine, band, controls, menu, container, playNext, chooseSubtitles, tracks]);

  return (
    <div
      ref={setContainer}
      className="player"
      data-band={band.shown ? "shown" : "hidden"}
      data-opening={starting ? step : undefined}
      style={{
        "--opening-ms": typeof opening === "string" ? undefined : `${opening.totalMs}ms`,
        "--offer-lift": offerInBarsPlace ? "var(--panel-block-size)" : undefined,
      } as CSSProperties}
      onPointerMove={(event) => {
        if (event.pointerType !== "touch") band.show();
      }}
      onPointerOver={(event) => setPointerHeld(isOnBar(event.target))}
      // The pointer left the window, or a finger lifted.
      onPointerLeave={() => setPointerHeld(false)}
      onFocus={(event) => setKeyboardOn(isOnBar(event.target) && event.target.matches(":focus-visible") ? event.target : null)}
      onBlur={() => setKeyboardOn(null)}
      // Any press ends the run of pages that played on without one.
      onPointerDown={pressed}
      onKeyDown={pressed}
    >
      <video
        ref={setVideo}
        className="player__picture"
        hidden={engine.failed}
        playsInline
        // The first frame loads before the film plays, so the O can open onto it.
        preload="auto"
        disableRemotePlayback
        controlsList="nodownload noremoteplayback"
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          pointer.current = event.pointerType;
        }}
        onClick={(event) => {
          if (pointer.current !== "touch") return controls.playPause();
          if (phone) return skips.tap(event.clientX, event.clientY);
          toggleBar();
        }}
        onDoubleClick={() => {
          if (pointer.current !== "touch") controls.toggleFullScreen();
        }}
        onEnded={atTheEnd}
      />
      {/* Always there, so the wait is announced as it starts. */}
      <span className="visually-hidden" role="status">
        {canSay && !engine.failed && (opening === "waiting" || ((buffering || startingAgain) && !starting) || skips.slow) ? words["player.loading"]() : ""}
      </span>
      {step && <Loader step={step} />}
      {!starting && midLoading && !engine.failed && <Loader step="mid" />}
      {!starting && skips.arrow && !engine.failed && (
        <SkipArrow shown={skips.arrow} fading={skips.fading} loading={skips.loading} onTurnEnd={skips.turnEnded} place={band.shown || state.duration <= 0 ? undefined : state.time / state.duration} />
      )}
      {engine.failed && <CantPlay kind={kind} {...failureNames} back={back} stop={engine.stop} onRetry={onRetry ?? engine.retry} />}
      {!engine.failed && (
        <Notice notice={notice} kind={kind} onFocusLost={() => pause.current?.focus()} />
      )}
      {!engine.failed && (
        <div className="player__controls">
          <PlayerControls
            title={title}
            episode={episode}
            resumedAt={resumedAt}
            back={back}
            state={state}
            controls={controls}
            tracks={tracks}
            audio={audio}
            playingSound={playingSound}
            refusedSubtitle={refusedSubtitle}
            waitingSubtitle={subtitleWait.waitingId}
            unmet={unmet}
            how={how ?? source.how}
            limit={limit}
            heldByScreen={heldByScreen}
            startingAgain={startingAgain}
            onLimit={onLimit}
            sourceKind={source.kind}
            versionTracks={versionTracks}
            version={version}
            menu={menu}
            onMenu={setMenu}
            onSubtitles={chooseSubtitles}
            keptLine={keptLine(kept, tracks)}
            onAudio={engine.chooseAudio}
            onNext={next ? playNext : undefined}
            singleKeys={singleKeys}
            pause={pause}
            panel={setPanelBox}
          />
          {next && !phone && left !== undefined && (
            <Countdown
              next={next}
              left={left}
              onPlayNow={() => playNext()}
              onWatchCredits={stopCountdown}
            />
          )}
        </div>
      )}
      {next && phone && left !== undefined && !engine.failed && (
        <PhoneOffer
          next={next}
          left={left}
          shown={offerInBarsPlace}
          box={setOfferBox}
          onPlayNow={() => playNext()}
          onWatchCredits={stopCountdown}
        />
      )}
      {next && asking && (
        <StillWatching
          next={next}
          onPlay={() => playNext()}
          onBack={atTheEnd}
        />
      )}
      {arrived && (
        <p className="visually-hidden" role="status">
          {episode ?? title}
        </p>
      )}
      {shortcuts && (
        <ShortcutsDialog
          singleKeysOn={singleKeys}
          skipSeconds={skipStep}
          onClose={() => {
            flushSync(() => setShortcuts(false));
            shortcutOpener.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </div>
  );
}
