import { useSyncExternalStore, type CSSProperties, type Ref } from "react";
import type { PictureLimit } from "../data/pictureLimit.ts";
import { breakpoints } from "../breakpoints.generated.ts";
import type { How } from "../contract/answers.ts";
import type { Track } from "../contract/models.ts";
import { tabBehind } from "../components/goBack.ts";
import { endsAt, useMinuteClock } from "../components/useClock.ts";
import { words } from "../words.ts";
import type { AudioChoice } from "./audioChoices.ts";
import type { PlayerSource, Tracks } from "./engine.ts";
import { HowItPlays } from "./HowItPlays.tsx";
import { IconButton, IconLink } from "./IconButton.tsx";
import { touchScreen } from "./sideways.ts";
import { usePhone } from "./useDoubleTap.ts";
import type { UnmetNotes } from "./languageHints.ts";
import { clock } from "./time.ts";
import { Timeline } from "./Timeline.tsx";
import { TracksMenu } from "./TracksMenu.tsx";
import type { Controls } from "./useControls.ts";
import type { VideoState } from "./useVideoState.ts";

export type PlayerMenu = "tracks" | "info" | undefined;

// The subtitles showing, or Off; none where the one showing has no name in the list.
function subtitlesShowing(tracks: Tracks): string | undefined {
  if (tracks.subtitleId === undefined) return words["tracks.off"]();
  return tracks.subtitles.find((track) => track.id === tracks.subtitleId)?.label;
}

export interface ControlsProps {
  title: string;
  episode: string | undefined;
  // Where the film resumed, in seconds, for as long as the bar says so.
  resumedAt: number | undefined;
  back: { to: string; word: string; name?: string };
  state: VideoState;
  controls: Controls;
  tracks: Tracks;
  audio: AudioChoice | undefined;
  // The film's track playing, for How it plays's Sound row.
  playingSound?: Track;
  // The server refused the subtitle last picked, on the title page or in the menu, and the film plays on.
  refusedSubtitle?: boolean;
  waitingSubtitle?: string;
  unmet?: UnmetNotes;
  how: How | undefined;
  sourceKind: PlayerSource["kind"];
  // The tracks of the version playing, as the title lists them, for Technical details.
  versionTracks?: readonly Track[];
  // Which version plays, when the server chose another.
  version?: string;
  // The Picture limit the film was asked with, and what starts it again under another.
  limit?: PictureLimit;
  heldByScreen?: boolean;
  onLimit?: () => void;
  startingAgain?: boolean;
  menu: PlayerMenu;
  onMenu: (menu: PlayerMenu) => void;
  onSubtitles: (id: string | undefined) => void;
  // The tracks menu's line saying a kept choice plays.
  keptLine?: string;
  onAudio: (id: string) => void;
  // The episode that follows, played at once by its button in the row; episodes only.
  onNext?: () => void;
  // Whether the single-key shortcuts are on, for the keys their tooltips carry in brackets.
  singleKeys: boolean;
  // Measured, so the picture's subtitles keep clear of the panel.
  panel: Ref<HTMLDivElement>;
  // Where the keyboard goes when the offer to play the next episode closes.
  pause: Ref<HTMLButtonElement>;
}

// Now plus the time left, worked out again each minute and whenever the place moves, so a paused film's end moves on.
// It shows only once the film has told the player how long it runs.
function useEndsAt(duration: number, time: number): string | undefined {
  useMinuteClock();
  if (duration <= 0) return undefined;
  return endsAt(Date.now(), Math.max(0, duration - time) / 60);
}

// Under 500 px tall (a phone held sideways) the controls take two thin bands and leave the middle of the picture clear.
// A phone or tablet held upright, where the browser refused the landscape lock, keeps the same top band and one-line
// timeline on plain black, however short the window: the thin bands are for a window held sideways.
const shortQuery = `(max-height: ${breakpoints["ref.breakpoint.height.player-short-max"]})`;
const uprightQuery = `(orientation: portrait) and ${touchScreen}`;
type Layout = "bar" | "short" | "upright";

function currentLayout(): Layout {
  if (window.matchMedia(uprightQuery).matches) return "upright";
  if (window.matchMedia(shortQuery).matches) return "short";
  return "bar";
}

