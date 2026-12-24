import { useState, type FocusEvent, type KeyboardEvent } from "react";
import { Link, type To } from "react-router";
import type { Episode as ServerEpisode } from "../contract/models.ts";
import type { DisplayTitle, EpisodeAt } from "../data/display.ts";
import { dotted, durationWord } from "../data/display.ts";
import { episodeNumbers, episodeTitle, spansNumbers } from "../data/episodeWords.ts";
import { episodeWatchAddress } from "../data/titleDetails.ts";
import { untrusted } from "../data/untrusted.ts";
import { goSideways } from "../player/sideways.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";

// "Episode 1", or "Episodes 4 and 5" for one file of both; none for an episode with no number.
function numberLabel(episode: ServerEpisode): string | undefined {
  const numbers = episodeNumbers(episode);
  if (numbers === undefined) return undefined;
  return spansNumbers(episode) ? words["episode.untitledNumbers"]({ numbers }) : words["format.episodeUntitled"]({ episode: numbers });
}

// An episode with a number and a name of its own: shown "1 · The Crossing", heard "Episode 1, The Crossing". Any other
// is its title alone, "Episode 1" or "Pilot", so nothing is said twice.
function captions(episode: ServerEpisode): { shown: string; heard: string } {
  const numbers = episodeNumbers(episode);
  const label = numberLabel(episode);
  const name = episodeTitle(episode);
  if (numbers === undefined || label === undefined || !untrusted(episode.name)) return { shown: name, heard: name };
  return { shown: words["format.factPair"]({ first: numbers, rest: name }), heard: `${label}, ${name}` };
}

// Not ready, else its running time once known.
function lengthWords(ready: boolean, minutes: number | undefined): string {
  if (!ready) return words["episode.notReady"]();
  if (minutes === undefined) return "";
  return durationWord(minutes);
}

// A sample plays its own episode; a server's plays by its id.
function playAddress(episode: ServerEpisode, sample: EpisodeProps["sample"]): To {
  if (!sample) return episodeWatchAddress(episode);
  const { title, at } = sample;
  const search = new URLSearchParams({ season: String(at.season.number ?? "specials"), episode: String(at.episode.number) });
  return { pathname: `/watch/${title.id}`, search: `?${search}` };
}

interface EpisodeProps {
  episode: ServerEpisode;
  // From the episode's own details, once asked for.
  minutes: number | undefined;
  // Its details are still on their way, so the place its running time will take stays.
  timePending: boolean;
  // A sample build's own episode: that it plays, and whether it is new.
  sample?: { title: DisplayTitle; at: EpisodeAt };
  // Its 16:9 still's address and its description, from its own details or the sample's.
  still?: string;
  about?: string;
  focusKey: string;
  // The list's one Tab stop.
  active: boolean;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onFocus: (event: FocusEvent<HTMLElement>) => void;
}

// What an episode shows and says: whether it plays, its caption, its running time (and New), and the whole sentence a
// screen reader hears.
function episodeWords({ episode, minutes, sample }: EpisodeProps) {
  const plays = episode.ready || Boolean(sample);
  const { shown, heard } = captions(episode);
  // A sample episode can be marked new in its own data; a server's says nothing of it yet.
  const fresh = sample?.at.episode.isNew ? words["state.new"]() : undefined;
  const length = lengthWords(plays, minutes);
  return { plays, shown, meta: dotted([length, fresh]), heard: [heard, length, fresh].filter(Boolean).join(", ") };
}

// The still, or, with none or one that doesn't load, a quiet tinted tile naming the episode's number.
function EpisodeStill({ episode, still }: { episode: ServerEpisode; still: string | undefined }) {
  const [failed, setFailed] = useState<string>();
  if (still !== undefined && still !== failed) {
    return (
      <span className="episode-card__still" aria-hidden="true">
        <img src={still} alt="" width={1280} height={720} loading="lazy" decoding="async" onError={() => setFailed(still)} />
      </span>
    );
  }
  return (
    <span className="episode-card__still episode-card__still--none" aria-hidden="true">
      <span className="episode-card__number">{numberLabel(episode)}</span>
    </span>
  );
}

// One of a season's episodes as a card: the still, its number and name, its running time and its description.
export function EpisodeCard(props: EpisodeProps) {
  const { episode, timePending, sample, focusKey, active, onKeyDown, onFocus, still, about } = props;
  const { plays, shown, meta, heard } = episodeWords(props);
  return (
    <li className="episode-card">
      <div className="episode-card__picture">
        <EpisodeStill episode={episode} still={still} />
      </div>
      <h3 className="episode-card__name">
        {plays ? (
          <Link className="episode-card__play" to={playAddress(episode, sample)} onClick={goSideways} data-focus-key={focusKey} tabIndex={active ? 0 : -1} onKeyDown={onKeyDown} onFocus={onFocus}>
            <span className="visually-hidden">{heard}</span>
            <span aria-hidden="true">{shown}</span>
          </Link>
        ) : (
          <>
            <span className="visually-hidden">{heard}</span>
            <span aria-hidden="true">{shown}</span>
          </>
        )}
      </h3>
      {(meta || timePending) && <p className="episode-card__meta" aria-hidden="true">{meta || " "}</p>}
      {about && <p className="episode-card__about">{about}</p>}
    </li>
  );
}

// One of a season's episodes without a still: a row of words that plays it, a play disc, its title and running time.
// One not ready keeps the disc's place empty and is no link.
export function EpisodeRow(props: EpisodeProps) {
  const { episode, sample, focusKey, active, onKeyDown, onFocus } = props;
  const { plays, shown, meta, heard } = episodeWords(props);
  const inside = (
    <>
      <span className="episode-row__disc" aria-hidden="true">{plays && <Icon name="play" />}</span>
      <span className="visually-hidden">{heard}</span>
      <span className="episode-row__name" aria-hidden="true">{shown}</span>
      <span className="episode-row__time" aria-hidden="true">{meta}</span>
    </>
  );
  return (
    <li className="episode-row">
      {plays ? (
        <Link className="episode-row__play" to={playAddress(episode, sample)} onClick={goSideways} data-focus-key={focusKey} tabIndex={active ? 0 : -1} onKeyDown={onKeyDown} onFocus={onFocus}>
          {inside}
        </Link>
      ) : (
        <div className="episode-row__play episode-row__play--waiting">{inside}</div>
      )}
    </li>
  );
}
