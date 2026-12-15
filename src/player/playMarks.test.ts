import assert from "node:assert/strict";
import test from "node:test";
import { markPlayPressed, watchFirstFrame } from "./playMarks.ts";

const pressed = "octave:play-pressed";
const frame = "octave:first-frame";
const start = "octave:film-start";

type Listener = () => void;

class FakeVideo {
  readonly canceled: number[] = [];
  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly frames = new Map<number, () => void>();
  private nextHandle = 1;
  readonly requestVideoFrameCallback?: (callback: VideoFrameRequestCallback) => number;
  readonly cancelVideoFrameCallback?: (handle: number) => void;

  constructor(withFrameCallback: boolean) {
    if (!withFrameCallback) return;
    this.requestVideoFrameCallback = (callback) => {
      const handle = this.nextHandle;
      this.nextHandle += 1;
      this.frames.set(handle, () => callback(0, {} as VideoFrameCallbackMetadata));
      return handle;
    };
    this.cancelVideoFrameCallback = (handle) => {
      this.canceled.push(handle);
      this.frames.delete(handle);
    };
  }

  addEventListener(type: string, listener: Listener): void {
    const listeners = this.listeners.get(type) ?? new Set<Listener>();
    listeners.add(listener);
    this.listeners.set(type, listeners);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  fire(type: string): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener();
  }

  present(): void {
    for (const callback of this.frames.values()) {
      callback();
      return;
    }
  }

  element(): HTMLVideoElement {
    return this as unknown as HTMLVideoElement;
  }
}

function count(name: string): number {
  return performance.getEntriesByName(name).length;
}

function lastDetail(name: string): number {
  const entries = performance.getEntriesByName(name);
  return (entries[entries.length - 1] as PerformanceMark).detail as number;
}

// Decoded before the film plays: the O holds it there, so the hold stays out of this mark.
test("the first decoded frame marks the pressed number before the film plays", () => {
  markPlayPressed();
  const detail = lastDetail(pressed);
  const before = { frame: count(frame), start: count(start) };
  const video = new FakeVideo(true);
  const stop = watchFirstFrame(video.element());

  video.fire("loadeddata");
  assert.equal(count(frame), before.frame + 1);
  assert.equal(lastDetail(frame), detail);
  assert.equal(count(start), before.start);
  stop();
});

test("a video frame callback marks the film's start with the pressed number", () => {
  markPlayPressed();
  const detail = lastDetail(pressed);
  const before = count(start);
  const video = new FakeVideo(true);
  const stop = watchFirstFrame(video.element());

  video.fire("play");
  video.present();
  stop();

  assert.equal(count(start), before + 1);
  assert.equal(lastDetail(start), detail);
});

test("a browser without a frame callback marks the film's start at playing", () => {
  markPlayPressed();
  const detail = lastDetail(pressed);
  const before = count(start);
  const video = new FakeVideo(false);
  const stop = watchFirstFrame(video.element());

  video.fire("play");
  video.fire("playing");
  stop();

  assert.equal(count(start), before + 1);
  assert.equal(lastDetail(start), detail);
});

test("a pressed playback that never frames drops its number and cancels its callback", () => {
  markPlayPressed();
  const before = count(start);
  const pressedVideo = new FakeVideo(true);
  const stop = watchFirstFrame(pressedVideo.element());

  pressedVideo.fire("play");
  stop();
  assert.deepEqual(pressedVideo.canceled, [1]);
  assert.equal(count(start), before);

  // A card start has no Play press, so its frame must not borrow the dropped number.
  const cardVideo = new FakeVideo(true);
  const stopCard = watchFirstFrame(cardVideo.element());
  cardVideo.fire("loadeddata");
  cardVideo.fire("play");
  cardVideo.present();
  stopCard();

  assert.equal(count(start), before);
});
