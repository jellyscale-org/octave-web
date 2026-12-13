import { useEffect, useRef, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router";
import { useViewer } from "../data/viewer.tsx";
import { beforeAsk, forgetPlayerStart, notePlayerTime } from "../data/who.ts";
import { opened, pressed, startedByItself, startsByItself, tookNextEpisode } from "./autoPlay.ts";
import { PlayerControls, type PlayerMenu } from "./Controls.tsx";
import { CantPlay } from "./CantPlay.tsx";
import { Countdown } from "./Countdown.tsx";
import type { PlayerSource } from "./engine.ts";
import { filmTime } from "./filmClock.ts";
import { actionFor, type PlayerAction } from "./keys.ts";
import type { NextUp } from "./nextEpisode.ts";
import { ShortcutsDialog } from "../components/ShortcutsDialog.tsx";
import { StillWatching } from "./StillWatching.tsx";
import { useBand } from "./useBand.ts";
import { useControls, type Controls } from "./useControls.ts";
import { countdownLeft, opensBeforeEndSeconds } from "./useCountdown.ts";
import { useEngine, type EngineHandle, type ErrorTaker } from "./useEngine.ts";
import { watchFirstFrame } from "./playMarks.ts";
import { useVideoState } from "./useVideoState.ts";
import { useWatchdog } from "./useWatchdog.ts";
import { Loader } from "./Loader.tsx";
import { useOpening, type OpeningPhase } from "./useOpening.ts";
import type { Opening } from "./opening.ts";
import { words } from "../words.ts";

export interface PlayerProps {
  title: string;
  episode: string | undefined;
  kind: string;
  back: { to: string; word: string; name?: string };
  source: PlayerSource;
  // The episode that follows this one, and where playing it goes; episodes only.
  next?: NextUp & { to: string };
  // The page's own address, so a page that starts by itself is told apart from one the viewer opened.
  id: string;
  // Told of the <video> once it is there, for a caller that reports on it.
  onVideo?: (video: HTMLVideoElement | null) => void;
  // Takes a media error first; see useEngine.
  takeError?: ErrorTaker;
  // Try again, when the caller starts the source again itself.
  onRetry?: () => void;
}

// C turns subtitles off, a subtitle on its way included, or turns on the one that last played.
function toggleSubtitles(engine: EngineHandle, lastPlayed: string | undefined) {
  if (engine.tracks.subtitleId !== undefined || engine.tracks.pendingSubtitleId !== undefined) return engine.chooseSubtitles(undefined);
  engine.chooseSubtitles(lastPlayed ?? engine.tracks.subtitles[0]?.id);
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
      const margin = pictureMargin(container, video);
      container.toggleAttribute("data-top-over-picture", margin < top.offsetHeight);
      container.toggleAttribute("data-foot-over-picture", margin < panel.offsetHeight);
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

// Under 320 px tall the loader shrinks between the bands from its 80 px, to no less than 40, with 8 above and below.
const loaderMost = 80;
const loaderSmallest = 40;
const loaderClear = 8;
// The O's height in its own units, and the size below which its hairlines thicken to stay 1 px (brand.md).
const oUnits = 736;
const thickensBelow = 74;

function loaderHairline(size: number): number {
  return size < thickensBelow ? oUnits / size - 10 : 0;
}

// Under 320 px tall the loader stands in the clear middle between the bands. Where even its least won't fit there, it
// may take the episode line's place too, which gives way while it shows; hidden, the line keeps its room, so the
// choice never flips back.
function placeLoader(container: HTMLElement, top: HTMLElement, panel: HTMLElement) {
  const frame = container.getBoundingClientRect();
  const floor = panel.getBoundingClientRect().top - frame.top;
  const title = top.querySelector("h1");
  const tight = title !== null && floor - (top.getBoundingClientRect().bottom - frame.top) < loaderSmallest + loaderClear * 2;
  container.toggleAttribute("data-loader-tight", tight);
  const ceiling = (tight ? title : top).getBoundingClientRect().bottom - frame.top;
  const size = Math.min(loaderMost, Math.max(loaderSmallest, floor - ceiling - loaderClear * 2));
  container.style.setProperty("--loader-top", `${ceiling}px`);
  container.style.setProperty("--loader-foot", `${frame.height - floor}px`);
  container.style.setProperty("--loader-short-size", `${size}px`);
  container.style.setProperty("--loader-short-hairline", String(loaderHairline(size)));
}

// The black above and below the picture, which fits the window's width or height whole; none until its size is known.
function pictureMargin(container: HTMLElement, video: HTMLVideoElement): number {
  if (!video.videoWidth || !video.videoHeight) return container.clientHeight / 2;
  const height = Math.min(container.clientHeight, (container.clientWidth * video.videoHeight) / video.videoWidth);
  return (container.clientHeight - height) / 2;
}

// The opening's step while the film starts; none once it has opened.
function stepOf(opening: OpeningPhase): "waiting" | Opening["name"] | undefined {
  if (opening === "done") return undefined;
  if (opening === "waiting") return "waiting";
  return opening.name;
}

export function Player({ title, episode, kind, back, source, next, id, onVideo, takeError, onRetry }: PlayerProps) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [panelBox, setPanelBox] = useState<HTMLDivElement | null>(null);
  const [menu, setMenu] = useState<PlayerMenu>(undefined);
  const [shortcuts, setShortcuts] = useState(false);
  const shortcutOpener = useRef<HTMLElement | null>(null);
  const [bandHeld, setBandHeld] = useState(false);
  // The viewer said "Watch the credits": this page ends by itself without offering the next one again.
  const [countdownStopped, setCountdownStopped] = useState(false);
  // Three pages ran on with nothing pressed, so the next one waits for an answer.
  const [asking, setAsking] = useState(false);
  // The countdown took this page there: it says which episode now plays, and the keyboard goes to the transport.
  const [arrived, setArrived] = useState(false);
  const arriving = useRef(false);
  const lastSubtitle = useRef<string | undefined>(undefined);
  const pause = useRef<HTMLButtonElement>(null);
  // On touch a tap shows or hides the band; with a mouse a click plays or pauses.
  const pointer = useRef("mouse");
  const navigate = useNavigate();
  const { singleKeys, skipStep } = useViewer().preferences;
  useEffect(() => {
    if (!video) return;
    return watchFirstFrame(video);
  }, [video]);

  const shown = useVideoState(video);
  const state = { ...shown, duration: filmLength(shown.duration, source) };
  const controls = useControls(video, container, skipStep, state.duration);
  const engine = useEngine(video, source, takeError);
  const opening = useOpening(video, engine.started, () => {
    // A page the countdown or Next episode took the viewer to gives the keyboard to its transport once it has opened.
    if (!arriving.current) return;
    arriving.current = false;
    flushSync(band.show);
    pause.current?.focus();
  });
  const step = engine.failed ? undefined : stepOf(opening);
  const starting = step !== undefined;
  const buffering = useWatchdog(engine.failed ? null : video, engine.fail, opening === "waiting");
  // A failure takes the controls away, and an open menu with them: Try again starts with none open.
  if (engine.failed && menu !== undefined) setMenu(undefined);
  // jellyscale marks no credits for the web yet, so the end stands in for them.
  // The countdown is fixed in this release: the next episode is offered at the credits, with no setting.
  const atCredits = next !== undefined && state.duration > 0 && state.time >= state.duration - opensBeforeEndSeconds;
  const counting = atCredits && !countdownStopped && !asking;
  const left = counting ? countdownLeft(state.time, state.duration) : undefined;
  // The bar stays hidden as the film starts: paused only while it waits to open doesn't hold it.
  const band = useBand((state.paused && !starting) || menu !== undefined || bandHeld || counting || asking);
  usePanelSize(panelBox, container, video);

  // The wait clears the bar from the picture, even with the pointer resting on it. An open menu, or a control the
  // keyboard is on, keeps it, so focus is never lost; any movement or key brings it back, so the viewer can leave.
  const hideBand = band.hide;
  useEffect(() => {
    if (!buffering) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && focused.closest(".player__controls") && focused.matches(":focus-visible")) return;
    setBandHeld(false);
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

  // The episode's own end: with the offer on, the next one plays as its zero says; else back to the title.
  function atTheEnd() {
    if (counting) return startNext();
    navigate(back.to, { replace: true });
  }

  // The subtitle that last played, never one that didn't load, for C to turn back on.
  const playingSubtitle = engine.tracks.subtitleId;
  useEffect(() => {
    if (playingSubtitle !== undefined) lastSubtitle.current = playingSubtitle;
  }, [playingSubtitle]);

  useEffect(() => onVideo?.(video), [video, onVideo]);

  // The question is coming back: pause first, as any pause does, and keep the place for this person.
  useEffect(() => {
    if (!video) return;
    const stopAsking = beforeAsk(() => {
      video.pause();
      notePlayerTime(filmTime(video));
    });
    video.addEventListener("play", forgetPlayerStart);
    return () => {
      stopAsking();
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
      // Tab onto the hidden bar shows it and enters it at its first control, or at its last going back, as the
      // browser would skip controls it can't see.
      if (event.key === "Tab" && !band.shown && container) {
        event.preventDefault();
        flushSync(band.show);
        const stops = [...container.querySelectorAll<HTMLElement>(".player__controls :is(a[href], button, input)")];
        (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
        return;
      }
      const action = actionFor(event, singleKeys);
      // Any key shows the bar.
      if (!action) return band.show();
      if (menu !== undefined && action === "shortcuts") return;
      event.preventDefault();
      // A key is a press, even with nothing focused in the page (after the countdown took it there).
      pressed();
      band.show();
      if (action === "hideBand") {
        if (counting) return stopCountdown();
        return band.hide();
      }
      if (action === "shortcuts") {
        shortcutOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        return setShortcuts(true);
      }
      if (action === "subtitles") return toggleSubtitles(engine, lastSubtitle.current);
      if (action === "nextEpisode") return playNext();
      perform(action, controls);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shortcuts, asking, counting, singleKeys, engine, band, controls, menu, container, playNext]);

  return (
    <div
      ref={setContainer}
      className="player"
      data-band={band.shown ? "shown" : "hidden"}
      data-opening={starting ? step : undefined}
      style={typeof opening === "string" ? undefined : ({ "--opening-ms": `${opening.totalMs}ms` } as CSSProperties)}
      onPointerMove={(event) => {
        if (event.pointerType !== "touch") band.show();
      }}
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
        onClick={() => {
          if (pointer.current !== "touch") return controls.playPause();
          if (band.shown) band.hide();
          else band.show();
        }}
        onDoubleClick={() => {
          if (pointer.current !== "touch") controls.toggleFullScreen();
        }}
        onEnded={atTheEnd}
      />
      {/* Always there, so the wait is announced as it starts. */}
      <span className="visually-hidden" role="status">
        {!engine.failed && (opening === "waiting" || (buffering && !starting)) ? words["player.loading"]() : ""}
      </span>
      {step && <Loader step={step} />}
      {!starting && buffering && !engine.failed && <Loader step="mid" />}
      {engine.failed && <CantPlay kind={kind} back={back} onRetry={onRetry ?? engine.retry} />}
      {!engine.failed && (
        <div
          className="player__controls"
          onPointerEnter={() => setBandHeld(true)}
          onPointerLeave={() => setBandHeld(false)}
          onFocus={(event) => setBandHeld(event.target.matches(":focus-visible"))}
          onBlur={() => setBandHeld(false)}
        >
          <PlayerControls
            title={title}
            episode={episode}
            back={back}
            state={state}
            controls={controls}
            tracks={engine.tracks}
            facts={engine.facts}
            asItIs={source.asItIs}
            how={source.how}
            menu={menu}
            onMenu={setMenu}
            onSubtitles={engine.chooseSubtitles}
            onAudio={engine.chooseAudio}
            onNext={next ? playNext : undefined}
            singleKeys={singleKeys}
            pause={pause}
            panel={setPanelBox}
          />
          {next && counting && left !== undefined && (
            <Countdown
              next={next}
              left={left}
              onPlayNow={() => playNext()}
              onWatchCredits={stopCountdown}
            />
          )}
        </div>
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
