import type { Engine, EngineListener, PlayerSource, SubtitleLink } from "./engine.ts";
import { forgetFilmStart, noteFilmStart, seekFilm } from "./filmClock.ts";
import { composeLabels, interfaceLanguageFirst, languageName, numberLabels, sortByLabel } from "./labels.ts";
import type { MediaScope } from "./linkGuard.ts";
import { fetchMediaText, withTimeout } from "./mediaFetch.ts";

const subtitleTimeoutMs = 10_000;

interface LoadedSubtitle {
  readonly language: string;
  readonly text: string;
  readonly label?: string;
  readonly selected?: boolean;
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

interface FileSubtitles {
  // Shows what the Play picked, and says which pick didn't load.
  begin(): void;
  choose(id: string | undefined): void;
  remove(): void;
}

// The loaded subtitles as <track> elements, named and ordered as the Subtitles menu lists them.
// A picked subtitle whose link the server no longer answers keeps its row, unchecked: the film plays on with
// subtitles off, and the menu says which choice failed. One merely offered and unanswered is left out, as before.
function attachSubtitles(
  video: HTMLVideoElement,
  links: readonly SubtitleLink[],
  loaded: readonly (LoadedSubtitle | undefined)[],
  listener: EngineListener,
): FileSubtitles {
  const found = loaded.filter((subtitle) => subtitle !== undefined);
  const names = composeLabels(found.map((subtitle) => ({ language: subtitle.language })));
  const entries = found.map((subtitle, index) => ({ subtitle, name: subtitle.label ?? names[index] ?? languageName(subtitle.language) }));
  const sorted = sortByLabel(entries, (entry) => entry.name);
  const ordered = interfaceLanguageFirst(sorted, (entry) => entry.subtitle.language);
  const labels = numberLabels(ordered.map((entry) => entry.name));
  const elements = ordered.map((entry, index) => subtitleTrack(entry.subtitle, labels[index] ?? entry.name));
  elements.forEach((element) => video.append(element));
  const failedLinks = links.filter((subtitle, index) => subtitle.selected && loaded[index] === undefined);
  const failedChoice = failedLinks[0] ? (failedLinks[0].label ?? languageName(failedLinks[0].language)) : undefined;
  const failedIds = new Set(failedLinks.map((subtitle) => `failed-${links.indexOf(subtitle)}`));
  const rows = [
    ...elements.map((element, index) => ({ id: String(index), label: element.label, outside: true, language: ordered[index]?.subtitle.language || undefined })),
    ...failedLinks.map((subtitle) => ({ id: `failed-${links.indexOf(subtitle)}`, label: subtitle.label ?? languageName(subtitle.language), outside: true, language: subtitle.language || undefined })),
  ];

  const show = (id: string | undefined, saysFailed: boolean) => {
    const showing = id !== undefined && failedIds.has(id) ? undefined : id;
    elements.forEach((element, index) => {
      element.track.mode = String(index) === showing ? "showing" : "disabled";
    });
    const notLoaded = saysFailed && showing === undefined && failedChoice !== undefined ? { kind: "subtitles" as const, choice: failedChoice } : undefined;
    listener.tracks({ audio: [], subtitles: rows, subtitleId: showing, notLoaded });
  };

  return {
    // The picked subtitle shows from the start; one merely offered waits for the viewer to choose it.
    begin: () => {
      const pickedAt = ordered.findIndex((entry) => entry.subtitle.selected);
      show(pickedAt >= 0 ? String(pickedAt) : undefined, true);
    },
    // Any choice of the viewer's answers the failure, so the note goes.
    choose: (id) => show(id, false),
    remove: () => {
      elements.forEach((element) => {
        URL.revokeObjectURL(element.src);
        element.remove();
      });
    },
  };
}

// An original file in <video>. Chrome and Firefox expose one audio track.
// The element itself follows a same-origin redirect and holds the link in its src: no page can stop either,
// so the server must answer media without a redirect.
// The film never waits for its subtitles: they are put in as they arrive, and a subtitle that is slow, refused or
// lost is left out like one the server doesn't have, so the film plays on and the menu says which pick didn't load.
export async function startFile(
  video: HTMLVideoElement,
  source: PlayerSource,
  scope: MediaScope,
  startAt: number,
  listener: EngineListener,
  signal: AbortSignal,
): Promise<Engine> {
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

  const pending = withTimeout(signal, subtitleTimeoutMs);
  let subtitles: FileSubtitles | undefined;
  // A choice made before the subtitles arrived, which they then follow.
  let early: { readonly id: string | undefined } | undefined;
  let destroyed = false;
  const loading = source.subtitles.map((subtitle) => loadSubtitle(scope, subtitle, pending.signal).catch(() => undefined));
  void Promise.all(loading).finally(pending.stop).then((loaded) => {
    if (destroyed || signal.aborted) return;
    subtitles = attachSubtitles(video, source.subtitles, loaded, listener);
    if (early) subtitles.choose(early.id);
    else subtitles.begin();
  });

  return {
    chooseAudio: () => undefined,
    chooseSubtitles: (id) => {
      if (subtitles) return subtitles.choose(id);
      early = { id };
    },
    destroy: () => {
      destroyed = true;
      pending.stop();
      video.removeEventListener("error", onError);
      video.removeEventListener("loadeddata", onData);
      forgetFilmStart(video);
      video.removeAttribute("src");
      subtitles?.remove();
      video.load();
    },
  };
}