function subscribeToLayout(change: () => void): () => void {
  const queries = [shortQuery, uprightQuery, touchScreen].map((query) => window.matchMedia(query));
  for (const query of queries) query.addEventListener("change", change);
  return () => {
    for (const query of queries) query.removeEventListener("change", change);
  };
}

function useLayout(): Layout {
  return useSyncExternalStore(subscribeToLayout, currentLayout);
}

// A phone or tablet leaves the volume to its own buttons and picture in picture to the system, in every layout.
function useTouchScreen(): boolean {
  return useSyncExternalStore(subscribeToLayout, () => window.matchMedia(touchScreen).matches);
}

// The web player's controls: Back alone at the top left, and one bar at the foot on a scrim of the
// title's ground: the title and episode, the timeline and times, then one row of icon buttons.
// On a short screen the title, the episode and when it ends join Back in a band at the top, and the
// timeline puts its times either side of it on one line. Upright, when it ends stays under the timeline. A phone or
// tablet shows no Mute and no picture in picture in any layout.
// The arrow is named for the screen it goes to, in its tooltip too: the tab it was opened from, or else the title's
// page.
function arrowName(back: { word: string; name?: string }): string {
  const tab = tabBehind();
  if (!tab) return back.name ?? back.word;
  return words["action.backToTitle"]({ title: words[`nav.${tab}`]() });
}

