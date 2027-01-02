import { useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link, type To } from "react-router";
import type { Episode as ServerEpisode } from "../contract/models.ts";
import type { DisplayTitle, EpisodeAt } from "../data/display.ts";
import { dotted, durationWord } from "../data/display.ts";
import { episodeTitle } from "../data/episodeWords.ts";
import { episodeCaptions, episodeNumberLabel, episodeWatchAddress } from "../data/titleDetails.ts";
import { goSideways } from "../player/sideways.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { watchedRow } from "./menuItems.ts";
import { PictureMark } from "./PictureMark.tsx";
import { TitleMenu } from "./TitleMenu.tsx";
import { useSizedPicture } from "./useSizedPicture.ts";
import "./episodeCard.css";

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
  minutes: number | undefined;
  // A sample build's own episode: that it plays, and whether it is new.
  sample?: { title: DisplayTitle; at: EpisodeAt };
  // Its 16:9 still's address and its description, from the season's list or the sample's.
  still?: string;
  about?: string;
  // 4K, HDR or Dolby Vision, once the server has said.
  mark?: string | undefined;
  focusKey: string;
  // The list's one Tab stop.
  active: boolean;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
  onFocus: (event: FocusEvent<HTMLElement>) => void;
}

// What an episode shows and says: whether it plays, its caption, its running time (and New), and the whole sentence a
// screen reader hears.
function episodeWords({ episode, minutes, sample, mark }: EpisodeProps) {
  const plays = episode.ready || Boolean(sample);
  const { shown, heard } = episodeCaptions(episode);
  const watched = episode.watched === true;
  // A sample episode can be marked new in its own data; a server's says nothing of it yet.
  const fresh = sample?.at.episode.isNew ? words["state.new"]() : undefined;
  // "Watched" stands where the running time would, so the check on the picture is not the only sign.
  const length = watched && plays ? words["title.watched"]() : lengthWords(plays, minutes);
  return { plays, watched, shown, meta: dotted([length, fresh]), heard: [heard, length, fresh, mark].filter(Boolean).join(", ") };
}

// The way to the page of an episode that plays. Back from there returns focus to the episode, not to this link.
function DetailsLink({ episode, focusKey, active, onKeyDown, onFocus }: EpisodeProps) {
  return (
    <Link className="episode__details" to={`/title/${episode.id}`} aria-label={words["action.detailsOf"]({ title: episodeTitle(episode) })} data-opener-key={focusKey} tabIndex={active ? 0 : -1} onKeyDown={onKeyDown} onFocus={onFocus}>
      {words["action.details"]()}
      <Icon name="caret-right" />
    </Link>
  );
}

// A server's ready episode has its own menu, which leads to its page and marks it, opened by its dots, a right click,
// Shift+F10 or a hold. The dots sit beside the link, never in it, so pressing them plays nothing.
function EpisodeMenu({ children, ...props }: EpisodeProps & { children: ReactNode }) {
  const { episode, sample, focusKey, active, onKeyDown, onFocus } = props;
  if (sample || !episode.ready) return children;
  const name = episodeTitle(episode);
  const title = { id: episode.id, name, kind: "show" as const, year: 0, minutes: 0, seed: 0 };
  return (
    <TitleMenu target={{ title, rows: [{ action: "details", label: words["action.details"](), to: `/title/${episode.id}` }, watchedRow(episode.id, episode.watched === true)] }}>
      {children}
      <button className="episode__more" type="button" data-menu-open="" data-opener-key={focusKey} aria-label={words["action.moreFor"]({ title: name })} tabIndex={active ? 0 : -1} onKeyDown={onKeyDown} onFocus={onFocus}>
        <Icon name="more" />
      </button>
    </TitleMenu>
  );
}

// The still, or, with none or one that doesn't load, a quiet tinted tile naming the episode's number.
function EpisodeStill({ episode, still }: { episode: ServerEpisode; still: string | undefined }) {
  const [failed, setFailed] = useState<string>();
  const image = useRef<HTMLImageElement>(null);
  const shown = still === failed ? undefined : still;
  const { fallBack } = useSizedPicture(shown, shown, image);
  if (shown !== undefined) {
    return (
      <span className="episode-card__still" aria-hidden="true">
        <img
          ref={image}
          alt=""
          width={1280}
          height={720}
          loading="lazy"
          decoding="async"
          onError={() => {
            if (!fallBack()) setFailed(shown);
          }}
        />
      </span>
    );
  }
  return (
    <span className="episode-card__still episode-card__still--none" aria-hidden="true">
      <span className="episode-card__number">{episodeNumberLabel(episode)}</span>
    </span>
  );
}

// One of a season's episodes as a card: the still, its number and name, its running time and its description.
export function EpisodeCard(props: EpisodeProps) {
  const { episode, sample, focusKey, active, onKeyDown, onFocus, still, about, mark } = props;
  const { plays, watched, shown, meta, heard } = episodeWords(props);
  return (
    <li className="episode-card">
      <EpisodeMenu {...props}>
        <div className="episode-card__picture">
          <EpisodeStill episode={episode} still={still} />
          {watched && <span className="episode-card__watched" aria-hidden="true"><Icon name="check-fill" /></span>}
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
        <div className="episode-card__line">
          {(meta || mark) && (
            <p className="episode-card__meta" aria-hidden="true">
              {meta}
              <PictureMark mark={mark} dot={Boolean(meta)} />
            </p>
          )}
          {plays && <DetailsLink {...props} />}
        </div>
        {about && <p className="episode-card__about">{about}</p>}
      </EpisodeMenu>
    </li>
  );
}

// One of a season's episodes without a still: a row of words that plays it, a play disc, its title and running time.
// One not ready keeps the disc's place empty and is no link.
export function EpisodeRow(props: EpisodeProps) {
  const { episode, sample, focusKey, active, onKeyDown, onFocus, mark } = props;
  const { plays, shown, meta, heard } = episodeWords(props);
  const inside = (
    <>
      <span className="episode-row__disc" aria-hidden="true">{plays && <Icon name="play" />}</span>
      <span className="visually-hidden">{heard}</span>
      <span className="episode-row__name" aria-hidden="true">{shown}</span>
      <span className="episode-row__time" aria-hidden="true">
        {meta}
        <PictureMark mark={mark} dot={Boolean(meta)} />
      </span>
    </>
  );
  return (
    <li className="episode-row">
      <EpisodeMenu {...props}>
        {plays ? (
          <Link className="episode-row__play" to={playAddress(episode, sample)} onClick={goSideways} data-focus-key={focusKey} tabIndex={active ? 0 : -1} onKeyDown={onKeyDown} onFocus={onFocus}>
            {inside}
          </Link>
        ) : (
          <div className="episode-row__play episode-row__play--waiting">{inside}</div>
        )}
        {plays && <DetailsLink {...props} />}
      </EpisodeMenu>
    </li>
  );
}
