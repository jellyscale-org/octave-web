import Hls, { FetchLoader, type LoaderResponse, type MediaPlaylist } from "hls.js";
import type { Engine, EngineListener, TrackKind, Tracks } from "./engine.ts";
import { forgetFilmStart, noteStreamStart } from "./filmClock.ts";
import { languageName, sortedChoices, trackLabels, type TrackMarks } from "./labels.ts";
import type { MediaScope } from "./linkGuard.ts";
import { mediaRequest } from "./mediaFetch.ts";
import { SubtitleCues } from "./subtitleCues.ts";

const forDeaf = "public.accessibility.describes-music-and-sound";
const describesVideo = "public.accessibility.describes-video";

function marksFor(playlist: MediaPlaylist): TrackMarks {
  const characteristics = playlist.characteristics ?? "";
  return {
    language: playlist.lang,
    forced: playlist.forced,
    forDeaf: characteristics.includes(forDeaf),
    audioDescription: characteristics.includes(describesVideo),
  };
}

function asTracks(playlists: readonly MediaPlaylist[]) {
  const labels = trackLabels(playlists.map(marksFor));
  return playlists.map((playlist, index) => ({ id: String(index), label: labels[index] ?? languageName(playlist.lang) }));
}

// Sorting changes only the order shown: the id stays the playlist hls.js must play.
function asSubtitleTracks(playlists: readonly MediaPlaylist[]) {
  return sortedChoices(playlists.map((playlist, index) => ({ id: String(index), marks: marksFor(playlist) })));
}

// The media element's code for a picture or sound it can't decode.
const decodeError = 3;

// hls.js's errors that mean the browser can't decode what the stream carries. Any other fatal error, a corrupt
// segment or a full buffer among them, is no reason to name the version.
const cannotDecode: ReadonlySet<string> = new Set([
  Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR,
  Hls.ErrorDetails.BUFFER_ADD_CODEC_ERROR,
  Hls.ErrorDetails.BUFFER_INCOMPATIBLE_CODECS_ERROR,
]);

// hls.js's NetworkErrorAction.RetryRequest, a const enum this build cannot read: hls.js will ask again itself.
const retryRequest = 5;

// hls.js's stream states while a segment is on its way or waiting to be asked for again; hls.js does not export them.
const fetchingStates: ReadonlySet<string> = new Set(["FRAG_LOADING", "FRAG_LOADING_WAITING_RETRY"]);

// Which choice a non-fatal error belongs to: a track's playlist or one of its segments.
function errorKind(details: string, fragmentType: string | undefined): TrackKind | undefined {
  if (details === Hls.ErrorDetails.AUDIO_TRACK_LOAD_ERROR || details === Hls.ErrorDetails.AUDIO_TRACK_LOAD_TIMEOUT) return "audio";
  if (details === Hls.ErrorDetails.SUBTITLE_LOAD_ERROR || details === Hls.ErrorDetails.SUBTITLE_TRACK_LOAD_TIMEOUT) return "subtitles";
  if (fragmentType === "audio") return "audio";
  if (fragmentType === "subtitle") return "subtitles";
  return undefined;
}

// A choice on its way: the track asked for, and the one that plays until the new one's own data arrives.
interface Pending {
  readonly id: number;
  readonly before: number;
}

// A segment still being made is answered unavailable, and its Retry-After is not read by hls.js: ask again for longer
// than hls.js would, backing off up to 8 s. Mid-film the player waits for it a minute at most (useWatchdog).
const segmentPolicy = {
  default: {
    ...Hls.DefaultConfig.fragLoadPolicy.default,
    maxTimeToFirstByteMs: 20_000,
    errorRetry: { maxNumRetry: 12, retryDelayMs: 1_000, maxRetryDelayMs: 8_000 },
  },
};

