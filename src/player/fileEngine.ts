import type { Engine, EngineListener, MovedSubtitle, PlayerSource, PlayerTrack, SubtitleLink, Tracks } from "./engine.ts";
import { elementTime, forgetFilmStart, knowsFilmStart, noteFilmStart } from "./filmClock.ts";
import { composeLabels, interfaceLanguageFirst, languageName, numberLabels, sortByLabel } from "./labels.ts";
import type { MediaScope } from "./linkGuard.ts";
import { openTextSubtitle, type TextSubtitle } from "./textSubtitle.ts";

// Hands loaded subtitle text to <track> as a blob: address, revoked once read.
function subtitleTrack(language: string, label: string, text: string): HTMLTrackElement {
  const address = URL.createObjectURL(new Blob([text], { type: "text/vtt" }));
  const element = document.createElement("track");
  element.kind = "subtitles";
  element.srclang = language;
  element.label = label;
  const revoke = () => URL.revokeObjectURL(address);
  element.addEventListener("load", revoke, { once: true });
  element.addEventListener("error", revoke, { once: true });
  element.src = address;
  return element;
}

// The subtitles in the order, and under the names, that the Subtitles menu lists them.
function inMenuOrder(subtitles: readonly SubtitleLink[]) {
  const names = composeLabels(subtitles.map((subtitle) => ({ language: subtitle.language })));
  const entries = subtitles.map((subtitle, index) => ({ subtitle, name: subtitle.label ?? names[index] ?? languageName(subtitle.language) }));
  const sorted = sortByLabel(entries, (entry) => entry.name);
  const ordered = interfaceLanguageFirst(sorted, (entry) => entry.subtitle.language);
  const labels = numberLabels(ordered.map((entry) => entry.name));
  return ordered.map((entry, index) => ({ subtitle: entry.subtitle, label: labels[index] ?? entry.name }));
}

// One subtitle beside the file: its row, and its <track> once its text is in. The one the Play picked is listed while
// it is on its way and after it didn't load; one merely offered is listed only once it is in.
interface BesideFile {
  readonly row: PlayerTrack;
  readonly selected: boolean;
  readonly text: TextSubtitle;
  element?: HTMLTrackElement;
}

interface FileSubtitles {
  choose(id: string | undefined): void;
  carryOn(moved: MovedSubtitle): void;
  // Moves the cues onto the element's clock, once that is known.
  placeCues(): void;
  // Ends every wait.
  drop(): void;
  remove(): void;
}

