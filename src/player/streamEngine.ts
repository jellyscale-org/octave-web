import Hls, { FetchLoader, type LoaderResponse, type MediaPlaylist } from "hls.js";
import type { Engine, EngineListener, MovedSubtitle, SeparateSound, SubtitleLink, TrackKind, Tracks } from "./engine.ts";
import { forgetFilmStart, holdFilmPlace, noteStreamStart } from "./filmClock.ts";
import { languageName, sortedChoices, trackLabels, type TrackMarks } from "./labels.ts";
import { leftToPlay } from "./leftToPlay.ts";
import type { MediaScope } from "./linkGuard.ts";
import { mediaRequest } from "./mediaFetch.ts";
import { renditionIndex } from "./separateSound.ts";
import { parseCues, SubtitleCues } from "./subtitleCues.ts";
import { openTextSubtitle, type TextSubtitle } from "./textSubtitle.ts";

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
  const choices = sortedChoices(playlists.map((playlist, index) => ({ id: String(index), marks: marksFor(playlist) })));
  return choices.map((choice) => ({ ...choice, language: playlists[Number(choice.id)]?.lang || undefined }));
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

// A segment the film itself waits for: picture or sound, never a subtitle.
function filmSegment(type: string | undefined): boolean {
  return type === "main" || type === "audio";
}

// What the link's playback no longer has or never offered. hls.js, with no other rendition to turn to, would ask for it
// again all the same.
const gone: ReadonlySet<number | undefined> = new Set([404, 410]);

// The server answers a segment still being made unavailable (503) with Retry-After: a wait that will pass. A 503 with
// no Retry-After may come from anything on the way, so it says nothing about the server.
function saysNotReady(details: string, code: number | undefined, response: unknown): boolean {
  if (details !== Hls.ErrorDetails.FRAG_LOAD_ERROR || code !== 503) return false;
  return response instanceof Response && response.headers.has("Retry-After");
}

