import type { CSSProperties, Ref } from "react";
import type { How } from "../contract/models.ts";
import { endsAt, useMinuteClock } from "../components/useClock.ts";
import { words } from "../words.ts";
import type { EngineFacts, Tracks } from "./engine.ts";
import { HowItPlays } from "./HowItPlays.tsx";
import { IconButton, IconLink } from "./IconButton.tsx";
import { Timeline } from "./Timeline.tsx";
import { TracksMenu } from "./TracksMenu.tsx";
import type { Controls } from "./useControls.ts";
import type { VideoState } from "./useVideoState.ts";

export type PlayerMenu = "tracks" | "info" | undefined;

export interface ControlsProps {
  title: string;
  episode: string | undefined;
  back: { to: string; word: string; name?: string };
  state: VideoState;
  controls: Controls;
  tracks: Tracks;
  facts: () => EngineFacts;
  asItIs: boolean;
  how: How | undefined;
  buffering: boolean;
  menu: PlayerMenu;
  onMenu: (menu: PlayerMenu) => void;
  onSubtitles: (id: string | undefined) => void;
  onAudio: (id: string) => void;
  // The episode that follows, played at once by its button in the row; episodes only.
  onNext?: () => void;
  // Whether the single-key shortcuts are on, for the C key in the Subtitles and audio name.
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

// The web player's controls: Back alone at the top left, and one bar at the foot on a scrim of the
// title's ground: the title and episode, the timeline and times, then one row of icon buttons.
export function PlayerControls(props: ControlsProps) {
  const { state, controls, menu, onMenu } = props;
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
  const rightSide = props.buffering
    ? <span className="timeline__ends" role="status">{words["state.buffering"]()}</span>
    : ends && <span className="timeline__ends">{words["player.endsAt"]({ time: ends })}</span>;
  // A choice needs a subtitle to turn on, or a second sound; without one the button would offer nothing.
  const offersTracks = props.tracks.subtitles.length > 0 || props.tracks.audio.length > 1;
  // With single keys on, the tooltip shows the C key and the spoken description says what it does.
  const tracksKey = props.singleKeys
    ? { tip: words["player.tracksTip"](), description: words["player.toggleSubtitlesKey"]() }
    : undefined;

  return (
    <>
      <div className="player-top">
        <IconLink icon="back" label={props.back.name ?? props.back.word} caption={words["action.back"]()} to={props.back.to} />
      </div>
      <div className="player-panel" ref={props.panel}>
        <div className="player-panel__names">
          <h1 className="player-panel__title" tabIndex={-1}>{props.title}</h1>
          {props.episode && <p className="player-panel__episode">{props.episode}</p>}
        </div>
        {/* Subtitles and audio hangs from the top of the timeline, beside the title. */}
        <div className="player-panel__foot">
          <Timeline time={state.time} duration={state.duration} buffered={state.buffered} ends={rightSide} onSeek={controls.seek} />
          <div className="player-row">
            <div className="player-row__group">
              <IconButton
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
                icon="arrow-clockwise"
                label={words["action.skipForward"]({ count: controls.skipSeconds })}
                onPress={() => controls.skip(1)}
              />
              <IconButton
                className="player-row__mute"
                icon={state.muted ? "muted" : "volume"}
                label={state.muted ? words["action.unmute"]() : words["action.mute"]()}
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
            <span className="player-row__spacer" aria-hidden="true" />
            <div className="player-row__group">
              {offersTracks && menuButton("tracks", "subtitles-and-audio", words["action.subtitlesAndAudio"](), tracksKey)}
              {offersTracks && menu === "tracks" && <TracksMenu tracks={props.tracks} onSubtitles={props.onSubtitles} onAudio={props.onAudio} onClose={close} />}
              {props.onNext && (
                <IconButton
                  icon="skip-forward"
                  label={words["action.nextEpisode"]()}
                  onPress={props.onNext}
                />
              )}
              {menuButton("info", "info", words["action.howItPlays"]())}
              {menu === "info" && (
                <HowItPlays
                  title={props.title}
                  episode={props.episode}
                  state={state}
                  facts={props.facts()}
                  tracks={props.tracks}
                  asItIs={props.asItIs}
                  how={props.how}
                  onClose={close}
                />
              )}
              {controls.hasPictureInPicture && (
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
                onPress={controls.toggleFullScreen}
              />
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
