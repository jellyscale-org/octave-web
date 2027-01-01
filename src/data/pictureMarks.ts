import { useEffect, useRef, useSyncExternalStore } from "react";
import { decodeUnconvertedPictures } from "../contract/answers.ts";
import type { UnconvertedPictures } from "../contract/models.ts";
import { deviceStatement, displayShowsHdr } from "../player/deviceStatement.ts";
import { failedHere } from "../player/failedHere.ts";
import { hintsFor } from "../player/languageHints.ts";
import { callServer } from "../signIn/client.ts";
import { loadTrackPicks } from "../signIn/trackPicks.ts";
import type { DisplayTitle } from "./display.ts";
import { answersEra, keptAnswers } from "./keptAnswers.ts";
import { onPickWritten } from "./keptPicks.ts";
import { pictureMark } from "./pictureMark.ts";
import { playLanguages } from "./playbacks.ts";
import { listsFromServer } from "./serverLists.ts";
import { useViewer } from "./viewer.tsx";

// The 4K, HDR and Dolby Vision marks a list shows, as the server answers for this screen. Lists never wait for them.

export interface Markable {
  // What Play starts: a film or an episode.
  readonly playId: string;
  // What Play's kept tracks belong to: the film, or the episode's show.
  readonly picksId: string;
}

// The films of a list, as Play would start them. A whole show gets no mark.
export function markableFilms(titles: readonly DisplayTitle[]): Markable[] {
  return titles.filter((title) => title.kind === "film").map((title) => ({ playId: title.id, picksId: title.id }));
}

const atMostAsked = 50;
// An empty mark is an answer too: this title gets none, and isn't asked about again.
const marks = keptAnswers<string>(5000, { throughMarks: true });
const asking = new Set<string>();
const listeners = new Set<() => void>();
let changes = 0;
// Changes at each forget, so an answer asked for before it is never kept after it.
let forgotten = 0;

function changed() {
  changes += 1;
  listeners.forEach((listener) => listener());
}

// What this screen can play is part of the key, so a change of it asks again.
const keyOf = (playId: string) => `${displayShowsHdr()} ${failedHere.length} ${playId}`;

// A kept track or a saved language changes what Play would carry.
export function forgetPictureMarks() {
  forgotten += 1;
  marks.clear();
  changed();
}

onPickWritten(forgetPictureMarks);

// Play carries the profile's kept tracks, which the server's answer doesn't allow for; unreadable picks are unknown.
async function carriesPicks(picksId: string, read: Map<string, Promise<boolean | undefined>>) {
  let answer = read.get(picksId);
  if (!answer) {
    answer = loadTrackPicks(picksId).then((pair) => pair && (pair.audioTrackId !== null || pair.subtitleTrackId !== null));
    read.set(picksId, answer);
  }
  return answer;
}

// Keeps what is answered for these titles. A title left out, or any failure, keeps nothing, so it is asked again.
async function ask(wanted: readonly Markable[]) {
  const era = answersEra();
  const askedAt = forgotten;
  const signal = new AbortController().signal;
  const [device, languages] = await Promise.all([deviceStatement(failedHere), playLanguages(signal)]);
  const hints = hintsFor({ languages, audioPick: undefined, subtitlePick: undefined, subtitlesChosen: false, audioTracks: [] });
  const answer = await callServer("getUnconvertedPictures", {
    body: {
      device,
      titleIds: wanted.map((title) => title.playId),
      ...(hints.audio === undefined ? {} : { preferredAudioLanguage: hints.audio }),
      ...(hints.subtitles === undefined ? {} : { preferredSubtitleLanguage: hints.subtitles }),
    },
  });
  if (answer.kind !== "ok") return;
  const { titles } = decodeUnconvertedPictures(answer.body);
  const picks = new Map<string, Promise<boolean | undefined>>();
  const picksIdOf = new Map(wanted.map((title) => [title.playId, title.picksId]));
  const markOf = async ({ id, pictureFormats }: UnconvertedPictures) => {
    const mark = pictureMark(pictureFormats);
    const picksId = picksIdOf.get(id);
    if (!mark || !picksId) return [id, ""] as const;
    const carried = await carriesPicks(picksId, picks);
    if (carried === undefined) return undefined;
    return [id, carried ? "" : mark] as const;
  };
  // All the marks of one answer show together.
  const found = await Promise.all(titles.map(markOf));
  if (askedAt !== forgotten) return;
  for (const entry of found) {
    if (entry) marks.keep(keyOf(entry[0]), entry[1], era);
  }
  changed();
}

function askFor(titles: readonly Markable[]) {
  const wanted = titles.filter(({ playId }) => marks.kept(keyOf(playId)) === undefined && !asking.has(keyOf(playId)));
  for (let start = 0; start < wanted.length; start += atMostAsked) {
    const batch = wanted.slice(start, start + atMostAsked);
    const keys = batch.map(({ playId }) => keyOf(playId));
    keys.forEach((key) => asking.add(key));
    void ask(batch)
      // A mark is extra: without it the list is whole.
      .catch(() => undefined)
      .finally(() => keys.forEach((key) => asking.delete(key)));
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // A list on screen asks again when its window moves to a screen with another range.
  const display = window.matchMedia("(dynamic-range: high)");
  display.addEventListener("change", changed);
  return () => {
    listeners.delete(listener);
    display.removeEventListener("change", changed);
  };
}

// The mark of each title of a list, by its play id. None with a picture limit set.
export function usePictureMarks(titles: readonly Markable[]): (playId: string) => string | undefined {
  const limited = useViewer().preferences.pictureLimit !== undefined;
  // Asked once while this list is shown, so a failure isn't asked again until it is next shown.
  const asked = useRef(new Set<string>());
  useSyncExternalStore(subscribe, () => changes);

  useEffect(() => {
    if (limited || !listsFromServer) return;
    const fresh = titles.filter(({ playId }) => !asked.current.has(keyOf(playId)));
    fresh.forEach(({ playId }) => asked.current.add(keyOf(playId)));
    askFor(fresh);
  }, [limited, titles]);

  return (playId) => (limited ? undefined : marks.kept(keyOf(playId)) || undefined);
}