export function PlayerControls(props: ControlsProps) {
  const { state, controls, menu, onMenu } = props;
  const layout = useLayout();
  // Upright takes the short screen's top band and timeline.
  const short = layout !== "bar";
  const touch = useTouchScreen();
  const phone = usePhone();
  const topClass = { bar: "player-top", short: "player-top player-top--short", upright: "player-top player-top--short player-top--upright" }[layout];
  const panelClass = { bar: "player-panel", short: "player-panel player-panel--short", upright: "player-panel player-panel--short player-panel--upright" }[layout];
  const scrimClass = { bar: "player-foot-scrim", short: "player-foot-scrim player-foot-scrim--short", upright: "player-foot-scrim player-foot-scrim--short player-foot-scrim--upright" }[layout];
  const close = () => onMenu(undefined);
  const ends = useEndsAt(state.duration, state.time);
  const menuButton = (name: PlayerMenu, icon: string, label: string, keyed?: { tip: string; description: string }) => (
    <IconButton
      icon={icon}
      label={label}
      tipLabel={keyed?.tip}
      description={keyed?.description}
      expanded={menu === name}
      popup
      onPress={() => onMenu(menu === name ? undefined : name)}
    />
  );
  const rightSide = ends && <span className="timeline__ends">{words["player.endsAt"]({ time: ends })}</span>;
  // A choice needs a subtitle to turn on, or a second sound; without one the button would offer nothing.
  const sounds = props.audio?.rows.length ?? props.tracks.audio.length;
  const offersTracks = props.tracks.subtitles.length > 0 || sounds > 1 || props.unmet?.audio !== undefined || props.unmet?.subtitles !== undefined;
  // With single keys on, the tooltip shows the C key and the spoken description says what it does.
  const tracksKey = props.singleKeys
    ? { tip: words["player.tracksTip"](), description: words["player.toggleSubtitlesKey"]() }
    : undefined;

  const names = (
    <div className="player-panel__names">
      <h1 className="player-panel__title" tabIndex={-1}>{props.title}</h1>
      {(props.episode || props.resumedAt !== undefined) && (
        <div className="player-panel__lines">
          {props.episode && <p className="player-panel__episode">{props.episode}</p>}
          {props.resumedAt !== undefined && (
            <p className="player-panel__resumed">{words["player.resumedAt"]({ time: clock(props.resumedAt) })}</p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <>
      <div className={scrimClass} />
      <div className={topClass}>
        <IconLink icon="back" label={arrowName(props.back)} to={props.back.to} />
        {short && names}
        {layout === "short" && rightSide}
      </div>
      <div className={panelClass} ref={props.panel}>
        {!short && names}
        {/* Subtitles and audio hangs from the top of the timeline, beside the title. */}
        <div className="player-panel__foot">
          <Timeline
            time={state.time}
            duration={state.duration}
            buffered={state.buffered}
            ends={layout === "short" ? undefined : rightSide}
            onSeek={controls.seek}
          />
          <div className="player-row">
            <div className="player-row__group">
              {/* A phone has none: beside Pause its icon reads as rewind, where a double tap skips. */}
              {!phone && <IconButton icon="start-over" label={words["action.startOver"]()} onPress={() => controls.seek(0)} />}
              <IconButton
                className="player-icon--skip player-icon--skip-back"
                icon="arrow-counter-clockwise"
                label={words["action.skipBack"]({ count: controls.skipSeconds })}
                onPress={() => controls.skip(-1)}
              />
              <IconButton
                icon={state.paused ? "play" : "pause"}
                label={state.paused ? words["action.play"]() : words["action.pause"]()}
                onPress={controls.playPause}
                ref={props.pause}
              />
              <IconButton
                className="player-icon--skip player-icon--skip-forward"
                icon="arrow-clockwise"
                label={words["action.skipForward"]({ count: controls.skipSeconds })}
                onPress={() => controls.skip(1)}
              />
              {!touch && (
                <div className="player-row__sound">
                  <IconButton
                    className="player-row__mute"
                    icon={state.muted ? "muted" : "volume"}
                    label={state.muted ? words["action.unmute"]() : words["action.mute"]()}
                    tipLabel={props.singleKeys ? words[state.muted ? "player.unmuteTip" : "player.muteTip"]() : undefined}
                    onPress={controls.toggleMute}
                  />
                  <input
                    className="player-volume"
                    type="range"
                    min={0}
                    max={1}
                    step={0.1}
                    value={state.muted ? 0 : state.volume}
                    style={{ "--volume": `${(state.muted ? 0 : state.volume) * 100}%` } as CSSProperties}
                    aria-label={words["player.volume"]()}
                    data-own-arrows=""
                    onChange={(event) => controls.setVolume(Number(event.target.value))}
                  />
                </div>
              )}
            </div>
            <span className="player-row__spacer" aria-hidden="true" />
            <div className="player-row__group">
              {offersTracks && menuButton("tracks", "subtitles-and-audio", words["action.subtitlesAndAudio"](), tracksKey)}
              {offersTracks && menu === "tracks" && <TracksMenu tracks={props.tracks} audio={props.audio} waitingSubtitle={props.waitingSubtitle} refusedSubtitle={props.refusedSubtitle} unmet={props.unmet} keptLine={props.keptLine} onSubtitles={props.onSubtitles} onAudio={props.onAudio} onClose={close} />}
              {props.onNext && (
                <IconButton
                  icon="skip-forward"
                  label={words["action.nextEpisode"]()}
                  tipLabel={props.singleKeys ? words["player.nextEpisodeTip"]() : undefined}
                  onPress={props.onNext}
                />
              )}
              {menuButton("info", "info", words["action.howItPlays"]())}
              {menu === "info" && (
                <HowItPlays
                  how={props.how}
                  kind={props.sourceKind}
                  sound={props.playingSound}
                  subtitles={subtitlesShowing(props.tracks)}
                  showing={props.tracks.subtitleId}
                  tracks={props.versionTracks ?? []}
                  version={props.version}
                  limit={props.limit}
                  heldByScreen={props.heldByScreen}
                  startingAgain={props.startingAgain}
                  onLimit={props.onLimit}
                  onClose={close}
                />
              )}
              {controls.hasPictureInPicture && !touch && (
                <IconButton
                  icon="picture-in-picture"
                  label={words["action.pictureInPicture"]()}
                  pressed={controls.pictureInPicture}
                  onPress={controls.togglePictureInPicture}
                />
              )}
              <IconButton
                icon={controls.fullScreen ? "exit-full-screen" : "full-screen"}
                label={controls.fullScreen ? words["action.exitFullScreen"]() : words["action.fullScreen"]()}
                tipLabel={props.singleKeys ? words[controls.fullScreen ? "player.exitFullScreenTip" : "player.fullScreenTip"]() : undefined}
                onPress={controls.toggleFullScreen}
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
