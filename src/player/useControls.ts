import { useEffect, useMemo, useState } from "react";
import { filmTime, seekFilm } from "./filmClock.ts";

const volumeStep = 0.1;

function clampVolume(value: number): number {
  return Math.min(1, Math.max(0, Math.round(value * 10) / 10));
}

export interface Controls {
  readonly fullScreen: boolean;
  readonly pictureInPicture: boolean;
  readonly hasPictureInPicture: boolean;
  readonly skipSeconds: number;
  playPause(): void;
  skip(direction: 1 | -1): void;
  seek(time: number): void;
  setVolume(volume: number): void;
  stepVolume(direction: 1 | -1): void;
  toggleMute(): void;
  toggleFullScreen(): void;
  togglePictureInPicture(): void;
}

// Where the browser will not start a film with sound, play() is refused and the player waits on Play.
function play(video: HTMLVideoElement) {
  video.play().catch(() => undefined);
}

// An iPhone can put only a video in full screen, with Safari's own controls; iPad and the desktops put the page's player in.
interface SafariVideo extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
}

// Picture in picture belongs only to browsers that report it.
function canPictureInPicture(): boolean {
  if (document.pictureInPictureEnabled) return true;
  return false;
}

// skipSeconds is the viewer's stored skip step; length is the film's, in seconds, 0 while unknown. askPaused is told
// what the viewer asks by each Play and Pause, at once.
export function useControls(video: HTMLVideoElement | null, container: HTMLElement | null, skipSeconds: number, length: number, askPaused: (paused: boolean) => void): Controls {
  // The page may already be in full screen, from Play on a phone; the button leaves it either way.
  const [fullScreen, setFullScreen] = useState(() => document.fullscreenElement !== null);
  const [pictureInPicture, setPictureInPicture] = useState(false);

  useEffect(() => {
    const onFullScreen = () => setFullScreen(document.fullscreenElement !== null);
    document.addEventListener("fullscreenchange", onFullScreen);
    return () => document.removeEventListener("fullscreenchange", onFullScreen);
  }, []);

  useEffect(() => {
    if (!video) return;
    const enter = () => setPictureInPicture(true);
    const leave = () => setPictureInPicture(false);
    video.addEventListener("enterpictureinpicture", enter);
    video.addEventListener("leavepictureinpicture", leave);
    return () => {
      video.removeEventListener("enterpictureinpicture", enter);
      video.removeEventListener("leavepictureinpicture", leave);
    };
  }, [video]);

  return useMemo<Controls>(() => ({
    fullScreen,
    pictureInPicture,
    hasPictureInPicture: canPictureInPicture(),
    skipSeconds,
    playPause: () => {
      // Before the engine gives the element its source, play() would leave it stuck at the start.
      if (!video?.src) return;
      const pauses = !video.paused;
      if (pauses) video.pause();
      else play(video);
      askPaused(pauses);
    },
    skip: (direction) => {
      if (!video) return;
      const now = filmTime(video);
      const end = length > 0 ? length : now;
      seekFilm(video, Math.min(end, Math.max(0, now + direction * skipSeconds)));
    },
    seek: (time) => {
      if (video) seekFilm(video, time);
    },
    setVolume: (volume) => {
      if (!video) return;
      video.volume = clampVolume(volume);
      video.muted = volume === 0;
    },
    stepVolume: (direction) => {
      if (!video) return;
      video.volume = clampVolume(video.volume + direction * volumeStep);
      video.muted = false;
    },
    toggleMute: () => {
      if (video) video.muted = !video.muted;
    },
    toggleFullScreen: () => {
      if (document.fullscreenElement) return void document.exitFullscreen().catch(() => undefined);
      const handOver = () => (video as SafariVideo | null)?.webkitEnterFullscreen?.();
      if (!container?.requestFullscreen) return handOver();
      // An iPad has requestFullscreen; an iPhone answers only webkitEnterFullscreen, so a refusal still hands over.
      container.requestFullscreen().catch(handOver);
    },
    togglePictureInPicture: () => {
      if (!video) return;
      if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => undefined);
      else video.requestPictureInPicture().catch(() => undefined);
    },
  }), [video, container, fullScreen, pictureInPicture, skipSeconds, length, askPaused]);
}
