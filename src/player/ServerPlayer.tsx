import { useEffect, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import { useBackToTitle } from "../components/goBack.ts";
import { usePatience } from "../components/usePatience.ts";
import { TitleColor } from "../components/useTitleColor.ts";
import { posterArt, wideArt } from "../data/posters.ts";
import { choosablePick } from "../data/subtitleRule.ts";
import type { EpisodeDetails, FilmDetails } from "../contract/answers.ts";
import { episodeNumbers, episodeTitle } from "../data/episodeWords.ts";
import { everySubtitle, readyVersions, seasonSlug } from "../data/titleDetails.ts";
import { useTitle } from "../data/titles.ts";
import { untrusted } from "../data/untrusted.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";
import { audioChoice, playingTrack, refusedSoundOf } from "./audioChoices.ts";
import { versionPlaying } from "./howItPlays.ts";
import { tracksByVersion, unmetNotes } from "./languageHints.ts";
import { CantPlay } from "./CantPlay.tsx";
import { Loader } from "./Loader.tsx";
import type { Picks } from "./picks.ts";
import { Player } from "./Player.tsx";
import { subtitleChoice } from "./subtitleChoices.ts";
import { keepVersionChoice, triedVersions, untriedVersion } from "./tooSlow.ts";
import { useNextUp, useShowArt } from "./useNextUp.ts";
import { usePlayback } from "./usePlayback.ts";

type Playable = (FilmDetails & { kind: "film" }) | (EpisodeDetails & { kind: "episode" });

// "Season 2, episode 4: Night Shift"; a special or an unnumbered episode by its own name.
function episodeLine(episode: EpisodeDetails): string {
  const numbers = episodeNumbers(episode);
  const name = untrusted(episode.name);
  if (episode.seasonSpecials || numbers === undefined) return episodeTitle(episode);
  if (!name) return words["format.seasonEpisode"]({ season: episode.seasonNumber, episode: numbers });
  return words["format.episodeLong"]({ season: episode.seasonNumber, episode: numbers, title: name });
}

// What a failure names: an episode by its own name, under its show and its place there; a film by its name.
function cantPlayNames(details: Playable): { title?: string; context?: string } {
  if (details.kind === "film") return { title: untrusted(details.name) };
  const show = untrusted(details.showName);
  const numbers = episodeNumbers(details);
  const place = details.seasonSpecials || numbers === undefined
    ? undefined
    : words["format.seasonEpisode"]({ season: details.seasonNumber, episode: numbers });
  const context = show && place ? words["format.factPair"]({ first: show, rest: place }) : show ?? place;
  return { title: episodeTitle(details), context };
}

// An episode goes back to its own season of the show. The player's arrow says Back; its name and the return
// link after a failure say where it goes.
function backFrom(details: Playable): { to: string; word: string; name?: string } {
  if (details.kind === "episode") {
    const season = seasonSlug({ number: details.seasonNumber, specials: details.seasonSpecials });
    const show = untrusted(details.showName);
    return {
      to: `/title/${details.showId}/season/${season}`,
      word: words["action.backToShow"](),
      name: show ? words["action.backToTitle"]({ title: show }) : words["action.backToShow"](),
    };
  }
  const name = untrusted(details.name);
  const word = name ? words["action.backToTitle"]({ title: name }) : words["action.backToDetails"]();
  return { to: `/title/${details.id}`, word };
}

// Choose another version, for a film the server can't convert fast enough, where a ready version is left that this play
// hasn't tried. Only a film's page chooses the version that plays, so an episode has none to offer.
function useChooseVersion(details: Playable, versionId: string | undefined, named: string | undefined, before: readonly string[], back: string): (() => void) | undefined {
  const backToTitle = useBackToTitle(back);
  if (details.kind !== "film") return undefined;
  const ready = readyVersions(details.versions);
  const tried = triedVersions(ready, versionId, named, before);
  if (untriedVersion(ready, tried) === undefined) return undefined;
  return () => {
    keepVersionChoice(details.id, tried);
    backToTitle();
  };
}

// Once the film plays, its address stops asking for the start, so a reload resumes where the viewer is.
function useForgetStartOver(playing: boolean) {
  const [search, setSearch] = useSearchParams();
  const { state } = useLocation();
  useEffect(() => {
    if (!playing || !search.has("start")) return;
    const kept = new URLSearchParams(search);
    kept.delete("start");
    setSearch(kept, { replace: true, state });
  }, [playing, search, setSearch, state]);
}

// While Play is asked, and again after Try again, the start shows only the O on black, never a blank page; screen
// readers hear "Loading" and nothing more.
function Starting() {
  return (
    <div className="player" data-opening="waiting">
      <span className="visually-hidden" role="status">{words["player.loading"]()}</span>
      <Loader step="waiting" />
    </div>
  );
}

function Playback({ details, versionId, resumeAt, fromStart, picks }: { details: Playable; versionId?: string; resumeAt?: number; fromStart: boolean; picks: Picks }) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const subtitles = details.versions.flatMap((version) =>
    everySubtitle(version).map((named) => ({ trackId: named.track.id, language: named.track.language ?? "", label: named.name })),
  );
  const ready = readyVersions(details.versions);
  // A show keeps one choice for all its episodes.
  const picksTitleId = details.kind === "episode" ? details.showId : details.id;
  const playback = usePlayback({ titleId: details.id, versionId, resumeAt, fromStart, audioTrackId: picks.audioTrackId, subtitleTrackId: choosablePick(details.versions, picks.subtitleTrackId), subtitlesOff: picks.subtitlesOff, subtitles, audioOf: tracksByVersion(ready, "audio"), subtitlesOf: tracksByVersion(ready, "subtitle"), picksTitleId, versions: ready, versionPicked: picks.versionPicked, shownVersionId: picks.shownVersionId }, video);
  const { state } = playback;
  useForgetStartOver(state.status === "playing");
  // Timed here, not in the menu, so closing and opening the menu doesn't start the wait again.
  const pickedSound = state.status === "playing" ? state.audio.pendingId : undefined;
  const waitingId = usePatience(pickedSound ?? false) ? pickedSound : undefined;
  // The sound whose failure the viewer has been told of, kept here so Play from a stop doesn't tell it again.
  const [soundTold, setSoundTold] = useState<string>();
  // Subtitles said not to have loaded, kept here for the same reason.
  const [toldLost] = useState(() => new Set<object>());
  const back = backFrom(details);
  const kind = details.kind;
  const next = useNextUp(details.kind === "episode" ? details.showId : undefined, details.id);
  const showArt = useShowArt(details.kind === "episode" ? details.showId : undefined);
  const chooseVersion = useChooseVersion(details, versionId, state.status === "refused" ? state.versionId : undefined, [...(picks.tried ?? []), ...(state.status === "refused" ? (state.tried ?? []) : [])], back.to);

  if (state.status === "starting") return <Starting />;
  if (state.status === "refused") {
    return (
      <div className="player">
        <CantPlay kind={kind} {...cantPlayNames(details)} back={back} refusal={state} onRetry={playback.retry} onPlayWithoutLimit={playback.playWithoutLimit} onChooseVersion={chooseVersion} />
      </div>
    );
  }
  if (state.status === "failed") {
    return (
      <div className="player">
        <CantPlay kind={kind} {...cantPlayNames(details)} back={back} stop={state.stop} onRetry={playback.retry} />
      </div>
    );
  }
  if (state.status === "unknown-answer") {
    return (
      <div className="player">
        <CantPlay kind={kind} {...cantPlayNames(details)} back={back} unknownAnswer />
      </div>
    );
  }
  const title = details.kind === "episode" ? untrusted(details.showName) ?? "" : untrusted(details.name) ?? "";
  // The bar's scrim takes the title's ground: a film's own picture, an episode's show's picture, and only where
  // there is no picture the same color the name gives. Keyed by the picture, so a show's picture arriving after
  // the episode opened replaces the name's color instead of being locked out by it.
  const art = details.kind === "film"
    ? { poster: posterArt(details.poster)?.poster, wide: wideArt(details.widePicture) }
    : showArt;
  const playing = details.versions.find((version) => version.id === state.audio.versionId);
  const tracks = playing?.tracks ?? [];
  const audio = { ...audioChoice(tracks, state.audio, playback.chooseAudio), refusals: state.audio.refusals, waitingId };
  if (soundTold !== undefined && state.audio.refusedId === undefined) setSoundTold(undefined);
  const mayTell = audio !== undefined && state.audio.refusedId !== soundTold;
  const refusedSound = mayTell ? refusedSoundOf(details.versions.map((version) => version.tracks ?? []), tracks, state.audio) : undefined;
  // The track the answer says plays, whether or not the viewer may pick one.
  const soundId = playingTrack(state.audio.tracks);
  const playingSound = tracks.find((track) => track.id === soundId);
  const asked = details.versions.find((version) => version.id === state.source.chosen?.asked);
  const version = versionPlaying(state.source.chosen, asked?.picture, playing?.picture);
  // A refused pick the server may take later says so in the menu's foot; one it can't deliver says so on its row.
  const refusedForNow = state.subtitles.refusedId !== undefined && state.subtitles.refusedId !== state.subtitles.undeliverable?.id;
  const subtitleColumn = subtitleChoice(playing, { ...state.subtitles, keptId: state.kept.subtitles }, playback.chooseSubtitles, playback.clearSubtitlePick);
  const unmet = unmetNotes(state.hinted, playing?.tracks ?? [], kind);
  return (
    <>
      <TitleColor key={art?.poster ?? art?.wide ?? title} title={{ name: title, art }} loadPicture />
      <Player
        id={details.id}
        title={title}
        episode={details.kind === "episode" ? episodeLine(details) : undefined}
        artwork={art?.poster ?? art?.wide}
        kind={kind}
        back={back}
        source={state.source}
        how={state.audio.how}
        audio={audio}
        playingSound={playingSound}
        versionTracks={tracks}
        version={version}
        limit={state.limit}
        startingAgain={state.startingAgain}
        onLimit={playback.limitChanged}
        subtitles={subtitleColumn}
        kept={{ title, sound: soundId !== undefined && state.kept.audio === soundId, subtitleId: state.kept.subtitles }}
        unmet={unmet}
        subtitlesOff={picks.subtitlesOff}
        pickedSubtitle={picks.subtitleTrackId}
        refusedSubtitle={refusedForNow}
        endsSoon={state.endsSoon}
        forecasts={state.forecasts}
        refusedSound={refusedSound}
        onSoundTold={setSoundTold}
        toldLost={toldLost}
        next={next && { ...next, to: `/watch/${next.id}` }}
        onVideo={setVideo}
        onHeld={playback.filmHeld}
        takeError={playback.takeError}
        onRetry={playback.retry}
      />
    </>
  );
}

// A film or an episode from the signed-in server. Anything else has nothing to play by itself.
export function ServerPlayer({ titleId, versionId, resumeAt, fromStart, picks }: { titleId: string; versionId?: string; resumeAt?: number; fromStart: boolean; picks: Picks }) {
  const viewer = useViewer();
  const [attempt, setAttempt] = useState(0);
  const title = useTitle(titleId, viewer.historyOf, attempt);

  if (title.status === "loading") return <Starting />;
  if (title.status === "ok" && (title.details.kind === "film" || title.details.kind === "episode")) {
    return <Playback key={`${title.details.id} ${versionId ?? ""}`} details={title.details} versionId={versionId} resumeAt={resumeAt} fromStart={fromStart} picks={picks} />;
  }
  const back = { to: `/title/${titleId}`, word: words["action.backToDetails"]() };
  if (title.status === "ok") {
    return (
      <div className="player">
        <CantPlay kind={title.details.kind} back={back} />
      </div>
    );
  }
  const refusal = title.status === "refused" ? title : { reason: "failed", action: "retry" };
  return (
    <div className="player">
      <CantPlay kind="other" back={back} refusal={refusal} onRetry={() => setAttempt((count) => count + 1)} />
    </div>
  );
}