// A converted stream through hls.js: every request goes through the media client. No worker, so the policy needs no worker-src.
// streamStart is how far into the film the stream's position 0 is; startAt is in seconds into the film.
export function startStream(
  video: HTMLVideoElement,
  scope: MediaScope,
  startAt: number,
  listener: EngineListener,
  streamStart: number,
): Engine {
  let refused = false;
  let destroyed = false;
  // A refused or reset connection (status 0) while the browser says it is online is no reason for hls.js to ask again.
  // It asks for a segment or the rendition's playlist again all the same, having no other rendition to turn to, but
  // not for the stream's own playlist: that is asked for again here, as hls.js would after a server error, unless the
  // app refused the link itself.
  const playlistRetry = { maxNumRetry: 1, retryDelayMs: 1_000, maxRetryDelayMs: 8_000 };
  const streamPlaylistPolicy = {
    default: {
      ...Hls.DefaultConfig.manifestLoadPolicy.default,
      errorRetry: {
        ...playlistRetry,
        shouldRetry: (_config: unknown, count: number, _timeout: boolean, response: LoaderResponse | undefined, retry: boolean) =>
          retry || (!refused && response?.code === 0 && count < playlistRetry.maxNumRetry),
      },
    },
  };
  const hls = new Hls({
    debug: false,
    enableWorker: false,
    startPosition: startAt > 0 ? Math.max(0, startAt - streamStart) : -1,
    // hls.js's own <track> loads "data:,WEBVTT", which the policy refuses; cues go to tracks made here instead.
    renderTextTracksNatively: false,
    manifestLoadPolicy: streamPlaylistPolicy,
    fragLoadPolicy: segmentPolicy,
    loader: FetchLoader,
    fetchSetup: (context, init: RequestInit) => {
      const request = mediaRequest(scope, context.url, init);
      if (request) return request;
      refused = true;
      return Promise.reject(new Error("refused"));
    },
  });

  const cues = new SubtitleCues(video);
  const pending: Partial<Record<TrackKind, Pending>> = {};
  let notLoaded: Tracks["notLoaded"];

  // What plays: a choice still on its way shows the track before it.
  const playing = (kind: TrackKind) => {
    const index = pending[kind]?.before ?? (kind === "audio" ? hls.audioTrack : hls.subtitleTrack);
    return index >= 0 ? String(index) : undefined;
  };

  const report = () => {
    listener.tracks({
      audio: asTracks(hls.audioTracks),
      audioId: playing("audio"),
      subtitles: asSubtitleTracks(hls.subtitleTracks),
      subtitleId: playing("subtitles"),
      pendingSubtitleId: pending.subtitles === undefined ? undefined : String(pending.subtitles.id),
      notLoaded,
    });
  };

  const apply = (kind: TrackKind, index: number) => {
    if (kind === "audio") {
      hls.audioTrack = index;
      return;
    }
    hls.subtitleTrack = index;
    cues.show(index);
  };

  const choose = (kind: TrackKind, index: number) => {
    notLoaded = undefined;
    const before = pending[kind]?.before ?? (kind === "audio" ? hls.audioTrack : hls.subtitleTrack);
    delete pending[kind];
    // Off, the track already playing, or subtitles already loaded once need nothing to arrive.
    const ready = index < 0 || index === before || (kind === "subtitles" && cues.has(index));
    if (!ready) pending[kind] = { id: index, before };
    apply(kind, index);
    // Until the new subtitle's own cues are in, the one before keeps showing.
    if (kind === "subtitles" && !ready) cues.show(before);
    report();
  };

  const arrived = (kind: TrackKind, index: number) => {
    if (pending[kind]?.id !== index) return;
    delete pending[kind];
    if (kind === "subtitles") cues.show(index);
    report();
  };

  // The choice didn't load: the track before it plays on, and the menu says so. A subtitle that stops loading
  // after it played goes off the same way.
  const refuse = (kind: TrackKind) => {
    const choice = pending[kind] ?? { id: kind === "audio" ? hls.audioTrack : hls.subtitleTrack, before: -1 };
    delete pending[kind];
    // Subtitles already off: nothing was chosen, so nothing is said.
    if (choice.id < 0) return report();
    const options = kind === "audio" ? asTracks(hls.audioTracks) : asSubtitleTracks(hls.subtitleTracks);
    const label = options.find((option) => option.id === String(choice.id))?.label ?? languageName(undefined);
    notLoaded = { kind, choice: label };
    apply(kind, choice.before);
    report();
  };

  const stop = () => {
    if (destroyed) return;
    destroyed = true;
    hls.destroy();
  };

  // Told once; only the code is read, as an error's message can carry the link.
  const fail = (code?: number) => {
    if (destroyed) return;
    stop();
    listener.failed(code);
  };

  // A refusal is final: nothing outside the link is asked for again. Only a codec the browser can't decode carries
  // the decode code; every other failure carries none.
  // A choice's own failure is the choice's alone, even where hls.js calls it fatal and stops loading (it does so for
  // a refused subtitle segment): the choice is refused, and loading starts again for the film. A subtitle failing
  // after it played goes off. Only a sound that was playing is needed to play on.
  hls.on(Hls.Events.ERROR, (_event, data) => {
    if (refused) return fail();
    const kind = errorKind(data.details, data.frag?.type);
    const retrying = !data.fatal && data.errorAction?.action === retryRequest;
    const choiceAlone = kind !== undefined && (pending[kind] !== undefined || (kind === "subtitles" && data.fatal));
    if (choiceAlone && !retrying) {
      refuse(kind);
      if (data.fatal) hls.startLoad();
      return;
    }
    if (!data.fatal) return;
    if (!cannotDecode.has(data.details)) return fail();
    fail(video.error?.code ?? decodeError);
  });
  // hls.js only notes the element's own error, so it is taken here. A playback's first decode error is tried once more
  // from where the film is, as hls.js's own recovery sample does; any later one fails with its code, so the version
  // is named for this browser.
  let recovered = false;
  const onError = () => {
    const code = video.error?.code;
    if (destroyed || code !== decodeError || recovered) return fail(code);
    recovered = true;
    hls.recoverMediaError();
  };
  // The film's clock is known once the first picture is in, after hls.js has moved to where it starts.
  const onData = () => noteStreamStart(video, streamStart);
  video.addEventListener("error", onError);
  video.addEventListener("loadeddata", onData, { once: true });
  hls.on(Hls.Events.CUES_PARSED, (_event, data) => {
    if (data.type !== "subtitles" || !data.subtitleTrack) return;
    const index = hls.subtitleTracks.indexOf(data.subtitleTrack);
    cues.add(index >= 0 ? index : hls.subtitleTrack, data.subtitleTrack, data.cues);
  });
  // A choice counts once its own data is in: a sound's segment in the buffer, or a subtitle segment read.
  hls.on(Hls.Events.FRAG_BUFFERED, (_event, data) => {
    if (data.frag.type === "audio") arrived("audio", data.frag.level);
  });
  hls.on(Hls.Events.SUBTITLE_FRAG_PROCESSED, (_event, data) => {
    if (data.success) arrived("subtitles", data.frag.level);
    else if (pending.subtitles?.id === data.frag.level) refuse("subtitles");
  });
  hls.on(Hls.Events.MANIFEST_PARSED, report);
  hls.on(Hls.Events.AUDIO_TRACK_SWITCHED, report);
  hls.on(Hls.Events.SUBTITLE_TRACK_SWITCH, report);

  hls.attachMedia(video);
  hls.loadSource(scope.link);

  return {
    chooseAudio: (id) => choose("audio", Number(id)),
    chooseSubtitles: (id) => choose("subtitles", id === undefined ? -1 : Number(id)),
    facts: () => ({
      frameRate: hls.levels[hls.currentLevel]?.frameRate || undefined,
      bitsPerSecond: Number.isFinite(hls.bandwidthEstimate) ? hls.bandwidthEstimate : undefined,
    }),
    // A picture or sound segment still coming: hls.js's own timeouts and retries end in a fatal error if it never does.
    fetching: () => {
      if (destroyed) return false;
      const { main, audio } = hls.inFlightFragments;
      return fetchingStates.has(main.state) || (audio !== undefined && fetchingStates.has(audio.state));
    },
    destroy: () => {
      video.removeEventListener("error", onError);
      video.removeEventListener("loadeddata", onData);
      stop();
      forgetFilmStart(video);
      cues.clear();
    },
  };
}
