import type { Engine, EngineListener, PlayerSource, SubtitleLink } from "./engine.ts";
import { forgetFilmStart, noteFilmStart, seekFilm } from "./filmClock.ts";
import { composeLabels, interfaceLanguageFirst, languageName, numberLabels, sortByLabel } from "./labels.ts";
import type { MediaScope } from "./linkGuard.ts";
import { fetchMediaText } from "./mediaFetch.ts";

const subtitleTimeoutMs = 10_000;
const idle: Engine = { chooseAudio: () => undefined, chooseSubtitles: () => undefined, facts: () => ({}), destroy: () => undefined };

interface LoadedSubtitle {
  readonly language: string;
  readonly text: string;
  readonly label?: string;
  readonly selected?: boolean;
}

// Cancels subtitle fetches if the player closes or the server stops answering.
function withTimeout(parent: AbortSignal, limitMs: number): { signal: AbortSignal; stop: () => void } {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (parent.aborted) {
    controller.abort();
    return { signal: controller.signal, stop: () => undefined };
  }
  parent.addEventListener("abort", cancel, { once: true });
  const timer = window.setTimeout(cancel, limitMs);
  return {
    signal: controller.signal,
    stop: () => {
      window.clearTimeout(timer);
      parent.removeEventListener("abort", cancel);
      controller.abort();
    },
  };
}

// A subtitle is fetched through the media client so its link never sits in the page and a redirect is refused.
// One the server does not have is left out.
async function loadSubtitle(
  scope: MediaScope,
  subtitle: SubtitleLink,
  signal: AbortSignal,
): Promise<LoadedSubtitle | undefined> {
  const text = subtitle.fetched ? subtitle.fetched.text : await fetchMediaText(scope, subtitle.link, signal);
  if (text === undefined) return undefined;
  return { language: subtitle.language, text, ...(subtitle.label ? { label: subtitle.label } : {}), ...(subtitle.selected ? { selected: true } : {}) };
}

// Hands loaded subtitle text to <track> as a blob: address, revoked once read.
function subtitleTrack(subtitle: LoadedSubtitle, label: string): HTMLTrackElement {
  const address = URL.createObjectURL(new Blob([subtitle.text], { type: "text/vtt" }));
  const element = document.createElement("track");
  element.kind = "subtitles";
  element.srclang = subtitle.language;
  element.label = label;
  const revoke = () => URL.revokeObjectURL(address);
  element.addEventListener("load", revoke, { once: true });
  element.addEventListener("error", revoke, { once: true });
  element.src = address;
  return element;
}

// An original file in <video>. Chrome and Firefox expose one audio track.
// The element itself follows a same-origin redirect and holds the link in its src: no page can stop either,
// so the server must answer media without a redirect.
export async function startFile(
  video: HTMLVideoElement,
  source: PlayerSource,
  scope: MediaScope,
  startAt: number,
  listener: EngineListener,
  signal: AbortSignal,
): Promise<Engine> {
  const pending = withTimeout(signal, subtitleTimeoutMs);
  let loaded: (LoadedSubtitle | undefined)[] | undefined;
  try {
    loaded = await Promise.all(source.subtitles.map((subtitle) => loadSubtitle(scope, subtitle, pending.signal)));
  } catch {
    loaded = undefined;
  } finally {
    pending.stop();
  }
  if (signal.aborted) return idle;
  if (!loaded) {
    listener.failed();
    return idle;
  }

  const found = loaded.filter((subtitle) => subtitle !== undefined);
  const names = composeLabels(found.map((subtitle) => ({ language: subtitle.language })));
  const entries = found.map((subtitle, index) => ({ subtitle, name: subtitle.label ?? names[index] ?? languageName(subtitle.language) }));
  const sorted = sortByLabel(entries, (entry) => entry.name);
  const ordered = interfaceLanguageFirst(sorted, (entry) => entry.subtitle.language);
  const labels = numberLabels(ordered.map((entry) => entry.name));
  const elements = ordered.map((entry, index) => subtitleTrack(entry.subtitle, labels[index] ?? entry.name));
  elements.forEach((element) => video.append(element));
  // A picked subtitle whose link the server no longer answers keeps its row, unchecked: the film plays on with
  // subtitles off, and the menu says which choice failed. One merely offered and unanswered is left out, as before.
  const failedLinks = source.subtitles.filter((subtitle, index) => subtitle.selected && loaded[index] === undefined);
  const failedChoice = failedLinks[0] ? (failedLinks[0].label ?? languageName(failedLinks[0].language)) : undefined;
  const failedIds = new Set(failedLinks.map((subtitle) => `failed-${source.subtitles.indexOf(subtitle)}`));
  const subtitles = [
    ...elements.map((element, index) => ({ id: String(index), label: element.label, outside: true, language: ordered[index]?.subtitle.language || undefined })),
    ...failedLinks.map((subtitle) => ({ id: `failed-${source.subtitles.indexOf(subtitle)}`, label: subtitle.label ?? languageName(subtitle.language), outside: true, language: subtitle.language || undefined })),
  ];

  const choose = (id: string | undefined) => {
    const showing = id !== undefined && failedIds.has(id) ? undefined : id;
    elements.forEach((element, index) => {
      element.track.mode = String(index) === showing ? "showing" : "disabled";
    });
    const notLoaded = showing === undefined && failedChoice !== undefined ? { kind: "subtitles" as const, choice: failedChoice } : undefined;
    listener.tracks({ audio: [], subtitles, subtitleId: showing, notLoaded });
  };

  // Only the code is read: an error's message can carry the link.
  const onError = () => listener.failed(video.error?.code);
  // Chromium says where its time starts only once the first picture is in, when play() was called before.
  const onData = () => {
    noteFilmStart(video);
    if (startAt > 0) seekFilm(video, startAt);
  };
  video.addEventListener("error", onError);
  video.addEventListener("loadeddata", onData, { once: true });
  video.src = scope.link;
  // The picked subtitle shows from the start; one merely offered waits for the viewer to choose it.
  const pickedAt = ordered.findIndex((entry) => entry.subtitle.selected);
  choose(pickedAt >= 0 ? String(pickedAt) : undefined);

  return {
    chooseAudio: () => undefined,
    chooseSubtitles: choose,
    facts: () => ({}),
    destroy: () => {
      video.removeEventListener("error", onError);
      video.removeEventListener("loadeddata", onData);
      forgetFilmStart(video);
      video.removeAttribute("src");
      elements.forEach((element) => {
        URL.revokeObjectURL(element.src);
        element.remove();
      });
      video.load();
    },
  };
}