// The subtitles beside a file, each put in as it arrives, so a slow one holds back no other. The picked one shows from
// the start and is waited for while it is chosen; where it doesn't load the film plays on with subtitles off, and the
// menu says which choice failed.
function besideFile(video: HTMLVideoElement, scope: MediaScope, subtitles: readonly SubtitleLink[], listener: EngineListener): FileSubtitles {
  let chosen: string | undefined;
  let notLoaded: Tracks["notLoaded"];
  let entries: readonly BesideFile[] = [];
  // The one before, which shows until the one in its place is in.
  let replaced: readonly BesideFile[] = [];
  const chosenEntry = () => entries.find((entry) => entry.row.id === chosen);
  // The text counts from the film's start, as filmTime does. A browser gives a track's cues only while it isn't
  // disabled, and may give them before or after the first picture, so this is asked at each of those.
  const placed = new WeakSet<TextTrackCue>();
  const placeCues = () => {
    if (!knowsFilmStart(video)) return;
    const zero = elementTime(video, 0);
    for (const { element } of entries) {
      for (const cue of element?.track.cues ?? []) {
        if (placed.has(cue)) continue;
        placed.add(cue);
        cue.endTime += zero;
        cue.startTime += zero;
      }
    }
  };

  const report = () => {
    const late = chosenEntry()?.text.late();
    listener.tracks({
      audio: [],
      subtitles: entries.filter((entry) => entry.selected || entry.element).map((entry) => entry.row),
      subtitleId: chosen,
      readySubtitleId: chosenEntry()?.element ? chosen : undefined,
      late: chosen !== undefined && late ? { id: chosen, slow: late === "slow" } : undefined,
      notLoaded,
    });
  };
  const show = () => {
    entries.forEach(({ row, element }) => {
      if (element) element.track.mode = row.id === chosen ? "showing" : "disabled";
    });
    placeCues();
  };
  const takeOut = (gone: readonly BesideFile[]) => gone.forEach(({ element }) => {
    if (!element) return;
    URL.revokeObjectURL(element.src);
    element.remove();
  });
  const takeOutReplaced = () => {
    takeOut(replaced);
    replaced = [];
  };

  const open = (links: readonly SubtitleLink[]) => inMenuOrder(links).map(({ subtitle, label }, index) => {
    const row = { id: `external-${index}`, label, outside: true, language: subtitle.language || undefined };
    const entry: BesideFile = {
      row,
      selected: subtitle.selected === true,
      text: openTextSubtitle(scope, subtitle, {
        text: (text) => {
          entry.element = subtitleTrack(subtitle.language, label, text);
          // Not before: Firefox stops the film for a moment where a track goes while another is being read.
          entry.element.addEventListener("load", takeOutReplaced);
          entry.element.addEventListener("load", placeCues);
          entry.element.addEventListener("error", takeOutReplaced);
          video.append(entry.element);
          show();
          report();
        },
        failed: (unavailable) => {
          if (chosen !== row.id) return;
          takeOutReplaced();
          chosen = undefined;
          notLoaded = { kind: "subtitles", choice: label, unavailable };
          report();
        },
        late: () => report(),
      }),
    };
    return entry;
  });
  const start = (links: readonly SubtitleLink[]) => {
    entries = open(links);
    chosen = entries.find((entry) => entry.selected)?.row.id;
    entries.forEach((entry) => entry.text.ask());
    report();
  };
  start(subtitles);

  return {
    placeCues,
    // Any choice of the viewer's answers the failure, so the note goes, and ends the wait for the one left.
    choose: (id) => {
      chosen = id;
      notLoaded = undefined;
      takeOutReplaced();
      entries.filter((entry) => entry.selected && entry.row.id !== id).forEach((entry) => entry.text.drop());
      const on = chosenEntry();
      if (on && !on.element) on.text.ask();
      show();
      report();
    },
    carryOn: (moved) => {
      entries.forEach((entry) => entry.text.drop());
      replaced = [...replaced, ...entries];
      if (moved.subtitles.length === 0) takeOutReplaced();
      notLoaded = undefined;
      start(moved.subtitles);
    },
    drop: () => entries.forEach((entry) => entry.text.drop()),
    remove: () => takeOut([...replaced, ...entries]),
  };
}

// An original file in <video>. Chrome and Firefox expose one audio track.
// The element itself follows a same-origin redirect and holds the link in its src: no page can stop either,
// so the server must answer media without a redirect.
// The film never waits for its subtitles: they are put in as they arrive.
export async function startFile(
  video: HTMLVideoElement,
  source: PlayerSource,
  scope: MediaScope,
  listener: EngineListener,
  signal: AbortSignal,
): Promise<Engine> {
  // Only the code is read: an error's message can carry the link.
  const onError = () => listener.failed(video.error?.code);
  // Chromium says where its time starts only once the first picture is in, when play() was called before.
  const onData = () => {
    noteFilmStart(video);
    subtitles.placeCues();
  };
  video.addEventListener("error", onError);
  video.addEventListener("loadeddata", onData, { once: true });
  video.src = scope.link;

  const subtitles = besideFile(video, scope, source.subtitles, listener);
  signal.addEventListener("abort", subtitles.drop, { once: true });

  return {
    chooseAudio: () => undefined,
    chooseSubtitles: subtitles.choose,
    carryOn: subtitles.carryOn,
    destroy: () => {
      subtitles.drop();
      video.removeEventListener("error", onError);
      video.removeEventListener("loadeddata", onData);
      forgetFilmStart(video);
      video.removeAttribute("src");
      subtitles.remove();
      video.load();
    },
  };
}