// A subtitle sent outside the stream at its own link: waited for while it is chosen, until its cues are in, or left
// off if they never come.
interface ExternalChoice {
  readonly id: string;
  readonly label: string;
  readonly language?: string;
  readonly text: TextSubtitle;
  ready: boolean;
  shown: boolean;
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

// The answer a retired stream gives, and how many moves in a row may bring none of the film before it is given up.
const streamMoved = 409;
const mostMoves = 3;

// A converted stream through hls.js: every request goes through the media client. No worker, so the policy needs no worker-src.
// streamStart is how far into the film the stream's position 0 is; startAt is in seconds into the film.
export function startStream(
  video: HTMLVideoElement,
  scope: MediaScope,
  startAt: number,
  listener: EngineListener,
  streamStart: number,
  subtitles: readonly SubtitleLink[] = [],
  sound?: SeparateSound,
): Engine {
  let refused = false;
  let destroyed = false;
  // The link has said that a part of the film is gone or was never offered, so nothing more is asked of it.
  let ranOut = false;
  // The server's last answer for a picture or sound segment said it is still being made.
  let notReady = false;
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
  const cues = new SubtitleCues(video);
  const pending: Partial<Record<TrackKind, Pending>> = {};
  let notLoaded: Tracks["notLoaded"];
  // A link that has expired or a WebVTT that fails: the film plays on with subtitles off, and the menu says so.
  const leaveExternalOff = (choice: ExternalChoice, unavailable: boolean) => {
    const wasShown = choice.shown;
    choice.shown = false;
    // A subtitle the viewer has since left says nothing about itself.
    if (!wasShown) return;
    // The one before may still show in its place.
    cues.show(undefined);
    notLoaded = { kind: "subtitles", choice: choice.label, unavailable };
    report();
  };
  // The cues may come long after the film started, or after a seek: each is placed on the film's own clock.
  const addExternal = (choice: ExternalChoice, subtitle: SubtitleLink, text: string) => {
    // The offset is fixed at Play from the file and stream starts, never from where the viewer seeks.
    const offset = subtitle.offset ?? 0;
    const vttCues = parseCues(text).flatMap((cue) => {
      const endTime = cue.endTime + offset;
      if (endTime <= 0) return [];
      return [new VTTCue(Math.max(0, cue.startTime + offset), endTime, cue.body)];
    });
    choice.ready = true;
    cues.empty(choice.id);
    cues.add(choice.id, choice.label, subtitle.language, vttCues);
    if (choice.shown) cues.show(choice.id);
    report();
  };
  // One that reads the same as an earlier one takes its id, and so its track on the video, emptied first.
  const openExternal = (subtitle: SubtitleLink) => {
    const label = subtitle.label ?? languageName(subtitle.language || undefined);
    const choice: ExternalChoice = {
      id: `external-${subtitle.language}-${label}`,
      label,
      language: subtitle.language || undefined,
      text: openTextSubtitle(scope, subtitle, {
        text: (text) => addExternal(choice, subtitle, text),
        failed: (unavailable) => leaveExternalOff(choice, unavailable),
        late: () => report(),
      }),
      ready: false,
      shown: true,
    };
    return choice;
  };
  let externals = subtitles.map(openExternal);
  const shownExternal = () => externals.find((choice) => choice.shown);
  // Only the chosen one shows, and the wait for any other ends.
  const showOnly = (chosen?: ExternalChoice) => externals.forEach((choice) => {
    choice.shown = choice === chosen;
    if (!choice.shown) choice.text.drop();
  });

  // What plays: a choice still on its way shows the track before it.
  const playing = (kind: TrackKind) => {
    const index = pending[kind]?.before ?? (kind === "audio" ? hls.audioTrack : hls.subtitleTrack);
    return index >= 0 ? String(index) : undefined;
  };

  const report = () => {
    // None in a stream that carries its sound with its picture, which lists no sounds.
    sound?.playing(hls.audioTracks[hls.audioTrack]?.attrs["STABLE-RENDITION-ID"]);
    const external = shownExternal();
    const late = external?.text.late();
    listener.tracks({
      audio: asTracks(hls.audioTracks),
      audioId: playing("audio"),
      subtitles: [
        ...asSubtitleTracks(hls.subtitleTracks),
        ...externals.map((choice) => ({ id: choice.id, label: choice.label, outside: true, language: choice.language })),
      ],
      // Checked from the moment it is chosen, its row saying it is loading where that takes long.
      subtitleId: external?.id ?? playing("subtitles"),
      readySubtitleId: external?.ready ? external.id : undefined,
      pendingSubtitleId: pending.subtitles === undefined ? undefined : String(pending.subtitles.id),
      late: external && late && { id: external.id, slow: late === "slow" },
      notLoaded,
    });
  };

  const showStreamCue = (index: number) => cues.show(index >= 0 ? String(index) : undefined);

  // What the viewer has picked, for a player that takes over; before any pick it takes the stream's default itself.
  let pickedSubtitle: number | undefined;
  const apply = (kind: TrackKind, index: number) => {
    if (kind === "audio") {
      hls.audioTrack = index;
      return;
    }
    pickedSubtitle = index;
    hls.subtitleTrack = index;
    showStreamCue(index);
  };

  const choose = (kind: TrackKind, index: number) => {
    notLoaded = undefined;
    if (kind === "subtitles") showOnly();
    const before = pending[kind]?.before ?? (kind === "audio" ? hls.audioTrack : hls.subtitleTrack);
    delete pending[kind];
    // Off, the track already playing, or subtitles already loaded once need nothing to arrive.
    const ready = index < 0 || index === before || (kind === "subtitles" && cues.has(String(index)));
    if (!ready) pending[kind] = { id: index, before };
    apply(kind, index);
    // Until the new subtitle's own cues are in, the one before keeps showing.
    if (kind === "subtitles" && !ready) showStreamCue(before);
    report();
  };

  // A subtitle outside the stream: shown of itself once its cues are in, and off hides the stream's own with it.
  const chooseExternal = (choice: ExternalChoice) => {
    notLoaded = undefined;
    delete pending.subtitles;
    showOnly(choice);
    hls.subtitleTrack = -1;
    cues.show(choice.ready ? choice.id : undefined);
    if (!choice.ready) choice.text.ask();
    report();
  };

  // Another subtitle from outside the stream, or none, in place of the one before, which shows until the new one's cues
  // are in.
  const carryOn = (moved: MovedSubtitle) => {
    const before = shownExternal();
    // Play's own subtitle kept the stream's default off, and it stays off without one.
    if (externals.length > 0) pickedSubtitle ??= -1;
    notLoaded = undefined;
    showOnly();
    externals = moved.subtitles.map(openExternal);
    if (externals.length > 0) {
      delete pending.subtitles;
      hls.subtitleTrack = -1;
      externals.forEach((choice) => choice.text.ask());
    } else if (before) {
      cues.show(undefined);
    }
    report();
  };

  const arrived = (kind: TrackKind, index: number) => {
    if (pending[kind]?.id !== index) return;
    delete pending[kind];
    if (kind === "subtitles" && !shownExternal()) showStreamCue(index);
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
    video.removeEventListener("waiting", failIfDry);
    video.removeEventListener("seeking", failIfDry);
    showOnly();
    holdFilmPlace(video);
    hls.destroy();
  };

  // Told once; only the code is read, as an error's message can carry the link.
  const fail = (code?: number) => {
    if (destroyed) return;
    stop();
    listener.failed(code);
  };

  // The film fails once nothing is left to play where the viewer is, not before: the app may have ended this playback
  // itself, to make room for the Play that takes over from it.
  const failIfDry = () => {
    if (!leftToPlay(video)) fail();
  };
  const runOut = () => {
    ranOut = true;
    hls.stopLoad();
    video.addEventListener("waiting", failIfDry);
    video.addEventListener("seeking", failIfDry);
    failIfDry();
  };

  // One hls.js player, at this place in the stream.
  const connect = (position: number): Hls => {
    const next = new Hls({
      debug: false,
      enableWorker: false,
      startPosition: position,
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
    // A refusal is final: nothing outside the link is asked for again. Only a codec the browser can't decode carries
    // the decode code; every other failure carries none.
    // A choice's own failure is the choice's alone, even where hls.js calls it fatal and stops loading (it does so for
    // a refused subtitle segment): the choice is refused, and loading starts again for the film. A subtitle failing
    // after it played goes off. Only a sound that was playing is needed to play on.
    next.on(Hls.Events.ERROR, (_event, data) => {
      if (refused) return fail();
      // What hls.js says after that would only have it ask again.
      if (ranOut) return;
      // On a media link this answer means only that the stream moved.
      if (data.response?.code === streamMoved) return move();
      if (filmSegment(data.frag?.type)) notReady = saysNotReady(data.details, data.response?.code, data.networkDetails);
      const kind = errorKind(data.details, data.frag?.type);
      const retrying = !data.fatal && data.errorAction?.action === retryRequest;
      const choiceAlone = kind !== undefined && (pending[kind] !== undefined || (kind === "subtitles" && data.fatal));
      if (choiceAlone && !retrying) {
        refuse(kind);
        if (data.fatal) hls.startLoad();
        return;
      }
      if (kind !== "subtitles" && gone.has(data.response?.code)) return runOut();
      if (!data.fatal) return;
      if (!cannotDecode.has(data.details)) return fail();
      fail(video.error?.code ?? decodeError);
    });
    next.on(Hls.Events.CUES_PARSED, (_event, data) => {
      if (data.type !== "subtitles" || !data.subtitleTrack) return;
      const index = hls.subtitleTracks.indexOf(data.subtitleTrack);
      cues.add(String(index >= 0 ? index : hls.subtitleTrack), data.subtitleTrack.name, data.subtitleTrack.lang ?? "", data.cues);
    });
    next.on(Hls.Events.FRAG_LOADED, (_event, data) => {
      if (filmSegment(data.frag.type)) notReady = false;
    });
    // A choice counts once its own data is in: a sound's segment in the buffer, or a subtitle segment read.
    next.on(Hls.Events.FRAG_BUFFERED, (_event, data) => {
      if (filmSegment(data.frag.type)) moves = 0;
      if (data.frag.type === "audio") arrived("audio", data.frag.level);
    });
    next.on(Hls.Events.SUBTITLE_FRAG_PROCESSED, (_event, data) => {
      if (data.success) arrived("subtitles", data.frag.level);
      else if (pending.subtitles?.id === data.frag.level) refuse("subtitles");
    });
    next.on(Hls.Events.MANIFEST_PARSED, () => {
      // Play chose a subtitle outside the stream: the stream's own default stays off, whether or not that one arrives.
      if (externals.length > 0) hls.subtitleTrack = -1;
      else if (pickedSubtitle !== undefined) hls.subtitleTrack = pickedSubtitle;
      report();
    });
    // The sound the server selected is chosen before any sound is asked for: hls.js would take the stream's default.
    next.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
      const selected = renditionIndex(next.audioTracks, sound?.renditions ?? []);
      if (selected >= 0) next.audioTrack = selected;
    });
    // The stream's subtitles are listed only after the manifest, and with none turned on no switch follows to tell of them.
    next.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, report);
    next.on(Hls.Events.AUDIO_TRACK_SWITCHED, report);
    next.on(Hls.Events.SUBTITLE_TRACK_SWITCH, report);
    return next;
  };

