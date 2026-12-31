import type { To } from "react-router";
import type { DisplayTitle, Episode, Season } from "../data/display.ts";
import { placeEpisode, watchPath as resumePath } from "../data/display.ts";
import { watchControlsOffered } from "../data/browse.ts";
import type { ViewerValue } from "../data/viewer.tsx";
import type { WatchAction } from "../data/watchActions.ts";
import { words } from "../words.ts";

export interface MenuTarget {
  title: DisplayTitle;
  season?: Season;
  episode?: Episode;
  hasPlace?: boolean;
  showDetails?: boolean;
  // The server took the mark or the removal, and the lists are being asked for again.
  onAccepted?: () => void;
}

interface MenuLink {
  action: "details" | "openNewTab" | "resume" | "startOver";
  label: string;
  to: To;
  external?: boolean;
}

interface MenuChange {
  action: WatchAction;
  label: string;
}

export type MenuItem = MenuLink | MenuChange;

export function detailsPath(target: MenuTarget): To {
  const current = target.episode ? undefined : placeEpisode(target.title);
  const season = target.season ?? (target.episode ? undefined : current?.season);
  if (season && target.title.seasons && target.title.seasons.length > 1) {
    return { pathname: `/title/${target.title.id}`, search: `?season=${season.number ?? "specials"}` };
  }
  return `/title/${target.title.id}`;
}

export function watchPath(target: MenuTarget, fromStart = false): To {
  const season = target.season ?? (target.episode ? undefined : placeEpisode(target.title)?.season);
  const episode = target.episode ?? (season ? undefined : placeEpisode(target.title)?.episode);
  const search = new URLSearchParams();
  if (episode) {
    search.set("season", String(season?.number ?? "specials"));
    search.set("episode", String(episode.number));
  }
  if (fromStart) search.set("start", "beginning");
  return { pathname: `/watch/${target.title.id}`, search: search.size ? `?${search}` : "" };
}

// A title in Continue watching, from the server: it is marked or removed by what its entry plays.
function continueItems(title: DisplayTitle, resume: NonNullable<DisplayTitle["resume"]>): MenuItem[] {
  const page = `/title/${title.id}`;
  return [
    { action: "details", label: words["action.details"](), to: page },
    { action: "mark", label: resume.episode?.mark ?? words["action.markWatched"]() },
    { action: "remove", label: words["action.removeFromContinue"]() },
    { action: "openNewTab", label: words["action.openInNewTab"](), to: page, external: true },
    { action: "resume", label: resume.episode?.action ?? words[resume.started ? "action.resume" : "action.play"](), to: resumePath(title) },
  ];
}

// One order, everywhere: what does not apply is left out, and nothing shows disabled.
export function menuItems(target: MenuTarget, viewer: ViewerValue): MenuItem[] {
  if (target.title.resume) return continueItems(target.title, target.title.resume);
  const items: MenuItem[] = [];
  const hasPlace = viewer.hasPlace(target.hasPlace);
  if (target.showDetails) {
    items.push({ action: "details", label: words["action.details"](), to: detailsPath(target) });
    items.push({ action: "openNewTab", label: words["action.openInNewTab"](), to: detailsPath(target), external: true });
  }

  const current = target.episode && target.season
    ? { season: target.season, episode: target.episode }
    : placeEpisode(target.title);
  if (current) {
    const values = { season: current.season.number ?? "specials", episode: current.episode.number };
    items.push({
      action: "resume",
      label: hasPlace ? words["action.resumeEpisode"](values) : words["action.playEpisode"](values),
      to: watchPath(target),
    });
  } else {
    items.push({
      action: "resume",
      label: hasPlace ? words["action.resume"]() : words["action.play"](),
      to: watchPath(target),
    });
  }
  if (watchControlsOffered && hasPlace) {
    items.push({ action: "startOver", label: words["action.startOver"](), to: watchPath(target, true) });
  }
  return items;
}