  let hls = connect(startAt > 0 ? Math.max(0, startAt - streamStart) : -1);
  // The server can retire a stream and carry on in another one that the same link names. A new player takes over the
  // element with what it has buffered, where loading the link again on this one would empty it.
  let moves = 0;
  // Until a player has started, the element's 0 is not a place: it is still going to the one it was given.
  const place = () => (video.currentTime > 0 || hls.hasEnoughToStart ? video.currentTime : hls.config.startPosition);
  const move = () => {
    moves += 1;
    // A stream that keeps moving before any of it arrives is going nowhere.
    if (moves > mostMoves) return fail();
    // Until the new stream names its sounds, none is known to play.
    sound?.playing(undefined);
    const position = place();
    const media = hls.transferMedia();
    hls.destroy();
    hls = connect(position);
    hls.loadSource(scope.link);
    hls.attachMedia(media ?? video);
  };

  // Until a player that took over has buffered a segment, it still means to start where the film was at the move, and
  // would pull a seek back into what is buffered forward again, so it is told the new place.
  const onSeeking = () => {
    if (moves === 0 || ranOut) return;
    hls.config.startPosition = video.currentTime;
    hls.startLoad(video.currentTime);
  };

  // A move from sound apart to one stream makes hls.js empty the element, which pauses it with no pause event, so
  // what the events last said still holds.
  let wasPlaying = !video.paused;
  const onPlay = () => { wasPlaying = true; };
  const onPause = () => { wasPlaying = false; };
  const onEmptied = () => {
    if (wasPlaying && moves > 0 && !destroyed) video.play().catch(() => undefined);
  };

  // hls.js only notes the element's own error, so it is taken here. A playback's first decode error is tried once more
  // from where the film is, as hls.js's own recovery sample does; any later one fails with its code, so the version
  // is named for this browser.
  let recovered = false;
  const onError = () => {
    const code = video.error?.code;
    // Recovering would start loading again.
    if (destroyed || ranOut || code !== decodeError || recovered) return fail(code);
    recovered = true;
    // Recovering empties the element, so a move found before it is back needs the place from before.
    hls.config.startPosition = place();
    hls.recoverMediaError();
  };
  // The film's clock is known once the first picture is in, after hls.js has moved to where it starts.
  const onData = () => noteStreamStart(video, streamStart);
  video.addEventListener("error", onError);
  video.addEventListener("seeking", onSeeking);
  video.addEventListener("play", onPlay);
  video.addEventListener("pause", onPause);
  video.addEventListener("emptied", onEmptied);
  video.addEventListener("loadeddata", onData, { once: true });
  hls.attachMedia(video);
  hls.loadSource(scope.link);
  externals.forEach((choice) => choice.text.ask());

  return {
    chooseAudio: (id) => choose("audio", Number(id)),
    chooseSubtitles: (id) => {
      const choice = externals.find((candidate) => candidate.id === id);
      if (choice) return chooseExternal(choice);
      choose("subtitles", id === undefined ? -1 : Number(id));
    },
    carryOn,
    // A picture or sound segment still coming: hls.js's own timeouts and retries end in a fatal error if it never does.
    fetching: () => {
      if (destroyed) return false;
      const { main, audio } = hls.inFlightFragments;
      return fetchingStates.has(main.state) || (audio !== undefined && fetchingStates.has(audio.state));
    },
    notReady: () => notReady,
    destroy: () => {
      video.removeEventListener("error", onError);
      video.removeEventListener("seeking", onSeeking);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("emptied", onEmptied);
      video.removeEventListener("loadeddata", onData);
      stop();
      forgetFilmStart(video);
      cues.clear();
    },
  };
}
